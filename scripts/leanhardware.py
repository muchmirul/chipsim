#!/usr/bin/env python3
"""Replay a reviewed, single-clock RTL contract using the pinned HKUST importer."""
import argparse
import importlib.util
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

REVISION = "e739e2a03e9419e4d57427552532abb40f151d06"
WORKFLOW = Path(__file__).resolve().parents[1] / "src/leanhardware/Workflow.lean"
STANDARD_AXIOMS = {"propext", "Classical.choice", "Quot.sound"}
MODULES = ("Imported", "Workflow", "Partial", "DecidedSpec", "Contract", "Relation", "Handoff", "Proof", "Audit")
AUDITED = ("Release.handoff", "Release.refinement", "Release.admitted", "Handoff.witness")
VERSIONS = {"python": "3.12.3", "pyyaml": "6.0.1", "lean": "4.29.0", "yosys": "4970ad5a1"}
AUDIT = """import Handoff
import Proof
namespace Release
open ChipSim
theorem handoff (ps : List Pins) (os : List ChipSim.Outputs) :
    admits decidedSpec (Reviewed.context ps) (Reviewed.observation os) = true ↔ os = Contract.machine.trace Contract.machine.reset ps :=
  Handoff.exactTrace ps os

theorem refinement : Refines Contract.machine V2LeanImported.impl := Proof.refinement

theorem admitted (init : LeanRTL.Symbolic.Oracle) (choices : Nat → LeanRTL.Symbolic.Oracle)
    (p : Pins) (ps : List Pins) (reset : p.rst_n = 0) :
    admits decidedSpec (Reviewed.context (p :: ps))
      (Reviewed.observation (rtlTrace V2LeanImported.impl (V2LeanImported.impl.initial init) choices 0 (p :: ps))) = true := by
  apply (handoff _ _).mpr
  simp only [Machine.trace, Handoff.resetStep p reset]
  exact refinement.2.2.2 init choices p ps reset
#print axioms handoff
#print axioms refinement
#print axioms admitted
#print axioms Handoff.witness
end Release
"""


