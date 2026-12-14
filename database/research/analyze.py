"""Analyze the evaluator's redacted assignment-grain export."""

import argparse
from collections import Counter, defaultdict
import csv
import json
import math
from pathlib import Path
from random import Random
import re
from statistics import fmean, median

from research.validate import DECISIVE_EVIDENCE, MODES, RATIONALES, decode_json, member


ARMS = ("baseline", "live_mcp")
AGENT_OUTCOMES = ("completed", "timeout", "incomplete", "tool_error", "missing", "withdrawn")
REVIEW_OUTCOMES = ("completed", "missing", "withdrawn")
ACTIONS = ("approve", "request_changes", "need_more_evidence")
TRIAL_STATUSES = ("executed", "inconclusive", "incomparable", "pending")
PROVENANCE = ("constructed", "real")
REVIEW_SLICES = ("clean", "blocking", "insufficient")
TELEMETRY = ("duration_seconds", "registration_wait_seconds", "verifier_wait_seconds",
             "cost", "tokens", "tool_calls")
BOOTSTRAP_DRAWS = 4000
BOOTSTRAP_SEED = 20261127


def require(condition, message):
    if not condition:
        raise ValueError(message)


def identifier(value):
    return isinstance(value, str) and bool(value.strip())


def number(value, field, *, maximum=None, integer=False):
    if value is None:
        return None
    valid_type = type(value) is int if integer else type(value) in (int, float)
    require(valid_type and value >= 0 and (maximum is None or value <= maximum), f"invalid {field}")
    try:
        require(math.isfinite(value), f"invalid {field}")
    except OverflowError as error:
        raise ValueError(f"invalid {field}") from error
    return value


def rows_for(dataset, name, key):
    rows = dataset.get(name)
    require(isinstance(rows, list), f"{name} must be a list")
    keys = set()
    for row in rows:
        require(isinstance(row, dict) and identifier(row.get(key)), f"invalid {name} key")
        require(row[key] not in keys, f"duplicate {name} key")
        keys.add(row[key])
    return sorted(rows, key=lambda row: row[key])


def proportion(count, total):
    return count / total if total else None


def series(values):
    observed = [value for value in values if value is not None]
    try:
        total = math.fsum(observed) if observed else None
    except OverflowError as error:
        raise ValueError("telemetry total exceeds the supported numeric range") from error
    return {
        "observed": len(observed),
        "total": total,
        "mean": total / len(observed) if observed else None,
        "median": median(observed) if observed else None,
    }


def outcome_counts(rows, states):
    counts = Counter(row["outcome"] for row in rows)
    return {state: counts[state] for state in states}


def agent_arm(rows):
    successes = sum(row["success"] for row in rows)
    telemetry = {
        field: series(row.get(field) for row in rows)
        for field in TELEMETRY
    }
    observed_regressions = [row["blocking_regression"] for row in rows
                            if row.get("blocking_regression") is not None]
    cost = telemetry["cost"]
    return {
        "assigned": len(rows),
        "successes": successes,
        "success_rate": proportion(successes, len(rows)),
        "outcomes": outcome_counts(rows, AGENT_OUTCOMES),
        "telemetry": telemetry,
        "blocking_regressions": sum(observed_regressions),
        "blocking_regression_observations": len(observed_regressions),
        "cost_per_success": proportion(cost["total"], successes)
        if cost["observed"] == len(rows) else None,
        "duration_to_success_seconds": series(
            row.get("duration_seconds") for row in rows if row["success"]
        ),
    }


def bootstrap_interval(deltas):
    # Draw whole tasks, keeping repetitions clustered. Tiny pilots get point estimates only.
    if len(deltas) < 6:
        return None
    generator = Random(BOOTSTRAP_SEED)
    draws = sorted(fmean(generator.choices(deltas, k=len(deltas))) for _ in range(BOOTSTRAP_DRAWS))
    last = len(draws) - 1
    return [draws[int(.025 * last)], draws[math.ceil(.975 * last)]]


