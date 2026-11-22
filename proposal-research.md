# EvoProof Research Proposal

**Status** — Proposed for Codegeist 2026, 22 November 2026

**Decision** — Collect evidence before committing to the full build.

**Companion** — [Production proposal](proposal-production.md)

## 1. Problem and research question

A coding agent implements a Jira work item and CI passes. The reviewer must still determine whether the tests exercise the relevant behavior, whether the change respects approved design constraints, and whether the evidence applies to the current commit. The first audience is TypeScript teams using Jira and coding agents. The PR reviewer decides whether to merge, and the engineering lead owns the team's assurance policies.

**Research question.** With the same task context, source revision, tools and budget, does EvoProof help a coding agent deliver a more correct patch and help a reviewer make a better-calibrated merge decision?

Potential value includes fewer missed acceptance criteria, fewer high-confidence approvals of inadequate changes, and less active time spent finding decisive evidence. The frequency and cost of these problems remain unmeasured. Before the pilot, ask 2–3 TypeScript leads to walk through a recent green-CI PR that required changes. Capture the evidence they used and how it changed their decision. Use these cases to check relevance and choose study slices.

## 2. Research and alternatives

| Existing approach | Implication |
| --- | --- |
| Atlassian Code Reviewer compares PRs to Jira acceptance criteria. Qodo supplies coding rules and review findings to coding agents. | Ticket context and agent feedback are competitive baselines. EvoProof must show that executed evidence improves the patch or review decision. [Atlassian](https://support.atlassian.com/rovo/docs/check-acceptance-criteria-in-a-code-review/) · [Qodo](https://www.qodo.ai/academy/integrating-ai-code-review-tool-stack/) |
| Stryker measures mutation outcomes. dependency-cruiser checks import rules. CodeScene analyzes change coupling. | Reuse established methods and test whether linking evidence to an approved requirement and exact revision creates additional value. [Stryker](https://stryker-mutator.io/docs/mutation-testing-elements/mutant-states-and-metrics/) · [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) · [CodeScene](https://codescene.io/docs/terminology/codescene-terminology.html) |
| Scenario-based architecture assessment has precedent. | A backlog trial can support a decision for the tested scenario. Evaluate whether it changes the reviewer's rationale or choice. [SEI Architecture Tradeoff Analysis Method](https://sei.cmu.edu/library/the-architecture-tradeoff-analysis-method/) |

A Jira checklist and CI form the low-cost baseline. A static mutation or dependency report offers an additional diagnostic comparison if the main pilot shows improvement. The proposed verifier uses deterministic checks. AI is used by the coding agent for implementation and repair. Any future AI extraction of Jira requirements needs a separate source-fidelity evaluation and human confirmation.

## 3. Dataset and reference judgments

- Use an owned billing fixture for iteration and demo. Start with repeat-request behavior and an approved dependency boundary. Exclude demo cases from the held-out pilot.
- Target 12 held-out tasks across at least two authorized or compatibly licensed TypeScript repositories. Include clean, defective, weak-test, boundary-violation and insufficient-evidence cases. Label constructed and real cases and report them separately.
- Freeze the manifest and evaluator-only checks before the study. Record repo, permission, task provenance, base and candidate SHAs, contract version, toolchain, slice, and independent oracle. Keep task variants in the same split. Report exclusions and why they were excluded.
- Two reviewers independently label the required action and supporting evidence, then adjudicate disagreement. Confirm a behavior defect by reproducing a failure on the evaluated revision. A surviving mutant supports a test weakness when an independent probe shows it changed relevant behavior. An architecture violation needs an approved rule and a resolved import edge. Record ambiguous labels separately.
- Use synthetic business data, permission for participation and recording, and redacted artifacts. Restrict raw transcripts and hidden tests to evaluators. Proposed pilot transcript retention is 30 days, followed by redacted results and reproducibility metadata.

## 4. Agent experiment

Run the same tasks under both conditions, twice per task in fresh workspaces. The initial target is 48 agent sessions. Randomize execution order within task and fix the model and agent version, prompts, toolchain, time, token and tool-call budgets, and seeds where supported. Give both arms the same accepted contract as text so the comparison isolates live assurance.

| Arm | Access |
| --- | --- |
| A. Standard workflow | Jira requirements, contract, repository, local tests, CI and ordinary coding tools. |
| B. EvoProof workflow | Everything in A plus MCP tools that request verification and return revision-bound evidence. |

Evaluate submitted commits with hidden acceptance and regression checks and approved architecture rules. Count incomplete runs in their assigned arm. Blind patch assessment to arm where feasible. If the main comparison improves, run a smaller comparison that provides the same findings in a static report to estimate the added value of the live repair loop.

| Measure | Definition |
| --- | --- |
| **Task success · primary** | Percentage of sessions meeting all hidden acceptance and regression checks and approved architecture rules for the task. |
| Failure patterns | Missed requirements, new regressions, policy violations and agent responses to flaky, stale or unavailable evidence. |
| Time and cost | Time to a passing patch, number of timeouts, verifier wait, tokens, tool calls and actual compute cost per session and per success. |
| Observed repair | Match tool evidence to subsequent changed commits and rerun outcome. Record changes that weaken visible tests or leave the underlying behavior unresolved. |

Compare paired task-level results, report raw counts and effect sizes with uncertainty intervals where supported, and treat repeats of the same task as correlated. Preserve evaluator output and versioned run metadata.

## 5. Reviewer study

Recruit a proposed 6–8 engineers. Use a counterbalanced crossover with different matched tasks in each arm. Rotate each task across arms and vary presentation order. Both arms get Jira, diff and CI, and the treatment arm also gets the Passport. Include clean, blocking, stale and timed-out cases. Ask for **approve**, **request changes**, or **need more evidence**, the decisive artifact, confidence from 0 to 100% and active review time.

- **Decision quality · primary.** Agreement with the adjudicated action. Report false approvals on blocking cases and unnecessary requests for changes on clean cases.
- **Calibrated confidence.** Compare mean squared error between reported confidence and correctness of the selected action. Separately count wrong approvals made with at least 80% confidence. Ask about perceived reassurance only after the decision.
- **Evidence use.** Record time, whether the cited evidence supports the chosen action, and whether the reviewer identified stale or incomplete evidence.
- **Evolution Stress Test.** Choose one backlog requirement and compare two viable trial designs under the same acceptance and regression suite. Use comparable implementation method and effort, disclose pre-authored patches, and measure touched boundaries, changes and check results. Ask reviewers for their decision and rationale before and after seeing trial evidence. Allow reversed or inconclusive outcomes.

## 6. Proposed gates

Approve thresholds before opening held-out results. Treat pilot findings as directional.

| Gate | Proposed threshold | Decision |
| --- | --- | --- |
| Agent value | At least +10 percentage points in task success and zero additional blocking regressions attributed to following EvoProof evidence. Show time and cost. | Diagnose weaker outcomes and narrow coverage or improve evidence. Extend the sample if the result is inconclusive. |
| Reviewer value | At least +10 percentage points in correct decisions with no increase in confident wrong approvals. Report confidence calibration and time separately. | Block a confidence claim if reassurance rises while decision quality falls. |
| Evidence integrity | Zero unauthorized disclosures, mismatched revision claims or false green states in the acceptance suite. | Fix and rerun before sharing. |
| Evolution value | At least one reproducible, material difference that two reviewers consider useful for a decision. | Keep it as the main differentiator if supported. Lead with behavioral evidence if the trial adds little value. |
| Operational readiness | Fresh-site installation, permission denial and genuine MCP round trip work. Timed runs meet the [production targets](proposal-production.md). | Keep claims within the tested workflow. |

Assign a research owner, independent evaluator and decision owner before running the pilot. Store run manifests, anonymized decisions, scripts, raw counts and failure analysis. Repeat affected cases after changes to policy, checker, model, prompt or toolchain. Agent gains, reviewer confidence and commercial demand are currently unmeasured.
