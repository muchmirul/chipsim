"""Drive the installed workbench or its MCP stdio transport from a trusted process."""

import hashlib
import json
import os
import select
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
BRIDGE = ROOT / "extensions/mcp/episode.mjs"
EXAMPLE = ROOT / "examples/design/ready-valid-fifo"
RTL = "rtl/rv_fifo.sv"
TB = "tb/fifo_tb.sv"
TARGET = "regression"


class Infrastructure(RuntimeError):
    pass


def encode(value):
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest(value):
    return sha(encode(value))


def tools():
    paths = {}
    for name in ("node", "iverilog", "vvp"):
        path = shutil.which(name)
        if not path:
            raise Infrastructure("missing tool: " + name)
        paths[name] = sha(Path(path).read_bytes())
    paths["python"] = sys.version.split()[0]
    return paths


def revision():
    if (ROOT / ".git").exists() and shutil.which("git"):
        result = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            check=False,
            cwd=ROOT,
            text=True,
            capture_output=True,
            timeout=5,
        )
        if result.returncode == 0:
            return result.stdout.strip()
    return None


def implementation():
    files = [
        BRIDGE,
        ROOT / "extensions/rl/chipsim_fifo.py",
        ROOT / "extensions/rl/requirements-verifiers.txt",
        *(
            EXAMPLE / name
            for name in (
                RTL,
                TB,
                "chipsim.design.json",
                "chipsim.lock.json",
                "regression.project.json",
            )
        ),
        ROOT / "package.json",
        ROOT / "extensions/mcp/package-lock.json",
        *Path(__file__).parent.glob("*.py"),
        *(ROOT / "src").rglob("*.js"),
        *(ROOT / "scripts").glob("*.mjs"),
    ]
    return digest({str(p.relative_to(ROOT)): sha(p.read_bytes()) for p in files})


def project_files(source, bench, private=False):
    design = json.loads((EXAMPLE / "chipsim.design.json").read_bytes())
    design["tasks"] = {"regress": design["tasks"]["regress"]}
    design["targets"] = {TARGET: design["targets"][TARGET]}
    sim = json.loads((EXAMPLE / "regression.project.json").read_bytes())
    if private:
        sim["parameters"] = {}
    return {
        RTL: source,
        TB: bench,
        "chipsim.design.json": encode(design).decode(),
        "chipsim.lock.json": (EXAMPLE / "chipsim.lock.json").read_text(),
        "regression.project.json": encode(sim).decode(),
    }


def manifest(files):
    return {name: sha(text.encode()) for name, text in files.items()}


def create_project(root, files):
    root.mkdir(mode=0o700)
    for name, text in files.items():
        path = root / name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(text.encode())


def verify(root, hashes):
    for name, expected in hashes.items():
        p = root / name
        if (
            p.resolve() != p
            or not p.is_file()
            or p.stat().st_size > 512 * 1024
            or sha(p.read_bytes()) != expected
        ):
            raise Infrastructure("project input changed: " + name)


class Workbench:
    def __init__(self, root, transport):
        self.root = root
        # Do not pass model credentials or host provider settings to tools.
        env = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR") if k in os.environ}
        self.proc = subprocess.Popen(
            ["node", BRIDGE, root, transport],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            env=env,
            cwd=root,
        )

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.proc.stdin.close()
        try:
            self.proc.wait(timeout=4)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        self.proc.stdout.close()

    def call(self, name, **args):
        self.proc.stdin.write(encode([name, args]) + b"\n")
        self.proc.stdin.flush()
        if not select.select([self.proc.stdout], [], [], 45)[0]:
            raise Infrastructure("workbench timeout: " + name)
        line = self.proc.stdout.readline(8 * 1024 * 1024)
        if not line:
            raise Infrastructure("workbench unavailable: " + name)
        result = json.loads(line)
        if not result.get("ok"):
            raise Infrastructure(f"{name}: {str(result.get('error'))[:400]}")
        return result["result"]

    def plan(self, hashes):
        verify(self.root, hashes)
        files = [
            {"path": k, "sha256": v}
            for k, v in hashes.items()
            if k in (RTL, TB, "regression.project.json")
        ]
        return self.call("plan", target=TARGET, expectedFiles=files)["plan"]

    def run(self, hashes, request, stop_at):
        plan = self.plan(hashes)
        job = self.call("job_status", requestId=request)
        if job["state"] == "unknown":
            job = self.call(
                "job_start",
                target=TARGET,
                expectedPlan=plan,
                requestId=request,
                reuse=False,
            )
        while job["state"] not in ("completed", "failed", "cancelled", "canceled"):
            if time.time() >= stop_at:
                self.call("job_cancel", job=job["id"])
                raise Infrastructure("simulation deadline exceeded")
            job = self.call("job_status", job=job["id"], waitMs=500)
        if (
            job.get("plan") != plan
            or job.get("project") != str(self.root)
            or job.get("target") != TARGET
            or not job.get("run")
        ):
            raise Infrastructure("unbound job or interrupted simulation")
        verify(self.root, hashes)
        logs = self.call("job_logs", job=job["id"], limit=32768)
        if logs["nextOffset"] is not None:
            raise Infrastructure("simulation logs exceeded evidence limit")
        result = {
            "job": job["id"],
            "run": job["run"],
            "plan": plan,
            "request": request,
            "manifest": hashes,
            "log": logs["text"],
            "passed": False,
        }
        if job["state"] == "completed":
            result["checks"] = self.checks(job["run"])
            result["passed"] = True
        elif job["state"] != "failed" or not any(
            token in result["log"]
            for token in (
                "FATAL:",
                "syntax error",
                "error:",
                "Unable to bind",
                "sorry:",
            )
        ):
            raise Infrastructure(
                "simulation interrupted or tool failure: " + result["log"][:256]
            )
        return result

    def checks(self, run):
        result = self.call("checks", run=run, target=TARGET)
        checks = {
            c["name"]: c["check"] for c in result["required"] if c["verdict"] == "pass"
        }
        if not result["ready"] or set(checks) != {
            "regress:outputs",
            "regress:simulation",
        }:
            raise Infrastructure("missing or stale required checks")
        return checks
