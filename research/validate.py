"""Validate evaluator-held research JSONL without dropping any scheduled observation."""
import argparse
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import re

ARMS = {"baseline", "live_mcp"}
ACTIONS = {"approve", "request_changes", "need_more_evidence"}
SLICES = {"clean", "blocking", "insufficient"}
CATEGORIES = {"acceptance", "regression", "architecture"}
AGENT_OUTCOMES = {"completed", "timeout", "incomplete", "tool_error", "missing", "withdrawn"}
REVIEW_OUTCOMES = {"completed", "missing", "withdrawn"}
MISSING_REASONS = {
    "not_collected", "registration_failed", "verifier_unavailable", "time_budget",
    "participant_unavailable", "withdrew", "tool_error", "no_submission", "collection_failure",
}
DECISIVE_EVIDENCE = {"jira", "diff", "ci", "passport", "other", "none"}
RATIONALES = {"behavior", "regression", "boundary", "insufficient", "other", "none"}
DEVIATIONS = {"collection_failure", "protocol_deviation", "access_failure", "withdrawal", "exclusion"}
TRIAL_STATES = {"pending", "executed", "incomparable", "inconclusive"}
TIMINGS = ("duration_seconds", "registration_wait_seconds", "verifier_wait_seconds", "cost")
COUNTS = ("tokens", "tool_calls")
FROZEN_FILES = (
    "study.json", "tasks.jsonl", "assignments.jsonl", "reviewer_assignments.jsonl",
    "reference_labels.jsonl", "enrollments.jsonl",
)
FREEZE_VERSION = 2
HELD_OUT_MODES = {"full", "compact"}
MODES = {"synthetic", "dev"} | HELD_OUT_MODES
TABLES = {
    "tasks": ("task_id",), "assignments": ("assignment_id",), "sessions": ("assignment_id",),
    "submissions": ("submission_id",), "oracle_results": ("submission_id", "check_id"),
    "participants": ("participant_id",), "enrollments": ("participant_id",), "reviewer_assignments": ("reviewer_assignment_id",),
    "reviewer_responses": ("reviewer_assignment_id",), "reference_labels": ("task_id",),
    "deviations": ("deviation_id",), "trials": ("trial_id",),
}


def identifier(value):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= 1024


def member(value, choices):
    return isinstance(value, str) and value in choices


