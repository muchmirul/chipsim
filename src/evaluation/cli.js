import { open, writeFile } from "node:fs/promises";
import {
  blind,
  ensure,
  historical,
  schedule,
  score,
  sizes,
} from "./protocol.js";
import { identity } from "../design/store.js";

async function read(file) {
  const h = await open(file, "r");
  try {
    const info = await h.stat();
    ensure(
      info.isFile() && info.size <= 64 * 1048576,
      "use a regular file up to 64 MiB",
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(await h.readFile());
  } finally {
    await h.close();
  }
}
async function lines(file) {
  const data = (await read(file)).trimEnd().split(/\r?\n/);
  ensure(data.length <= 8192, "too many rows");
  return data.map((line, i) => {
    try {
      return JSON.parse(line);
    } catch {
      throw Error("Expected a JSON object on line " + (i + 1));
    }
  });
}
async function queue(file, rows) {
  await writeFile(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", {
    flag: "wx",
    mode: 0o600,
  });
}

const help = {
  purpose:
    "Prepare a six-suite matched review and score blinded independent grades. No model, task download, grading or training is launched.",
  commands: [
    "chipsim review-compare example",
    "chipsim review-compare freeze PLAN JOBS.jsonl",
    "chipsim review-compare blind PLAN PIN SUBMISSIONS.jsonl QUEUE.jsonl",
    "chipsim review-compare score PLAN PIN SUBMISSIONS.jsonl SEAL GRADES.jsonl",
    "chipsim review-compare historical LABELS.jsonl",
  ],
  referenceCounts: sizes,
  guide: "chipsim://guide/rtl-comparison",
};
export function example() {
  // Identifiers only. No benchmark material or model results in this example.
  return {
    format: "chipsim-rtl-comparison",
    version: 1,
    selection: "pilot",
    seed: 17,
    model: identity("example model"),
    trainedModel: null,
    draftPolicy: "shared",
    currentMcp: identity("example current MCP"),
    improvedMcp: identity("example improved MCP"),
    reviewPolicy: identity("example policy"),
    suites: Object.keys(sizes).map((name) => ({
      name,
      budget: {
        inputTokens: 16000,
        outputTokens: 4096,
        turns: 8,
        toolCalls: 12,
        wallMs: 120000,
      },
      grader: identity([name, "example grader"]),
      tasks: [
        {
          case: "sample",
          project: "block",
          problem: identity([name, "sample"]),
          draft: identity([name, "draft"]),
        },
      ],
    })),
  };
}

export async function command([op, ...args]) {
  if (!op || ["help", "--help"].includes(op)) return help;
  if (op === "example" && !args.length) return example();
  if (op === "historical" && args.length === 1)
    return historical(await lines(args[0]));
  const arity = { freeze: 2, blind: 4, score: 5 };
  ensure(
    Object.hasOwn(arity, op) && args.length === arity[op],
    "see chipsim review-compare help",
  );
  const plan = JSON.parse(await read(args[0]));
  if (op === "freeze") {
    const { pin, jobs, arms } = schedule(plan);
    await queue(args[1], jobs);
    return { pin, arms, requests: jobs.length };
  }
  const submissions = await lines(args[2]);
  if (op === "blind") {
    const { seal, tickets } = blind(plan, args[1], submissions);
    await queue(args[3], tickets);
    return { seal, independentGrades: tickets.length };
  }
  return score(plan, args[1], submissions, args[3], await lines(args[4]));
}
export async function main(args) {
  process.stdout.write(JSON.stringify(await command(args), null, 2) + "\n");
}
