"""The host flow accepts an architecture name, never solver-authored source."""

import shutil
import tempfile
import time
from pathlib import Path

from chipsim_rl.workbench import Infrastructure, Workbench, encode, sha

from .designs import architecture


def contract(d, with_library):
    spec = {
        "format": "chipsim-rtl-review",
        "version": 1,
        "top": "dut",
        "sources": ["dut.sv"],
        "inputs": d.inputs,
        "outputs": {
            "y": {
                "op": "add",
                "args": [
                    {"ref": "a"},
                    {"op": "mux", "args": [{"ref": "sel"}, {"ref": "c"}, {"ref": "b"}]},
                ],
            }
        },
        "synthesis": True,
        "formal": {"depth": 1},
        "generate": {"boundaries": True, "pairs": True, "random": 16, "seed": 17},
    }
    if with_library:
        spec["physical"] = {
            "liberty": "cells.lib",
            "corner": "operator",
            "periodNs": 2,
            "inputDelayNs": 0.2,
            "outputDelayNs": 0.2,
            "loadPf": 0.005,
            "limits": {"minSlackNs": 0},
        }
    return spec


def measure(d, choice, library, transport, pins):
    """Verify the managed report before retaining normalized, replayable metrics."""
    with tempfile.TemporaryDirectory(prefix="chipsim-architecture-") as folder:
        path = Path(folder).resolve()
        if library:
            shutil.copyfile(library, path / "cells.lib")
            if sha((path / "cells.lib").read_bytes()) != pins["library"]:
                raise Infrastructure("library changed during measurement")
        source = architecture(choice, d.width)
        (path / "dut.sv").write_text(source)
        (path / "chipsim.design.json").write_bytes(
            encode(
                {
                    "format": "chipsim-design",
                    "version": 1,
                    "id": "share",
                    "tasks": {
                        "review": {
                            "adapter": "rtl-review",
                            "options": {"spec": "spec.json"},
                        }
                    },
                    "targets": {
                        "design": {
                            "tasks": ["review"],
                            "requiredChecks": ["review:rtl-review"],
                        }
                    },
                }
            )
        )
        (path / "chipsim.lock.json").write_bytes(
            encode({"format": "chipsim-lock", "version": 1, "dependencies": []})
        )
        (path / "spec.json").write_bytes(encode(contract(d, bool(library))))
        with Workbench(path, transport) as bench:
            job = bench.call(
                "job_start", requestId="measure", target="design", reuse=False
            )
            deadline = time.monotonic() + 80
            while job["state"] not in (
                "completed",
                "failed",
                "cancelled",
                "interrupted",
            ):
                if time.monotonic() >= deadline:
                    bench.call("job_cancel", job=job["id"])
                    raise Infrastructure("architecture measurement timed out")
                job = bench.call("job_status", job=job["id"], waitMs=1000)
            if not job.get("run"):
                raise Infrastructure("architecture review did not publish a run")
            r = bench.call("review_result", run=job["run"])
            if r.get("toolchain") != pins["toolchain"]:
                raise Infrastructure("architecture runtime differs from reset")
            generic = r.get("synthesis", {}).get("generic")
            proof = r.get("formal", {}).get("verdict")
            if (
                not generic
                or proof not in ("pass", "fail")
                or not r["inputsCurrent"]
                or r["reused"]
                or r.get("error")
                or r["compilation"]["verdict"] != "pass"
                or r["simulation"]["verdict"] not in ("pass", "fail")
                or (proof == "pass" and r["simulation"]["verdict"] != "pass")
            ):
                raise Infrastructure(
                    "missing synthesis, scoped proof or fresh evidence"
                )
            result = {
                "architecture": choice,
                "source": sha(source.encode()),
                "configuration": r["configuration"],
                "genericCells": generic["cells"],
                "equivalent": proof == "pass",
                "ready": r["ready"],
            }
            if library:
                physical = r.get("physical", {})
                if physical.get("verdict") not in ("pass", "fail") or not physical.get(
                    "metrics"
                ):
                    raise Infrastructure(
                        "physical analysis needs a compatible Liberty corner and sta"
                    )
                result.update(physical["metrics"])
            return result


def improvement(base, candidate, physical):
    if base["configuration"] != candidate["configuration"] or not base["equivalent"]:
        raise Infrastructure("incomparable architecture measurements")
    key = "area" if physical else "genericCells"
    if base[key] <= 0:
        raise Infrastructure("empty baseline")
    savings = 1 - candidate[key] / base[key]
    ok = candidate["equivalent"] and candidate["ready"] and savings >= 0.15
    if physical:
        ok = (
            ok
            and min(candidate["setupSlackNs"], candidate["holdSlackNs"]) >= 0
            and candidate["powerW"] <= base["powerW"]
        )
    return {"metric": key, "reduction": round(savings, 6), "qualified": ok}
