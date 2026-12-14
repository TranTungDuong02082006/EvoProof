"""Build allowlisted analytical rows from an evaluator-held study."""
import argparse
from collections import defaultdict
import hashlib
import hmac
import json
from pathlib import Path

from research.validate import CATEGORIES, COUNTS, TIMINGS, load_study, validate


def export_redacted(study, key):
    if not isinstance(key, bytes) or len(key) < 32:
        raise ValueError("redaction key must be at least 32 bytes")
    data = validate(study)
    meta = study["metadata"]

    def pseudonym(domain, identifier):
        message = json.dumps([meta["study_id"], domain, identifier], ensure_ascii=True,
                             separators=(",", ":")).encode()
        return hmac.new(key, message, hashlib.sha256).hexdigest()

    scored = defaultdict(dict)
    for (submission_id, check_id), result in data["oracle_results"].items():
        scored[submission_id][check_id] = result["passed"]

    agent, selected, reviewer, trials, deviations = [], [], [], [], []
    for id_, assignment in sorted(data["assignments"].items()):
        task = data["tasks"][assignment["task_id"]]
        session = data["sessions"].get(id_, {})
        outcome = session.get("outcome", "missing")
        observation = {} if outcome == "withdrawn" else session
        submission_id = observation.get("selected_submission_id")
        required = [check for check, category in task["oracle_checks"].items() if category in CATEGORIES]
        success = outcome == "completed" and all(scored[submission_id].get(check) is True for check in required)
        assignment_id = pseudonym("assignments", id_)
        agent.append({
            "assignment_id": assignment_id, "task_id": pseudonym("tasks", assignment["task_id"]),
            "arm": assignment["arm"], "repeat": assignment["repeat"], "slice": task["slice"],
            "kind": task["kind"], "outcome": outcome, "success": success,
            "missing_reason": session.get("missing_reason", "not_collected") if outcome != "completed" else None,
            **{field: observation.get(field) for field in TIMINGS + COUNTS + ("blocking_regression",)},
        })
        if submission_id:
            selected.append({"assignment_id": assignment_id, "submission_id": pseudonym("submissions", submission_id)})

    for id_, assignment in sorted(data["reviewer_assignments"].items()):
        task_id = assignment["task_id"]
        participant_id = assignment["participant_id"]
        consent = data["participants"][participant_id]["consent"]
        response = data["reviewer_responses"].get(id_, {})
        withdrawn = consent == "withdrawn" or response.get("outcome") == "withdrawn"
        outcome = "withdrawn" if withdrawn else response.get("outcome", "missing")
        observation = response if outcome == "completed" else {}
        reviewer.append({
            "reviewer_assignment_id": pseudonym("reviewer_assignments", id_), "task_id": pseudonym("tasks", task_id),
            "participant": None if withdrawn else pseudonym("participants", participant_id),
            "match_group": pseudonym("matched_groups", data["tasks"][task_id]["match_group"]),
            "slice": data["tasks"][task_id]["slice"], "arm": assignment["arm"], "order": assignment["order"],
            "outcome": outcome, "truth": data["reference_labels"][task_id]["adjudicated"],
            "missing_reason": (None if outcome == "completed" else
                               "withdrew" if withdrawn else response.get("missing_reason", "not_collected")),
            **{field: observation.get(field) for field in ("action", "confidence", "duration_seconds", "decisive_evidence")},
        })

    for id_, row in sorted(data["trials"].items()):
        trials.append({"trial_id": pseudonym("trials", id_), **{field: row.get(field) for field in (
            "status", "before_action", "after_action", "before_rationale", "after_rationale",
            "effort_seconds", "useful_reviewers",
        )}})
    for id_, row in sorted(data["deviations"].items()):
        table = row["target_table"]
        deviations.append({"deviation_id": pseudonym("deviations", id_), "target_table": table,
                           "target_id": pseudonym(table, row["target_id"]), "kind": row["kind"]})
    return {
        "version": 1, "mode": meta["mode"], "study": pseudonym("studies", meta["study_id"]),
        "protocol_ref": pseudonym("protocols", meta["protocol_version"]),
        "agent": agent, "reviewer": reviewer, "trials": trials,
        "selected_submissions": selected, "deviations": deviations,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("study_directory", type=Path)
    parser.add_argument("key_file", type=Path)
    args = parser.parse_args()
    try:
        result = export_redacted(load_study(args.study_directory), args.key_file.read_bytes())
        print(json.dumps(result, indent=2, sort_keys=True, allow_nan=False))
    except (OSError, ValueError) as err:
        parser.exit(1, f"{err}\n")


if __name__ == "__main__":
    main()
