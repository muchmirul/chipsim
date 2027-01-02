"""No optimizer or model. Opt into the real container tests with CHIPSIM_TEST_PROGRESSIVE=1."""

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from chipsim_rl.episode import load, persist
from chipsim_rl.workbench import Infrastructure, digest
from curriculum.sandbox import pins
from progressive.controls import demo, experiment
from progressive.designs import FAMILIES, design
from progressive.episode import grade, inspect, replay, reset, step
from progressive.grading import experiment_score
from progressive.measure import improvement, measure
from progressive.oracle import challenge, directed, reference, valid_rows
from progressive.scenarios import MATRIX, certify, stress
from progressive.simulation import batch, decode, monitor, validate_edit


class Contract(unittest.TestCase):
    def test_all_starters_and_fixed_oracles(self):
        self.assertEqual({pair[0] for pair in FAMILIES.values()}, set(range(1, 7)))
        for family in FAMILIES:
            for seed in range(6):
                d = design(family, seed)
                self.assertNotEqual(d.coverage_fault(), d.files)
                valid_rows(d, experiment(d), 320)
                for name in d.editable:
                    validate_edit(d, name, d.coverage_fault()[name])
                for i in range(len(d.faults)):
                    path, n = d.location(i)
                    mutant = d.variant(i)
                    self.assertNotEqual(
                        d.files[path].splitlines()[n - 1],
                        mutant[path].splitlines()[n - 1],
                    )
                    for name in d.editable:
                        validate_edit(d, name, mutant[name])
                rows = challenge(d, 68)
                output = reference(d, seed, rows)
                certify(d, rows, output)
                self.assertEqual(len(rows), len(output))
                self.assertTrue(
                    all(row.keys() == (d.before | d.after).keys() for row in output)
                )
                self.assertNotIn("expected", monitor(d, directed(d)))

    def test_coverage_requires_actual_transitions(self):
        for family in MATRIX:
            d = design(family, 0)
            rows = directed(d)
            with self.assertRaises(Infrastructure):
                certify(d, rows, reference(d, 0, rows))
            forced = [{**r, "rst": 1} for r in stress(d)]
            with self.assertRaises(Infrastructure):
                certify(d, forced, reference(d, 0, forced))
        d = design("expression", 2)
        cases = challenge(d, 2)
        cases[-1] = cases[0]
        with self.assertRaises(Infrastructure):
            certify(d, cases, reference(d, 2, cases))

    def test_reject_malformed_actions_and_samples(self):
        d = design("fifo", 0)
        rows = directed(d)
        with self.assertRaises(ValueError):
            valid_rows(d, rows[1:])
        with self.assertRaises(ValueError):
            valid_rows(d, [{**rows[0], "rst": True}])
        with self.assertRaises(Infrastructure):
            decode(d, rows, "0 10 END")
        for text in (
            "initial $finish;",
            "assign bench.a = 1;",
            "always #1 dout=0;",
            "module bypass(); endmodule",
            "always @(negedge clk) dout<=0;",
            "/*x*/",
        ):
            with self.assertRaises(ValueError):
                validate_edit(
                    d,
                    "dut.sv",
                    d.files["dut.sv"].replace("endmodule", text + "\nendmodule"),
                )
        with self.assertRaises(ValueError):
            validate_edit(d, "../dut.sv", d.files["dut.sv"])

    def test_experiment_credit_requires_new_failure(self):
        d = design("expression", 0)
        rows = directed(d)
        score = lambda data: experiment_score(
            d, data, [{"matching": [False] * len(data)}]
        )
        self.assertEqual(score(rows + rows), 0)
        self.assertEqual(score(rows + [{"a": 2, "b": 1, "c": 2}]), 1)

    def test_integration_requires_both_components_and_only_wiring(self):
        d = design("integration", 1)
        source = d.files["dut.sv"]
        validate_edit(
            d, "dut.sv", source.replace("wire load,clear;", "wire load; wire clear;")
        )
        for text in (
            source.splitlines()[0] + "\nassign q=din;\nendmodule",
            source.replace("store bank", "store2 bank"),
            source.replace("din,q", "din,clear"),
            source.replace("endmodule", "assign q=din; endmodule"),
            source.replace("decoder(sel", "decoder(sel || en"),
        ):
            with self.assertRaises(ValueError):
                validate_edit(d, "dut.sv", text)

    def test_no_shortcut_for_cheap_but_wrong_hardware(self):
        good = {
            "configuration": "fixed",
            "equivalent": True,
            "ready": True,
            "genericCells": 100,
            "area": 100,
            "setupSlackNs": 1,
            "holdSlackNs": 0.1,
            "powerW": 0.1,
        }
        cheap = {**good, "area": 70}
        self.assertTrue(improvement(good, cheap, True)["qualified"])
        for delta in (
            {"equivalent": False},
            {"ready": False},
            {"holdSlackNs": -0.01},
            {"powerW": 0.2},
            {"area": 99},
        ):
            self.assertFalse(improvement(good, {**cheap, **delta}, True)["qualified"])
        with self.assertRaises(Infrastructure):
            improvement(good, {**cheap, "configuration": "changed"}, True)


