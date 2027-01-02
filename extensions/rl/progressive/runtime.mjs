// Use the managed planner's own file and tool identities. No solver input.
import { runtimeIdentity, toolIdentity } from "../../../src/design/project.js";
import { identity } from "../../../src/design/store.js";
import { toolsFor } from "../../../src/review/adapter.js";

const runtime = await runtimeIdentity();
const tools = [];
if (process.argv[2] === "share") {
  const spec = {
    modeling: true,
    data: { physical: process.argv[3] === "mapped" },
  };
  for (const [name, args] of toolsFor(spec)) {
    const tool = await toolIdentity(name, args);
    if (!tool.available) throw Error("Missing " + name);
    tools.push(tool);
  }
}
console.log(identity({ runtime, tools }));
