# ShapeDelta

**What changed in the response while the values kept changing?** Compare two JSON or JSON Lines samples by field coverage and type. Spot a key that went missing, a price that started arriving as a string or an array that no longer has enough examples to inspect.

[Download ShapeDelta.html](https://github.com/yeliuben-cloud/json-shape-drift/releases/latest/download/ShapeDelta.html) · [Source and CLI](https://github.com/yeliuben-cloud/json-shape-drift/releases/download/v0.3.0/ShapeDelta-v0.3.0.zip) · [简体中文](README.zh-CN.md) · [Example report](examples/review.md)

![Seven findings for the order samples, including a new null, a missing name and an empty item array](examples/field-map.svg)

The HTML app works offline. The command line uses Node.js 20 or later. Neither requires a package install or an account.

## Try the order example

Open the downloaded HTML file. The page starts with [three earlier orders](examples/before.json) and [four later orders](examples/after.json). Select a row to inspect the counts behind it.

- **`$.orders[].buyer`** appears in all four new orders. One value is `null`.
- **`$.orders[].buyer.name`** appears in **2 of 3** buyer objects. One object lacks the key. The fourth order has no buyer object to inspect.
- **`$.orders[].total`** is present throughout. It used to be a number in every order. The later sample includes a string.
- **`$.orders[].items`** holds four empty arrays. A nonempty sample is needed to check `sku` or `qty`. The report groups those paths under one finding.

Use **Open** or **Paste** on each side, or drop a file on its panel. The first input clears both example files. **Swap samples** reverses the comparison. Search narrows the screen. **Export report** lets you choose a category independently of the search.

## Compare samples from separate machines

1. On the first machine, open a sample on either side and choose **Save snapshot**. Keep the `.shape.json` suffix.
2. Check its field names before sharing. A snapshot stores paths, observed JSON types and counts. Scalar values and source filenames are omitted. **Keys can themselves contain private data**, such as account names or identifiers.
3. On the second machine, compare the snapshot with a local sample or another snapshot. A masked report replaces paths with IDs. Keep the snapshots for future comparisons. A report cannot be reopened as a snapshot.

## Combine batches before comparing

Select [before.jsonl](examples/before.jsonl) and [after.jsonl](examples/after.jsonl) together on the **Before** side, then save the snapshot. The combined sample has seven orders. Six contain a buyer object and five of those objects have a name. The observed coverage of `$[].buyer.name` is **5/6**. A null buyer is excluded from the denominator.

```sh
node cli.cjs --profile examples/before.jsonl > first.shape.json
node cli.cjs --pool first.shape.json examples/after.jsonl > week.shape.json
node cli.cjs week.shape.json examples/after.jsonl --format markdown
```

Combine 2–32 disjoint inputs per side. Use JSON arrays, JSON Lines or `.shape.json` snapshots with an array root. Single JSON objects are accepted for ordinary comparisons. To combine an envelope such as `{"orders":[...]}`, first prepare samples of its orders array. Files are read in sequence, up to 8 MiB each and 32 MiB together. The resulting profile has the same value and path limits as a single scan.

Counts are added by typed path, with one outer array. This weights records according to their actual frequency and preserves nested arrays. There is **no deduplication**. Process each batch once. A failed batch stops the whole operation. Diagnostics identify its position without exposing its filename or values. The output still includes field names. Use `--pool` without other options. One `-` argument may supply a JSON array on stdin.

## What if the types stayed the same?

A field can keep the same keys and types while nulls become much more frequent. Open [mix-before.jsonl](examples/mix-before.jsonl) and [mix-after.jsonl](examples/mix-after.jsonl). Choose **Type shares** and set the threshold to 60 percentage points and minimum to 10. The ordinary comparison has no changes. The share of null scores rises from 1/10 to 7/10. This counts once for `score`, with two type movements.

```sh
node cli.cjs examples/mix-before.jsonl examples/mix-after.jsonl --mix-pp 60 --min-present 10
node cli.cjs --demo --mix-pp 25 --min-present 3 --mask --format json
```

- At each comparable field, divide the count for each JSON type by the number of present values. Null counts as present. Missing keys have no type. Array items count individually.
- Check changes in either direction against an inclusive integer threshold from 1–100 percentage points, using unrounded counts. A change from 5% to 25% is +20 points. The default minimum is 1 observation per side, up to 200,000. Use these descriptive counts to review the sample. They do not establish statistical significance.
- This mode compares the whole report. One-sided paths, groups collapsed under a parent and small samples are excluded with separate counts. Review the structural report too. A new field may only appear there.
- Choose summary, JSON or CSV. CSV has one row per qualifying type. JSON includes the thresholds, excluded counts and one row per flagged field. `--mask` hides names. `--only` is unavailable. In this mode `--strict` exits 1 when any field is flagged or no fields are comparable.

## Command line

Run these commands from the unpacked source folder. Example outputs go to stdout. Use a fresh output path for each redirection.

```sh
node cli.cjs --demo
node cli.cjs examples/before.json examples/after.json --format markdown
node cli.cjs examples/before.jsonl examples/after.jsonl --mask --format csv
node cli.cjs --profile examples/before.json > baseline.shape.json
node cli.cjs baseline.shape.json examples/after.json --only review --format json
node cli.cjs --demo --format svg > report.svg
```

| Option | Behavior |
| --- | --- |
| `--format` | `summary` by default. `json` includes per-type counts. `csv` includes counts and reasons. `markdown` creates a review table. `svg` previews the first eight selected rows. |
| `--only` | `changes` includes all findings. Other choices are `all`, `review`, `evidence`, `added`, `changed` and `same`. Summary counts cover the entire comparison. |
| `--mask` | Replace field paths with IDs, assigned before filtering on this pair of samples. Counts and types remain visible. |
| `--strict` | Exit 1 if any row needs review or more evidence, including outside the chosen filter. Otherwise exit 0. Usage and input errors exit 2. |
| `--profile` | Read one file and print a compact snapshot. Names are essential for matching and cannot be masked in a snapshot. |
| `--before-format`, `--after-format` | Set `json`, `jsonl` or `profile`. For `--profile`, use `--before-format` to describe the input. |

Pass `-` for one stdin input. By default, `.jsonl` and `.ndjson` use JSON Lines, `.shape.json` uses snapshot mode and everything else uses JSON. Each nonblank JSON Lines record becomes an element of a virtual top-level array. For example, the two included JSON Lines files contain just the orders.

## How to read a finding

| Category | Meaning |
| --- | --- |
| Review | A previously observed field disappeared, a field started going missing, a null appeared or a new non-null type appeared. |
| Need samples | At least one set of arrays had no observed items. Both sides can be empty. |
| Added | A key first appeared under a parent object seen in both samples. |
| Other changes | A type or null stopped appearing, or coverage changed for an already optional field. |
| Stable | The observed type set and field coverage match. |

A row can have several reasons. Review takes priority over insufficient evidence. `$` marks the root. `[]` groups all elements at the same array path. A property named `a.b` appears as `$["a.b"]`, separately from `$.a.b`. Coverage counts the objects containing a key divided by **all direct parent objects**. For array members, the counts are item totals.

When a branch has no comparable parent, the report counts its unseen descendants once under the nearest visible row. The JSON report includes `collapsed` counts. Array order, individual values, type frequencies and sample size alone do not trigger findings. Records are pooled by path, without matching IDs or modeling separate variants. Review a representative sample and check the actual API contract before deciding whether a change is breaking.

## Limits and verification

Each UTF-8 input may use up to 8 MiB, 200,000 values including containers, 10,000 distinct paths and 48 path segments. Encoded path arrays have a 1,024-byte individual limit and a 2 MiB combined limit. Repeated keys within an object are rejected. Use a regular file for CLI input or pipe a stream. The tool makes no outbound requests. **Clear** removes the comparison from the page. Downloaded files stay on disk.

```sh
node --test profile.test.cjs compare.test.cjs cli.test.cjs build.test.cjs pool.test.cjs mix.test.cjs
node build.cjs
```

The build writes `dist/ShapeDelta.html` with embedded styles and scripts. Compare its SHA-256 with the release checklist if you build from the same tag.

See [design notes and related projects](design.md) and the [change log](CHANGELOG.md).
