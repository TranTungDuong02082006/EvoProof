import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from research.assign import generate_assignments
from research.export_redacted import export_redacted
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
                  participants=[{"participant_id": id_, "consent": "active"} for id_ in roster],
                  enrollments=[{"participant_id": id_, "consent_ref": "synthetic-consent"} for id_ in roster],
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
                                                       "reviewer_assignments.jsonl", "reference_labels.jsonl",
                                                       "enrollments.jsonl"})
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

    def test_renamed_demo_case_cannot_enter_a_held_out_freeze(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            prospective_study(directory)
            path = directory / "tasks.jsonl"
            original = json.loads(path.read_text().splitlines()[0])
            alias = dict(original, task_id="demo-alias", family="renamed-family", split="demo")
            with path.open("a", encoding="utf-8") as file:
                file.write(json.dumps(alias) + "\n")
            with self.assertRaisesRegex(ValueError, r"tasks\[demo-alias\].*case identity crosses splits"):
                freeze(directory)
            self.assertFalse((directory / "freeze.json").exists())

    def test_removing_consent_references_invalidates_existing_freeze(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            prospective_study(directory)
            freeze(directory)
            path = directory / "enrollments.jsonl"
            rows = [json.loads(line) for line in path.read_text().splitlines()]
            for row in rows:
                del row["consent_ref"]
            path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "frozen checksum"):
                load_study(directory)

    def test_post_freeze_withdrawal_keeps_the_roster_and_suppresses_the_response(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            prospective_study(directory)
            freeze(directory)
            assignment = load_study(directory)["reviewer_assignments"][0]
            response = {
                "reviewer_assignment_id": assignment["reviewer_assignment_id"], "outcome": "completed",
                "action": "approve", "confidence": 90, "duration_seconds": 3, "decisive_evidence": "ci",
            }
            (directory / "reviewer_responses.jsonl").write_text(json.dumps(response) + "\n")
            before = export_redacted(load_study(directory), b"k" * 32)
            observed = next(row for row in before["reviewer"] if row["outcome"] == "completed")
            path = directory / "participants.jsonl"
            participants = [json.loads(line) for line in path.read_text().splitlines()]
            for participant in participants:
                if participant["participant_id"] == assignment["participant_id"]:
                    participant["consent"] = "withdrawn"
            path.write_text("".join(json.dumps(row) + "\n" for row in participants), encoding="utf-8")
            after = export_redacted(load_study(directory), b"k" * 32)
            self.assertEqual(len(after["reviewer"]), len(before["reviewer"]))
            hidden = next(row for row in after["reviewer"]
                          if row["reviewer_assignment_id"] == observed["reviewer_assignment_id"])
            self.assertEqual(hidden["outcome"], "withdrawn")
            for field in ("participant", "action", "confidence", "duration_seconds", "decisive_evidence"):
                self.assertIsNone(hidden[field])
            self.assertNotIn("synthetic-consent", json.dumps(after))

    def test_freeze_requires_an_enrollment_attestation_for_every_participant(self):
        with TemporaryDirectory() as tmp:
            directory = Path(tmp)
            prospective_study(directory)
            path = directory / "enrollments.jsonl"
            path.write_text("\n".join(path.read_text().splitlines()[1:]) + "\n")
            with self.assertRaisesRegex(ValueError, "missing frozen enrollment attestation"):
                freeze(directory)
