import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { attachLeanProfile } from "./profile.js";
import { leanDoctor } from "./adapter.js";
import { localPath } from "../design/store.js";

export async function main(args) {
  if (!args.length || args[0] === "--help") {
    console.log(
      "chipsim leanhardware doctor\n" +
        "chipsim leanhardware author --case NAME --work DIR --stage new --requirements FILE\n" +
        "chipsim leanhardware author --case NAME --work DIR --stage prompt1|extract|prompt2|formalize|diagnose|properties|witness|review|resolve|verify|run\n" +
        "chipsim leanhardware profile PROJECT CONTRACT_DIRECTORY\n" +
        "profile prints the updated design and acceptance manifests for review.",
    );
    return;
  }
  if (args[0] === "doctor" && args.length === 1) {
    const state = await leanDoctor("python3");
    console.log(JSON.stringify(state, null, 2));
    if (state.status !== "ready") process.exitCode = 1;
    return;
  }
  if (args[0] === "profile" && args.length === 3) {
    const root = resolve(args[1]),
      directory = localPath(args[2]);
    const read = async (path) =>
      JSON.parse(await readFile(resolve(root, path), "utf8"));
    const [design, acceptance, spec] = await Promise.all([
      read("chipsim.design.json"),
      read("acceptance.json"),
      read(directory + "/requirements.json"),
    ]);
    attachLeanProfile(design, acceptance, { ...spec, directory });
    console.log(
      JSON.stringify(
        { "chipsim.design.json": design, "acceptance.json": acceptance },
        null,
        2,
      ),
    );
    return;
  }
  if (args[0] !== "author") throw Error("See chipsim leanhardware --help");
  const r = spawnSync(
    "python3",
    [
      fileURLToPath(new URL("../../scripts/leanhardware.py", import.meta.url)),
      ...args,
    ],
    { stdio: "inherit" },
  );
  if (r.error) throw r.error;
  process.exitCode = r.status ?? 1;
}