class ReplayError(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def dump(path, value):
    path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n")


AUTHORED = ("Partial.lean", "extraction.json", "probe.json", "decisions.json")
# The upstream launcher normally resolves Lean through ~/.elan. Use the binary
# whose identity this ChipSim job captured, including standalone distributions.
STAGE1_CLI = [sys.executable, "-c",
              "import shutil,sys; from common import leanrun; leanrun.LEAN=shutil.which('lean'); "
              "from leanspec.cli import main; sys.exit(main())"]


def requirements_prose(spec):
    fields = [*spec["requirements"].items(),
              *((f"ASSUMPTION_{i}", value) for i, value in enumerate(spec["assumptions"], start=1)),
              *((f"OPEN_QUESTION_{i}", value) for i, value in enumerate(spec["questions"], start=1))]
    return "".join(f"{key}: {value}\n" for key, value in fields)


def upstream_checkout():
    return Path(os.environ.get("CHIPSIM_LEANHARDWARE_ROOT",
                               Path.home() / ".cache/chipsim/leanhardware/upstream")).resolve()


def check_toolchain(checkout, report):
    report.update(revision=REVISION, checkout=str(checkout))
    env = dict(os.environ, PYTHONNOUSERSITE="1")
    env.pop("PYTHONPATH", None)
    paths = {"python": sys.executable, **{tool: shutil.which(tool) for tool in
             ("git", "lean", "lake", "leanchecker", "yosys")}}
    for tool, path in paths.items():
        if not path:
            raise ReplayError("tool-error", f"Missing {tool} on PATH")
    if len({Path(paths[tool]).resolve().parent for tool in ("lean", "lake", "leanchecker")}) != 1:
        raise ReplayError("tool-error", "Use lean, lake and leanchecker from the same Lean distribution")

    def output(tool, *args):
        try:
            return subprocess.check_output([paths[tool], *args], env=env, stderr=subprocess.STDOUT,
                                           text=True, timeout=5).strip()
        except subprocess.CalledProcessError as error:
            raise ReplayError("tool-error", error.output.strip() or str(error)) from error

    report["tools"] = {
        "python": platform.python_version(), "pyyaml": output("python", "-c", "import yaml; print(yaml.__version__)"),
        "git": output("git", "--version"), "lean": output("lean", "--version"),
        "lake": output("lake", "--version"), "yosys": output("yosys", "-V"),
    }
    report["toolSha256"] = {tool: digest(Path(path)) for tool, path in paths.items()}
    tools = report["tools"]
    if (tools["python"] != VERSIONS["python"] or tools["pyyaml"] != VERSIONS["pyyaml"] or
            f'version {VERSIONS["lean"]},' not in tools["lean"] or
            f'(Lean version {VERSIONS["lean"]})' not in tools["lake"] or
            VERSIONS["yosys"] not in tools["yosys"]):
        raise ReplayError("tool-error", "Expected " + ", ".join(f"{k} {v}" for k, v in VERSIONS.items()))
    try:
        output("git", "--no-replace-objects", "-C", checkout, "cat-file", "-e", REVISION + "^{commit}")
    except ReplayError:
        raise ReplayError("tool-error", f"LeanHardware commit {REVISION} is missing from {checkout}") from None


def doctor(_args):
    report = {}
    try:
        check_toolchain(upstream_checkout(), report)
        report["status"] = "ready"
    except (ReplayError, OSError, subprocess.SubprocessError) as exc:
        report.update(status="tool-error", diagnostic=str(exc))
    print(json.dumps(report, indent=2, sort_keys=True))
    return int(report["status"] != "ready")


def stage1(contract, spec, upstream, env, out):
    evidence = out / "stage1"
    evidence.mkdir()
    env = dict(env, PYTHONPATH=os.pathsep.join(str(upstream / "method" / d) for d in ("stage1", "stage2")),
               LEANSILICON_DATA=str(upstream / "data"))
    (evidence / "spec.txt").write_text(requirements_prose(spec))
    cmd = lambda args, log: run([*STAGE1_CLI, *args], upstream, env, evidence / log)
    cmd(["new", "pilot", "--bench", "local", "--prose", evidence / "spec.txt"], "new.log")
    case = upstream / "data/part1/local/pilot/base"
    authored = case / "authored/round1"
    authored.mkdir(parents=True)
    for name in AUTHORED:
        shutil.copyfile(contract / "stage1" / name, authored / name)
    steps = case / "steps/round1"
    try:
        cmd(["run", "pilot", "--to", "5"], "diagnosis.log")
        if json.loads((steps / "05_witnesses.json").read_text())["produced"]["witnesses"]:
            raise ReplayError("review-required", "Resolve the diagnostic witnesses before release")
        cmd(["run", "pilot", "--from", "6"], "convergence.log")
    finally:
        if steps.is_dir():
            shutil.copytree(steps, evidence / "steps")
    result = json.loads((steps / "09_convergence.json").read_text())
    if not result["ok"] or not result["produced"]["converged"]:
        raise ReplayError("review-required", "Stage 1 did not converge on the reviewed reading")
    for name in ("DecidedSpec.lean", "HANDOFF.json", "PROPERTIES.md", "QUESTIONS.md"):
        shutil.copyfile(case / "out" / name, evidence / name)
    return evidence


def read_review(directory, top):
    spec = json.loads((directory / "requirements.json").read_text())
    review = json.loads((directory / "review.json").read_text())
    if (spec["top"] != top or not spec["requirements"] or spec["questions"] or
            review.get("status") != "approved" or not review.get("reviewer") or
            review.get("contractSha256") != digest(directory / "Contract.lean") or
            review.get("requirementsSha256") != digest(directory / "requirements.json")):
        raise ReplayError("review-required", "Unresolved questions or missing approval of these exact sources")
    return spec, review


def run(cmd, cwd, env, log, failure="tool-error"):
    print(" ".join(str(a) for a in cmd), flush=True)
    with log.open("w") as output:
        result = subprocess.run(cmd, cwd=cwd, env=env, stdout=output, stderr=subprocess.STDOUT)
    if result.returncode:
        detail = log.read_text(errors="replace")[-3000:]
        if failure == "unproved" and (result.returncode != 1 or
                not re.search(r"(?i)error.*(?:unsolved goals|type mismatch|tactic|counterexample|expected type)", log.read_text(errors="replace"))):
            failure = "tool-error"
        raise ReplayError(failure, detail or f"{cmd[0]} exited {result.returncode}")


def unpack_upstream(checkout, directory):
    archive = directory / "upstream.tar"
    root = directory / "upstream"
    root.mkdir()
    with archive.open("wb") as output:
        subprocess.run(["git", "--no-replace-objects", "-C", checkout, "archive", REVISION, "method", "lakefile.toml",
                        "lean-toolchain"], stdout=output, check=True)
    with tarfile.open(archive) as source:
        source.extractall(root, filter="data")
    return root


def check_axioms(log, names=AUDITED, allow_lrat=False):
    text = log.read_text()
    audits = {}
    for name in names:
        matches = re.findall(r"^'" + re.escape(name) +
                             r"' (?:depends on axioms: \[([^\]]*)\]|does not depend on any axioms)$", text, re.M)
        if len(matches) != 1:
            raise ReplayError("unproved", "Missing unique kernel audit for " + name)
        deps = [a.strip() for a in matches[0].split(",") if a.strip()]
        unexpected = set(deps) - STANDARD_AXIOMS
        if allow_lrat:
            unexpected = {a for a in unexpected if not re.fullmatch(
                r"[A-Za-z_][A-Za-z0-9_.]*\._native\.bv_decide\.ax_[0-9_]+", a)}
        if unexpected:
            raise ReplayError("unproved", "Unapproved axioms: " + ", ".join(sorted(unexpected)))
        audits[name] = deps
    return audits


def validate_interface(info, netlist, top):
    ports = info["ports"]
    inputs = {"ui_in": 8, "uio_in": 8, "ena": 1, "clk": 1, "rst_n": 1}
    outputs = {"uo_out": 8, "uio_out": 8, "uio_oe": 8}
    for direction, expected in (("input", inputs), ("output", outputs)):
        observed = {k: len(v["bits"]) for k, v in ports.items() if v["direction"] == direction}
        if observed != expected:
            raise ReplayError("unsupported", "Unexpected Tiny Tapeout pin names, directions or widths")
    if info.get("parameters") != {} or set(ports) != inputs.keys() | outputs.keys():
        raise ReplayError("unsupported", "Expected the fixed Tiny Tapeout interface and default parameters")
    cells = json.loads(netlist.read_text())["modules"][top]["cells"]
    if not info["states"]:
        raise ReplayError("unsupported", "This sequential profile requires clocked state")
    for reg in info["states"]:
        cell = cells[reg["cell"]]
        if (cell["type"] != "$dff" or cell["connections"].get("CLK") != ports["clk"]["bits"]
                or int(cell["parameters"]["CLK_POLARITY"], 2) != 1):
            raise ReplayError("unsupported", "Expected one rising-edge clock and synchronous reset")


def replay(args):
    start = time.monotonic()
    source, contract, out = (Path(x).resolve() for x in (args.source, args.contract, args.output))
    out.mkdir(parents=True, exist_ok=False)
    report = {"revision": REVISION, "top": args.top, "sourceSha256": digest(source)}
    try:
        spec, review = read_review(contract, args.top)
        report.update(requirements=list(spec["requirements"]), assumptions=spec["assumptions"], review=review)
        checkout = upstream_checkout()
        check_toolchain(checkout, report)
        with tempfile.TemporaryDirectory(prefix="chipsim-lean-") as tmp:
            tmp = Path(tmp)
            upstream = unpack_upstream(checkout, tmp)
            build = tmp / "proof"
            build.mkdir()
            env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONNOUSERSITE="1",
                       PYTHONPATH=str(upstream / "method/stage2"))
            # Only compiled sources from this run enter the proof import path.
            env.pop("LEAN_PATH", None)
            run(["lake", "build", "LeanSpec", "LeanRTL.Core.Symbolic", "LeanRTL.Core.Compiler"],
                upstream, env, out / "build.log")
            guard_path = upstream / "method/stage2/refinement/refinement_checks.py"
            loader = importlib.util.spec_from_file_location("chipsim_upstream_checks", guard_path)
            guard = importlib.util.module_from_spec(loader)
            loader.loader.exec_module(guard)
            authored = [contract / "stage1/Partial.lean",
                        *(contract / name for name in ("Relation.lean", "Contract.lean", "Handoff.lean", "Proof.lean"))]
            for path in authored:
                hits = guard.scan_authored(path.read_text())
                if hits:
                    raise ReplayError("unproved", path.name + ": forbidden proof declarations: " + ", ".join(hits))
            report["phase"] = "stage1"
            frozen = stage1(contract, spec, upstream, env, out)
            report["stage1"] = {"decidedSha256": digest(frozen / "DecidedSpec.lean"),
                                "handoffSha256": digest(frozen / "HANDOFF.json"),
                                "converged": True}
            report["phase"] = "import"
            if re.search(r"`(?!default_nettype\b|timescale\b|resetall\b)\w+", source.read_text()):
                raise ReplayError("unsupported", "The single-source profile requires unconditional RTL")
            imported = tmp / "import"
            try:
                run([sys.executable, "-m", "v2lean.import_refinement", source, args.top, imported,
                     "--kind", "symbolic", "--framework-root", upstream, "--no-build"],
                    tmp, env, out / "import.log")
            finally:
                for name in ("report.json", "Imported.lean", "frontend.log", "lean.log"):
                    if (imported / name).is_file():
                        shutil.copyfile(imported / name, out / name)
                if (out / "report.json").is_file():
                    info = json.loads((out / "report.json").read_text())
                    if info.get("status") == "unsupported":
                        raise ReplayError("unsupported", info["error"])
            if (info.get("status") != "import_pass" or info.get("kind") != "symbolic" or
                    info["top"] != args.top or info["source_sha256"] != report["sourceSha256"] or
                    info["implementation_sha256"] != digest(out / "Imported.lean")):
                raise ReplayError("tool-error", "RTL import identity mismatch")
            validate_interface(info, imported / "import.rtlil.json", args.top)
            report["importSha256"] = info["implementation_sha256"]
            shutil.copyfile(WORKFLOW, out / "Workflow.lean")
            (out / "Audit.lean").write_text(AUDIT)
            for path in [out / "Imported.lean", out / "Workflow.lean", out / "Audit.lean",
                         *authored, frozen / "DecidedSpec.lean"]:
                shutil.copyfile(path, build / path.name)
            report["leanSources"] = {p.name: digest(p) for p in sorted(build.glob("*.lean"))}
            env["LEAN_PATH"] = os.pathsep.join([str(build), str(upstream / ".lake/build/lib/lean")])
            for mod in MODULES:
                report["phase"] = mod
                run(["lean", "-s", "65536", "-o", mod + ".olean", mod + ".lean"], build, env,
                    out / (mod + ".log"), "unproved" if mod in ("Handoff", "Proof", "Audit") else "tool-error")
            report["phase"] = "audit"
            report["axioms"] = check_axioms(out / "Audit.log", allow_lrat=True)
            native = sorted({a for deps in report["axioms"].values() for a in deps} - STANDARD_AXIOMS)
            report["nativeLRAT"] = native
            report["trustedBase"] = ("Lean kernel and standard axioms" +
                (" with Lean native LRAT evaluation" if native else ""))
            run(["leanchecker", *MODULES], build, env, out / "kernel.log", "unproved")
            report["witness"] = "Handoff.witness"
            report["handoff"] = "Release.handoff"
            report["requirementTheorems"] = {k: "Release.admitted" for k in spec["requirements"]}
            report.update(status="proved", phase="complete", theorem="Release.refinement")
    except (ReplayError, OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        report.update(status=getattr(exc, "status", "tool-error"), diagnostic=str(exc))
    report["elapsedSeconds"] = round(time.monotonic() - start, 3)
    dump(out / "replay.json", report)
    print(report.get("diagnostic", report["status"]))
    return int(report["status"] != "proved")


def author(args):
    """Stage the designer's prose or continue an upstream authoring case."""
    work = Path(args.work).resolve()
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", args.case):
        raise ValueError("Expected a simple case name")
    if args.stage == "new":
        checkout = upstream_checkout()
        work.mkdir(parents=True, exist_ok=False)
        upstream = unpack_upstream(checkout, work)
        prose = work / "requirements.txt"
        prose.write_text(requirements_prose(json.loads(Path(args.requirements).read_text())))
        options = ["new", args.case, "--prose", str(prose), "--bench", "local"]
    else:
        upstream = work / "upstream"
        options = (["prompt", args.case, "--stage", args.stage[-1]]
                   if args.stage in ("prompt1", "prompt2") else [args.stage, args.case])
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", LEANSILICON_DATA=str(upstream / "data"),
               PYTHONPATH=os.pathsep.join(str(upstream / "method" / d) for d in ("stage1", "stage2")))
    if args.stage == "new":
        subprocess.run(["lake", "build", "LeanSpec"], cwd=upstream, env=env, check=True)
    if args.stage == "review":
        subprocess.run([*STAGE1_CLI, "run", args.case, "--to", "5"], cwd=upstream, env=env,
                       stdout=sys.stderr, check=True)
        case = upstream / "data/part1/local" / args.case / "base"
        result = json.loads((case / "steps/round1/05_witnesses.json").read_text())["produced"]
        print(json.dumps(result["witnesses_doc"], indent=2))
        return 0
    return subprocess.call([*STAGE1_CLI, *options], cwd=upstream, env=env)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(required=True)
    commands.add_parser("doctor", help="check the pinned proof toolchain").set_defaults(action=doctor)
    cmd = commands.add_parser("replay")
    for key in ("top", "source", "contract", "output"):
        cmd.add_argument("--" + key, required=True)
    cmd.set_defaults(action=replay)
    cmd = commands.add_parser("author", help="prepare requirements, request drafts, or run LeanSpec diagnosis")
    cmd.add_argument("--case", required=True)
    cmd.add_argument("--work", required=True)
    cmd.add_argument("--requirements")
    cmd.add_argument("--stage", choices=("new", "prompt1", "prompt2", "extract", "formalize",
                                         "diagnose", "properties", "witness", "review", "verify", "run", "resolve"), required=True)
    cmd.set_defaults(action=author)
    args = cli.parse_args()
    if getattr(args, "stage", None) == "new" and not args.requirements:
        cli.error("author --stage new requires --requirements")
    sys.exit(args.action(args))
