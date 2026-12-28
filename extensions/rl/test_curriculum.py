"""CPU contracts plus opt-in disposable Icarus integration controls."""

import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from chipsim_rl.episode import load, persist
from chipsim_rl.workbench import Infrastructure, digest, sha
from curriculum import timer
from curriculum.audit import action_mask, audit_split, freeze_pool, report
from curriculum.coverage import coverage
from curriculum.designs import DESIGNS, EXTRA_FAULTS, alternative, verification_design
from curriculum.episode import demo, grade, replay, replay_actions, reset, step
from curriculum.oracle import (
    IDLE,
    RESET,
    legacy_vectors,
    model,
    producer,
    rd,
    timer_control,
    valid_rows,
    vectors,
    wr,
)
from curriculum.sandbox import Engine, pins, valid_source
from curriculum.tasks import catalog, program, score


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
    def test_timer_contract(self):
        initial, repaired = timer.control("correct")
        self.assertTrue(timer.editable(initial, False, timer.starter()))
        self.assertFalse(timer.editable(repaired, False, timer.starter()))
        self.assertTrue(timer.editable(repaired, True, initial))
        for change in [
            {"program": [[4, 0], [8, 3], [16, 1], [0, 3]]},
            {"regression": [[0, 0, 0, 0, 0]]},
            {"regression": [[1, 0, 0, 0, True]]},
            {"regression": [[1, 0, 0, 0, 0]] * 65},
            {"diagnosis": dict(repaired["diagnosis"], cycle=True)},
            {"rtl": repaired["rtl"].replace("module dut", "module wrong")},
            {
                "rtl": repaired["rtl"].replace(
                    "endmodule", '$readmemh("private", count); endmodule'
                )
            },
        ]:
            self.assertFalse(timer.editable(repaired | change, True, initial))
        with self.assertRaisesRegex(ValueError, "unknown assignment"):
            reset(self.folder, "counter", timer.MODE)

    @patch("curriculum.episode.pins", return_value={"image": "dummy"})
    def test_isolation_and_idempotence(self, _):
        start = reset(self.folder, "timer", timer.MODE)
        copied = self.root / "copy"
        shutil.copytree(self.folder, copied)
        with self.assertRaisesRegex(ValueError, "wrong episode directory"):
            step(copied, {"op": "read"}, start["digest"], "r")
        with self.assertRaisesRegex(ValueError, "wrong episode"):
            step(self.folder, {"op": "read"}, start["digest"], "r", episode="other")
        for path in ("../episode.json", "/etc/passwd", "grading", "private_seed"):
            self.assertEqual(
                self.act("read", path=path)["observation"],
                {"denied": "outside action schema"},
            )
        self.assertEqual(
            step(self.folder, {"op": "read"}, "0" * 64, "stale")["observation"],
            {"denied": "stale digest"},
        )
        with self.assertRaisesRegex(ValueError, "conflicting request"):
            step(self.folder, {"op": "read"}, start["digest"], "stale")
        self.assertIsNone(grade(self.folder, cancel=True)["result"]["reward"])
        self.assertEqual(load(self.folder)["result"]["calls"], 5)

    @patch("curriculum.episode.pins", return_value={"image": "dummy"})
    def test_uncertain_worker(self, _):
        reset(self.folder, "timer", timer.MODE)
        self.act("edit", artifact=timer.control("correct")[0])
        with (
            patch("curriculum.sandbox.simulate", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            self.act("simulate")
        with patch(
            "curriculum.sandbox.simulate", side_effect=AssertionError("relaunch")
        ):
            receipt = self.act("simulate")
        self.assertEqual(receipt["phase"], "closed")
        result = grade(self.folder)
        self.assertEqual(result["result"]["outcome"], "infrastructure")
        self.assertIsNone(result["result"]["reward"])
        self.assertEqual(replay(self.folder, result["sha256"]), result)

    @patch("curriculum.episode.pins", return_value={"image": "dummy"})
    def test_worker_deadline(self, _):
        reset(self.folder, "counter", "repair")
        with (
            patch("curriculum.sandbox.simulate", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            self.act("simulate")
        state = load(self.folder)
        state["started"] -= 400
        persist(self.folder, state)
        self.act("simulate")
        result = grade(self.folder)
        self.assertIsNone(result["result"]["reward"])
        self.assertEqual(replay(self.folder, result["sha256"]), result)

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

    def test_private_coverage(self):
        targets = {
            "counter": {"controls": 128, "reset": 16, "load": 16},
            "fsm": {"transitions": 64},
            "buffer": {"handshakes": 8, "reset": 2, "dequeued": 16},
            "fifo": {"handshakes": 20, "reset": 5, "dequeued": 16},
            "bank": {"addressBits": 64, "deniedReadback": 3, "data": 32},
            "timer": {
                "addressBits": 64,
                "deniedReadback": 3,
                "prescale": 32,
                "period": 32,
                "expiry": 7,
            },
        }
        self.assertEqual(set(targets), set(DESIGNS))
        for family, expected in targets.items():
            with self.assertRaises(Infrastructure):
                coverage(family, legacy_vectors(family, 7, True))
            for seed in range(1000):
                rows = vectors(family, seed, True)
                self.assertEqual(coverage(family, rows), expected, (family, seed))
            self.assertEqual(vectors(family, 7), legacy_vectors(family, 7))
            self.assertNotEqual(vectors(family, 1, True), vectors(family, 2, True))

    def test_incomplete_private_schedules_are_unscored(self):
        for mode in ("implement", "repair"):
            for family in DESIGNS:
                with (
                    patch("curriculum.tasks.vectors", return_value=vectors(family, 7)),
                    self.assertRaises(Infrastructure),
                ):
                    score(None, family, mode, DESIGNS[family].source(), None, 7, True)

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
        with self.assertRaisesRegex(ValueError, "public development"):
            audit_split([dict(rows[0], lineage=timer.PROFILE)])
        for family, extra in EXTRA_FAULTS.items():
            with self.assertRaisesRegex(ValueError, "public development"):
                audit_split([dict(rows[0], source=sha(alternative(family).encode()))])
            mutant = verification_design(family).source(next(iter(extra)))
            with self.assertRaisesRegex(ValueError, "public development"):
                audit_split([dict(rows[0], source=sha(mutant.encode()))])
        with self.assertRaisesRegex(ValueError, "duplicate functional"):
            audit_split([rows[0], dict(rows[0], configuration="new", seed=9)])
        p = self.root / "pool.json"
        p.write_text(json.dumps(rows))
        self.assertFalse(freeze_pool(p, self.folder)["trainingEligible"])
        self.assertEqual(len(list((self.folder / "train").glob("*.sv"))), 1)
        with tempfile.TemporaryDirectory(dir=self.root.parent) as other:
            outside = Path(other) / "outside.sv"
            outside.write_bytes((self.root / "design0.sv").read_bytes())
            (self.root / "link").symlink_to(outside)
            p.write_text(json.dumps([dict(rows[0], path="link"), *rows[1:]]))
            with self.assertRaisesRegex(ValueError, "outside manifest"):
                freeze_pool(p, self.root / "escape")
        p.write_text(json.dumps(rows))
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

    def test_legacy_replay_only(self):
        with patch("curriculum.episode.pins", side_effect=Infrastructure("offline")):
            reset(self.folder, "counter", "implement")
        old = load(self.folder)
        old["initial"]["profile"] = "p0-development-v1"
        old["initial"]["task"] = "p0-counter-implement-v1"
        persist(self.folder, old)
        self.assertIsNone(replay(self.folder, digest(old))["result"]["reward"])
        with self.assertRaisesRegex(ValueError, "offline replay only"):
            grade(self.folder)
        with self.assertRaisesRegex(ValueError, "offline replay only"):
            replay(self.folder, digest(old), self.root / "fresh")
        old["initial"]["profile"] = "p0-development-v2"
        persist(self.folder, old)
        with self.assertRaisesRegex(ValueError, "task and profile disagree"):
            replay(self.folder, digest(old))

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
    def test_public_fixtures(self):
        fixtures = Path(__file__).resolve().parents[2] / "test/fixtures/rl-timer-v1"
        for kind, reward in [("correct", 1), ("public-only", 0)]:
            log = json.loads((fixtures / f"{kind}.json").read_bytes())
            root = self.root / kind
            start = reset(root, "timer", timer.MODE, 7, origin="replay", private_seed=7)
            self.assertEqual(
                log["initial"] | {"episode": start["episode"]}, load(root)["initial"]
            )
            replay_actions(root, log["events"])
            result = grade(root)
            self.assertEqual(result["result"]["reward"], reward)
            self.assertEqual(
                "verified" if reward else "private mismatch", result["result"]["reason"]
            )
            self.assertEqual(replay(root, result["sha256"]), result)

    def test_integration_controls(self):
        for kind, passed, reward in [
            ("correct", True, 1),
            ("broken", False, 0),
            ("public-only", True, 0),
        ]:
            root = self.root / kind
            result = demo(root, "timer", timer.MODE, 7, control=kind, private_seed=7)
            state = load(root)
            self.assertFalse(result["trainingEligible"])
            self.assertEqual(result["result"]["reward"], reward)
            self.assertEqual(state["simulation"]["passed"], passed)
            self.assertEqual(
                state["events"][3]["receipt"]["observation"]["samples"][-1]["observed"][
                    "irq"
                ],
                0,
            )
            if passed:
                witness = state["grading"]["witness"]
                self.assertTrue(witness["detected"] and witness["diagnosis"])
                self.assertEqual(witness["falseAlarms"], 0)
                self.assertEqual(witness["repair"], bool(reward))
            public = root / "log.json"
            replay(root, result["sha256"], public=public)
            log = json.loads(public.read_bytes())
            self.assertEqual(len(log["events"]), 7)
            for key in (
                "private_seed",
                "grading",
                "pins",
                "fault",
                "records",
                "revision",
            ):
                self.assertNotIn('"' + key + '"', public.read_text())
            fresh = replay(root, result["sha256"], self.root / ("fresh-" + kind))
            self.assertEqual(fresh["result"], result["result"])

    def test_misdiagnosis_and_regression(self):
        _, repair = timer.control("correct")
        image = pins()["image"]
        for changes, key, expected in [
            ({"diagnosis": dict(repair["diagnosis"], cycle=16)}, "diagnosis", False),
            ({"regression": [[*RESET, 0]]}, "detected", False),
            ({"regression": [[*RESET, 1]]}, "falseAlarms", 2),
        ]:
            passed, witness, _ = timer.score(Engine(image), repair | changes, 7, True)
            self.assertFalse(passed)
            self.assertEqual(witness[key], expected)

    def test_timer_submission_binding(self):
        initial, repaired = timer.control("correct")
        for kind in ("edit", "old-job", "foreign", "outage"):
            self.folder = self.root / kind
            reset(self.folder, "timer", timer.MODE)
            self.act("edit", artifact=initial)
            self.act("simulate")
            self.assertIn("denied", self.act("edit", artifact=repaired)["observation"])
            self.act("trace")
            self.act("edit", artifact=repaired)
            job = self.act("simulate")["observation"]["job"]
            if kind == "edit":
                foreign = job
                self.act("edit", artifact=repaired)
            if kind == "old-job":
                self.act("simulate")
            self.act(
                "submit", job=foreign if kind == "foreign" else job, report="control"
            )
            with patch(
                "curriculum.sandbox.simulate",
                side_effect=Infrastructure("worker crash"),
            ):
                result = grade(self.folder)
            self.assertEqual(
                result["result"]["reward"], None if kind == "outage" else 0
            )
            self.assertEqual(replay(self.folder, result["sha256"]), result)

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
                            len(verification_design(family).faults),
                        )

    def test_all_faults(self):
        image = pins()["image"]
        for family in DESIGNS:
            d = verification_design(family)
            rows = vectors(family, 7, True)
            ref, *bad = Engine(image).run(
                family, [(d.source(f), rows) for f in [None, *d.faults]]
            )
            self.assertTrue(ref["passed"])
            for result in bad:
                self.assertIn("signal", result["witness"])

    def test_audit_regressions(self):
        # Same public and private seeds as the v1 false rewards.
        for family in DESIGNS:
            with self.subTest(family=family):
                seed = 6 if family == "counter" else 7
                self.folder = self.root / family
                start = reset(self.folder, family, "implement", seed, private_seed=seed)
                self.assertEqual(start["profile"], "p0-development-v2")
                self.assertFalse(start["trainingEligible"])
                (fault,) = EXTRA_FAULTS[family]
                source = verification_design(family).source(fault)
                self.act("edit", artifact=source)
                job = self.act("simulate")["observation"]
                self.assertTrue(job["passed"])
                self.act("submit", job=job["job"], report="audit")
                result = grade(self.folder)
                self.assertEqual(result["result"]["reason"], "private mismatch")
                self.assertEqual(result["result"]["reward"], 0)
                self.assertIn("signal", load(self.folder)["grading"]["witness"])
                self.assertEqual(replay(self.folder, result["sha256"]), result)

    def test_variant_faults_and_correct_alternatives(self):
        # Independent variants outside the qualification catalog.
        changes = {
            "counter": (
                "count <= data;",
                "count <= data + 0;",
                "count <= (data == 13 ? 0 : data);",
            ),
            "fsm": ("1: if (done)", "1: if (done == 1)", "1: if (done || !req)"),
            "buffer": (
                "head <= data;",
                "head <= {data[7:4],data[3:0]};",
                "head <= data & 8'hbf;",
            ),
            "fifo": (
                "words[back] <= data;",
                "words[back] <= data ^ 0;",
                "words[back] <= data & 8'hbf;",
            ),
            "bank": ("addr > 12", "addr >= 13", "addr[30:0] > 12"),
            "timer": ("addr > 20", "addr >= 21", "addr[30:0] > 20"),
        }
        image = pins()["image"]
        for family, (old, correct, fault) in changes.items():
            source = DESIGNS[family].source()
            self.assertEqual(source.count(old), 1)
            for mode, replacement, expected in [
                ("implement", correct, True),
                ("repair", fault, False),
            ]:
                passed, witness, _ = score(
                    Engine(image),
                    family,
                    mode,
                    source.replace(old, replacement),
                    None,
                    991,
                    True,
                )
                self.assertEqual(passed, expected, family)
                if not passed:
                    self.assertIn("signal", witness)

    def test_v1_verification_is_insufficient(self):
        engine = Engine(pins()["image"])
        rows = vectors("counter", 7)
        args = (engine, "counter", "verify", rows, None, 7, True)
        self.assertTrue(score(*args, legacy=True)[0])
        passed, w, _ = score(*args)
        self.assertFalse(passed)
        self.assertEqual(len(w["detected"]), 4)
        self.assertEqual(w["required"], 5)

    def test_coverage_outage(self):
        reset(self.folder, "counter", "implement")
        self.act("edit", artifact=DESIGNS["counter"].source())
        sim = self.act("simulate")["observation"]
        self.act("submit", job=sim["job"], report="reference")
        with patch("curriculum.tasks.vectors", return_value=[[1, 0, 0, 0, 0]]):
            r = grade(self.folder)
        self.assertEqual(r["result"]["outcome"], "infrastructure")
        self.assertIsNone(r["result"]["reward"])
        self.assertEqual(replay(self.folder, r["sha256"]), r)

    def test_public_only_and_costs(self):
        reset(self.folder, "counter", "implement", private_seed=6)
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
