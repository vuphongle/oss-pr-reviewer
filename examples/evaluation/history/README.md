# Historical PR quality set

These are public PRs from this project. Independent regression probes and tests at pinned revisions determined the labels before collecting model outputs. No generated prediction supplied a target. The [development cases](development.json) have two regressions and one control. The [held-out cases](held-out.json) have four regressions and two controls across five PRs. Keep related changes such as #4 and #49 together. All controls are scoped to the documented checks. Other defects may exist.

## Reproduce an input

Run from the checkout with Node and GitHub CLI access to the public repository.

```sh
node examples/evaluation/history/prepare.mjs development 27 > /tmp/pr27.json
```

The command retrieves public GitHub metadata and file patches, verifies revisions and the exact serialized input digest, then emits only the review input. The title is frozen and the body is empty to exclude later edits and hints. Store outputs in a private directory. No PR code runs. No label, subsequent fix, expected anchor, split name or test oracle belongs in the model request.

## Locked protocol

- Start with the unchanged engine. Capture two runs per case and version using identical input bytes and order, one provider and model, a 4,096 output-token cap, no retries, default low severity and a 20-file batch limit. Each case fits one batch. Omit sampling controls. Record elapsed review time, reported usage, actual billing if available and failed attempts separately. Never report missing cost as zero.
- Only inspect development outputs to select an intervention. Freeze the candidate before inspecting either version's held-out results. Do not adjust a label or discard a failed run to improve the comparison. Future changes need fresh held-out cases once results are inspected.
- Match one retained finding to at most one target in that case and run. Require the same failure mechanism and impact plus a listed new-side file and line. A similar title alone is insufficient. Extra duplicates, incorrect diagnoses and unsupported claims count as false positives. Unmatched targets count as false negatives. Track off-target findings separately if a separate defect is independently verified. Report strict closed-set counts and disclose any such cases.
- Record rejected provider locations separately from reported false positives. Track files reviewed over changed files, valid responses over attempts, duplicate findings and alerts on controls. Report precision as TP/(TP+FP) and recall as TP/(TP+FN), leaving zero denominators undefined. Average latency over completed calls only. Report both splits separately. Repeated calls measure variation on the same PRs.
- These are evidence-based adjudication records with multiple acceptable anchors. They are separate from the [offline scorer](../../../docs/evaluation.md) format, which uses literal title fragments and exact categories. The synthetic fixture is a scorer regression check only.

## Rechecking labels

Use isolated checkouts of the recorded head and fix to repeat the probes in each evidence field. Use the dependency versions from that revision. For #27 use one file per batch and two rejected promises. For #30 supply the reviewed SHA as the fifth argument to the publisher with a stubbed write client. For #8 measure bytes using an empty summary and compare with the [step summary limit](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#step-isolation-and-limits). For controls run the described checks at the original head. Record disagreements before running a new experiment.

## Score one version offline

Install the checkout dependencies with `npm ci`. Keep one private JSON array per version and split. Run the scorer separately for each array.

```sh
node examples/evaluation/history/score.mjs development results.json
node examples/evaluation/history/score.mjs held-out held-out-results.json
```

Include each PR in the selected split exactly twice. Each row needs `pr`, `repeat` (1 or 2), `head`, `sha256` (the frozen input digest) and `elapsedMs`. For a failed run add only `error`, a short sanitized code. For a completed run add all of the following fields.

- `reviewedFiles` and `rejections` are nonnegative counts. Count only rejected provider locations in `rejections`.
- `inputTokens`, `outputTokens` and `costUsd` are measured numbers or `null` if unavailable.
- `findings` lists every retained finding exactly once. Each entry has `file`, `line` (positive integer or `null`), `side` (report `diffSide`, or `null` if absent) and `id`. An independent adjudicator assigns the expected label ID only for the same mechanism and impact, or `null` for an unmatched claim. Keep the actual location even on a wrong anchor.

The command validates split membership, input identity, repeat completeness and the supplied counts. It cannot verify a reviewer's judgment or detect mixed versions from these fields. It counts duplicate valid matches and diagnosis matches with unsupported anchors as false positives. Each control run with at least one retained finding contributes one control alert. Quality, coverage and latency use completed runs. The median averages the middle pair for an even number of runs. Completion rate includes failures, which are listed by PR, repeat and latency. Each usage or cost total stays `null` if any attempt lacks that measurement. No provider or GitHub access is needed.

## Compare paired runs offline

Pass the baseline and candidate arrays together to reproduce a comparison.

```sh
node examples/evaluation/history/score.mjs held-out before.json after.json
```

The top-level `baseline` and `candidate` include all attempts. Compare completion and failures there. The two entries inside `paired` include only PR and repeat pairs completed in both files, regardless of input order. Compare precision, recall, latency and usage there. An empty intersection has zero observations and unavailable rates and measurements. Both files must pass the full input checks, including rows omitted from the paired comparison.

## Separate diagnosis and location

The original `precision` and `recall` stay strict. An extra finding about a separately verified defect still counts as a false positive against the frozen targets. Report the following metrics alongside them to distinguish that discovery from an incorrect claim. Rates with zero denominators stay `null`.

| Metric              | Numerator                                                                                            | Denominator                                   |
| ------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `diagnosisAccuracy` | Retained claims matching a labeled mechanism and impact (`diagnosisMatches`), regardless of location | All retained claims                           |
| `diagnosisRecall`   | Different targets diagnosed per completed run, summed over runs (`diagnosedTargets`)                 | Expected target occurrences in completed runs |
| `fileAccuracy`      | Target diagnoses citing an accepted file (`fileMatches`)                                             | `diagnosisMatches`                            |
| `lineAccuracy`      | Target diagnoses citing an accepted file, new side and exact line (`lineMatches`)                    | `diagnosisMatches`                            |

These accuracy measures count each retained claim, including duplicates. A file-level finding can match the file but cannot match a required line. Diagnosis recall and strict true positives count each target at most once per trial. Rejected provider locations appear only in `rejections`.

For a finding with `id` set to `null`, an independent adjudicator may add an `assessment` with a `kind` and a nonblank `evidence` note. The `unmatched` counts distinguish an independently reproduced defect outside the labels (`verifiedNovel`), insufficient evidence (`unsupported`), a disproved claim (`invalid`) and no assessment (`unclassified`). Keep the observed file and line. The scorer validates the record shape and cannot confirm the evidence.

```json
{
  "id": null,
  "file": "tests/action.test.ts",
  "line": 40,
  "side": "new",
  "assessment": {
    "kind": "verifiedNovel",
    "evidence": "Strict compilation confirmed the missing event field at line 45. See #61."
  }
}
```

To replay the four [first study judgments](run-01/README.md#what-changed) offline, annotate temporary copies. The frozen files stay unchanged. These historical results are for comparison only. Use a fresh held-out set for future changes.

```sh
cd examples/evaluation/history
work=$(mktemp -d)
for split in development held-out
do
  node annotate-run-01.mjs base "$split" > "$work/base.json"
  node annotate-run-01.mjs candidate "$split" > "$work/candidate.json"
  node score.mjs "$split" "$work/base.json" "$work/candidate.json"
done
```
