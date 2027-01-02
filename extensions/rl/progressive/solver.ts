// Supervisor binds one progressive episode. No grading, filesystem or general
// workbench tools are exposed to a solver through this adapter.
import { runChipSim } from "../../../src/integrations/process.js";
import { isAbsolute } from "node:path";

export default function register(agent) {
  const folder = process.env.CHIPSIM_RL_EPISODE;
  if (!folder || !isAbsolute(folder))
    throw Error("Bind CHIPSIM_RL_EPISODE to the private episode");
  let episode;
  async function call(op, args, signal, input = undefined) {
    let result;
    try {
      const response = await runChipSim(
        ["rl", "progressive", op, folder, ...args],
        { signal, textOutput: true, input },
      );
      const reply = JSON.parse(response.text);
      if (
        !reply.ok ||
        reply.format !== "chipsim-rl-result" ||
        reply.version !== 1
      )
        throw Error();
      result = reply.result;
      if (!result.episode || (episode && episode !== result.episode))
        throw Error();
      episode = result.episode;
    } catch {
      throw Error(
        "Episode request failed. Retry a lost response with identical arguments.",
      );
    }
    return {
      content: [{ type: "text", text: JSON.stringify(result) }],
      details: result,
    };
  }
  agent.registerTool({
    name: "chipsim_instructions",
    label: "ChipSim exercise",
    description: "Read the public task, current digest and budget.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: async (_id, _args, signal) => call("instructions", [], signal),
  });
  agent.registerTool({
    name: "chipsim_act",
    label: "ChipSim action",
    description:
      "Submit one listed action with the current digest and a unique request ID.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "object", additionalProperties: true },
        expected_digest: { type: "string", pattern: "^[a-f0-9]{64}$" },
        request_id: { type: "string", pattern: "^[a-zA-Z0-9_.-]{1,96}$" },
      },
      required: ["action", "expected_digest", "request_id"],
      additionalProperties: false,
    },
    async execute(_id, { action, expected_digest, request_id }, signal) {
      if (!episode) await call("instructions", [], signal);
      return call(
        "step",
        [
          "--episode=" + episode,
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
