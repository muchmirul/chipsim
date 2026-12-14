import { execFile } from "node:child_process";
import {
  lstat,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { atomic, json, limits } from "../design/store.js";
import { adapters } from "../design/adapters.js";
import { executable } from "../design/project.js";
import { problem } from "../workbench/files.js";
import catalog from "./digital.json" with { type: "json" };

const exec = promisify(execFile);
const commitPattern = /^[\da-f]{40}$/;
const repositoryPattern = /^[\da-z][\da-z-]{0,38}\/[\da-z_.-]{1,100}$/i;
const reserved = new Set([
  ".git",
  ".chipsim",
  ".chipsim-agent",
  "node_modules",
]);
const receiptName = "catalog-import.json";

export async function toolCatalog(query = "") {
  const matches = (item) =>
    JSON.stringify(item).toLowerCase().includes(query.toLowerCase());
  return {
    repositories: catalog.repositories.filter(matches),
    starters: catalog.starters.filter(matches),
    tools: await Promise.all(
      catalog.tools.filter(matches).map(async (entry) => ({
        ...entry,
        executable: await executable(entry.command),
      })),
    ),
    adapters: Object.keys(adapters),
  };
}

export async function localRepositories(root, { depth = 3, limit = 40 } = {}) {
  const queue = [[root, 0]];
  const items = [];
  let visited = 0;
  let truncated = false;
  for (const [directory, level] of queue) {
    if (++visited > 300 || items.length >= limit) {
      truncated = true;
      break;
    }
    const names = await readdir(directory, { withFileTypes: true });
    const manifests = [
      "chipsim.design.json",
      "sim.project.json",
      "chipsim.project.json",
    ].filter((name) =>
      names.some((entry) => entry.name === name && entry.isFile()),
    );
    const languages = [
      ...new Set(
        names
          .filter((entry) => entry.isFile())
          .flatMap(({ name }) =>
            /\.svh?$/i.test(name)
              ? ["systemverilog"]
              : /\.vhdl?$/i.test(name)
                ? ["vhdl"]
                : /\.v$/i.test(name)
                  ? ["verilog"]
                  : [],
          ),
      ),
    ];
    const git = names.some(
      (entry) =>
        entry.name === ".git" && (entry.isDirectory() || entry.isFile()),
    );
    if (git || manifests.length || languages.length)
      items.push({ root: directory, git, manifests, languages });
    if (level < depth)
      for (const entry of names.sort((a, b) => a.name.localeCompare(b.name)))
        if (
          entry.isDirectory() &&
          !entry.name.startsWith(".") &&
          !reserved.has(entry.name)
        ) {
          // Bound the queue as well as the scan.
          if (queue.length >= 301) {
            truncated = true;
            break;
          }
          queue.push([join(directory, entry.name), level + 1]);
        }
  }
  return { items, truncated };
}

async function github(path, signal) {
  const response = await fetch(new URL(path, "https://api.github.com"), {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "ChipSim" },
    redirect: "error",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
      : AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw problem(
      "GITHUB_REQUEST_FAILED",
      "GitHub returned HTTP " + response.status,
    );
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    if ((bytes += chunk.length) > 2 * 1048576)
      throw problem("GITHUB_RESPONSE_LIMIT", "GitHub response exceeds 2 MiB");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const metadata = (repo) => ({
  repository: repo.full_name,
  url: repo.html_url,
  description: repo.description,
  language: repo.language,
  license:
    repo.license?.spdx_id === "NOASSERTION"
      ? null
      : (repo.license?.spdx_id ?? null),
  archived: !!repo.archived,
  defaultBranch: repo.default_branch,
});

export async function searchRepositories(
  { query, limit = 10, page = 1 },
  signal,
) {
  const params = new URLSearchParams({
    q: query,
    per_page: String(limit),
    page: String(page),
  });
  const response = await github("/search/repositories?" + params, signal);
  return {
    items: response.items.map(metadata),
    total: response.total_count,
    incomplete: response.incomplete_results,
  };
}

export async function importReceipt(root) {
  return json(join(root, ".chipsim", receiptName), 65536).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
}

export async function enableImportedTools(root, commit) {
  const current = await importReceipt(root);
  if (!current || current.commit !== commit)
    throw problem(
      "IMPORT_COMMIT_MISMATCH",
      "Approval must name the imported commit",
    );
  await atomic(join(root, ".chipsim", receiptName), {
    ...current,
    toolsEnabled: true,
  });
  return { ...current, toolsEnabled: true };
}

async function requireEmptyDirectory(root) {
  if (
    (await realpath(root)) !== root ||
    !(await lstat(root)).isDirectory() ||
    (await readdir(root)).length
  )
    throw problem(
      "IMPORT_DESTINATION_NOT_EMPTY",
      "Import needs a canonical empty project directory",
    );
}

export async function importRepository(root, { repository, commit }, signal) {
  if (
    !repositoryPattern.test(repository) ||
    /\/(?:\.|\.\.)$/.test(repository) ||
    !commitPattern.test(commit)
  )
    throw problem(
      "INVALID_REPOSITORY_PIN",
      "Supply a GitHub owner/repository and a full commit SHA",
    );
  await requireEmptyDirectory(root);
  const upstream = await github("/repos/" + repository, signal);
  if (
    upstream.private ||
    upstream.full_name?.toLowerCase() !== repository.toLowerCase()
  )
    throw problem(
      "INVALID_REPOSITORY_PIN",
      "Expected a public repository matching the requested owner and name",
    );
  const git = await executable("git");
  if (!git)
    throw problem("GIT_UNAVAILABLE", "Install Git to import repositories");
  const directory = await mkdtemp(
    join(dirname(root), "." + basename(root) + "-import-"),
  );
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  });
  const run = async (...args) =>
    (
      await exec(
        git,
        [
          "-c",
          "core.hooksPath=" +
            (process.platform === "win32" ? "NUL" : "/dev/null"),
          "-c",
          "protocol.allow=never",
          "-c",
          "protocol.https.allow=always",
          "-c",
          "http.followRedirects=false",
          ...args,
        ],
        { cwd: directory, env, timeout: 60000, maxBuffer: 8 * 1048576, signal },
      )
    ).stdout;
  try {
    const origin = "https://github.com/" + upstream.full_name + ".git";
    await run("init", "-q", "--template=");
    await run(
      "fetch",
      "--quiet",
      "--depth=1",
      "--no-tags",
      "--no-recurse-submodules",
      origin,
      commit,
    );
    const fetched = (await run("rev-parse", "FETCH_HEAD^{commit}")).trim();
    if (fetched !== commit)
      throw problem(
        "IMPORT_COMMIT_MISMATCH",
        "Fetched commit differs from the pin",
      );
    const entries = (await run("ls-tree", "-lrz", fetched))
      .split("\0")
      .filter(Boolean);
    let bytes = 0;
    if (entries.length > limits.files)
      throw Error("Repository exceeds the project file limit");
    for (const entry of entries) {
      const match = /^(100644|100755) blob [\da-f]{40} +(\d+)\t([\s\S]+)$/.exec(
        entry,
      );
      if (
        !match ||
        match[3].split("/").some((name) => reserved.has(name)) ||
        /[\x00-\x1f\\]/.test(match[3])
      )
        throw Error(
          "Repository contains a submodule, symlink or unsupported project path",
        );
      if ((bytes += Number(match[2])) > 256 * 1048576)
        throw Error("Repository exceeds the 256 MiB project import limit");
    }
    await run("checkout", "--quiet", "--detach", fetched);
    await run("remote", "add", "origin", origin);
    const receipt = {
      format: "chipsim-repository-import",
      version: 1,
      ...metadata(upstream),
      origin,
      commit,
      files: entries.length,
      bytes,
      toolsEnabled: false,
    };
    await atomic(join(directory, ".chipsim", receiptName), receipt);
    signal?.throwIfAborted();
    await requireEmptyDirectory(root);
    // The rename can replace an empty directory. If someone populates the
    // destination during the import, the OS rejects the rename.
    await rename(directory, root);
    return receipt;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
