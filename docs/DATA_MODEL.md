# Data model

The core table has one row per `event_id`. Iceberg does not enforce this key. Scheduled SQL ranks observations and the validation query checks uniqueness. Historical raw data uses the columns below except `tsunami`, `significance`, `source`, `source_url`, `data_as_of` and `refresh_at`.

| Core column | DuckDB type | Nullable | Meaning |
|---|---|---|---|
| `event_id` | VARCHAR | No | USGS preferred event identifier. |
| `event_time` | TIMESTAMPTZ | No | UTC earthquake origin time. |
| `updated_at` | TIMESTAMPTZ | Yes | UTC timestamp of the last source revision. |
| `ingested_at` | TIMESTAMPTZ | No | UTC timestamp assigned to the selected source row at ingest. |
| `latitude` | DOUBLE | No | WGS84 epicentre latitude in decimal degrees, −90 to +90. |
| `longitude` | DOUBLE | No | WGS84 epicentre longitude in decimal degrees, −180 to +180. |
| `depth_km` | DOUBLE | Yes | Hypocentre depth in kilometres. Negative values may reflect the reference surface. |
| `magnitude` | DOUBLE | No | USGS preferred magnitude, M4.5 or greater. |
| `magnitude_type` | VARCHAR | Yes | Preferred magnitude scale, for example `mww` or `mb`. |
| `place` | VARCHAR | Yes | USGS human-readable place description. |
| `event_type` | VARCHAR | No | `earthquake` in the core. |
| `status` | VARCHAR | Yes | USGS review status, normally `automatic` or `reviewed`. |
| `network` | VARCHAR | Yes | Contributing USGS network code. |
| `tsunami` | BOOLEAN | Yes | USGS tsunami flag where supplied. Historical records use null. |
| `significance` | INTEGER | Yes | USGS event significance score where supplied. |
| `source` | VARCHAR | No | `commons_usgs` for the historical snapshot or `usgs_fdsn` for the direct feed. |
| `source_url` | VARCHAR | No | Official USGS event page based on the validated identifier. |
| `data_as_of` | TIMESTAMPTZ | No | UTC end of the source request used by the current core generation. |
| `refresh_at` | TIMESTAMPTZ | No | UTC ingestion timestamp carried by its committed batch marker. |
| `__ingest_ts` | TIMESTAMPTZ | Platform-managed | LakehouseBox adds this field to sink targets. It records ingest time and is distinct from the final commit timestamp in sink history. |

The raw weekly table stores the source fields with a required `batch_as_of` request cutoff and the platform's `__ingest_ts`. Its source fields are optional to represent explicit deletion records and batch markers. A marker has only `batch_as_of` and the platform timestamp. Detail views preserve missing optional fields. Raw rows recorded by manual recovery include a real event ID and cannot advance the published cutoff.
