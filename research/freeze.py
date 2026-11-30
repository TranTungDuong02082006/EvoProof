"""Freeze a prospective held-out study on evaluator-controlled storage."""
import argparse
import json
import os
from pathlib import Path
import platform
from tempfile import NamedTemporaryFile

from research.assign import generate_assignments
from research.validate import identifier, member, nonnegative, read_study_files, validate

CONTROL_REFS = (
    "runner_ref", "prompt_ref", "toolchain_ref", "deviation_policy_ref",
    "consent_policy_ref", "scope_approval_ref", "dev_rehearsal_ref",
)
GAIN_THRESHOLDS = ("agent_gain", "reviewer_gain")
SAFETY_THRESHOLDS = ("additional_blocking_regressions", "additional_confident_wrong_approvals")
OBSERVED = ("sessions", "submissions", "oracle_results", "reviewer_responses", "trials", "deviations")


def freeze(directory):
    directory = Path(directory)
    destination = directory / "freeze.json"
    if destination.exists():
        raise FileExistsError(destination)
    data, checksums = read_study_files(directory)
    if any(data[table] for table in OBSERVED):
        raise ValueError("freeze must occur before outcome collection")
    rows = validate(data)
    meta = data["metadata"]
    mode = meta["mode"]
    if not member(mode, {"full", "compact"}):
        raise ValueError("freeze requires a full or compact held-out design")

    controls, limits = meta.get("controls"), meta.get("thresholds")
    if not isinstance(controls, dict) or not all(identifier(controls.get(field)) for field in CONTROL_REFS):
        raise ValueError("freeze requires recorded preflight, protocol and approval references")
    if (not isinstance(limits, dict) or set(limits) != set(GAIN_THRESHOLDS + SAFETY_THRESHOLDS)
        or not all(nonnegative(limits[field]) and limits[field] <= 1 for field in GAIN_THRESHOLDS)
        or not all(type(limits[field]) is int and limits[field] == 0 for field in SAFETY_THRESHOLDS)):
        raise ValueError("freeze requires gain thresholds and zero additional blocking or confident-wrong outcomes")
    targets = [task for task in rows["tasks"].values() if task["split"] == "held_out"]
    if any(not identifier(task.get("permission_ref")) or task["task_id"] not in rows["reference_labels"] for task in targets):
        raise ValueError("every held-out task requires permission evidence and adjudicated independent labels")
    roster = list(rows["participants"].values())
    if any(row["consent"] != "active" or not identifier(row.get("consent_ref")) for row in roster):
        raise ValueError("frozen reviewers require active enrollment and a private consent reference")

    design = meta.get("design")
    if not isinstance(design, dict) or design.get("mode") != mode:
        raise ValueError("freeze requires generated design metadata")
    plan = generate_assignments(targets, [row["participant_id"] for row in roster],
                                seed=design.get("seed"), model=design.get("model"), budget=design.get("budget"),
                                mode=mode, compact_reason=design.get("compact_reason"))
    if design != plan["design"]:
        raise ValueError("generated design differs from freeze inputs")
    for table, key in (("assignments", "assignment_id"), ("reviewer_assignments", "reviewer_assignment_id")):
        if rows[table] != {row[key]: row for row in plan[table]}:
            raise ValueError(f"{table}: schedule differs from regenerated freeze inputs")

    record = {"version": 1, "python": platform.python_version(), "sha256": checksums}
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=directory, delete=False) as temporary:
        pending = Path(temporary.name)
        try:
            json.dump(record, temporary, indent=2, sort_keys=True)
            temporary.write("\n")
            temporary.flush()
            os.fsync(temporary.fileno())
            os.link(pending, destination)
        finally:
            pending.unlink(missing_ok=True)
    return record


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("study_directory", type=Path)
    args = parser.parse_args()
    try:
        result = freeze(args.study_directory)
        print(f"Frozen {len(result['sha256'])} files in evaluator storage.")
    except (OSError, ValueError) as err:
        parser.exit(1, f"{err}\n")


if __name__ == "__main__":
    main()
