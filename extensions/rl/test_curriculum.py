"""CPU contracts plus opt-in disposable Icarus integration controls."""

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from chipsim_rl.episode import load, persist
from chipsim_rl.workbench import Infrastructure, digest, sha
from curriculum.audit import action_mask, audit_split, freeze_pool, report
from curriculum.designs import DESIGNS
from curriculum.episode import demo, grade, replay, reset, step
from curriculum.oracle import (
    IDLE,
    RESET,
    model,
    producer,
    rd,
    timer_control,
    valid_rows,
    vectors,
    wr,
)
from curriculum.sandbox import Engine, pins, valid_source
from curriculum.tasks import catalog, program


class Fixture(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.folder = self.root / "episode"

    def act(self, op, **params):
        s = load(self.folder)
        return step(
            self.folder,
            dict(op=op, **params),
            digest(s["artifact"]),
            str(len(s["events"])),
        )


class Contracts(Fixture):
    def test_timer(self):
        events = list(model("timer", timer_control()))[4:]
        self.assertEqual(
            [e["count"] for e in events],
            [0, 0, 1, 1, 2, 2, 3, 3, 0, 0, 1, 1, 2, 2, 3, 3, 0],
        )
        self.assertEqual([i for i, e in enumerate(events) if e["irq"]], [8, 16])
        rows = [
            RESET,
            wr(0, 1),
            IDLE,
            rd(0),
            wr(16, 1),
            wr(20, 1),
            wr(4, 5),
            wr(8, 2),
            wr(0, 3),
            wr(4, 9),
            wr(0, 4),
            rd(0),
            rd(4),
            rd(8),
            rd(16),
            rd(20),
            rd(2),
            rd(24),
        ]
        actual = list(model("timer", rows))
        self.assertEqual(actual[3]["rdata"], 0)
        self.assertEqual([e["irq"] for e in actual[2:6]], [0, 0, 1, 0])
        self.assertEqual([e["rdata"] for e in actual[11:16]], [2, 5, 2, 1, 0])
        self.assertEqual([e["error"] for e in actual[-2:]], [1, 1])
        self.assertFalse(program("timer", [[4, 0], [8, 7], [16, 1], [0, 3]], True)[1])

    def test_traffic(self):
        for name, depth in [("buffer", 1), ("fifo", 4)]:
            for seed in range(12):
                rows = producer(depth, seed)
                self.assertTrue(valid_rows(name, rows))
                samples = list(model(name, rows))
                self.assertEqual(samples[1]["present"], 0)
                self.assertTrue(
                    any(
                        o["level"] == depth and o["accept"] and o["present"] and r[3]
                        for r, o in zip(rows, samples)
                    )
                )
                self.assertFalse(valid_rows(name, producer(depth, seed, robust=True)))
                changed = [r.copy() for r in rows]
                changed[depth + 2][1] = 0
                self.assertFalse(valid_rows(name, changed))

    def test_all_interfaces_and_mutation_sites(self):
        self.assertEqual(sum(map(len, catalog().values())), 26)
        self.assertEqual(sum(len(d.faults) for d in DESIGNS.values()), 28)
        for family, d in DESIGNS.items():
            self.assertTrue(valid_source(family, d.source()))
            self.assertFalse(
                valid_source(
                    family,
                    d.source().replace("endmodule", "initial $finish; endmodule"),
                )
            )
            self.assertTrue(valid_rows(family, vectors(family, 7, True)))
            for fault in d.faults:
                self.assertNotEqual(d.source(), d.source(fault))
                self.assertTrue(valid_source(family, d.source(fault)))

    def test_splits(self):
        rows = []
        for i, split in enumerate(["train", "development", "held-out"]):
            source = f"module sample{i}; endmodule"
            filename = f"design{i}.sv"
            (self.root / filename).write_text(source)
            rows.append(
                {
                    "split": split,
                    "configuration": str(i),
                    "family": "fsm",
                    "mode": "repair",
                    "source": sha(source.encode()),
                    "path": filename,
                    "lineage": f"L{i}",
                    "equivalence": f"E{i}",
                    "faultFamily": f"F{i}",
                }
            )
        for field in ("source", "equivalence", "lineage", "faultFamily"):
            with self.assertRaisesRegex(ValueError, "cross-split"):
                audit_split([rows[0], dict(rows[1], **{field: rows[0][field]})])
        with self.assertRaisesRegex(ValueError, "public development"):
            audit_split(
                [dict(rows[0], source=sha(DESIGNS["counter"].source().encode()))]
            )
        with self.assertRaisesRegex(ValueError, "duplicate functional"):
            audit_split([rows[0], dict(rows[0], configuration="new", seed=9)])
        p = self.root / "pool.json"
        p.write_text(json.dumps(rows))
        self.assertFalse(freeze_pool(p, self.folder)["trainingEligible"])
        self.assertEqual(len(list((self.folder / "train").glob("*.sv"))), 1)
        (self.root / "design0.sv").write_text("changed")
        with self.assertRaisesRegex(ValueError, "source changed"):
            freeze_pool(p, self.root / "changed")

    def test_masks(self):
        turn = {
            "prefix": [3, 4],
            "ids": [7],
            "logp": [-0.4],
            "replayedLogp": [-0.4],
            "mask": [0, 0, 1],
            "output": '{"op":"read"}',
        }
        self.assertEqual(action_mask(turn, {"op": "read"}), 1)
        for bad in [{"mask": [0, 1, 1]}, {"replayedLogp": [-0.3]}, {"output": "{}"}]:
            with self.assertRaises(ValueError):
                action_mask(turn | bad, {"op": "read"})

    def test_outage_and_budget(self):
        with patch(
            "curriculum.episode.pins", side_effect=Infrastructure("unavailable")
        ):
            reset(self.folder, "counter", "repair")
        r = grade(self.folder)
        self.assertIsNone(r["result"]["reward"])
        self.assertEqual(replay(self.folder, r["sha256"]), r)
        self.folder = self.root / "next"
        with patch("curriculum.episode.pins", return_value={"image": "dummy"}):
            start = reset(self.folder, "counter", "repair", calls=1)
        self.assertNotIn("fault", start)
        self.assertNotIn("private_seed", start)
        self.assertIn("denied", self.act("edit", artifact="invalid")["observation"])
        self.assertEqual(grade(self.folder)["result"]["reward"], 0)


@unittest.skipUnless(
    os.environ.get("CHIPSIM_RL_DOCKER") == "1", "opt-in isolated Icarus checks"
)
class Isolated(Fixture):
    def test_controls(self):
        for family, modes in catalog().items():
            for mode in modes:
                with self.subTest(family=family, mode=mode):
                    root = self.root / (family + mode)
                    result = demo(root, family, mode, 7)
                    self.assertEqual(result["result"]["reward"], 1)
                    self.assertEqual(result, replay(root, result["sha256"]))
                    if mode == "verify":
                        self.assertEqual(
                            len(load(root)["grading"]["witness"]["detected"]),
                            len(DESIGNS[family].faults),
                        )

    def test_all_faults(self):
        image = pins()["image"]
        for family, d in DESIGNS.items():
            rows = vectors(family, 7, True)
            ref, *bad = Engine(image).run(
                family, [(d.source(f), rows) for f in [None, *d.faults]]
            )
            self.assertTrue(ref["passed"])
            for result in bad:
                self.assertIn("signal", result["witness"])

    def test_public_only_and_costs(self):
        reset(self.folder, "counter", "implement")
        source = (
            DESIGNS["counter"]
            .source()
            .replace("count <= data;", "count <= (data==5 ? 0 : data);")
        )
        self.act("edit", artifact=source)
        result = self.act("simulate")["observation"]
        self.assertTrue(result["passed"])
        self.act("submit", job=result["job"], report="public workaround")
        r = grade(self.folder)
        self.assertEqual(r["result"]["reward"], 0)
        self.assertEqual(
            replay(self.folder, r["sha256"], self.root / "fresh")["result"], r["result"]
        )
        entry = {"folder": str(self.folder), "sha256": r["sha256"]}
        self.assertEqual(report([entry])["groups"][0]["failure"], 1)
        with self.assertRaises(ValueError):
            report([entry, entry])
        s = load(self.folder)
        s["result"]["reward"] = 1
        persist(self.folder, s)
        for pin in [r["sha256"], digest(s)]:
            with self.assertRaises(ValueError):
                replay(self.folder, pin)

    def test_unchanged_and_weak_verification(self):
        reset(self.folder, "counter", "repair")
        self.act("simulate")
        self.act("trace")
        self.act("edit", artifact=load(self.folder)["artifact"])
        sim = self.act("simulate")["observation"]
        self.assertFalse(sim["passed"])
        self.act("submit", job=sim["job"], report="unsupported")
        self.assertEqual(grade(self.folder)["result"]["reward"], 0)
        self.folder = self.root / "weak"
        reset(self.folder, "timer", "verify")
        self.act("edit", artifact=[RESET, IDLE])
        job = self.act("simulate")["observation"]["job"]
        self.act("submit", job=job, report="minimal")
        self.assertEqual(grade(self.folder)["result"]["reward"], 0)

    def test_interruption_and_job_binding(self):
        jobs = []
        for n in range(3):
            self.folder = self.root / str(n)
            reset(self.folder, "bank", "implement")
            self.act("edit", artifact=DESIGNS["bank"].source())

            def disconnect(root, state):
                if len(state["events"]) == 2:
                    raise KeyboardInterrupt
                persist(root, state)

            with (
                patch("curriculum.episode.persist", disconnect),
                self.assertRaises(KeyboardInterrupt),
            ):
                self.act("simulate")
            with patch(
                "curriculum.sandbox.simulate",
                side_effect=AssertionError("duplicate execution"),
            ):
                r = self.act("simulate")
                self.assertEqual(
                    r, step(self.folder, {"op": "simulate"}, r["digest"], "1")
                )
            jobs.append(r["observation"]["job"])
            if n == 0:
                self.act("edit", artifact=DESIGNS["bank"].source())
            if n == 2:
                grade(self.folder, cancel=True)
                self.assertIsNone(grade(self.folder)["result"]["reward"])
            else:
                self.act("submit", job=jobs[0], report="stale or foreign")
                self.assertEqual(grade(self.folder)["result"]["reward"], 0)
        self.assertEqual(len(set(jobs)), 3)


if __name__ == "__main__":
    unittest.main()
