# Earthquake Observatory

**Global seismic intelligence powered by LakehouseBox.**

Explore worldwide M4.5+ earthquake observations, compare historical activity and inspect individual USGS event revisions. Earthquake Observatory uses managed Apache Iceberg tables, weekly LakehouseBox Scheduled SQL and DuckDB running in a private browser Artifact.

![LakehouseBox](https://img.shields.io/badge/LakehouseBox-private%20artifact-245482)
![Apache Iceberg](https://img.shields.io/badge/Apache%20Iceberg-v2-5B84BE)
![DuckDB](https://img.shields.io/badge/DuckDB-2.0-FFE45C)
![USGS](https://img.shields.io/badge/USGS-FDSN%20catalog-417C61)

![Earthquake Observatory's populated worldwide seismic map, clustered epicentres and recent USGS events](docs/images/seismic-map.jpg)

## Dashboard

- Pan and zoom the global seismic map, inspect clusters and apply a viewport filter to the dashboard.
- Compare complete UTC weeks and inspect time series, magnitude and depth distributions, geographic bands and leading events.
- Filter by date, magnitude and depth. Search and sort the event explorer, inspect origin details and export all filtered results as CSV.
- Review the observed coverage, ingestion timestamp and latest earthquake. Relative date filters use the last reliable data cutoff.

[View the historical analytics screenshot](docs/images/historical-analytics.jpg)

## Architecture

```mermaid
flowchart LR
    Commons["Public Commons<br/>Historical USGS observations"] --> Bootstrap["DuckDB bootstrap"]
    Bootstrap --> Historical[("Iceberg<br/>Historical snapshot")]
    USGS["USGS FDSN API<br/>Active revisions and explicit removals"] --> Source["Scheduled SQL<br/>Monday 06:00 UTC"]
    Source --> Raw[("Iceberg<br/>USGS append log")]
    Historical --> Combine["Scheduled SQL<br/>Monday 06:30 UTC"]
    Raw --> Combine
    Combine --> Core[("Iceberg<br/>Current earthquake events")]
    Core --> Browser["DuckDB-WASM<br/>Private LakehouseBox Artifact"]
```

LakehouseBox manages storage, table metadata, scheduled ingestion and private hosting. The Iceberg REST catalog keeps Parquet storage separate from compute. Numbered SQL migrations and declarative configuration make the schema and refresh tasks reproducible. The native Artifact runtime queries the catalog with each viewer's permissions.

The weekly source job requests a 30-day overlap. A second job validates a recent committed batch, selects the latest revision per event ID and atomically replaces the core table. Frontend queries operate on the core and transfer aggregates or bounded record pages to JavaScript.

## Coverage and sources

The initial Public Commons import contributed **189,014 M4.5+ records** beginning on **January 1, 2000 UTC**. Data come from the U.S. Geological Survey Earthquake Hazards Program. USGS source data and the bundled Natural Earth geographic data are public domain. [Source provenance and notices](docs/DATA_SOURCES.md)

The private catalog and Artifact are deployed on LakehouseBox. Access requires sign-in and the appropriate grant. Observations can be revised after publication. This dashboard is for historical analysis and does not provide real-time observations, predictions or emergency warnings.

## Repository

| Path | Purpose |
|---|---|
| `artifact/page/` | Native Artifact frontend, prepared analytical queries and bundled coastline |
| `sql/` | Iceberg migrations, historical bootstrap and recovery, ingestion, consolidation and validation |
| `lakehousebox.yaml` | Private catalog settings, schedules and catalog documentation |
| `tools/` and `tests/` | Bounded source recovery and DuckDB validation |
| `docs/` | Architecture, data model, source provenance and operational procedures |

Use the official LakehouseBox CLI and DuckDB 2.0.1 to provision and validate the catalog. Node.js 24 runs the repository checks. GitHub Actions validates code and SQL with local fixtures and requires no production credentials. [Deployment and recovery](docs/DEPLOYMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md)
