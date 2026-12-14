import json
import unittest

from research.export_redacted import export_redacted
from sample import study


class ExportTests(unittest.TestCase):
    def test_preserves_the_denominator_and_omits_identity_and_hidden_evidence(self):
        data = study()
        result = export_redacted(data, b"m" * 32)
        self.assertEqual(len(result["agent"]), 2)
        by_arm = {row["arm"]: row for row in result["agent"]}
        self.assertEqual(by_arm["live_mcp"]["missing_reason"], "not_collected")
        self.assertTrue(by_arm["baseline"]["success"])
        data["oracle_results"] = [row for row in data["oracle_results"] if row["check_id"] == "pay"
                                  or not row["check_id"].startswith("detail-")]
        self.assertEqual(result, export_redacted(data, b"m" * 32))
        rendered = json.dumps(result)
        for secret in ("SECRET_MARKER", "participant-real-id", "private-study", "private-task", "hidden-pack-v1"):
            self.assertNotIn(secret, rendered)

    def test_validates_frozen_metadata(self):
        data = study()
        data["sessions"][0]["budget"]["seconds"] = 121
        with self.assertRaisesRegex(ValueError, "budget"):
            export_redacted(data, b"m" * 32)

    def test_withdrawal_keeps_assigned_row_and_suppresses_response(self):
        data = study()
        data["participants"][0]["consent"] = "withdrawn"
        result = export_redacted(data, b"m" * 32)
        self.assertEqual(len(result["reviewer"]), 1)
        row = result["reviewer"][0]
        self.assertEqual(row["outcome"], "withdrawn")
        self.assertIsNone(row["action"])
        self.assertIsNone(row["participant"])
        self.assertIsNone(row["confidence"])

    def test_duplicate_assignment_and_weak_key_reject(self):
        data = study()
        with self.assertRaisesRegex(ValueError, "key"):
            export_redacted(data, b"short")
        data["assignments"].append(data["assignments"][0])
        with self.assertRaisesRegex(ValueError, "duplicate"):
            export_redacted(data, b"m" * 32)