def agent_metrics(rows):
    by_task = defaultdict(lambda: {arm: {} for arm in ARMS})
    by_arm = {arm: [] for arm in ARMS}
    for row in rows:
        arm, task, repeat = row.get("arm"), row.get("task_id"), row.get("repeat")
        require(arm in ARMS and identifier(task) and type(repeat) is int and repeat >= 1, "invalid agent slot")
        require(row.get("outcome") in AGENT_OUTCOMES, "invalid agent outcome")
        require(type(row.get("success")) is bool and (not row["success"] or row["outcome"] == "completed"),
                "invalid agent success")
        for field in TELEMETRY:
            number(row.get(field), field, integer=field in ("tokens", "tool_calls"))
        require(row.get("blocking_regression") is None or type(row["blocking_regression"]) is bool,
                "invalid blocking_regression")
        require(repeat not in by_task[task][arm], "duplicate agent slot")
        by_task[task][arm][repeat] = row["success"]
        by_arm[arm].append(row)
    effects = []
    for task, arms in sorted(by_task.items()):
        baseline, treatment = (arms[arm] for arm in ARMS)
        require(baseline.keys() == treatment.keys(), "unpaired agent repeat")
        baseline_wins, treatment_wins = sum(baseline.values()), sum(treatment.values())
        effects.append({
            "task_id": task,
            "repeats": len(baseline),
            "baseline_successes": baseline_wins,
            "live_mcp_successes": treatment_wins,
            "delta": (treatment_wins - baseline_wins) / len(baseline),
        })
    deltas = [effect["delta"] for effect in effects]
    interval = bootstrap_interval(deltas)
    return {
        "arms": {arm: agent_arm(by_arm[arm]) for arm in ARMS},
        "paired": {
            "task_count": len(effects),
            "delta": fmean(deltas) if deltas else None,
            "interval_95": interval,
            "interval_method": "paired_task_bootstrap" if interval is not None else None,
            "bootstrap_draws": BOOTSTRAP_DRAWS if interval is not None else 0,
            "bootstrap_seed": BOOTSTRAP_SEED if interval is not None else None,
            "tasks": effects,
        },
    }


def reviewer_arm(rows):
    completed = [row for row in rows if row["outcome"] == "completed"]
    labeled = [row for row in rows if row["truth"] != "ambiguous"]
    scorable = [row for row in completed if row["truth"] != "ambiguous"]
    correct = sum(row["action"] == row["truth"] for row in scorable)
    confidence_errors = [(row["confidence"] / 100 - (row["action"] == row["truth"])) ** 2
                         for row in scorable if row.get("confidence") is not None]
    wrong_approvals = [row for row in scorable if row["action"] == "approve" and row["truth"] != "approve"]
    blocking = [row for row in scorable if row.get("slice", "blocking") == "blocking"
                and row["truth"] == "request_changes"]
    clean = [row for row in scorable if row.get("slice", "clean") == "clean" and row["truth"] == "approve"]
    evidence = Counter(row["decisive_evidence"] for row in completed if row.get("decisive_evidence") is not None)
    return {
        "assigned": len(rows),
        "outcomes": outcome_counts(rows, REVIEW_OUTCOMES),
        "ambiguous": len(rows) - len(labeled),
        "expected_action_known": len(labeled),
        "scorable": len(scorable),
        "correct": correct,
        "agreement": proportion(correct, len(scorable)),
        "correct_per_labeled_assignment": proportion(correct, len(labeled)),
        "wrong_approvals": len(wrong_approvals),
        "false_approvals": sum(row["action"] == "approve" for row in blocking),
        "completed_blocking_cases": len(blocking),
        "unnecessary_rejections": sum(row["action"] == "request_changes" for row in clean),
        "completed_clean_cases": len(clean),
        "confident_wrong_approvals": sum(row.get("confidence") is not None and row["confidence"] >= 80
                                        for row in wrong_approvals),
        "confidence_observations": len(confidence_errors),
        "confidence_squared_error": fmean(confidence_errors) if confidence_errors else None,
        "active_time_seconds": series(row.get("duration_seconds") for row in completed),
        "decisive_evidence": dict(sorted(evidence.items())),
    }


def reviewer_metrics(rows):
    by_arm = {arm: [] for arm in ARMS}
    for row in rows:
        arm = row.get("arm")
        outcome, truth, action = row.get("outcome"), row.get("truth"), row.get("action")
        require(arm in ARMS, "invalid reviewer arm")
        require("slice" not in row or row["slice"] in REVIEW_SLICES, "invalid reviewer slice")
        require(outcome in REVIEW_OUTCOMES and truth in (*ACTIONS, "ambiguous"), "invalid reviewer outcome or truth")
        require(action in ACTIONS if outcome == "completed" else action is None, "invalid reviewer action")
        if outcome != "completed":
            require(row.get("confidence") is None, "invalid confidence for unfinished reviewer response")
        number(row.get("confidence"), "confidence", maximum=100)
        number(row.get("duration_seconds"), "duration_seconds")
        require(row.get("decisive_evidence") is None or member(row["decisive_evidence"], DECISIVE_EVIDENCE),
                "invalid decisive_evidence")
        by_arm[arm].append(row)
    arms = {arm: reviewer_arm(by_arm[arm]) for arm in ARMS}
    baseline, treatment = (arms[arm]["agreement"] for arm in ARMS)
    return {
        "arms": arms,
        "agreement_delta": treatment - baseline if treatment is not None and baseline is not None else None,
    }


