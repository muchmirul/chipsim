"""Prime Verifiers v1 taskset for the local, controller-owned FIFO development profile."""

import asyncio
import os
import tempfile
from pathlib import Path

import verifiers.v1 as vf
from chipsim_rl import fifo
from chipsim_rl.episode import (
    load,
    locked,
    persist,
    record_grade,
    require,
    reset,
    step,
    terminal,
    verified_submission,
)
from chipsim_rl.workbench import TB, Infrastructure, digest, manifest, sha

__all__ = ["FifoTaskset"]
OUTPUT = "/app/submitted.sv"
SOLVER = "python:3.12.8-slim-bookworm"
GRADER = "chipsim-rl-grader:debian-v1"


class Session(vf.State):
    folder: str = ""


class FifoTools(vf.Toolset[vf.ToolsetConfig, Session]):
    TOOL_PREFIX = "chipsim"

    async def setup_task(self, task):
        self.folder = (
            Path(
                tempfile.mkdtemp(
                    prefix="chipsim-vf-", dir=os.environ["CHIPSIM_RL_ROOT"]
                )
            )
            / "episode"
        )
        self.start = await asyncio.to_thread(reset, self.folder, transport="mcp")
        if self.start["phase"] != "open":
            raise Infrastructure(self.start["result"]["reason"])

    @vf.tool
    async def instructions(self) -> dict:
        """Get the initial FIFO task, editable path, digest and allowed operations."""
        self.state.folder = str(self.folder)
        return self.start

    @vf.tool
    async def act(self, action: dict, expected_digest: str, request_id: str) -> dict:
        """Run one action. Supply op plus its fields, latest digest and a unique request ID."""
        self.state.folder = str(self.folder)
        return await asyncio.to_thread(
            step, self.folder, action, expected_digest, request_id
        )


class FifoTask(vf.Task[vf.TaskData, Session, vf.TaskConfig]):
    NEEDS_CONTAINER = True

    @classmethod
    def toolsets(cls, config):
        return [FifoTools(vf.ToolsetConfig())]

    def grading_task(self, runtime, *, scoring):
        if scoring.mode != "isolated":
            raise Infrastructure("FIFO requires isolated scoring")
        return super().grading_task(runtime, scoring=scoring)

    async def finalize(self, trace, runtime):
        source = b""
        if trace.state.folder:
            root = Path(trace.state.folder)
            with locked(root) as (_, state):
                if state["phase"] == "open":
                    if state["pending"]:
                        raise Infrastructure("unresolved request")
                    terminal(state, "failure", "missing submission")
                    persist(root, state)
                if state["phase"] == "submitted":
                    source = verified_submission(state)["source"].encode()
                trace.info["episode"] = state["initial"]["episode"]
                trace.info["calls"] = len(state["events"])
        await runtime.write(OUTPUT, source)
        trace.state.artifacts = await vf.collect(
            runtime,
            self.data.artifacts,
            sweep=False,
            max_bytes=self.data.artifact_max_bytes,
        )

    async def stage_verifier(self, trace, runtime):
        if not trace.state.folder:
            return
        state = load(Path(trace.state.folder))
        if state["phase"] == "submitted":
            source = verified_submission(state)["source"]
            try:
                if await runtime.read(OUTPUT, max_bytes=16384) != source.encode():
                    raise Infrastructure("submission transfer mismatch")
            except Exception as exc:
                with locked(trace.state.folder) as (root, current):
                    terminal(current, "infrastructure", "submission transfer mismatch")
                    persist(root, current)
                    trace.info["evidence"] = digest(current)
                raise Infrastructure("submission transfer mismatch") from exc
            monitor = fifo.private_files(source, state["private_seed"])[TB]
            await runtime.write("/app/private.sv", monitor.encode())

    @vf.reward
    async def correctness(self, trace, runtime):
        if not trace.state.folder:
            return 0.0
        with locked(trace.state.folder) as (root, state):
            if state["phase"] == "submitted":
                sub = verified_submission(state)
                files = fifo.private_files(sub["source"], state["private_seed"])
                try:
                    if (
                        await runtime.read(OUTPUT, max_bytes=16384)
                        != sub["source"].encode()
                    ):
                        raise Infrastructure("unsealed transfer")
                    versions = await runtime.run(
                        ["sh", "-ec", "iverilog -V && vvp -V"], {}
                    )
                    if versions.exit_code:
                        raise Infrastructure("grader simulator unavailable")
                    compiled = await runtime.run(
                        [
                            "timeout",
                            "15",
                            "iverilog",
                            "-g2012",
                            "-s",
                            "fifo_tb",
                            "-o",
                            "/app/test.vvp",
                            OUTPUT,
                            "/app/private.sv",
                        ],
                        {},
                    )
                    if compiled.exit_code:
                        raise Infrastructure(
                            "grader failed to compile the public passing RTL"
                        )
                    sim = await runtime.run(
                        ["timeout", "15", "vvp", "/app/test.vvp"], {}
                    )
                    if sim.exit_code:
                        raise Infrastructure("grader simulation failed")
                    evidence = {
                        "request": "grade-" + state["seal"][:40],
                        "manifest": manifest(files),
                        "passed": True,
                        "log": sim.stdout,
                        "runtime": "verifiers-isolated",
                        "image": runtime.config.image,
                        "tools": sha((versions.stdout + versions.stderr).encode()),
                    }
                    record_grade(state, evidence)
                except Infrastructure as exc:
                    terminal(state, "infrastructure", str(exc))
                persist(root, state)
            trace.info["evidence"] = digest(state)
            result = state["result"]
            if result["reward"] is None:
                raise Infrastructure(result["reason"])
            return float(result["reward"])

    async def validate(self, trace, runtime):
        # Scripted control drives the same per-rollout tools, then real VF transfer.
        tools = self.toolsets(self.config)[0]
        await tools.setup_task(self.data)
        r = await tools.instructions()
        for i, op in enumerate(
            ("read", "simulate", "trace", "edit", "simulate", "submit")
        ):
            action = {"op": op}
            if op == "edit":
                action["text"] = fifo.reference()
            if op == "submit":
                action.update(job=r["observation"]["job"], report="validator")
            r = await tools.act(action, r["digest"], f"vf-{i}")
        require(r["phase"] == "submitted", "scripted submission failed")
        trace.state.folder = str(tools.folder)
        await self.finalize(trace, runtime)
        await vf.grade_submission(self, trace, runtime)
        return not trace.errors and trace.reward == 1.0


class FifoTaskset(vf.Taskset[FifoTask, vf.TasksetConfig]):
    def load(self):
        policy = vf.ScoringConfig(
            mode="isolated",
            retries={"max_retries": 0},
            runtime=vf.DockerConfig(image=GRADER),
        )
        yield FifoTask(
            vf.TaskData(
                id=fifo.TASK,
                prompt=fifo.GOAL + " Start with chipsim_instructions.",
                workdir="/app",
                image=SOLVER,
                scoring=policy,
                artifacts=[vf.Artifact(source=OUTPUT)],
                artifact_max_bytes=65536,
            ),
            self.config.task,
        )


if __name__ == "__main__":
    FifoTools.run()
