"""Portable controls. HDL integration uses real managed jobs when Icarus is available."""

import shutil
import subprocess
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from chipsim_rl import fifo
from chipsim_rl.episode import cancel, grade, load, persist, reset, step
from chipsim_rl.expression import import_attempt
from chipsim_rl.replay import execute, offline, scripted, summary
from chipsim_rl.workbench import RTL, TB, Infrastructure, Workbench, digest


class Protocol(unittest.TestCase):
    def test_expression_rejection_and_mask(self):
        row = {
            "seed": 5,
            "assisted": False,
            "mode": "solve",
            "effort": "high",
            "original": None,
            "calls": [
                {"request": {"tool": "simulate"}, "result": {"error": "missing expr"}}
            ],
            "policy": "a",
            "stop": "final",
            "final": {},
            "score": {"solved": False, "valid_calls": 0, "attempted_calls": 1},
            "turns": [
                {
                    "seed": i,
                    "ids": [0],
                    "prefix": [2, 0],
                    "logp": [-1],
                    "policy": "a",
                    "scale": "a",
                    "tokens": 1,
                }
                for i in [5, 6]
            ],
        }
        result = import_attempt(row)
        self.assertEqual(result["events"][0]["mask"], [0, 0, 1])
        self.assertEqual(result["reward"], 0)
        row["turns"][0]["logp"] = []
        with self.assertRaises(ValueError):
            import_attempt(row)

    def test_missing_tool(self):
        with (
            tempfile.TemporaryDirectory() as folder,
            patch("shutil.which", return_value=None),
        ):
            path = Path(folder) / "missing"
            self.assertIsNone(reset(path)["result"]["reward"])
            self.assertEqual(
                offline(path, summary(path)["sha256"])["result"]["outcome"],
                "infrastructure",
            )

    def test_policy(self):
        self.assertTrue(fifo.validate_rtl(fifo.reference()))
        for body in (
            "initial $finish;",
            '`include "private.sv"',
            "endmodule module top;",
            "assign x=tb.done;",
        ):
            self.assertFalse(
                fifo.validate_rtl(
                    fifo.reference().replace("endmodule", body + "\nendmodule")
                )
            )

    def test_missing_samples(self):
        with self.assertRaises(Infrastructure):
            fifo.witness(0, "PASS")