def trial_metrics(rows):
    counts = dict.fromkeys(TRIAL_STATUSES, 0)
    records = []
    for row in rows:
        status = row.get("status")
        require(status in TRIAL_STATUSES, "invalid trial status")
        before, after = row.get("before_action"), row.get("after_action")
        require(all(action is None or action in ACTIONS for action in (before, after)), "invalid trial action")
        rationale = {field: row.get(field) for field in ("before_rationale", "after_rationale")}
        require(all(value is None or member(value, RATIONALES) for value in rationale.values()), "invalid trial rationale")
        records.append({
            "trial_id": row["trial_id"],
            "status": status,
            "before_action": before,
            "after_action": after,
            **rationale,
            "effort_seconds": number(row.get("effort_seconds"), "effort_seconds"),
            "useful_reviewers": number(row.get("useful_reviewers"), "useful_reviewers", integer=True),
            "action_changed": before != after if before is not None and after is not None else None,
        })
        counts[status] += 1
    return {
        "status_counts": counts,
        "effort_seconds": series(record["effort_seconds"] for record in records),
        "records": records,
    }


def analyze(dataset):
    """Return counts and effects for an allowlisted export, including unobserved assignments."""
    require(isinstance(dataset, dict), "dataset must be an object")
    mode = dataset.get("mode")
    require(mode is None or member(mode, MODES), "invalid study mode")
    agent_rows = rows_for(dataset, "agent", "assignment_id")
    report = {
        "version": 1,
        **({"mode": mode} if mode is not None else {}),
        "agent": agent_metrics(agent_rows),
        "reviewer": reviewer_metrics(rows_for(dataset, "reviewer", "reviewer_assignment_id")),
        "trials": trial_metrics(rows_for(dataset, "trials", "trial_id")),
    }
    if any("kind" in row for row in agent_rows):
        task_kinds = {}
        by_kind = {kind: [] for kind in PROVENANCE}
        for row in agent_rows:
            kind, task = row.get("kind"), row["task_id"]
            require(kind in PROVENANCE, "missing or invalid agent kind")
            require(task_kinds.setdefault(task, kind) == kind, "inconsistent agent task kind")
            by_kind[kind].append(row)
        report["agent_by_provenance"] = {kind: agent_metrics(rows) for kind, rows in by_kind.items()}
    return report


def metric_rows(section, group, metrics, prefix=""):
    for name, value in sorted(metrics.items()):
        metric = prefix + name
        if isinstance(value, dict):
            yield from metric_rows(section, group, value, metric + ".")
        elif value is None or type(value) in (int, float):
            yield section, group, metric, "" if value is None else value
        elif name == "interval_95":
            yield section, group, metric + ".lower", value[0]
            yield section, group, metric + ".upper", value[1]


def write_metrics(report, output_dir):
    """Write a stable detailed JSON report and aggregate-only CSV."""
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "metrics_raw.json").write_text(
        json.dumps(report, indent=2, sort_keys=True, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    with (output_dir / "metrics_summary.csv").open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output)
        writer.writerow(("section", "group", "metric", "value"))
        for section in ("agent", "reviewer"):
            for arm in ARMS:
                writer.writerows(metric_rows(section, arm, report[section]["arms"][arm]))
        writer.writerows(metric_rows("agent", "paired", report["agent"]["paired"]))
        writer.writerows(metric_rows("reviewer", "comparison", {"agreement_delta": report["reviewer"]["agreement_delta"]}))
        writer.writerows(metric_rows("trials", "all", report["trials"]))
        for kind, metrics in report.get("agent_by_provenance", {}).items():
            for arm in ARMS:
                writer.writerows(metric_rows("agent_by_provenance", kind + "." + arm, metrics["arms"][arm]))
            writer.writerows(metric_rows("agent_by_provenance", kind + ".paired", metrics["paired"]))


def read_export(path):
    data = decode_json(path.read_text(encoding="utf-8"))
    require(isinstance(data, dict) and type(data.get("version")) is int and data["version"] == 1
            and member(data.get("mode"), MODES), "expected a versioned redacted export")

    def pseudonym(value):
        return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None

    require(all(pseudonym(data.get(field)) for field in ("study", "protocol_ref")), "expected pseudonymized study references")
    for table, key, fields in (
        ("agent", "assignment_id", ("assignment_id", "task_id")),
        ("reviewer", "reviewer_assignment_id", ("reviewer_assignment_id", "task_id", "match_group")),
        ("trials", "trial_id", ("trial_id",)),
    ):
        for row in rows_for(data, table, key):
            require(all(pseudonym(row.get(field)) for field in fields), f"expected pseudonymized {table} identifiers")
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="redacted evaluator export JSON")
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    try:
        output_paths = [args.output_dir / name for name in ("metrics_raw.json", "metrics_summary.csv")]
        require(all(args.input.resolve() != path.resolve() for path in output_paths),
                "output must not overwrite the input dataset")
        write_metrics(analyze(read_export(args.input)), args.output_dir)
    except RecursionError:
        parser.exit(2, "dataset nesting exceeds the supported depth\n")
    except (OSError, ValueError) as error:
        parser.exit(2, f"{error}\n")


if __name__ == "__main__":
    main()
