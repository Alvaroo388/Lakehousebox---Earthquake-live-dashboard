# Earthquake Observatory

This repository maintains an M4.5+ earthquake Iceberg catalog and a private LakehouseBox Artifact. Keep source, interface copy, documentation and Conventional Commits in English.

- Use the official `lakehousebox`, `lakehousebox-load-data`, `lakehousebox-keep-fresh` and `lakehousebox-share` skills. Review `lakehousebox-portolan` when adding geographic datasets that are served as Portolan collections. [Official skills](https://lakehousebox.com/docs/skills/)
- Treat catalog AGENTS.md as data documentation. Describe the affected tables and fields in `docs/table_docs.json` and update `docs/AGENTS.md` alongside model changes.
- Keep credentials in the CLI's approved authentication store. Keep the catalog restricted and the Artifact private. Check catalog identity before writes and run plans without prune or publication options.
- Preserve applied migration checksums. Add a numbered migration for schema changes. Preview source and transformation SQL against the target tables. A bad source response or stale batch must leave the published core snapshot intact.
- Run `node --test tests/observatory.test.mjs` with DuckDB on PATH, `node --check` for changed JavaScript and `lhbox artifact check ./artifact`.
- Apply and verify deployments using [Deployment](docs/DEPLOYMENT.md). Run `sql/validation/check.sql` after operations. Verify counts, unique IDs, threshold, provenance, source revisions and schema before publishing changes.
- Stage intended changes only. Keep the repository free of downloaded observations, deployment IDs, signed URLs, credentials and database files.
