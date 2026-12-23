"""Opt-in Docker controls against the pinned Verifiers validation runner."""

import asyncio
import json
import unittest
from unittest.mock import patch

import chipsim_fifo as adapter
import verifiers.v1 as vf
from mcp import Client
from mcp.server.mcpserver import MCPServer
from verifiers.v1.cli.validate import _run_check
from verifiers.v1.configs.cli.validate import ValidateConfig


class Transfer(unittest.IsolatedAsyncioTestCase):
    async def check_case(self, source, grader):
        task = next(iter(adapter.FifoTaskset(vf.TasksetConfig())))
        config = ValidateConfig(runtime=vf.DockerConfig())
        # Replace just the scripted edit, never the public fixture or oracle.
        act = adapter.FifoTools.act

        async def controlled_edit(tools, action, expected_digest, request_id):
            if action["op"] == "edit":
                action = {"op": "edit", "text": source}
            return await act(tools, action, expected_digest, request_id)

        with patch.object(adapter.FifoTools, "act", controlled_edit):
            policy = task.data.scoring.model_copy(
                update={"runtime": vf.DockerConfig(image=grader)}
            )
            return await _run_check(task.with_data(scoring=policy), config, "gold")

    async def test_concurrent_toolsets(self):
        async def attempt(op):
            task = next(iter(adapter.FifoTaskset(vf.TasksetConfig())))
            tools = task.toolsets(task.config)[0]
            await tools.setup_task(task.data)
            server = MCPServer(tools.server_name)
            tools.register(server)
            async with Client(server) as client:
                self.assertEqual(
                    {t.name for t in (await client.list_tools()).tools},
                    {"instructions", "act"},
                )

                async def call(tool, args):
                    reply = await client.call_tool(tool, args)
                    self.assertFalse(reply.is_error, reply)
                    return json.loads(reply.content[0].text)

                initial = await call("instructions", {})
                self.assertNotIn("private_seed", initial)
                params = {
                    "action": {"op": op},
                    "request_id": "one",
                    "expected_digest": initial["digest"],
                }
                result = await call("act", params)
                self.assertEqual(result["episode"], initial["episode"])
                self.assertEqual(result["remaining"], initial["calls"] - 1)
                self.assertEqual(result, await call("act", params))
                return result

        one, two = await asyncio.gather(attempt("simulate"), attempt("read"))
        self.assertNotEqual(one["episode"], two["episode"])
        self.assertIn("job", one["observation"])
        self.assertIn("text", two["observation"])

    async def test_public_only(self):
        broken = adapter.fifo.reference().replace("if (pop)", "if (pop && WIDTH != 3)")
        row = await self.check_case(broken, adapter.GRADER)
        self.assertEqual(row["reason"], "invalid", row)

    async def test_outage(self):
        row = await self.check_case(adapter.fifo.reference(), adapter.SOLVER)
        self.assertEqual(row["reason"], "error", row)
        self.assertIn("grader simulator unavailable", row["error"])


if __name__ == "__main__":
    unittest.main()
