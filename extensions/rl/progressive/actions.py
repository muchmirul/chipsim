"""Finite public actions. Only a controller in a private directory should import this."""

from pathlib import Path
from tempfile import TemporaryDirectory

from chipsim_rl.episode import require
from chipsim_rl.workbench import Workbench, digest

from .designs import ARCHITECTURES, architecture
from .grading import starter as original_files
from .measure import measure
from .oracle import directed, reference, valid_rows
from .simulation import batch, decode, validate_edit

ACTIONS = {
    "context": "Inspect the static module graph and files affected by current edits.",
    "read": "Optional path. Otherwise return all starter or edited files.",
    "simulate": "Test the current design against public rows and all experiments.",
    "experiment": "Provide rows, a new sequence of complete input dictionaries. Start in reset for clocked tasks.",
    "trace": "Provide job, optional offset, limit and list of signals. Steps start at zero.",
    "diagnose": "Cite job, file, line (one-based), signal and step from the original failure. For a healthy design cite job and retain:true. For area cite job and bottleneck.",
    "edit": "Provide path and complete text, including the exact first line. Use positional connections.",
    "select": "Select one permitted architecture by name.",
    "submit": "Cite job from the latest full simulation of the current edit.",
    "finish": "End the attempt without a repair.",
}


def instructions(d, starter):
    actions = {
        key: value
        for key, value in ACTIONS.items()
        if not (
            key == "select" and d.family != "share" or key == "edit" and not d.editable
        )
    }
    return {
        "goal": d.goal,
        "inputs": d.inputs,
        "before": d.before,
        "after": d.after,
        "sampling": "Before the rising edge, then after synchronous active-high reset or state update."
        if d.clocked
        else "Combinational output after settling.",
        "actions": actions,
        "editable": list(d.editable),
        "paths": list(starter),
        "dependencies": d.dependencies,
        "public": directed(d),
        "limits": {"experiments": 4, "totalExperimentRows": 384, "fileBytes": 8192},
        "architectures": {k: architecture(k, d.width) for k in ARCHITECTURES}
        if d.family == "share"
        else None,
    }


def public_rows(d, s):
    return directed(d) + [row for trial in s["probes"] for row in trial]


def lookup(s, job):
    for e in s["events"]:
        if e["response"].get("job") == job and "trace" in e["evidence"]:
            return e["evidence"]
    raise ValueError("unknown simulation job")


def fields(a, required=(), optional=()):
    require(
        a.keys() >= set(required)
        and a.keys() <= set(required) | set(optional) | {"op"},
        "unexpected action fields",
    )


