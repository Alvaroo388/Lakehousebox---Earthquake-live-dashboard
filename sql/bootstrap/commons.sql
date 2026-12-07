LOAD httpfs;
LOAD iceberg;
ATTACH 'commons/pubdata' AS commons_pubdata (
    TYPE iceberg, URI 'https://public-catalog.lakehousebox.com', AUTHORIZATION_TYPE 'none'
);

-- A single Iceberg commit. Run with only one bootstrap writer.
INSERT INTO earthquakes.raw.historical_earthquakes (
    event_id, event_time, updated_at, ingested_at, latitude, longitude, depth_km,
    magnitude, magnitude_type, place, event_type, status, network
)
SELECT event_id, event_time, updated_at, now(), latitude, longitude, depth_km,
       magnitude, magnitude_type, place, event_type, status, network
FROM commons_pubdata.environment.earthquakes
WHERE regexp_full_match(event_id, '[A-Za-z0-9_-]+')
  AND event_time >= TIMESTAMPTZ '2000-01-01 00:00:00+00'
  AND event_type = 'earthquake'
  AND isfinite(magnitude) AND magnitude >= 4.5
  AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180
  AND NOT EXISTS (SELECT 1 FROM earthquakes.raw.historical_earthquakes)
ORDER BY event_time, event_id;
