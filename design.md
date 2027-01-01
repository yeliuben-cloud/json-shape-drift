# Why compare samples by path?

Suppose one team can inspect yesterday's API response and another team can inspect today's. Neither team should have to send along a customer's order just to find out whether the amount changed from a number to a string.

Use a structural snapshot on each machine, compare them locally and keep the originals in their own environments. Review field names before exchanging snapshots. Some datasets use email addresses or account IDs as keys. A masked report is suitable for reviewing counts without those names, but it still exposes patterns in the data.

## Related projects

These projects informed the workflow. ShapeDelta uses its own reader, path model and rendering code. It has no runtime integration with them.

| Project | Idea worth learning from | Decision in this project |
| --- | --- | --- |
| [jq](https://github.com/jqlang/jq) | Composable JSON processing on the command line. | Accept a stream on either side. Keep reports on stdout and diagnostics on stderr. |
| [jnv](https://github.com/ynqa/jnv) | A tool built around jq for interactive filtering. | Let the same report support a searchable interface and a scriptable command. |
| [JSON Crack](https://github.com/AykutSarac/jsoncrack.com) | Explore structured data visually. | Show field coverage side by side and keep the evidence for a selected path nearby. |
| [quicktype](https://github.com/glideapps/quicktype) | Learn about types from JSON examples. | Count observed types and retain uncertainty when the sample has no items. |
| [jsondiffpatch](https://github.com/benjamine/jsondiffpatch) | Compare concrete objects and create patches. | Pool repeated records when you have no common IDs or need to keep the values local. |

## Representation

A profile is a UTF-8 JSON object with `format` set to `shapedelta-profile/1` and a `fields` array. Each record consists of a `path` array and a `types` map containing only positive counts. Segments are original key strings, with JSON `null` reserved for an array step. The empty path is the root. Its counts must sum to one. Imported records are validated and re-sorted before use.

For example, these two input arrays yield identical snapshots.

```json
[{"id":41,"seat":null},{"id":42}]
```

```json
[{"id":99},{"seat":null,"id":98}]
```

Both have two objects under `$[]`, two numeric `id` fields and one explicit null at `$[].seat`. A scalar value is never required to compute those counts. The reader decodes object keys, checks string escapes and numbers, and discards the value text. In the browser, a raw input is still in local memory during parsing.

For a field `k` under a path `p`, the denominator is the object count at `p`. The numerator is the sum of every observed type at `p.k`. The difference gives the number of objects without that field. A missing key on a previously optional path may be sampling variation. Compare the cohorts before assigning severity.

## Limits of inference

- Correlations between keys are lost. Two samples can have the same counts and very different records.
- Integers and decimals share the JSON number type. Date formats, enum values, lengths and numeric ranges are outside this report.
- The displayed paths are labels for inspection. They are not executable jq filters.
- The report's `F` IDs are stable under filtering for the same comparison. Persist the profiles if you need to recompute a report.
- An empty array gives no evidence about the fields in its elements. Both sides being empty is still inconclusive. The strict exit code includes this case.

The included [SVG](examples/field-map.svg) and [Markdown](examples/review.md) are generated from the same [before](examples/before.json) and [after](examples/after.json) inputs as the browser demo. Both are checked against the current renderer in the tests.
