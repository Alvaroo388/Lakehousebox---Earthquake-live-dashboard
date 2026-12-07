# Deployment and recovery

## Requirements

Use the official LakehouseBox CLI, a verified personal account with catalog write access, DuckDB 2.0.1 with the Iceberg and HTTPFS extensions, two Scheduled SQL slots, Node.js 24 for tests and Python 3.11+ for recovery. The existing official CLI zipapp also runs on Windows as `py path/to/lhbox` with DuckDB on PATH. Resolve any prompts through the official login flow. [Agent setup](https://lakehousebox.com/docs/agent-setup/)

## Provision and populate

1. Run `lhbox org list`, `lhbox catalog list` and `lhbox usage` to confirm the intended personal organisation, catalog name and headroom.
2. Create the catalog with `lhbox catalog create earthquakes --access restricted --default-format-version 2` when absent. Verify `public: false` and restricted organisation access using `lhbox catalog get earthquakes`. Run `lhbox doctor --catalog earthquakes`.
3. Run `lhbox migrate --catalog earthquakes --dry-run` and inspect the planned schema. Apply with `lhbox migrate --catalog earthquakes`.
4. Inspect the Public Commons table with `lhbox duckdb --catalog commons/pubdata` and `DESCRIBE commons_pubdata.environment.earthquakes`. Compare eligible IDs and coverage, then use `lhbox duckdb --catalog earthquakes -- -bail -f sql/bootstrap/commons.sql`. Repeat only with one bootstrap writer. The empty-table guard prevents another historical append.
5. On a new deployment, create the source sink first and keep it paused during the first validation. Use a temporary copy of `lakehousebox.yaml` in the repository root with only `usgs_weekly` declared and set `paused: true`. Preview the source query and review `lhbox plan -f <temporary-file>` before applying. Run the new sink manually with `lhbox sink run <source-sink-id> --wait`. Obtain sink IDs from `lhbox sink list --catalog earthquakes`.
6. With a fresh source batch, preview `lhbox sink preview --catalog earthquakes --table core.earthquake_events --sql @sql/transformations/consolidate.sql`. On initial deployment use the temporary file with both sinks paused, review the plan, apply and manually run the consolidation sink. Run `lhbox duckdb --catalog earthquakes -- -bail -f sql/validation/check.sql` from a new session.
7. Review `lhbox plan -f lakehousebox.yaml`, then `lhbox apply -f lakehousebox.yaml -m "Enable reviewed weekly earthquake refresh"` after validation. The checked-in configuration enables both schedules and catalog documentation. Verify the next UTC slots with `lhbox sink get <sink-id>`. Keep the committed configuration and applied migration checksums in sync.

## Publish the Artifact

```sh
node --test tests/observatory.test.mjs
lhbox artifact check ./artifact
lhbox artifact publish ./artifact --title "Earthquake Observatory" --catalog earthquakes
lhbox artifact check <artifact-id>
```

New Artifacts start private. Keep private sharing and verify the Artifact and catalog privacy independently. For updates, reuse the existing Artifact ID with `--artifact` or the ignored `artifact/artifact.json` created by the CLI. Keep deployment-specific metadata outside Git. Test the signed-in page, check the sign-in requirement in an isolated session and keep application screenshots free of account details.

## Recover a missing refresh or older revisions

Use `lhbox sink runs <sink-id>` to determine whether the execution finished or the batch is still waiting for its commit. If the run's command times out with a stored batch, inspect the run until it commits before rerunning. For a missed slot within 30 days, run the source sink, wait for the committed result, and then run consolidation.

For a longer gap, choose a start date before the previous successful cutoff and an end date within the new rolling window. For older revisions, bound the window by origin date and use `--updated-after` with the last reconciliation time. The recovery utility uses the USGS count endpoint, subdivides windows before reaching the record cap, checks response counts and stages files locally. Both origin-time boundaries are inclusive.

```sh
python tools/recover_usgs.py --start 2026-10-01T00:00:00Z --end 2026-10-31T23:59:59Z --output .local/usgs-recovery.ndjson
lhbox duckdb --catalog earthquakes -- -bail -f sql/bootstrap/recovery.sql
lhbox sink run <source-sink-id> --wait
lhbox sink run <consolidation-sink-id> --wait
lhbox duckdb --catalog earthquakes -- -bail -f sql/validation/check.sql
```

Use a new output file for each recovery, review the row count, and use `.local/usgs-recovery.ndjson` as the input to the append script. Pause schedules during recovery if they could overlap the append window. Restore them via the reviewed configuration after validation. Repeated recovery rows can exist in raw, while core keeps one version per ID. The recovery tool rejects incomplete responses, and the append preserves freshness until a scheduled-source batch and a successful consolidation have materialised.
