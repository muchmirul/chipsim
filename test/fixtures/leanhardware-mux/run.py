"""Replay Stage 1 and HKUST's fixed MUX targets without an authoring backend."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

FIXTURE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("workflow", FIXTURE.parents[2] / "scripts/leanhardware.py")
workflow = importlib.util.module_from_spec(spec)
spec.loader.exec_module(workflow)


def main():
    checkout = workflow.upstream_checkout()
    workflow.check_toolchain(checkout, {})
    with tempfile.TemporaryDirectory(prefix="chipsim-mux-") as tmp:
        work = Path(tmp)
        upstream = workflow.unpack_upstream(checkout, work)
        templates = upstream / "method/stage2/example/mux_e2e"
        refinement = upstream / "method/stage2/refinement"
        for path in [*(FIXTURE / f for f in ("candidate.v", "Partial.lean", "Smoke.lean", "iface.json")),
                     templates / "FrozenSpec.lean", templates / "HandoffContract.lean",
                     refinement / "lean/FrozenRefinement.lean"]:
            shutil.copyfile(path, work / path.name)
        env = dict(os.environ, PYTHONPATH=os.pathsep.join(map(str, [upstream / "method/stage2", refinement])))
        env.pop("LEAN_PATH", None)
        workflow.run(["lake", "build", "LeanSpec", "LeanSpec.Handoff", "LeanRTL", "SpecIR"], upstream, env, work / "build.log")
        text = "The one-bit output is a when sel is zero and b when sel is one."
        spec = {"requirements": {"MUX": text}, "assumptions": [], "questions": []}
        authored = work / "stage1"
        authored.mkdir()
        shutil.copyfile(work / "Partial.lean", authored / "Partial.lean")
        workflow.dump(authored / "extraction.json", {
            "design": "TopModule", "source": "ChipSim MUX requirements",
            "clauses": [{"id": "MUX", "kind": "transition", "text": text, "reading": text,
                         "span": [5, 5 + len(text)], "status": "fixed"}],
            "ports": [{"name": name, "dir": direction, "width": 1}
                      for name, direction in (("a", "in"), ("b", "in"), ("sel", "in"), ("out", "out"))],
            "choices": [], "holes": [], "properties": [],
        })
        workflow.dump(authored / "probe.json", {"clock": None, "reset": None,
                      "inputs": ["a", "b", "sel"], "outputs": ["out"], "sample": "after_edge"})
        workflow.dump(authored / "decisions.json", {"decisions": [], "open": [], "patch": []})
        evidence = work / "stage1-evidence"
        evidence.mkdir()
        frozen = workflow.stage1(work, spec, upstream, env, evidence)
        shutil.copyfile(frozen / "DecidedSpec.lean", work / "DecidedSpec.lean")
        env["LEAN_PATH"] = os.pathsep.join(map(str, [work, upstream / ".lake/build/lib/lean"]))
        def import_rtl(target):
            workflow.run([sys.executable, "-m", "v2lean.import_refinement", "candidate.v", "TopModule", target,
                          "--kind", "symbolic", "--framework-root", upstream, "--no-build"], work, env, work / "import.log")
            shutil.copyfile(work / target / "Imported.lean", work / "Imported.lean")
        def compile_module(module):
            workflow.run(["lean", "-o", module + ".olean", module + ".lean"], work, env, work / (module + ".log"))
        def rejects(module):
            result = subprocess.run(["lean", module + ".lean"], cwd=work, env=env, capture_output=True, text=True)
            if result.returncode != 1 or "type mismatch" not in result.stdout.lower() and "tactic" not in result.stdout.lower():
                raise RuntimeError("Expected the modified proof to fail during elaboration: " + result.stdout[-500:])
        import_rtl("imported")
        workflow.run([sys.executable, "-c", "import json; from refinement_contract import write_contract; "
                      "write_contract('.', 'mux', json.load(open('imported/report.json')))"],
                     work, env, work / "contract.log")
        modules = ("Partial", "DecidedSpec", "FrozenSpec", "HandoffContract", "FrozenRefinement",
                   "Imported", "FrozenContract", "Smoke")
        for module in modules:
            compile_module(module)
        workflow.check_axioms(work / "Smoke.log", ("handoff_exact", "frozen_refinement"))
        workflow.run(["leanchecker", *modules], work, env, work / "kernel.log")
        (work / "Vacuous.lean").write_text("import HandoffContract\ntheorem trivial_handoff : HandoffContract.Exact := by rfl\n")
        rejects("Vacuous")
        rtl = work / "candidate.v"
        rtl.write_text(rtl.read_text().replace("sel ? b : a", "1'b0"))
        import_rtl("mutant")
        compile_module("Imported")
        compile_module("FrozenContract")
        rejects("Smoke")
        print("MUX fixed targets passed. A vacuous handoff and constant-output RTL both failed.")


if __name__ == "__main__":
    main()
