A = "a" * 40
B = "b" * 40
C = "c" * 40

def study():
    checks = {"pay": "acceptance", "retry": "regression", "edge": "architecture"}
    checks.update({f"detail-{n}": "diagnostic" for n in range(17)})
    budget = {"seconds": 120, "tokens": 1000, "tool_calls": 8}
    return {
        "metadata": {"version": 1, "mode": "synthetic", "study_id": "private-study", "protocol_version": "pilot-v1",
                     "submission_selector": "last_eligible"},
        "tasks": [
            {"task_id": "private-task", "family": "research-family", "repo": "private-repo",
             "base_sha": A, "split": "held_out", "permission": "approved", "kind": "constructed",
             "contract_ref": "contract-1", "oracle_ref": "hidden-pack-v1", "slice": "blocking",
             "match_group": "pair-private", "oracle_checks": checks},
        ],
        "assignments": [
            {"assignment_id": id_, "task_id": "private-task", "arm": arm, "repeat": 1, "order": i,
             "model": "model-v1", "budget": budget.copy(), "contract_ref": "contract-1", "oracle_ref": "hidden-pack-v1"}
            for i, (id_, arm) in enumerate([("private-assignment", "baseline"), ("missing-agent", "live_mcp")], 1)
        ],
        "sessions": [{"assignment_id": "private-assignment", "outcome": "completed", "model": "model-v1",
                      "budget": budget.copy(), "selected_submission_id": "picked", "duration_seconds": 49,
                      "registration_wait_seconds": 3, "verifier_wait_seconds": 0, "tokens": 100, "tool_calls": 1,
                      "cost": 0.2, "transcript": "SECRET_MARKER"}],
        "submissions": [
            {"submission_id": "earlier", "assignment_id": "private-assignment", "sha": B, "sequence": 1, "eligible": True},
            {"submission_id": "picked", "assignment_id": "private-assignment", "sha": C, "sequence": 2, "eligible": True},
        ],
        "oracle_results": [
            {"submission_id": "picked", "check_id": cid, "evaluated_sha": C, "oracle_ref": "hidden-pack-v1",
             "passed": category != "diagnostic", "hidden_output": "SECRET_MARKER"} for cid, category in checks.items()
        ],
        "participants": [{"participant_id": "participant-real-id", "consent": "active"}],
        "reviewer_assignments": [
            {"reviewer_assignment_id": "review-private", "participant_id": "participant-real-id",
             "task_id": "private-task", "arm": "baseline", "order": 1},
        ],
        "reviewer_responses": [
            {"reviewer_assignment_id": "review-private", "outcome": "completed", "action": "approve",
             "confidence": 80, "duration_seconds": 19, "decisive_evidence": "ci", "free_text": "SECRET_MARKER"},
        ],
        "reference_labels": [
            {"task_id": "private-task", "evaluator_a": "evaluator-one", "evaluator_b": "evaluator-two",
             "label_a": "request_changes", "label_b": "need_more_evidence", "adjudicated": "request_changes"},
        ],
        "deviations": [{"deviation_id": "dev-private", "target_table": "assignments", "target_id": "missing-agent",
                        "kind": "collection_failure", "detail": "SECRET_MARKER"}],
        "trials": [],
    }
