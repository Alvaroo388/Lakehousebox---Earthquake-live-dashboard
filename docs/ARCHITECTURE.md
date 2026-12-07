# Architecture

LakehouseBox keeps the Apache Iceberg tables and Parquet files privately. DuckDB performs the initial copy, managed SQL evaluates scheduled writes, and DuckDB-WASM queries Iceberg in the signed-in viewer's browser. The service supplies the reader authorization. The frontend stores no key or earthquake dataset.

## Refresh and consistency

1. The bootstrap inserts eligible Public Commons rows in one commit after checking that the historical destination is empty. Run it with a single writer.
2. The weekly source sink fetches the last 30 days of USGS events at M4.0+ and separately fetches explicit removals over the same origin-time window. Both responses must pass validation. It appends observations and a batch marker together. Repeated raw rows preserve source history.
3. The second sink runs 30 minutes later. It requires a batch marker from the previous three hours and ranks versions by USGS revision time, source precedence, removal status, ingestion timestamp and deterministic field ordering. It excludes removals, reclassifications and magnitudes below 4.5 after ranking. LakehouseBox replaces the core table atomically and refuses replacements below 185,000 rows as a second continuity guard.
4. The Artifact uses prepared statements against the canonical Iceberg table. The dashboard aggregates by time bucket, equal longitude bands and magnitude or depth bands. It clusters map points in longitude-latitude cells whose size follows zoom, with antimeridian-aware viewport filters. The explorer uses ordered pages, and export uses bounded CSV batches with spreadsheet-formula protection.

The two tasks use the free plan's two Scheduled SQL slots. LakehouseBox supports schedule offsets for dependent sinks. The batch gate prevents a replacement from the previous week's ingest after a source failure, and the dated marker keeps the cutoff visible even when the most recent event is older. Operators can check execution history through the sink commands. The dashboard shows catalog-derived freshness which remains visible when a run fails.

## Performance and scope

The unpartitioned core is approximately 189,000 rows and an 8.4 MB Parquet batch at launch. Migrations use Iceberg format version 2 for replace-mode support. The map receives spatial sums or clustered positions, not historical rows. The scatter plot reads up to 450 deterministically sampled events. The export path reads filtered rows in 4,000-row pages and splits CSVs before the Artifact download limit. The bundled Natural Earth coastline needs no tile service.

Run history is accessible to operators in LakehouseBox. The Artifact shows the batch read by its current core snapshot. Viewer access to catalog data follows LakehouseBox permissions. [Artifacts documentation](https://lakehousebox.com/docs/artifacts/) · [Scheduled SQL documentation](https://lakehousebox.com/docs/scheduled-sql/)
