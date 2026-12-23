"""Verify an externally pinned, sealed archive or execute its actions in a new project."""

from pathlib import Path

from . import fifo
from .episode import cancel, grade, load, request_key, require, reset, reward, step
from .workbench import RTL, digest, manifest, sha


def summary(folder):
    path = Path(folder)
    state = load(path)
    require(state["phase"] == "closed", "episode still active")
    return {
        "episode": state["initial"]["episode"],
        "result": state["result"],
        "split": state["initial"]["split"],
        "trainingEligible": state["initial"]["trainingEligible"],
        "archive": str(path / "episode.json"),
        "sha256": digest(state),
    }


def offline(folder, expected):
    s = load(Path(folder))
    require(digest(s) == expected, "archive differs from external pin")
    require(s["phase"] == "closed" and not s["pending"], "incomplete episode")
    start = s["initial"]
    files = fifo.public_files()
    require(
        start["task"] == fifo.TASK
        and start["split"] == "development"
        and start["trainingEligible"] is False
        and sha(files[RTL].encode()) == start["digest"],
        "task or fixture changed",
    )
    ids, jobs = set(), set()
    latest = None
    inspected = edited = False
    elapsed = 0
    for i, event in enumerate(s["events"], 1):
        req, rec = event["request"], event["receipt"]
        where = f"divergence at event {i}"
        require(
            req["id"] not in ids
            and req["id"] == rec["id"]
            and rec["episode"] == start["episode"]
            and rec["remaining"] == start["calls"] - i
            and elapsed <= event["elapsed"],
            where,
        )
        elapsed = event["elapsed"]
        ids.add(req["id"])
        obs, action = rec["observation"], req["action"]
        if obs and "denied" not in obs:
            require(req["digest"] == sha(files[RTL].encode()), where)
            op = action["op"]
            require(
                op in fifo.ACTIONS and set(action) == {"op", *fifo.ACTIONS[op]}, where
            )
            if op == "read":
                require(obs == {"path": RTL, "text": files[RTL]}, where)
            elif op == "trace":
                require(latest and obs == fifo.trace(latest["log"]), where)
                if not edited and not latest["passed"] and obs["samples"]:
                    inspected = True
            elif op == "logs":
                require(latest and obs == {"log": latest["log"][:4096]}, where)
            elif op == "simulate":
                require("evidence" in event, where)
        if "edited" in obs:
            require(
                inspected
                and obs["edited"] == RTL
                and action["op"] == "edit"
                and fifo.validate_rtl(action["text"]),
                where,
            )
            edited = True
            files[RTL] = action["text"]
            latest = None
        if "evidence" in event:
            latest = event["evidence"]
            require(
                action["op"] == "simulate"
                and latest["job"] not in jobs
                and latest["manifest"] == manifest(files)
                and latest["request"] == request_key(s, req["id"])
                and latest["job"] == obs["job"]
                and latest["run"] == obs["run"]
                and latest["passed"] == obs["passed"]
                and obs["log"] == latest["log"][:2048],
                where,
            )
            jobs.add(latest["job"])
        require(rec["digest"] == sha(files[RTL].encode()), where)
    require(
        s["manifest"] == manifest(files) and s["source"] == files[RTL],
        "source divergence",
    )
    result = s["result"]
    if "submission" in s:
        sub = s["submission"]
        require(
            edited
            and latest
            and action == {"op": "submit", "job": sub["job"], "report": sub["report"]}
            and latest["passed"]
            and latest["checks"]
            and latest["job"] == sub["job"]
            and latest["run"] == sub["run"]
            and sub["episode"] == start["episode"]
            and sub["source"] == files[RTL]
            and sub["manifest"] == s["manifest"]
            and s["seal"] == digest(sub) == obs["submission"],
            "submission divergence",
        )
    outcome = result["outcome"]
    if "grading" in s and outcome != "infrastructure":
        evidence = s["grading"]
        private = fifo.private_files(files[RTL], s["private_seed"])
        require(
            evidence["manifest"] == manifest(private)
            and evidence["request"] == "grade-" + s["seal"][:40],
            "grader inputs changed",
        )
        outcome = "failure"
        if evidence["passed"]:
            failure = fifo.witness(s["private_seed"], evidence["log"])
            require(failure == s["witness"], "private witness divergence")
            if failure is None:
                outcome = "success"
    else:
        require(outcome != "success", "missing private grade")
    require(
        result["outcome"] == outcome
        and result["reward"] == reward(outcome)
        and result["calls"] == len(ids)
        and result["recipe"] == "binary-v1",
        "reward divergence",
    )
    return s


def execute(folder, expected, dest, transport=None):
    s = offline(folder, expected)
    opts = {k: s["initial"][k] for k in ("calls", "seconds", "seed")}
    dest = Path(dest).resolve()
    reset(
        dest,
        **opts,
        private_seed=s["private_seed"],
        transport=transport or s["transport"],
    )
    fresh = load(dest)
    for key in ("tools", "implementation", "inventory"):
        require(fresh.get(key) == s.get(key), f"changed {key}")
    mapping = {}
    for index, event in enumerate(s["events"], 1):
        req, old = event["request"], event["receipt"]
        action = req["action"].copy()
        if action.get("op") == "submit" and isinstance(action.get("job"), str):
            action["job"] = mapping.get(action["job"], action["job"])
        new = step(dest, action, req["digest"], req["id"])
        before, after = old["observation"].copy(), new["observation"].copy()
        for key in ("job", "run", "submission"):
            if key in before and key in after:
                mapping[before.pop(key)] = after.pop(key)
        require(
            before == after
            and all(old[k] == new[k] for k in ("phase", "digest", "remaining")),
            f"divergence at event {index}, fresh evidence at {dest}",
        )
    if s["result"]["outcome"] == "cancelled":
        cancel(dest)
    result = grade(dest)
    require(
        result == s["result"] and load(dest).get("witness") == s.get("witness"),
        f"grade divergence, fresh evidence at {dest}",
    )
    return dict(**summary(dest), idMap=mapping)


def scripted(folder, source, **options):
    """Public scripted control. Never use these actions as model-generated data."""
    receipt = reset(folder, **options)
    for i, op in enumerate(["read", "simulate", "trace", "edit", "simulate", "submit"]):
        if receipt["phase"] != "open":
            break
        action = {"op": op}
        if op == "edit":
            action.update(text=source)
        elif op == "submit":
            action.update(job=receipt["observation"]["job"], report="scripted control")
        receipt = step(folder, action, receipt["digest"], f"control-{i}")
    grade(folder)
    return summary(folder)