@unittest.skipUnless(
    shutil.which("iverilog") and shutil.which("vvp"), "Icarus required"
)
class Episode(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "episode"

    def action(self, op, **kwargs):
        s = load(self.path)
        return step(
            self.path, dict(op=op, **kwargs), s["manifest"][RTL], str(len(s["events"]))
        )

    def repair(self):
        reset(self.path)
        self.assertFalse(self.action("simulate")["observation"]["passed"])
        samples = self.action("trace")["observation"]["samples"]
        self.assertTrue(samples)
        self.assertEqual(
            [int(line.split()[1]) for line in samples], list(range(1, len(samples) + 1))
        )
        self.action("edit", text=fifo.reference())
        r = self.action("simulate")["observation"]
        self.assertTrue(r["passed"])
        return r["job"]

    def test_gold_replay_and_tamper(self):
        report = scripted(self.path, fifo.reference())
        self.assertEqual(report["result"]["reward"], 1)
        self.assertFalse(report["trainingEligible"])
        rerun = execute(self.path, report["sha256"], self.path.with_name("rerun"))
        self.assertNotEqual(report["episode"], rerun["episode"])
        self.assertEqual(report["result"], rerun["result"])
        s = load(self.path)
        # Deliberately split one sample across two log chunks.
        split = s["grading"]["log"].replace(
            "S 8 2 ", "S 8 2\n[regress simulate stdout]  ", 1
        )
        self.assertIsNone(fifo.witness(s["private_seed"], split))
        trace = s["events"][2]["receipt"]["observation"]["samples"]
        trace.append(trace[0])
        persist(self.path, s)
        with self.assertRaisesRegex(ValueError, "event 3"):
            offline(self.path, digest(s))
        trace.pop()
        s["result"]["reward"] = 0
        persist(self.path, s)
        with self.assertRaisesRegex(ValueError, "external pin"):
            offline(self.path, report["sha256"])
        with self.assertRaisesRegex(ValueError, "reward divergence"):
            offline(self.path, digest(s))

    def test_private_failure_despite_public_pass(self):
        source = fifo.reference().replace("if (pop)", "if (pop && WIDTH != 3)")
        report = scripted(self.path, source)
        self.assertEqual(report["result"]["reason"], "private mismatch")
        s = offline(self.path, report["sha256"])
        self.assertEqual(s["witness"]["width"], 3)
        self.assertEqual(s["result"]["reward"], 0)

    def test_private_faults(self):
        source = fifo.reference()
        variants = {
            "stall duplicate": fifo.faulty(),
            "dropped write": source.replace("if (push)", "if (push && pop)"),
            "reordered": source.replace("mem[rd_ptr]", "mem[rd_ptr ^ 1]"),
            "reset": source.replace("level <= 0", "level <= 1"),
            "full replacement": source.replace(" || pop", ""),
            "occupancy": source.replace(
                "default: level <= level;", "default: level <= level + push;"
            ),
        }
        for defect, rtl in variants.items():
            with self.subTest(defect=defect):
                files = fifo.private_files(rtl, 11)
                cwd = self.path.parent
                (cwd / "dut.sv").write_text(rtl)
                (cwd / "oracle.sv").write_text(files[TB])
                subprocess.run(
                    [
                        "iverilog",
                        "-g2012",
                        "-s",
                        "fifo_tb",
                        "-o",
                        "sim",
                        "dut.sv",
                        "oracle.sv",
                    ],
                    cwd=cwd,
                    check=True,
                    timeout=15,
                )
                log = subprocess.check_output(
                    ["vvp", "sim"], cwd=cwd, text=True, timeout=15
                )
                self.assertIn("signal", fifo.witness(11, log))

    def test_concurrent_resets_and_duplicate_requests(self):
        other = self.path.with_name("other")
        with ThreadPoolExecutor(2) as pool:
            a, b = pool.map(reset, [self.path, other])
            self.assertNotEqual(a["episode"], b["episode"])
            one, two = pool.map(
                lambda _: step(self.path, {"op": "read"}, a["digest"], "one"), range(2)
            )
        self.assertEqual(one, two)
        self.assertEqual(len(load(self.path)["events"]), 1)
        self.assertEqual(load(other)["events"], [])
        with self.assertRaisesRegex(ValueError, "conflicting"):
            step(self.path, {"op": "cancel"}, a["digest"], "one")
        self.assertIn(
            "denied",
            step(self.path, {"op": "edit", "text": "x"}, "0" * 64, "two")[
                "observation"
            ],
        )
        self.assertIn("denied", self.action("edit", path=TB, text="x")["observation"])

    def test_recover_after_job_acceptance_and_edit(self):
        reset(self.path)
        original = Workbench.call
        lost = []

        def interrupt(bench, name, **args):
            result = original(bench, name, **args)
            if name in ("job_start", "file_write"):
                lost.append(result)
                raise KeyboardInterrupt
            return result

        for op, params in [("simulate", {}), ("edit", {"text": fifo.reference()})]:
            with (
                patch.object(Workbench, "call", interrupt),
                self.assertRaises(KeyboardInterrupt),
            ):
                self.action(op, **params)
            with self.assertRaisesRegex(ValueError, "pending"):
                self.action("read")
            recovered = self.action(op, **params)
            if op == "simulate":
                self.assertEqual(recovered["observation"]["job"], lost[0]["id"])
                self.action("trace")
        self.assertEqual(len(load(self.path)["events"]), 3)
        self.assertEqual(load(self.path)["source"], fifo.reference())

    def test_cross_project_receipt(self):
        job = self.repair()
        self.path = self.path.with_name("other")
        self.repair()
        self.action("submit", job=job, report="done")
        self.assertEqual(grade(self.path)["reward"], 0)

    def test_stale_after_edit(self):
        job = self.repair()
        self.action("edit", text=fifo.faulty())
        self.action("submit", job=job, report="done")
        self.assertEqual(grade(self.path)["reward"], 0)

    def test_tampered_testbench(self):
        reset(self.path)
        (self.path / "public" / TB).write_text("changed")
        self.action("simulate")
        self.assertEqual(grade(self.path)["outcome"], "infrastructure")

    def test_failed_transfer(self):
        job = self.repair()
        self.action("submit", job=job, report="done")
        self.assertIsNone(grade(self.path, transferred=b"changed")["reward"])
        self.assertIsNone(grade(self.path)["reward"])

    def test_budget_and_cancel(self):
        reset(self.path, calls=1)
        self.action("read")
        self.assertEqual(grade(self.path)["reward"], 0)
        with self.assertRaisesRegex(ValueError, "sealed"):
            self.action("simulate")
        self.path = self.path.with_name("cancel")
        reset(self.path)
        self.assertIn("denied", self.action("cancel")["observation"])
        cancel(self.path)
        self.assertIsNone(grade(self.path)["reward"])


if __name__ == "__main__":
    unittest.main()
