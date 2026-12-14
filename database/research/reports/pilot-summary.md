# DB-3 local rehearsal

The study pipeline was rehearsed on the checked-in synthetic dataset. All 33 Python tests passed under Python 3.13.13. Real study collection, adjudication, and G5 release are pending. This rehearsal does not estimate product impact.

| Check | Local result |
| --- | --- |
| Validation and redaction | One observed agent session has two submissions and 20 oracle checks. The export has two scheduled agent rows, including the missing session, and one reviewer row. The synthetic private identifiers and hidden outputs are absent from the export. |
| Assignment generation | The full synthetic design produces 48 agent assignments. The same seed reproduces the assignment schedule. Reviewer task rotations cover both arms. |
| Freeze | A full synthetic test creates the static checksum manifest, rejects a second freeze and changed static inputs, and permits later collection records. Renaming a task and family cannot move the same case across splits. Removing frozen enrollment references invalidates the freeze, while a withdrawal changes current status and suppresses the response. |
| Metrics | The known paired fixture yields +0.5. An 80% confident wrong approval contributes 0.64 squared error. The CLI repeated on identical input produced byte-identical redacted JSON, raw metrics JSON and summary CSV. |

## Reproduce locally

From the worktree root, run the Python test suite. To reproduce the CLI on the synthetic fixture, use a disposable directory and a synthetic key. Keep real keys and inputs in evaluator-controlled storage.

```bash
python3 -B -m unittest discover -s research/tests -v
work=$(mktemp -d)
printf '%032d' 0 > "$work/synthetic.key"
python3 -B -m research.validate research/examples/synthetic
python3 -B -m research.export_redacted research/examples/synthetic "$work/synthetic.key" > "$work/redacted.json"
python3 -B -m research.analyze "$work/redacted.json" "$work/metrics"
```

## Before release

Dương and dk0z need the live dev rehearsal and matched baseline, then Long Ha and the evaluator must verify grants, consent, access isolation and adjudication in the real study freeze. The study owners collect and reconcile all scheduled rows. A second evaluator must reproduce the redacted result with the same private inputs. Report raw counts, exclusions and deviations, G3 integrity, and any negative or inconclusive effects. G5 release also needs the independent G4 observations and live trial references. [Freeze and release procedure](../protocol/freeze.md)
