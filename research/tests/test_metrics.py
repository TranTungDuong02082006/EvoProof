import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from research.analyze import analyze, read_export, write_metrics
from research.export_redacted import export_redacted
from sample import study


def agent(task, arm, success, *, repeat=1, outcome="completed", **metrics):
    return {
        "assignment_id": f"{task}-{arm}-{repeat}",
        "task_id": task,
        "arm": arm,
        "repeat": repeat,
        "outcome": outcome,
        "success": success,
        **metrics,
    }


def reviewer(n, arm, truth, *, action=None, confidence=None, outcome="completed"):
    return {
        "reviewer_assignment_id": f"review-{n}",
        "task_id": f"task-{n}",
        "arm": arm,
        "participant": f"person-{n//2}",
        "match_group": "pair",
        "order": n,
        "outcome": outcome,
        "truth": truth,
        "action": action,
        "confidence": confidence,
        "decisive_evidence": "ci" if outcome == "completed" else None,
    }


class MetricsTest(unittest.TestCase):
    def setUp(self):
        self.data = {
            "agent": [
                agent("a", "baseline", True, duration_seconds=5, cost=1),
                agent("b", "baseline", False, outcome="missing"),
                agent("a", "live_mcp", True, duration_seconds=6, cost=2),
                agent("b", "live_mcp", True, duration_seconds=7, cost=3, blocking_regression=True),
            ],
            "reviewer": [
                reviewer(1, "baseline", "request_changes", action="approve", confidence=80),
                reviewer(2, "baseline", "approve", outcome="missing"),
                reviewer(3, "live_mcp", "approve", action="request_changes", confidence=70),
                reviewer(4, "live_mcp", "ambiguous", action="approve", confidence=99),
            ],
            "trials": [{
                "trial_id": "trial",
                "status": "inconclusive",
                "before_action": "need_more_evidence",
                "after_action": "approve",
                "before_rationale": "insufficient",
                "after_rationale": "behavior",
                "effort_seconds": 12,
                "useful_reviewers": 2,
            }],
        }

    def test_assigned_denominator_paired_delta_and_partial_telemetry(self):
        result = analyze(self.data)
        baseline = result["agent"]["arms"]["baseline"]
        treatment = result["agent"]["arms"]["live_mcp"]
        self.assertEqual((baseline["assigned"], baseline["successes"], baseline["success_rate"]), (2, 1, .5))
        self.assertEqual(baseline["outcomes"]["missing"], 1)
        self.assertEqual(treatment["blocking_regressions"], 1)
        self.assertEqual(treatment["blocking_regression_observations"], 1)
        self.assertEqual(result["agent"]["paired"]["delta"], .5)
        self.assertIsNone(result["agent"]["paired"]["interval_95"])
        self.assertEqual(baseline["telemetry"]["duration_seconds"]["observed"], 1)
        self.assertIsNone(baseline["cost_per_success"])
        self.assertEqual(treatment["cost_per_success"], 2.5)

    def test_reviewer_calibration_and_trial_rationale(self):
        result = analyze(self.data)
        baseline = result["reviewer"]["arms"]["baseline"]
        treatment = result["reviewer"]["arms"]["live_mcp"]
        self.assertAlmostEqual(baseline["confidence_squared_error"], .64)
        self.assertEqual((baseline["false_approvals"], baseline["confident_wrong_approvals"]), (1, 1))
        self.assertEqual(baseline["expected_action_known"], 2)
        self.assertEqual(baseline["scorable"], 1)
        self.assertEqual(treatment["ambiguous"], 1)
        self.assertEqual(treatment["unnecessary_rejections"], 1)
        self.assertEqual(result["trials"]["status_counts"]["inconclusive"], 1)
        self.assertEqual(result["trials"]["records"][0]["after_rationale"], "behavior")
        self.assertTrue(result["trials"]["records"][0]["action_changed"])

    def test_pairing_and_key_invariants(self):
        self.data["agent"].pop()
        with self.assertRaisesRegex(ValueError, "unpaired"):
            analyze(self.data)
        self.data["agent"].append(dict(self.data["agent"][0], assignment_id="another"))
        with self.assertRaisesRegex(ValueError, "duplicate agent slot"):
            analyze(self.data)

    def test_cluster_interval_uses_tasks_and_is_order_independent(self):
        self.data["agent"] = [
            agent(f"t{task}", arm, arm == "live_mcp" or task % 2 == 0, repeat=repeat)
            for task in range(6)
            for arm in ("live_mcp", "baseline")
            for repeat in (1, 2)
        ]
        report = analyze(self.data)
        self.assertEqual(report["agent"]["paired"]["task_count"], 6)
        low, high = report["agent"]["paired"]["interval_95"]
        self.assertLessEqual(low, .5)
        self.assertGreaterEqual(high, .5)
        for rows in self.data.values():
            rows.reverse()
        self.assertEqual(analyze(self.data), report)

    def test_binary_values_and_nonfinite_telemetry_reject(self):
        self.data["agent"][0]["success"] = 1
        with self.assertRaisesRegex(ValueError, "success"):
            analyze(self.data)
        self.data["agent"][0]["success"] = True
        self.data["agent"][0]["cost"] = float("inf")
        with self.assertRaisesRegex(ValueError, "cost"):
            analyze(self.data)

    def test_reports_provenance_separately_and_validates_assignment_metadata(self):
        for row in self.data["agent"]:
            row["kind"] = "constructed" if row["task_id"] == "a" else "real"
        result = analyze(self.data)
        self.assertEqual(result["agent_by_provenance"]["constructed"]["paired"]["delta"], 0)
        self.assertEqual(result["agent_by_provenance"]["real"]["paired"]["delta"], 1)
        self.data["agent"][-1]["kind"] = "constructed"
        with self.assertRaisesRegex(ValueError, "inconsistent.*kind"):
            analyze(self.data)
        self.data["agent"][-1].pop("kind")
        with self.assertRaisesRegex(ValueError, "missing.*kind"):
            analyze(self.data)

    def test_wrong_approval_in_an_insufficient_slice_is_unsafe(self):
        self.data["reviewer"].append(dict(
            reviewer(5, "baseline", "need_more_evidence", action="approve", confidence=90),
            slice="insufficient",
        ))
        counts = analyze(self.data)["reviewer"]["arms"]["baseline"]
        self.assertEqual(counts["wrong_approvals"], 2)
        self.assertEqual(counts["false_approvals"], 1)
        self.assertEqual(counts["confident_wrong_approvals"], 2)

    def test_oversized_telemetry_fails_as_an_input_error(self):
        self.data["agent"][0]["cost"] = 10 ** 400
        with self.assertRaisesRegex(ValueError, "cost"):
            analyze(self.data)
        self.data["agent"][0]["cost"] = 1
        self.data["agent"][2]["cost"] = 1.1e308
        self.data["agent"][3]["cost"] = 1.1e308
        with self.assertRaisesRegex(ValueError, "telemetry total"):
            analyze(self.data)

    def test_reports_are_reproducible(self):
        report = analyze(self.data)
        with TemporaryDirectory() as directory:
            root = Path(directory)
            write_metrics(report, root)
            metrics = json.loads((root / "metrics_raw.json").read_text())
            self.assertEqual(metrics, report)
            with (root / "metrics_summary.csv").open(newline="") as output:
                rows = list(csv.DictReader(output))
            self.assertIn({"section": "agent", "group": "paired", "metric": "delta", "value": "0.5"}, rows)
            original = (root / "metrics_summary.csv").read_bytes()
            write_metrics(analyze(self.data), root)
            self.assertEqual((root / "metrics_summary.csv").read_bytes(), original)


    def test_rejects_private_text_in_evidence_categories(self):
        self.data["reviewer"][0]["decisive_evidence"] = "PRIVATE_MARKER"
        with self.assertRaisesRegex(ValueError, "decisive_evidence"):
            analyze(self.data)
        self.data["reviewer"][0]["decisive_evidence"] = "ci"
        self.data["trials"][0]["before_rationale"] = "PRIVATE_MARKER"
        with self.assertRaisesRegex(ValueError, "rationale"):
            analyze(self.data)


    def test_cli_reader_rejects_unredacted_identifiers(self):
        result = export_redacted(study(), b"t" * 32)
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "export.json"
            path.write_text(json.dumps(result), encoding="utf-8")
            self.assertEqual(read_export(path), result)
            result["agent"][0]["task_id"] = "PRIVATE_MARKER"
            path.write_text(json.dumps(result), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "pseudonymized agent"):
                read_export(path)


if __name__ == "__main__":
    unittest.main()
