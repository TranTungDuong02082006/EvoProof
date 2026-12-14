"""Generate a deterministic evaluator-held agent and reviewer assignment manifest."""

import argparse
from collections import defaultdict
from copy import deepcopy
import json
from pathlib import Path
from random import Random
import re

from research.validate import valid_budget


ARMS = ("baseline", "live_mcp")
SLICES = {"clean", "blocking", "insufficient"}
REPEATS = (1, 2)
TASK_TEXT = ("task_id", "family", "repo", "match_group", "contract_ref", "oracle_ref")
FULL_SHA = re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})")


def _is_text(value):
    return isinstance(value, str) and bool(value.strip())


def _validate_tasks(tasks, mode):
    if not isinstance(tasks, list):
        raise ValueError("tasks must be a list")
    if mode == "full" and len(tasks) != 12:
        raise ValueError("full design requires 12 held-out tasks")
    if mode == "compact" and len(tasks) < 6:
        raise ValueError("compact design requires at least six held-out tasks")

    groups = defaultdict(list)
    task_ids = set()
    slices = set()
    repos = set()
    for task in tasks:
        if not isinstance(task, dict) or any(not _is_text(task.get(field)) for field in TASK_TEXT):
            raise ValueError("task identity, matching group and references are required")
        task_id = task["task_id"]
        if task_id in task_ids:
            raise ValueError(f"duplicate task: {task_id}")
        if task.get("permission") != "approved" or task.get("split") != "held_out":
            raise ValueError(f"{task_id} must be approved and held out")
        task_slice = task.get("slice")
        if not isinstance(task_slice, str) or task_slice not in SLICES:
            raise ValueError(f"{task_id} has an unsupported slice")
        if not isinstance(task.get("base_sha"), str) or not FULL_SHA.fullmatch(task["base_sha"]):
            raise ValueError(f"{task_id} requires a full lowercase base SHA")
        language = task.get("language", "typescript")
        if not isinstance(language, str) or language.casefold() != "typescript":
            raise ValueError(f"{task_id} requires a TypeScript task")

        task_ids.add(task_id)
        slices.add(task_slice)
        repos.add(task["repo"])
        groups[task["match_group"]].append(task)

    if slices != SLICES:
        raise ValueError("design requires clean, blocking and insufficient slices")
    if mode == "full" and len(repos) < 2:
        raise ValueError("full design requires at least two authorized repositories")

    for name, group in groups.items():
        if len(group) != 2 or group[0]["slice"] != group[1]["slice"]:
            raise ValueError(f"{name} must contain two different tasks from the same slice")
    return [sorted(groups[group], key=lambda task: task["task_id"]) for group in sorted(groups)]


def _agent_assignments(tasks, model, budget, random):
    scheduled = []
    for task in tasks:
        slots = [(arm, repeat) for arm in ARMS for repeat in REPEATS]
        random.shuffle(slots)
        for arm, repeat in slots:
            order = len(scheduled) + 1
            scheduled.append({
                "assignment_id": f"agent-{order:04d}",
                "task_id": task["task_id"],
                "arm": arm,
                "repeat": repeat,
                "order": order,
                "contract_ref": task["contract_ref"],
                "oracle_ref": task["oracle_ref"],
                "model": model,
                "budget": deepcopy(budget),
            })
    return scheduled


def _reviewer_assignments(pairs, reviewers, random):
    random.shuffle(pairs)
    for pair in pairs:
        random.shuffle(pair)
    reviewers = sorted(reviewers)
    random.shuffle(reviewers)

    # Two allocations per pair rotate the tasks across both conditions.
    # Extra allocations give every reviewer a pair when recruitment is larger.
    by_reviewer = defaultdict(list)
    slots = max(2 * len(pairs), len(reviewers))
    for slot in range(slots):
        reviewer = reviewers[slot % len(reviewers)]
        pair = pairs[(slot // 2) % len(pairs)]
        condition_order = ARMS if slot % 2 == 0 else ARMS[::-1]
        by_reviewer[reviewer].append(list(zip(pair, condition_order)))

    scheduled = []
    for reviewer_index, reviewer in enumerate(reviewers):
        order = 0
        for pair_index, pair in enumerate(by_reviewer[reviewer]):
            first_arm = ARMS[(reviewer_index + pair_index) % 2]
            pair = pair if pair[0][1] == first_arm else pair[::-1]
            for task, arm in pair:
                order += 1
                scheduled.append({
                    "reviewer_assignment_id": f"review-{len(scheduled) + 1:04d}",
                    "participant_id": reviewer,
                    "task_id": task["task_id"],
                    "arm": arm,
                    "order": order,
                })
    return scheduled


def generate_assignments(tasks, reviewers, *, seed, model, budget, mode="full", compact_reason=None):
    """Return the frozen design parameters and both assignment tables."""

    if mode not in ("full", "compact"):
        raise ValueError("mode must be full or compact")
    if type(seed) is not int or not _is_text(model):
        raise ValueError("an integer seed and a model version are required")
    if not valid_budget(budget):
        raise ValueError("budget must map names to positive integer limits")
    budget = dict(sorted(budget.items()))
    if not isinstance(reviewers, list) or any(not _is_text(reviewer) for reviewer in reviewers):
        raise ValueError("reviewers must be a list of private participant IDs")
    if len(set(reviewers)) != len(reviewers):
        raise ValueError("duplicate reviewer ID")
    if mode == "full" and not 6 <= len(reviewers) <= 8:
        raise ValueError("full design requires six to eight reviewers")
    if mode == "compact" and (len(reviewers) < 3 or not _is_text(compact_reason)):
        raise ValueError("compact design requires at least three reviewers and a reason")
    if compact_reason is not None and not _is_text(compact_reason):
        raise ValueError("compact reason must be text")

    pairs = _validate_tasks(tasks, mode)
    random = Random(seed)
    task_order = sorted(tasks, key=lambda task: task["task_id"])
    random.shuffle(task_order)
    return {
        "design": {
            "mode": mode,
            "compact_reason": compact_reason,
            "seed": seed,
            "model": model,
            "budget": deepcopy(budget),
            "repeats": len(REPEATS),
        },
        "assignments": _agent_assignments(task_order, model, budget, random),
        "reviewer_assignments": _reviewer_assignments(pairs, reviewers, random),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path, help="Evaluator-held JSON configuration")
    args = parser.parse_args()
    try:
        payload = json.loads(args.config.read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("assignment configuration must be a JSON object")
        plan = generate_assignments(**payload)
    except (OSError, TypeError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps(plan, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
