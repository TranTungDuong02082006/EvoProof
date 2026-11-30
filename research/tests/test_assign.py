from collections import Counter, defaultdict
from unittest import TestCase

from research.assign import generate_assignments


def task_rows(count=12):
    return [
        {
            "task_id": f"task-{index + 1:02d}",
            "family": f"family-{index // 2}",
            "repo": f"repo-{index % 2}",
            "split": "held_out",
            "permission": "approved",
            "slice": ["clean", "blocking", "insufficient"][index // 2 % 3],
            "match_group": f"pair-{index // 2}",
            "base_sha": f"{index + 1:040x}",
            "contract_ref": f"contract-{index + 1}",
            "oracle_ref": f"oracle-{index + 1}",
        }
        for index in range(count)
    ]


class AssignmentTests(TestCase):
    def plan(self, tasks=None, reviewers=None, **options):
        settings = {"seed": 42, "model": "synthetic-model", "budget": {"time_ms": 60000, "tokens": 1000}}
        return generate_assignments(
            task_rows() if tasks is None else tasks,
            [f"reviewer-{number}" for number in range(6)] if reviewers is None else reviewers,
            **(settings | options),
        )

    def test_full_layout_balances_arms_with_identical_contracts_and_budgets(self):
        tasks = task_rows()
        plan = self.plan(tasks)
        agent = plan["assignments"]
        self.assertEqual(len(agent), 48)
        self.assertEqual(len({row["assignment_id"] for row in agent}), 48)
        self.assertEqual({row["order"] for row in agent}, set(range(1, 49)))

        by_task = defaultdict(list)
        for row in agent:
            by_task[row["task_id"]].append(row)
        for task in tasks:
            with self.subTest(task=task["task_id"]):
                rows = by_task[task["task_id"]]
                self.assertEqual(
                    {(row["arm"], row["repeat"]) for row in rows},
                    {("baseline", 1), ("baseline", 2), ("live_mcp", 1), ("live_mcp", 2)},
                )
                for row in rows:
                    self.assertEqual(row["contract_ref"], task["contract_ref"])
                    self.assertEqual(row["oracle_ref"], task["oracle_ref"])
                    self.assertEqual(row["model"], "synthetic-model")
                    self.assertEqual(row["budget"], {"time_ms": 60000, "tokens": 1000})

    def test_same_seed_reproduces_mapping_and_changed_seed_changes_schedule(self):
        self.assertEqual(self.plan(), self.plan(list(reversed(task_rows()))))
        self.assertNotEqual(self.plan()["assignments"], self.plan(seed=17)["assignments"])

    def test_crossover_reuses_a_task_across_arms_but_never_for_same_reviewer(self):
        tasks = task_rows()
        task_groups = {task["task_id"]: task["match_group"] for task in tasks}
        for count in (6, 7, 8):
            with self.subTest(reviewers=count):
                reviewers = [f"reviewer-{number}" for number in range(count)]
                rows = self.plan(tasks, reviewers)["reviewer_assignments"]
                self.assertEqual(len(rows), len({row["reviewer_assignment_id"] for row in rows}))
                by_reviewer = defaultdict(list)
                conditions = defaultdict(set)
                for row in rows:
                    by_reviewer[row["participant_id"]].append(row)
                    conditions[row["task_id"]].add(row["arm"])
                self.assertEqual(set(by_reviewer), set(reviewers))
                self.assertEqual(set(conditions), set(task_groups))
                self.assertTrue(all(arms == {"baseline", "live_mcp"} for arms in conditions.values()))

                first_arms = Counter()
                for assigned in by_reviewer.values():
                    assigned.sort(key=lambda row: row["order"])
                    self.assertEqual([row["order"] for row in assigned], list(range(1, len(assigned) + 1)))
                    self.assertEqual(len({row["task_id"] for row in assigned}), len(assigned))
                    first_arms[assigned[0]["arm"]] += 1
                    for index in range(0, len(assigned), 2):
                        first, second = assigned[index:index + 2]
                        self.assertNotEqual(first["arm"], second["arm"])
                        self.assertEqual(task_groups[first["task_id"]], task_groups[second["task_id"]])
                self.assertLessEqual(abs(first_arms["baseline"] - first_arms["live_mcp"]), 1)

    def test_compact_layout_preserves_checks_for_three_required_slices(self):
        plan = self.plan(
            task_rows(6), ["a", "b", "c"], mode="compact", compact_reason="Recruitment window",
        )
        self.assertEqual(len(plan["assignments"]), 24)
        self.assertEqual(len(plan["reviewer_assignments"]), 12)
        self.assertEqual(plan["design"]["compact_reason"], "Recruitment window")

    def test_rejects_ineligible_and_invalid_designs(self):
        wrong_slice = [dict(task, slice="clean") for task in task_rows(6)]
        malformed_slice = [dict(task, slice=["clean"]) for task in task_rows()]
        bad_group = list(task_rows())
        bad_group[0] = dict(bad_group[0], match_group="solo")
        demo_task = [dict(task, split="demo") for task in task_rows()]
        unapproved = [dict(task, permission="pending") for task in task_rows()]
        one_repo = [dict(task, repo="one") for task in task_rows()]
        compact = {"mode": "compact", "compact_reason": "Recruitment"}
        cases = [
            (task_rows(6), ["a", "b", "c"], {"mode": "compact"}),
            (task_rows(6), ["a", "b"], compact),
            (task_rows(4), ["a", "b", "c"], compact),
            (wrong_slice, ["a", "b", "c"], compact),
            (malformed_slice, None, {}),
            (bad_group, None, {}),
            (demo_task, None, {}),
            (unapproved, None, {}),
            (one_repo, None, {}),
            (task_rows(), ["a", "a", "b", "c", "d", "e"], {}),
            (task_rows(), None, {"budget": {"time_ms": float("inf")}}),
        ]
        for tasks, reviewers, options in cases:
            with self.subTest(tasks=len(tasks), reviewers=reviewers, options=options):
                with self.assertRaises(ValueError):
                    self.plan(tasks, reviewers, **options)

    def test_generator_rejects_budgets_the_evaluator_cannot_validate(self):
        for value in (-1, True, 2.0, {"nested": 1}):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "budget"):
                self.plan(budget={"tokens": value})