class Session(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name) / "attempt"

    def test_retry_budget_and_hidden_state(self):
        with patch("progressive.episode.runtime", return_value={"image": "test"}):
            s = reset(self.root, "integration", calls=2)
            self.assertFalse(s["trainingEligible"])
            self.assertFalse(
                {"fault", "privateSeed", "pins", "privateGrade", "library", "answer"}
                & s.keys()
            )
            req = (self.root, {"op": "read"}, s["digest"], "one", s["episode"])
            reply = step(*req)
            self.assertEqual(step(*req), reply)
            with self.assertRaises(ValueError):
                step(self.root, {"op": "finish"}, s["digest"], "one", s["episode"])
            with self.assertRaises(ValueError):
                step(self.root, {"op": "finish"}, s["digest"], "two", s["episode"])
            bad = step(
                self.root,
                {"op": "submit", "job": "invented"},
                reply["digest"],
                "two",
                s["episode"],
            )
            self.assertIn("error", bad)
            self.assertEqual(len(load(self.root)["events"]), 2)
            result = grade(self.root)
            self.assertEqual(result["result"]["reward"], 0)
            self.assertEqual(
                replay(self.root, result["sha256"])["result"], result["result"]
            )

    def test_infrastructure_is_unscored(self):
        with patch(
            "progressive.episode.runtime", side_effect=Infrastructure("unavailable")
        ):
            self.assertEqual(reset(self.root, "memory")["phase"], "closed")
            self.assertIsNone(grade(self.root)["result"]["reward"])

    def test_runtime_drift_stops_before_running_solver_code(self):
        with patch(
            "progressive.episode.runtime",
            side_effect=[{"toolchain": "a"}, {"toolchain": "b"}],
        ):
            s = reset(self.root, "fifo")
            step(self.root, {"op": "simulate"}, s["digest"], "trial", s["episode"])
            self.assertEqual(grade(self.root)["result"]["outcome"], "infrastructure")
            self.assertEqual(load(self.root)["events"], [])

    def test_measure_requires_copied_library_to_match_pin(self):
        library = self.root.parent / "corner.lib"
        library.write_text("changed")
        with self.assertRaisesRegex(Infrastructure, "library changed"):
            measure(
                design("share", 1),
                "shared",
                str(library),
                "local",
                {"library": "0" * 64},
            )

    def test_interrupted_submission_does_not_execute_twice(self):
        with patch("progressive.episode.runtime", return_value={"image": "test"}):
            s = reset(self.root, "arbiter")
            value = load(self.root)
            value["pending"] = {"id": "b"}
            persist(self.root, value)
            step(self.root, {"op": "simulate"}, s["digest"], "b", s["episode"])
            self.assertIsNone(grade(self.root)["result"]["reward"])
            self.assertEqual(load(self.root)["events"], [])

    @unittest.skipUnless(
        os.environ.get("CHIPSIM_TEST_PROGRESSIVE") == "1", "real Docker and MCP"
    )
    def test_change_invalidates_evidence_and_reexecutes(self):
        start = reset(self.root, "integration", transport="mcp", scripted=True)

        def act(**a):
            current = inspect(self.root)
            return step(
                self.root,
                a,
                current["digest"],
                str(current["callsLeft"]),
                start["episode"],
            )

        baseline = act(op="simulate")
        self.assertFalse(baseline["passed"])
        act(op="edit", path="dut.sv", text=design("integration", 0).files["dut.sv"])
        index = act(op="context")
        self.assertEqual(index["affectedCount"], 1)
        self.assertIn("error", act(op="submit", job=baseline["job"]))
        job = act(op="simulate")
        self.assertTrue(job["passed"])
        self.assertGreater(job["comparison"]["fixed"], 0)
        act(op="submit", job=job["job"])
        record = grade(self.root)
        self.assertLess(record["result"]["reward"], 1)
        self.assertEqual(record["result"]["components"]["diagnosis"], 0)
        self.assertEqual(
            replay(self.root, record["sha256"], True)["result"], record["result"]
        )
        with self.assertRaises(ValueError):
            replay(self.root, "f" * 64)
        state = load(self.root)
        state["files"]["dut.sv"] += "\n"
        persist(self.root, state)
        with self.assertRaises(ValueError):
            replay(self.root, digest(state))

    @unittest.skipUnless(
        os.environ.get("CHIPSIM_TEST_PROGRESSIVE") == "1", "real Docker"
    )
    def test_fixed_control_matrix_catches_reset_priority_gaps(self):
        image = pins()["image"]
        for family, old, wrong, old_length in (
            ("pipeline", "rst || flush", "(rst && !hold) || flush", 201),
            ("pipeline", "rst || flush", "(rst && !valid) || flush", 201),
            ("memory", "mem[2]<=0", "mem[2]<= (mask[1] && wr==2) ? din : 0", 199),
        ):
            d = design(family, 0)
            with patch("progressive.oracle.stress", return_value=[]):
                original = challenge(d, 0)
            self.assertEqual(len(original), old_length)
            required = challenge(d, 0)
            broken = {"dut.sv": d.files["dut.sv"].replace(old, wrong)}
            visible, enhanced, healthy = batch(
                d,
                0,
                image,
                [(broken, original), (broken, required), (d.files, required)],
            )
            self.assertTrue(visible["passed"])
            self.assertTrue(healthy["passed"])
            self.assertIsNotNone(enhanced["first"])
            self.assertFalse(enhanced["passed"])

    @unittest.skipUnless(
        os.environ.get("CHIPSIM_TEST_PROGRESSIVE") == "1", "real Docker"
    )
    def test_public_pass_and_incorrect_hidden_result(self):
        result = demo(self.root, "expression", control="public-only")
        self.assertTrue(load(self.root)["events"][-2]["response"]["passed"])
        self.assertEqual(result["result"]["reward"], 0)
        self.assertNotIn("privateSeed", json.dumps(result))


if __name__ == "__main__":
    unittest.main()
