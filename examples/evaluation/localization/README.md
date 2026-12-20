# Paired localization cases

This set contains two **derived regressions** and two scoped controls across two upstream projects. Each pair uses the source patch of a merged fix. A control applies the fix in its original direction. Its partner reverses the source patch, restoring a known defect. The upstream authors submitted fixes. The reversed changes are synthetic. Neither control establishes that the entire PR is free of unrelated defects.

## Independent evidence

- Python, cases 101 and 102. [more-itertools #659](https://github.com/more-itertools/more-itertools/pull/659/files) added a single-element regression test. [The original report](https://github.com/more-itertools/more-itertools/issues/658) reproduces the extra empty tail when the final split consumes the iterator. In the reversed patch the unconditional yield returns an extra empty list.
- JavaScript, cases 103 and 104. [pretty-bytes #61](https://github.com/sindresorhus/pretty-bytes/pull/61/files) added binary bit tests and corrected binary byte expectations. The old unit selector returns the wrong unit family. Both manifestations count as one defect at the same assignment.

The [manifest](cases.json) records the source revisions, upstream test evidence and acceptable new-side lines. Labels came from the upstream tests and inspection of both source revisions before collection. No upstream code was executed. We checked each input against a separate unified diff of the pinned source blobs. Tests, upstream descriptions and fix titles are excluded from model inputs.

## Reconstruct one input

Use Node and GitHub CLI with read access to the public upstream repositories.

```sh
node examples/evaluation/localization/prepare.mjs 101
```

The command verifies the merge status, base and head revisions, and serialized input digest before emitting a single review input. The `pr` field in the manifest is the **case ID**. The input retains the real `upstreamPr` number for both directions. Each pair shares a neutral title and an empty body. Use the case ID for scoring. Keep directions and labels outside model requests.

Keep both directions of each pair together. Use separate requests without conversation history. Compare identical input bytes, provider settings and repetition counts across versions. Measure only the first experiment on these pairs as fresh evaluation. Use new cases for subsequent tuning decisions. The cases are correlated, unusually small and too few to estimate general accuracy.

[The first comparison](run-01/README.md) used this set. It is now historical data.
