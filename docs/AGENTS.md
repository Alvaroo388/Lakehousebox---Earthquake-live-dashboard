# earthquakes

Global earthquake observations and historical seismic analytics, updated weekly from USGS and initialised from LakehouseBox Public Commons.

## Tables

| Table | Grain |
|---|---|
| `earthquakes.core.earthquake_events` | One current observation per USGS event ID with preferred magnitude at least 4.5. Start here for analysis. |
| `earthquakes.raw.historical_earthquakes` | Initial Public Commons source rows that meet the published threshold. |
| `earthquakes.raw.usgs_observations` | Append log of reported revisions and explicit deletions. A null event ID marks a complete scheduled ingestion batch. |

`event_id` is the USGS logical key. `event_time` is origin time. `updated_at` is the source revision time. `ingested_at` is when the selected revision was written locally or entered the sink batch. `data_as_of` is the most recent validated USGS request cutoff used by consolidation. `refresh_at` is the ingestion timestamp attached to that successful source batch. Timestamps are UTC. Longitude and latitude locate the epicentre in WGS84. `depth_km` measures hypocentre depth in kilometres and can be negative relative to the reference surface.

## Coverage and use

Global coverage begins in January 2000. Query actual first and last occurrence times and the data cutoff. Preferred magnitude can use different scales. Treat comparisons across scales as descriptive. Null USGS tsunami flags mean unavailable, especially in the historical snapshot. A set flag is a USGS product field for an event and carries no warning or prediction.

Weekly origin-time queries look back 30 days. The source task runs on Mondays at 06:00 UTC, followed by consolidation at 06:30 UTC. Exact ID matches and source revision time determine precedence. Explicit deletions with usable IDs, reclassifications and observed magnitude corrections can remove events from the current view. An omitted ID in a response is insufficient evidence of deletion.

```sql
SELECT min(event_time), max(event_time), max(data_as_of), count(*)
FROM earthquakes.core.earthquake_events;

SELECT date_trunc('month', timezone('UTC', event_time)) AS month, count(*) AS events
FROM earthquakes.core.earthquake_events
WHERE magnitude >= 6
GROUP BY 1 ORDER BY 1;
```

Earthquake catalog data are public-domain U.S. Geological Survey Earthquake Hazards Program observations. The initial snapshot was obtained through LakehouseBox Public Commons. Catalog access is restricted.
