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
