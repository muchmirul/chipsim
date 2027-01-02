import { posix } from "node:path";
import { localPath } from "../design/store.js";
import { readText, safePath } from "../workbench/files.js";

export function requireThat(ok, message) {
  if (!ok) throw new Error("RTL review: " + message);
}
export function reviewPath(value) {
  localPath(value);
  requireThat(
    value.length <= 512 &&
      /^[A-Za-z0-9_][A-Za-z0-9_./+-]*$/.test(value) &&
      !/^(?:out|tool\.log|execution\.json|native-result\.json|review-work)(?:\/|$)/.test(
        value,
      ) &&
      value
        .split("/")
        .every((k) => /^[a-zA-Z0-9_]/.test(k) && k !== "node_modules"),
    "invalid source path: " + value,
  );
  return value;
}

// Numeric macros only. Never run a shell, interpret environment variables
// or forward arbitrary simulator flags from a repository.
export function macroFlags(defines) {
  requireThat(
    defines &&
      typeof defines === "object" &&
      !Array.isArray(defines) &&
      Object.keys(defines).length <= 64,
    "use up to 64 defines",
  );
  return Object.entries(defines).map(([name, value]) => {
    requireThat(
      /^[A-Za-z_]\w{0,79}$/.test(name) &&
        !["__proto__", "prototype", "constructor"].includes(name) &&
        (value === true ||
          (Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff)),
      "expected simple numeric defines",
    );
    return "-D" + name + (value === true ? "" : "=" + value);
  });
}

function from(base, path) {
  requireThat(
    typeof path === "string" &&
      /^[A-Za-z0-9_.][A-Za-z0-9_./+-]*$/.test(path) &&
      !path
        .split("/")
        .some((n) => n.startsWith(".") && n !== "." && n !== ".."),
    "unsupported file list argument: " + String(path).slice(0, 160),
  );
  return reviewPath(posix.join(base, path));
}

// In file-list mode, collect literal include closure for local headers.
// Macro-computed names need explicit header entries. Missing literal names
// may be inactive, so report them in the source index and let the build decide.
async function headers(root, sources, dirs) {
  const known = new Set(sources);
  const absent = new Set();
  let bytes = 0;
  for (const file of sources) {
    const row = await readText(root, file);
    bytes += row.bytes;
    requireThat(bytes <= 16 * 1048576, "file list reads over 16 MiB of HDL");
    const text = row.text.replace(/\/\*[\s\S]*?\*\//g, " ");
    for (const [, name] of text.matchAll(
      /^[ \t]*\x60include\s+"([^"\r\n]+\.s?vh)"/gm,
    )) {
      for (const dir of new Set([posix.dirname(file), ".", ...dirs])) {
        const p = from(dir, name);
        if (known.has(p)) break;
        if (absent.has(p)) continue;
        try {
          await safePath(root, p);
          requireThat(
            sources.length < 256,
            "over 256 sources including headers",
          );
          sources.push(p);
          known.add(p);
          break;
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          absent.add(p);
          requireThat(absent.size <= 4096, "too many unresolved include paths");
        }
      }
    }
  }
}

export async function readFilelist(root, path) {
  const sources = [],
    includeDirs = [],
    defines = Object.create(null),
    files = [];
  const seen = new Set();
  let total = 0;
  async function visit(file, base, depth) {
    requireThat(
      /\.(?:f|flist|lst)$/.test(reviewPath(file)),
      "use a .f, .flist or .lst file list",
    );
    requireThat(
      !seen.has(file) && seen.size < 32 && depth <= 8,
      "duplicate, cyclic or over-deep file list",
    );
    seen.add(file);
    const { sha256, text, bytes } = await readText(root, file);
    files.push({ path: file, sha256 });
    total += bytes;
    requireThat(total <= 1048576, "file lists exceed 1 MiB");
    const args = text
      .replace(/(?:^|\s)(?:\/\/|#)[^\r\n]*/gm, " ")
      .split(/\s+/)
      .filter(Boolean);
    const next = (i) => {
      requireThat(args[i], "missing file list argument");
      return args[i];
    };
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === "-f" || arg === "-F") {
        const child = from(base, next(++i));
        await visit(
          child,
          arg === "-F" ? posix.dirname(child) : ".",
          depth + 1,
        );
      } else if (arg.startsWith("+incdir+") || arg.startsWith("-I")) {
        const names = arg.startsWith("-I")
          ? [arg.slice(2) || next(++i)]
          : arg.slice(8).split("+");
        for (const name of names) {
          // The project root is already in the search path.
          if (name && !posix.isAbsolute(name) && posix.join(base, name) === ".")
            continue;
          includeDirs.push(from(base, name));
        }
        requireThat(includeDirs.length <= 32, "over 32 include directories");
      } else if (arg.startsWith("+define+") || arg.startsWith("-D")) {
        const choices = arg.startsWith("-D")
          ? [arg.slice(2) || next(++i)]
          : arg.slice(8).split("+");
        for (const choice of choices) {
          const part = /^([A-Za-z_]\w{0,79})(?:=(0|[1-9]\d{0,9}))?$/.exec(
            choice,
          );
          requireThat(
            part && !Object.hasOwn(defines, part[1]),
            "invalid or repeated define",
          );
          defines[part[1]] = part[2] === undefined ? true : Number(part[2]);
          macroFlags(defines);
        }
      } else {
        const name = from(base, arg);
        requireThat(
          /\.s?vh?$/.test(name) &&
            !sources.includes(name) &&
            sources.length < 256,
          "duplicate, invalid or excessive HDL source: " + name,
        );
        sources.push(name);
      }
    }
  }
  await visit(path, ".", 0);
  requireThat(
    sources.some((name) => /\.s?v$/.test(name)),
    "file list has no compilation unit",
  );
  const dirs = [...new Set(includeDirs)];
  await headers(root, sources, dirs);
  return { files, sources, includeDirs: dirs, defines: { ...defines } };
}
