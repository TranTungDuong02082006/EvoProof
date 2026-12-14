# Study assignment and collection forms

Use the evaluator-controlled directory for the study roster, assignment manifest, private evidence, consent, and collection records. Use the checked-in synthetic data for pipeline rehearsals. [Study record schema](../protocol/schema.md)

## Schedule configuration

Provide a JSON object containing the following fields.

| Field | Collection rule |
| --- | --- |
| `seed` | Integer seed recorded before seeing study outcomes |
| `mode` | `full` or `compact` |
| `compact_reason` | Recorded recruitment or resource constraint when using compact mode |
| `model` | Pinned model reference shared by both agent arms |
| `budget` | Shared JSON object with the frozen time, token and tool-call limits |
| `tasks` | Approved held-out task rows with ID, family, repo, slice, match group, base SHA, contract and oracle references |
| `reviewers` | Unique private participant IDs for the consented reviewer roster |

Assign exactly two different tasks from the same slice to each match group. A full design has 12 tasks across at least two authorized TypeScript repositories and 6–8 reviewers. A compact design has at least six tasks and three reviewers. Both layouts cover clean, blocking and insufficient-evidence cases. The compact or full choice belongs in the pre-outcome freeze record.

From the EvoProof worktree, generate the private schedule.

```bash
umask 077
python3 -m research.assign /path/to/private/assignment-config.json > /path/to/private/assignment-manifest.json
```

Freeze the generated manifest and record the Python version. `assignments` contains four agent slots per task in display order, covering two repeats in each arm. Model, budget, contract and oracle references are identical across a task’s agent arms. `reviewer_assignments` rotates tasks across arms and alternates the condition shown first across reviewers. Each reviewer sees a different task in the other condition. `order` is global for agent slots and starts at one for each reviewer. Share only each participant’s authorized tasks and conditions.

## Agent session form

Dương records one terminal session or explicit missing reason per agent assignment. Use a fresh workspace for each slot. Check the frozen model, toolchain, contract and budget before starting. Keep the approved contract available to both arms and the live MCP evidence available only to the treatment arm.

| Field group | Capture |
| --- | --- |
| Assignment | Assignment ID, pinned model and budget |
| Outcome | Completed, timeout, incomplete, tool error, missing, or withdrawn, with the coded reason where applicable |
| Timing and effort | Active duration, registration wait, verifier wait, tokens, tool calls and recorded cost |
| Revision | Each submitted full SHA, selected submission ID and frozen selection rule |
| Evaluator evidence | Exact selected SHA and required acceptance, regression and architecture results |
| Deviation | Coded mismatch or interruption, with private detail available to the evaluator |

## Reviewer response form

dk0z follows the participant’s assigned presentation order and records one response or explicit missing reason per reviewer assignment. Give both conditions Jira, diff and CI. Give the treatment condition its revision-bound Passport. Use synthetic data for the dev rehearsal.

| Field group | Capture |
| --- | --- |
| Assignment | Reviewer assignment ID, frozen enrollment reference, and current consent status in the private roster |
| Outcome | Completed, missing, or withdrawn, with the coded reason where applicable |
| Decision | Approve, request changes, or need more evidence |
| Evidence | Decisive artifact and its revision or attempt reference |
| Confidence and effort | Confidence from 0 to 100, active review time and effort |
| Evolution comparison | Action and rationale before seeing trial evidence, then action and rationale after seeing it |

## Rehearsal and reconciliation

Use one dev task in a rehearsal with Dương and dk0z before opening held-out collection. Capture registration wait, a successful path, and a failed or missing session with its reason. Keep rehearsal records separate from the frozen study roster. Long Ha checks each batch against both assignment tables, reconciles outcomes or missing reasons, and records deviations before export. Keep real evidence, identity mappings, transcripts, and hidden outputs in evaluator-controlled storage.