def nonnegative(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return 0 <= value <= 10**15 and (not isinstance(value, float) or math.isfinite(value))


def positive_int(value):
    return type(value) is int and 0 < value <= 10**15


def valid_budget(value):
    return isinstance(value, dict) and bool(value) and all(
        identifier(name) and positive_int(limit) for name, limit in value.items()
    )


def full_sha(value):
    return isinstance(value, str) and re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", value) is not None


def decode_json(content):
    def pairs(items):
        obj = {}
        for key, value in items:
            if key in obj:
                raise ValueError("duplicate JSON property")
            obj[key] = value
        return obj

    def invalid_constant(_value):
        raise ValueError("non-finite JSON number")

    return json.loads(content, object_pairs_hook=pairs, parse_constant=invalid_constant)


def read_study_files(directory):
    directory = Path(directory)
    checksums = {}

    def read(name):
        contents = (directory / name).read_bytes()
        if name in FROZEN_FILES:
            checksums[name] = hashlib.sha256(contents).hexdigest()
        return contents.decode("utf-8")

    data = {"metadata": decode_json(read("study.json"))}
    mode = data["metadata"].get("mode") if isinstance(data["metadata"], dict) else None
    for table in TABLES:
        name = f"{table}.jsonl"
        rows = []
        if table == "enrollments" and not member(mode, HELD_OUT_MODES) and not (directory / name).exists():
            data[table] = rows
            continue
        for line, raw in enumerate(read(name).split("\n"), 1):
            if raw.strip():
                try:
                    rows.append(decode_json(raw))
                except ValueError as err:
                    raise ValueError(f"{name}:{line}: {err}") from err
        data[table] = rows
    return data, checksums


def load_study(directory):
    data, checksums = read_study_files(directory)
    meta = data["metadata"]
    path = Path(directory) / "freeze.json"
    if path.exists() or (isinstance(meta, dict) and member(meta.get("mode"), HELD_OUT_MODES)):
        if not path.is_file():
            raise ValueError("freeze.json is required for a held-out study")
        record = decode_json(path.read_text(encoding="utf-8"))
        if not isinstance(record, dict) or not isinstance(record.get("sha256"), dict):
            raise ValueError("invalid freeze manifest")
        if type(record.get("version")) is not int or record["version"] != FREEZE_VERSION:
            raise ValueError("freeze manifest does not bind enrollment attestations")
        if set(record["sha256"]) != set(FROZEN_FILES):
            raise ValueError("freeze manifest has an unexpected file inventory")
        for name in FROZEN_FILES:
            if name not in checksums or record["sha256"][name] != checksums[name]:
                raise ValueError(f"{name}: differs from frozen checksum")
    return data


class Validator:
    def __init__(self, study):
        self.issues = []
        self.metadata = study.get("metadata")
        mode = self.metadata.get("mode") if isinstance(self.metadata, dict) else None
        legacy_optional = {"enrollments": []} if not member(mode, HELD_OUT_MODES) else {}
        self.index = {table: self.rows(table, study.get(table, legacy_optional.get(table))) for table in TABLES}

    def need(self, condition, location, message):
        if not condition:
            self.issues.append(f"{location}: {message}")
        return condition

    def rows(self, table, rows):
        result = {}
        if not self.need(isinstance(rows, list), table, "expected a list of rows"):
            return result
        fields = TABLES[table]
        for offset, row in enumerate(rows, 1):
            location = f"{table}[line={offset}]"
            if not self.need(isinstance(row, dict), location, "expected an object"):
                continue
            values = tuple(row.get(field) for field in fields)
            if not self.need(all(map(identifier, values)), location, f"invalid key {', '.join(fields)}"):
                continue
            key = values[0] if len(values) == 1 else values
            label = "/".join(values)
            if self.need(key not in result, f"{table}[{label}]", "duplicate key"):
                result[key] = row
        return result

    def fk(self, table, key, location):
        row = self.index[table].get(key) if identifier(key) else None
        self.need(row is not None, location, f"unknown {table} reference")
        return row

    def tasks(self):
        families, cases = {}, {}
        for key, row in self.index["tasks"].items():
            loc = f"tasks[{key}]"
            for field in ("family", "repo", "contract_ref", "oracle_ref", "match_group"):
                self.need(identifier(row.get(field)), loc, f"missing or invalid {field}")
            for field, values in (("split", {"dev", "demo", "held_out"}), ("permission", {"approved"}),
                                  ("kind", {"constructed", "real"}), ("slice", SLICES)):
                self.need(member(row.get(field), values), loc, f"missing or invalid {field}")
            family = row.get("family")
            if identifier(family):
                split = row.get("split")
                self.need(families.setdefault(family, split) == split, loc, "task family crosses splits")
            valid_sha = self.need(full_sha(row.get("base_sha")), loc, "invalid base_sha")
            identity_fields = ("repo", "contract_ref", "oracle_ref")
            if valid_sha and all(identifier(row.get(field)) for field in identity_fields):
                case = (row["base_sha"], *(row[field].strip() for field in identity_fields))
                original_key, original_split = cases.setdefault(case, (key, row.get("split")))
                self.need(original_split == row.get("split"), loc, f"case identity crosses splits with tasks[{original_key}]")
            oracle = row.get("oracle_checks")
            valid = isinstance(oracle, dict) and all(identifier(check) and member(group, CATEGORIES | {"diagnostic"})
                                                     for check, group in oracle.items())
            self.need(valid and CATEGORIES <= set(oracle.values()), loc, "invalid or incomplete oracle inventory")

    def assignments(self):
        pairs = defaultdict(dict)
        orders = set()
        for key, row in self.index["assignments"].items():
            loc = f"assignments[{key}]"
            task = self.fk("tasks", row.get("task_id"), loc)
            if task:
                self.need(task.get("split") == "held_out" or (task.get("split") == "dev" and self.metadata.get("mode") == "dev"),
                          loc, "task is outside the study split")
                for field in ("contract_ref", "oracle_ref"):
                    self.need(row.get(field) == task.get(field), loc, f"{field} differs from task")
            repeat, arm, order = row.get("repeat"), row.get("arm"), row.get("order")
            if self.need(positive_int(order), loc, "invalid order"):
                self.need(order not in orders, loc, "duplicate order")
                orders.add(order)
            self.need(identifier(row.get("model")), loc, "missing model")
            self.need(valid_budget(row.get("budget")), loc, "invalid budget")
            valid_arm = self.need(member(arm, ARMS), loc, "invalid arm")
            valid_repeat = self.need(positive_int(repeat), loc, "invalid repeat")
            if task and valid_arm and valid_repeat:
                pair = pairs[(task["task_id"], repeat)]
                self.need(arm not in pair, loc, "duplicate task/arm/repeat")
                pair[arm] = row
        for (task, repeat), pair in pairs.items():
            loc = f"assignments[{task}/{repeat}]"
            if self.need(set(pair) == ARMS, loc, "missing paired assignment"):
                for field in ("model", "budget"):
                    self.need(pair["baseline"].get(field) == pair["live_mcp"].get(field), loc, f"{field} differs by arm")

    def execution(self):
        selected = defaultdict(list)
        sequences = set()
        for key, row in self.index["submissions"].items():
            loc = f"submissions[{key}]"
            assignment = self.fk("assignments", row.get("assignment_id"), loc)
            self.need(full_sha(row.get("sha")), loc, "invalid sha")
            has_sequence = self.need(positive_int(row.get("sequence")), loc, "invalid sequence")
            self.need(type(row.get("eligible")) is bool, loc, "missing eligibility")
            if assignment and has_sequence:
                sequence = (assignment["assignment_id"], row["sequence"])
                self.need(sequence not in sequences, loc, "duplicate submission sequence")
                sequences.add(sequence)
                if row.get("eligible") is True:
                    selected[assignment["assignment_id"]].append(row)

        checks = defaultdict(set)
        for (submission, check), row in self.index["oracle_results"].items():
            loc = f"oracle_results[{submission}/{check}]"
            parent = self.fk("submissions", submission, loc)
            if parent:
                self.need(row.get("evaluated_sha") == parent.get("sha"), loc, "evaluated SHA differs from submission")
                assignment = self.fk("assignments", parent.get("assignment_id"), loc)
                task = self.fk("tasks", assignment.get("task_id"), loc) if assignment else None
                if task:
                    inventory = task.get("oracle_checks")
                    self.need(isinstance(inventory, dict) and check in inventory, loc, "unregistered oracle check")
                    self.need(row.get("oracle_ref") == task.get("oracle_ref"), loc, "oracle version differs from task")
            self.need(type(row.get("passed")) is bool, loc, "missing or invalid passed verdict")
            checks[submission].add(check)

        for key, row in self.index["sessions"].items():
            loc = f"sessions[{key}]"
            assignment = self.fk("assignments", key, loc)
            outcome = row.get("outcome")
            self.outcome(loc, row, AGENT_OUTCOMES)
            for field in TIMINGS + COUNTS:
                value = row.get(field)
                self.need(value is None or (nonnegative(value) and (field not in COUNTS or type(value) is int)),
                          loc, f"invalid {field}")
            flag = row.get("blocking_regression")
            self.need(flag is None or type(flag) is bool, loc, "invalid blocking_regression")
            self.need(valid_budget(row.get("budget")), loc, "invalid observed budget")
            if assignment:
                for field in ("model", "budget"):
                    self.need(row.get(field) == assignment.get(field), loc, f"{field} differs from assignment")
            sub_id = row.get("selected_submission_id")
            if outcome == "completed":
                self.need(identifier(sub_id), loc, "completed session requires a selected submission")
                self.need(nonnegative(row.get("duration_seconds")), loc, "completed session requires duration_seconds")
            if sub_id is None:
                continue
            submission = self.fk("submissions", sub_id, loc)
            candidates = selected.get(key)
            if self.need(bool(candidates) and max(candidates, key=lambda sub: sub["sequence"])["submission_id"] == sub_id,
                         loc, "selection must match last_eligible") and submission and outcome == "completed" and assignment:
                task = self.index["tasks"].get(assignment.get("task_id")) if identifier(assignment.get("task_id")) else None
                if task and isinstance(task.get("oracle_checks"), dict):
                    required = {check for check, category in task["oracle_checks"].items() if member(category, CATEGORIES)}
                    self.need(required <= checks[sub_id], loc, "missing required oracle check on selected SHA")

    def outcome(self, loc, row, allowed):
        result = row.get("outcome")
        self.need(member(result, allowed), loc, "invalid outcome")
        if result == "completed":
            self.need(row.get("missing_reason") is None, loc, "completed row cannot have a missing reason")
        else:
            self.need(member(row.get("missing_reason"), MISSING_REASONS), loc, "missing or invalid missing_reason")

    def reviews(self):
        participants = self.index["participants"]
        enrollments = self.index["enrollments"]
        for key, row in enrollments.items():
            loc = f"enrollments[{key}]"
            self.fk("participants", key, loc)
            self.need(identifier(row.get("consent_ref")), loc, "missing private enrollment consent_ref")
        if member(self.metadata.get("mode"), HELD_OUT_MODES):
            for key in sorted(participants.keys() - enrollments.keys()):
                self.need(False, f"participants[{key}]", "missing frozen enrollment attestation")
        for key, row in participants.items():
            self.need(member(row.get("consent"), {"active", "withdrawn"}), f"participants[{key}]", "invalid consent")
        for key, row in self.index["reference_labels"].items():
            loc = f"reference_labels[{key}]"
            self.fk("tasks", key, loc)
            for field in ("label_a", "label_b", "adjudicated"):
                self.need(member(row.get(field), ACTIONS | {"ambiguous"}), loc, f"invalid {field}")
            a, b = row.get("evaluator_a"), row.get("evaluator_b")
            self.need(identifier(a) and identifier(b) and a != b, loc, "two distinct evaluators required")
        seen_orders, seen_tasks = set(), set()
        for key, row in self.index["reviewer_assignments"].items():
            loc = f"reviewer_assignments[{key}]"
            task = self.fk("tasks", row.get("task_id"), loc)
            participant = self.fk("participants", row.get("participant_id"), loc)
            if task:
                self.fk("reference_labels", task["task_id"], loc)
                self.need(task.get("split") == "held_out" or (task.get("split") == "dev" and self.metadata.get("mode") == "dev"),
                          loc, "task is outside the study split")
            self.need(member(row.get("arm"), ARMS), loc, "invalid arm")
            order = row.get("order")
            valid_order = self.need(positive_int(order), loc, "invalid order")
            if participant and task:
                identity = (participant["participant_id"], task["task_id"])
                self.need(identity not in seen_tasks, loc, "reviewer sees the same task twice")
                seen_tasks.add(identity)
            if participant and valid_order:
                identity = (participant["participant_id"], order)
                self.need(identity not in seen_orders, loc, "duplicate reviewer order")
                seen_orders.add(identity)
        for key, row in self.index["reviewer_responses"].items():
            loc = f"reviewer_responses[{key}]"
            self.fk("reviewer_assignments", key, loc)
            self.outcome(loc, row, REVIEW_OUTCOMES)
            if row.get("outcome") == "completed":
                self.need(member(row.get("action"), ACTIONS), loc, "invalid action")
                self.need(member(row.get("decisive_evidence"), DECISIVE_EVIDENCE), loc, "invalid decisive evidence")
            for field, limit in (("confidence", 100), ("duration_seconds", 10**15)):
                value = row.get(field)
                self.need((value is None and row.get("outcome") != "completed") or (nonnegative(value) and value <= limit),
                          loc, f"invalid {field}")

    def auxiliary(self):
        for key, row in self.index["deviations"].items():
            loc = f"deviations[{key}]"
            table = row.get("target_table")
            if self.need(member(table, {"assignments", "reviewer_assignments", "trials", "tasks"}), loc, "invalid target_table"):
                self.fk(table, row.get("target_id"), loc)
            self.need(member(row.get("kind"), DEVIATIONS), loc, "invalid deviation kind")
        for key, row in self.index["trials"].items():
            loc = f"trials[{key}]"
            status = row.get("status")
            self.need(member(status, TRIAL_STATES), loc, "invalid status")
            if status == "executed":
                self.need(identifier(row.get("evidence_ref")), loc, "executed trial requires private evidence_ref")
            for time in ("before", "after"):
                action, rationale = row.get(f"{time}_action"), row.get(f"{time}_rationale")
                self.need((action is None and status != "executed") or member(action, ACTIONS), loc, f"invalid {time}_action")
                self.need((rationale is None and status != "executed") or member(rationale, RATIONALES), loc, f"invalid {time}_rationale")
            effort, useful = row.get("effort_seconds"), row.get("useful_reviewers")
            self.need(effort is None or nonnegative(effort), loc, "invalid effort_seconds")
            self.need(useful is None or (type(useful) is int and nonnegative(useful)), loc, "invalid useful_reviewers")

    def run(self):
        self.metadata = self.metadata if isinstance(self.metadata, dict) else {}
        self.need(type(self.metadata.get("version")) is int and self.metadata["version"] == 1, "metadata", "unsupported version")
        self.need(member(self.metadata.get("mode"), MODES), "metadata", "invalid study mode")
        self.need(identifier(self.metadata.get("study_id")), "metadata", "missing study_id")
        self.need(identifier(self.metadata.get("protocol_version")), "metadata", "missing protocol_version")
        self.need(self.metadata.get("submission_selector") == "last_eligible", "metadata", "unsupported submission selector")
        self.tasks()
        self.assignments()
        self.execution()
        self.reviews()
        self.auxiliary()
        if self.issues:
            raise ValueError("\n".join(self.issues))
        return self.index


def validate(study):
    if not isinstance(study, dict):
        raise ValueError("study must be an object")
    return Validator(study).run()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("study_directory", type=Path)
    args = parser.parse_args()
    try:
        indexed = validate(load_study(args.study_directory))
        print(json.dumps({table: len(rows) for table, rows in indexed.items()}, sort_keys=True))
    except (OSError, ValueError) as err:
        parser.exit(1, f"{err}\n")


if __name__ == "__main__":
    main()
