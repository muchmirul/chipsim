// Native adapter for a supervisor-bound episode. No general workbench registration.
import { runChipSim } from "../../src/integrations/process.js";
import { isAbsolute } from "node:path";

export default function register(agent) {
  const folder = process.env.CHIPSIM_RL_EPISODE;
  if (!folder || !isAbsolute(folder))
    throw new Error(
      "Bind an absolute CHIPSIM_RL_EPISODE before loading the solver.",
    );
  const run = async (args, signal, input = undefined) => {
    let reply;
    try {
      const result = await runChipSim(["rl", ...args], {
        textOutput: true,
        signal,
        input,
      });
      reply = JSON.parse(result.text);
    } catch {
      throw new Error(
        "Episode request failed. Check the arguments or retry a lost response with the original request ID.",
      );
    }
    if (
      reply.format !== "chipsim-rl-result" ||
      reply.version !== 1 ||
      !reply.ok
    )
      throw new Error("Invalid controller response");
    return {
      content: [{ type: "text", text: JSON.stringify(reply.result) }],
      details: reply.result,
    };
  };
  let route, episode;
  const instructions = async (signal) => {
    const start = await run(["instructions", folder], signal);
    if (episode && episode !== start.details.episode)
      throw new Error("Episode changed");
    episode = start.details.episode;
    route = ["p0-development-v2", "timer-integration-v1"].includes(
      start.details.profile,
    )
      ? ["curriculum"]
      : [];
    return start;
  };
  agent.registerTool({
    name: "chipsim_instructions",
    label: "ChipSim task",
    description:
      "Read the original public goal, budget, fields and initial digest.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: async (_id, _args, signal) => instructions(signal),
  });
  agent.registerTool({
    name: "chipsim_act",
    label: "ChipSim action",
    description:
      "Submit one allowed action using the last digest. Retry lost responses with the same arguments.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "object", additionalProperties: true },
        expected_digest: { type: "string", pattern: "^[0-9a-f]{64}$" },
        request_id: { type: "string", pattern: "^[a-zA-Z0-9_.-]{1,96}$" },
      },
      required: ["action", "expected_digest", "request_id"],
      additionalProperties: false,
    },
    async execute(_id, { action, expected_digest, request_id }, signal) {
      if (!route) await instructions(signal);
      return run(
        [
          ...route,
          "step",
          folder,
          ...(route.length ? ["--episode=" + episode] : []),
          "--digest=" + expected_digest,
          "--id=" + request_id,
          "--input",
          "-",
        ],
        signal,
        JSON.stringify(action),
      );
    },
  });
}
