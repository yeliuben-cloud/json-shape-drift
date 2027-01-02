# Changes

## 0.3.0 · 2027-01-02

- Compare per-type shares even when both samples have the same types. Show the observed denominators and separately count small and one-sided samples.
- Include a null-share example, masked JSON and CSV, and an optional strict check with inclusive percentage-point thresholds.

## 0.2.0 · 2027-01-01

- Pool disjoint JSON arrays, JSON Lines files and array snapshots on either side of a comparison or from `--pool`. Save the result in the existing snapshot format.
- Bound input counts, total bytes, observations and unique paths. Check aggregate counts against direct scans of 100 seeded partitions.

## 0.1.0 · 2027-01-01

- Compare JSON, JSON Lines and portable structural snapshots in the browser and CLI.
- Count missing keys separately from explicit nulls. Pool array members by path, flag empty samples and group missing descendants.
- Include English and Simplified Chinese interfaces, local drag and drop, path search and comparison reversal.
- Export JSON, CSV, Markdown and bounded SVG previews with optional field masking. Include a reproducible order example.
