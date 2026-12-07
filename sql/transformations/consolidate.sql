-- A committed marker and its observations arrive in the same append snapshot.
WITH latest_batch AS (
    SELECT max(batch_as_of) AS data_as_of, arg_max(__ingest_ts, batch_as_of ORDER BY __ingest_ts DESC) AS refresh_at
    FROM earthquakes.raw.usgs_observations
    WHERE event_id IS NULL
),
versions AS (
    SELECT event_id, event_time, updated_at, ingested_at, latitude, longitude,
           depth_km, magnitude, magnitude_type, place, event_type, status, network,
           NULL::BOOLEAN AS tsunami, NULL::INTEGER AS significance, 'commons_usgs' AS source
    FROM earthquakes.raw.historical_earthquakes
    UNION ALL
    SELECT event_id, event_time, updated_at, __ingest_ts, latitude, longitude,
           depth_km, magnitude, magnitude_type, place, event_type, status, network,
           tsunami, significance, 'usgs_fdsn'
    FROM earthquakes.raw.usgs_observations
    WHERE event_id IS NOT NULL
),
current_events AS (
    SELECT *
    FROM versions
    WHERE regexp_full_match(event_id, '[A-Za-z0-9_-]+')
      AND event_time >= TIMESTAMPTZ '2000-01-01 00:00:00+00'
      AND (status = 'deleted' OR (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180
           AND isfinite(magnitude)))
    QUALIFY row_number() OVER (
        PARTITION BY event_id
        ORDER BY updated_at DESC NULLS LAST, source DESC, (status = 'deleted') DESC NULLS LAST,
                 ingested_at DESC, event_time DESC,
                 magnitude DESC, latitude, longitude, depth_km, magnitude_type, place,
                 event_type, status, network, tsunami, significance
    ) = 1
)
SELECT event_id, event_time, updated_at, ingested_at, latitude, longitude, depth_km,
       magnitude, magnitude_type, place, event_type, status, network, tsunami, significance, source,
       'https://earthquake.usgs.gov/earthquakes/eventpage/' || event_id AS source_url,
       data_as_of, refresh_at
FROM current_events CROSS JOIN latest_batch
WHERE event_type = 'earthquake' AND status IS DISTINCT FROM 'deleted' AND magnitude >= 4.5
  AND CASE WHEN data_as_of >= now() - INTERVAL 3 HOUR AND refresh_at IS NOT NULL THEN true
           ELSE error('A fresh committed USGS batch is required before consolidation') END
ORDER BY event_time, event_id;
