-- Run from the repository root after preparing .local/usgs-recovery.ndjson.
-- Recovery rows have no batch marker and never advance the published cutoff.
INSERT INTO earthquakes.raw.usgs_observations (
    event_id, event_time, updated_at, latitude, longitude, depth_km, magnitude,
    magnitude_type, place, event_type, status, network, tsunami, significance, batch_as_of, __ingest_ts
)
SELECT event_id, event_time, updated_at, latitude, longitude, depth_km, magnitude,
       magnitude_type, place, event_type, status, network, tsunami, significance, batch_as_of, now()
FROM read_ndjson('.local/usgs-recovery.ndjson', columns = {
    event_id: 'VARCHAR', event_time: 'TIMESTAMPTZ', updated_at: 'TIMESTAMPTZ',
    latitude: 'DOUBLE', longitude: 'DOUBLE', depth_km: 'DOUBLE', magnitude: 'DOUBLE',
    magnitude_type: 'VARCHAR', place: 'VARCHAR', event_type: 'VARCHAR', status: 'VARCHAR',
    network: 'VARCHAR', tsunami: 'BOOLEAN', significance: 'INTEGER', batch_as_of: 'TIMESTAMPTZ'
})
WHERE event_id IS NOT NULL;