def perform(d, s, a, request, recorded=None):
    require(
        isinstance(a, dict)
        and isinstance(a.get("op"), str)
        and a["op"] in s["initial"]["actions"],
        "unavailable action",
    )
    op = a["op"]
    seed = s["initial"]["seed"]
    if op == "context":
        fields(a)
        if recorded is not None:
            return recorded["context"], recorded
        original = original_files(d, s["fault"])
        changed = [
            path for path in sorted(original) if original[path] != s["files"][path]
        ]
        # The solver cannot choose filenames, workbench operations or execute
        # text on the host. This read-only operation scans a public-only copy.
        with TemporaryDirectory(prefix="chipsim-index-") as folder:
            root = Path(folder).resolve()
            for path in d.files:
                (root / path).write_text(s["files"][path])
            with Workbench(root, s["initial"]["transport"]) as bench:
                context = bench.call("review_context", changed=changed)
        return context, {"context": context}
    if op == "read":
        fields(a, optional=["path"])
        path = a.get("path")
        if "path" in a:
            require(isinstance(path, str) and path in s["files"], "unknown source")
        return {"files": {path: s["files"][path]} if path else s["files"]}, {}
    if op == "edit":
        fields(a, ["path", "text"])
        validate_edit(d, a["path"], a["text"])
        s["files"] = {**s["files"], a["path"]: a["text"]}
        s["current"] = None
        return {"changed": a["path"]}, {}
    if op == "select":
        fields(a, ["name"])
        require(
            isinstance(a["name"], str) and a["name"] in ARCHITECTURES,
            "unknown architecture",
        )
        s["choice"] = a["name"]
        s["files"] = {"dut.sv": architecture(s["choice"], d.width)}
        s["current"] = None
        return {"selected": s["choice"]}, {}
    if op == "trace":
        fields(a, ["job"], ["offset", "limit", "signals"])
        shot = lookup(s, a["job"])
        require("error" not in shot["trace"], "no samples on compilation error")
        offset, limit = a.get("offset", 0), a.get("limit", 10)
        require(
            type(offset) is int
            and offset >= 0
            and type(limit) is int
            and 1 <= limit <= 32,
            "invalid page",
        )
        rows = shot["rows"]
        signals = a.get("signals", list(d.inputs | d.before | d.after))
        require(
            isinstance(signals, list)
            and 1 <= len(signals) <= 32
            and all(
                isinstance(n, str) and n in (d.inputs | d.before | d.after)
                for n in signals
            ),
            "select only declared signals",
        )
        expected = reference(d, seed, rows)
        observed = decode(d, rows, shot["trace"]["raw"]["raw"])
        page = []
        for i in range(offset, min(offset + limit, len(rows))):
            sample = {"step": i}
            for name, values in (
                ("inputs", rows),
                ("expected", expected),
                ("actual", observed),
            ):
                sample[name] = {k: v for k, v in values[i].items() if k in signals}
            page.append(sample)
        return {
            "frames": page,
            "total": len(rows),
            "nextOffset": offset + len(page)
            if offset + len(page) < len(rows)
            else None,
        }, {}
    if op == "diagnose":
        if d.family == "share":
            fields(a, ["job", "bottleneck"])
            require(isinstance(a["bottleneck"], str), "name a bottleneck")
        elif a.get("retain") is True:
            fields(a, ["job", "retain"])
        else:
            fields(a, ["job", "file", "line", "signal", "step"])
            require(
                a["file"] in d.files
                and a["signal"] in (d.before | d.after)
                and type(a["line"]) is int
                and type(a["step"]) is int,
                "cite an output and its source location",
            )
        lookup(s, a["job"])
        s["diagnosis"] = a
        return {"recorded": True}, {}
    if op in ("simulate", "experiment"):
        if op == "experiment":
            fields(a, ["rows"])
            rows = valid_rows(d, a["rows"], 320)
            require(
                len(s["probes"]) < 4 and sum(map(len, s["probes"])) + len(rows) <= 384,
                "experiment limit",
            )
            require(
                rows != directed(d) and rows not in s["probes"], "choose a new stimulus"
            )
        else:
            fields(a)
            rows = public_rows(d, s)
        original = original_files(d, s["fault"])
        baseline, trace = batch(
            d,
            seed,
            s["pins"]["image"],
            [(original, rows), (s["files"], rows)],
            [recorded["baseline"], recorded["trace"]] if recorded is not None else None,
        )
        shot = {"rows": rows, "trace": trace, "baseline": baseline}
        before, after = baseline["matching"], trace["matching"]
        if len(before) == len(after) == len(rows):
            diff = {
                "fixed": sum(b and not a for a, b in zip(before, after, strict=True)),
                "regressed": sum(
                    a and not b for a, b in zip(before, after, strict=True)
                ),
                "preserved": sum(a and b for a, b in zip(before, after, strict=True)),
                "stillFailing": sum(
                    not a and not b for a, b in zip(before, after, strict=True)
                ),
            }
        else:
            diff = {"unobserved": len(rows)}
        if d.family == "share" and op == "simulate":
            shot["measurement"] = (
                recorded["measurement"]
                if recorded is not None
                else measure(
                    d, s["choice"], s["library"], s["initial"]["transport"], s["pins"]
                )
            )
        job = digest([s["initial"]["episode"], request, shot])
        out = {
            "job": job,
            "passed": trace["passed"],
            "samples": len(trace["matching"]),
            "first": trace["first"],
            "mismatches": trace["matching"].count(False),
            "comparison": diff,
        }
        if trace.get("error"):
            out["error"] = trace["error"]
        if "measurement" in shot:
            out["measurement"] = shot["measurement"]
        if op == "experiment":
            s["probes"].append(rows)
            s["current"] = None
        else:
            s["current"] = job
        return out, shot
    if op == "submit":
        fields(a, ["job"])
        require(
            isinstance(a["job"], str) and a["job"] == s["current"],
            "simulate the current design before submitting",
        )
        proof = lookup(s, a["job"])
        require(
            proof["trace"]["manifest"] == digest(s["files"])
            and proof["rows"] == public_rows(d, s),
            "simulation does not match this submission",
        )
        s["phase"] = "submitted"
        return {"submitted": a["job"]}, {}
    fields(a)
    s["phase"] = "finished"
    return {"finished": True}, {}
