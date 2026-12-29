"""CPU-only tests for operator reporting. No clients, Docker or model."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import trials
from chipsim_rl.episode import load
from chipsim_rl.workbench import Infrastructure, digest, encode
from curriculum.episode import grade, step
from repair_pool import fingerprint, traces

CONFIG = {
    "arm": "scripted",
    "checkpoint": "scripted",
    "clients": {"prime": "a", "pi": "b"},
    "samplingSeeds": [11, 22, 33],
    "environmentSeed": 7,
    "calls": 12,
    "seconds": 300,
}


def sample(outcome):
    return {
        "outcome": outcome,
        "seconds": 3,
        "tokens": 2,
        "calls": 1,
        "retries": 0,
        "invalid": 0,
        "unsupportedClaims": 0,
        "unsupportedSubmissions": 0,
    }


class Trials(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        runtime = trials.read(trials.HERE / "p0-lock.json")["pins"]
        for where in ("trials.pins", "curriculum.episode.pins"):
            self.enterContext(patch(where, return_value=runtime))
        self.plan = trials.freeze(CONFIG, True)

    def test_slots_and_pins(self):
        self.assertEqual(len(dict(trials.slots(trials.freeze(CONFIG)))), 156)
        self.assertEqual(len(dict(trials.slots(self.plan))), 18)
        with self.assertRaises(ValueError):
            trials.freeze(dict(CONFIG, samplingSeeds=[1, 1, 2]))
        file = self.root / "plan"
        pin = digest(self.plan)
        file.write_bytes(encode(self.plan))
        self.assertEqual(trials.pinned(file, pin), self.plan)
        file.write_bytes(encode(dict(self.plan, pilot=False)))
        with self.assertRaises(ValueError):
            trials.pinned(file, pin)

    def test_zero_one_three_and_missing(self):
        rows = {}
        for assignment, n in zip(self.plan["assignments"], [0, 1, 3]):
            for i, seed in enumerate(CONFIG["samplingSeeds"]):
                for client in trials.CLIENTS:
                    rows[f"{assignment}/{seed}/{client}"] = sample(
                        "success" if i < n else "failure"
                    )
        overall = trials.summarize(self.plan, rows)["groups"]["overall"]
        self.assertEqual(overall["paired"]["completeBootstrap95"], [0, 0])
        self.assertEqual(overall["prime"]["anyOfThree"], 2)
        self.assertEqual(overall["prime"]["allThree"], 1)
        self.assertEqual(overall["prime"]["solveRate"], 4 / 9)
        del rows["fifo/repair/22/prime"]
        rows["counter/repair/33/prime"] = sample("infrastructure")
        rows["timer/integrate/11/pi"] = sample("cancelled")
        report = trials.summarize(self.plan, rows)["groups"]
        self.assertEqual(report["overall"]["paired"]["valid"], 6)
        self.assertEqual(report["overall"]["paired"]["missing"], 1)
        self.assertEqual(report["mode/repair"]["prime"]["completeTriples"], 0)
        self.assertIsNone(report["family/fifo"]["prime"]["anyOfThreeRate"])
        self.assertEqual(report["family/counter"]["prime"]["infrastructure"], 1)
        self.assertEqual(report["assignment/timer/integrate"]["pi"]["cancelled"], 1)

    def test_replay_retry_and_duplicates(self):
        root = self.root / "a"
        trial = trials.start(self.plan, "fifo/repair/11/prime", root)
        other = self.root / "b"
        trials.start(self.plan, "fifo/repair/33/pi", other)
        for key in ("private_seed", "artifact", "fault"):
            self.assertEqual(load(root)[key], load(other)[key])
        self.assertEqual(load(root)["fault"], "lost-replacement")
        req = (root, {"op": "finish"}, trial["reset"]["digest"], "once")
        self.assertEqual(step(*req), step(*req))
        entry = {
            "folder": root,
            "binding": trial["binding"],
            "sha256": grade(root)["sha256"],
            "retryIds": ["once"],
        }
        row = next(iter(trials.verified(self.plan, [entry]).values()))
        self.assertEqual(
            (row["calls"], row["retries"], row["outcome"]), (1, 1, "failure")
        )
        for bad in (
            [entry, entry],
            [dict(entry, turns=[])],
            [dict(entry, sha256="bad")],
            [dict(entry, retryIds=["unknown"])],
            [dict(entry, binding="bad")],
        ):
            with self.assertRaises(ValueError):
                trials.verified(self.plan, bad)

    def test_outage_and_cancel(self):
        entries = []
        for client in trials.CLIENTS:
            root = self.root / client
            with patch(
                "curriculum.episode.pins",
                side_effect=Infrastructure("offline") if client == "pi" else None,
                return_value=self.plan["lock"]["pins"],
            ):
                trial = trials.start(self.plan, f"counter/repair/11/{client}", root)
            entries.append(
                {
                    "folder": root,
                    "binding": trial["binding"],
                    "sha256": grade(root, cancel=True)["sha256"],
                }
            )
        report = trials.summarize(self.plan, trials.verified(self.plan, entries))[
            "groups"
        ]["overall"]
        self.assertEqual(report["prime"]["cancelled"], 1)
        self.assertEqual(report["pi"]["infrastructure"], 1)
        self.assertIsNone(report["pi"]["solveRate"])
        self.assertEqual(report["paired"]["valid"], 0)

    def test_model_provenance(self):
        cfg = dict(
            CONFIG,
            arm="model",
            checkpoint="a" * 64,
            base="b" * 64,
            prompt="c" * 64,
            tools="d" * 64,
            decoding={"temperature": 0.8},
            retryPolicy={"retries": 1},
            thresholds={"unsupported": 0},
        )
        plan = trials.freeze(cfg)
        root = self.root / "external"
        trial = trials.start(plan, "counter/repair/22/pi", root)
        step(root, {"op": "finish"}, trial["reset"]["digest"], "end")
        turn = {
            "prefix": [1],
            "ids": [2],
            "logp": [-0.1],
            "output": '{"op":"finish"}',
            "mask": [0, 1],
        }
        entry = {
            "folder": root,
            "binding": trial["binding"],
            "sha256": grade(root)["sha256"],
            "assisted": False,
            "samplingSeed": 22,
            "policy": cfg["checkpoint"],
            "client": "pi",
            "turns": [turn],
            "unsupportedClaims": 1,
        }
        result = trials.summarize(plan, trials.verified(plan, [entry]))
        self.assertEqual(result["groups"]["overall"]["pi"]["unsupportedClaims"], 1)
        for change in (
            {"assisted": True},
            {"client": "prime"},
            {"samplingSeed": 11},
            {"policy": "b" * 64},
            {"turns": []},
        ):
            with self.assertRaises(ValueError):
                trials.verified(plan, [dict(entry, **change)])

    def test_leakage_and_invalid_traces(self):
        self.assertEqual(
            fingerprint("assign a = b & a;"), fingerprint("assign x=y&x; // renamed")
        )
        case = {"inputs": [[1, 0, 0, 0, 16]], "expected": [{"count": 0}]}
        with self.assertRaises(ValueError):
            list(traces("counter", {"target": case, "regression": case}))


if __name__ == "__main__":
    unittest.main()
