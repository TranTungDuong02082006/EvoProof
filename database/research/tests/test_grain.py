import unittest

from research.validate import validate
from sample import B, study


class GrainTests(unittest.TestCase):
    def test_multiple_submissions_and_twenty_checks_leave_one_observed_session(self):
        data = study()
        self.assertEqual(len(data["submissions"]), 2)
        self.assertEqual(len(data["oracle_results"]), 20)
        checked = validate(data)
        self.assertEqual(len(checked["sessions"]), 1)
        self.assertEqual(len(checked["assignments"]), 2)

    def test_record_specific_duplicate_orphan_sha_and_family_split(self):
        data = study()
        data["assignments"].append(data["assignments"][0].copy())
        data["reviewer_responses"][0]["reviewer_assignment_id"] = "orphan"
        data["oracle_results"][0]["evaluated_sha"] = B
        data["tasks"].append(dict(data["tasks"][0], task_id="demo-twin", split="demo"))
        with self.assertRaises(ValueError) as error:
            validate(data)
        for message in ("assignments[private-assignment]", "reviewer_responses[orphan]",
                        "oracle_results[picked/pay]", "tasks[demo-twin]"):
            self.assertIn(message, str(error.exception))

    def test_rejects_cherry_picked_submission_and_missing_required_check(self):
        data = study()
        data["sessions"][0]["selected_submission_id"] = "earlier"
        with self.assertRaisesRegex(ValueError, "last_eligible"):
            validate(data)
        data = study()
        data["oracle_results"] = data["oracle_results"][1:]
        with self.assertRaisesRegex(ValueError, "missing required oracle"):
            validate(data)

    def test_enforces_permission_and_bounds(self):
        data = study()
        data["tasks"][0]["permission"] = "unknown"
        data["reviewer_responses"][0]["confidence"] = 101
        data["sessions"][0]["duration_seconds"] = -1
        with self.assertRaises(ValueError) as error:
            validate(data)
        for field in ("permission", "confidence", "duration_seconds"):
            self.assertIn(field, str(error.exception))

    def test_observed_budget_must_preserve_integer_types(self):
        data = study()
        data["sessions"][0]["budget"]["tokens"] = 1000.0
        with self.assertRaisesRegex(ValueError, "invalid observed budget"):
            validate(data)
