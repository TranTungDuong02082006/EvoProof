import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from research.assign import generate_assignments
from research.freeze import freeze
from research.validate import TABLES, load_study
from test_assign import task_rows


def prospective_study(directory):
    tasks = [dict(row, kind="constructed", permission_ref="synthetic-permission",
                  oracle_checks={"accept": "acceptance", "regress": "regression", "boundary": "architecture"})
             for row in task_rows()]
    roster = [f"synthetic-reviewer-{index}" for index in range(6)]
    plan = generate_assignments(tasks, roster, seed=32, model="synthetic-model", budget={"seconds": 60})
    meta = {
        "version": 1, "mode": "full", "study_id": "synthetic-freeze-test", "protocol_version": "pilot-v1",
        "submission_selector": "last_eligible", "design": plan["design"],
        "controls": {field: "synthetic-ref" for field in (
            "runner_ref", "prompt_ref", "toolchain_ref", "deviation_policy_ref", "consent_policy_ref",
            "scope_approval_ref", "dev_rehearsal_ref",
        )},
        "thresholds": {"agent_gain": 0.1, "reviewer_gain": 0.1,
                       "additional_blocking_regressions": 0, "additional_confident_wrong_approvals": 0},
    }
    tables = {name: [] for name in TABLES}
    tables.update(tasks=tasks, assignments=plan["assignments"], reviewer_assignments=plan["reviewer_assignments"],
                  participants=[{"participant_id": id_, "consent": "active", "consent_ref": "synthetic-consent"}
                                for id_ in roster],
                  reference_labels=[
                      {"task_id": task["task_id"], "evaluator_a": "one", "evaluator_b": "two",
                       "label_a": "approve", "label_b": "approve", "adjudicated": "approve"}
                      for task in tasks
                  ])
    (directory / "study.json").write_text(json.dumps(meta), encoding="utf-8")
    for name, rows in tables.items():
        (directory / f"{name}.jsonl").write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")


class FreezeTests(TestCase):
    def test_freeze_rejects_static_drift_and_can_read_after_outcomes_arrive(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            prospective_study(directory)
            with self.assertRaisesRegex(ValueError, "freeze"):
                load_study(directory)
            manifest = freeze(directory)
            self.assertEqual(load_study(directory)["metadata"]["design"]["repeats"], 2)
            self.assertEqual(set(manifest["sha256"]), {"study.json", "tasks.jsonl", "assignments.jsonl",
                                                       "reviewer_assignments.jsonl", "reference_labels.jsonl"})
            with self.assertRaises(FileExistsError):
                freeze(directory)
            (directory / "deviations.jsonl").write_text(json.dumps({
                "deviation_id": "test", "target_table": "assignments", "target_id": "agent-0001",
                "kind": "collection_failure",
            }) + "\n", encoding="utf-8")
            self.assertEqual(len(load_study(directory)["deviations"]), 1)
            path = directory / "tasks.jsonl"
            path.write_bytes(path.read_bytes() + b"\n")
            with self.assertRaisesRegex(ValueError, "tasks.jsonl"):
                load_study(directory)

    def test_rejects_freeze_after_an_observed_record_exists(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            prospective_study(directory)
            (directory / "sessions.jsonl").write_text('{"assignment_id":"agent-0001"}\n', encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "before"):
                freeze(directory)

    def test_changing_study_mode_cannot_bypass_an_existing_freeze(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            prospective_study(directory)
            freeze(directory)
            path = directory / "study.json"
            path.write_text(path.read_text().replace('"full"', '"synthetic"', 1))
            with self.assertRaisesRegex(ValueError, "study.json"):
                load_study(directory)
