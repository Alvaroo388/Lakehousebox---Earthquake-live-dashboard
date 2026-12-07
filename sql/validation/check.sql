SET TimeZone = 'UTC';

SELECT count(*) AS historical_rows, count(DISTINCT event_id) AS historical_ids,
       min(event_time) AS first_historical_event, max(event_time) AS last_historical_event,
       min(magnitude) AS historical_minimum
FROM earthquakes.raw.historical_earthquakes;

SELECT count(*) FILTER (WHERE event_id IS NOT NULL) AS raw_observations,
       count(*) FILTER (WHERE event_id IS NULL) AS committed_batches,
       max(batch_as_of) FILTER (WHERE event_id IS NULL) AS latest_cutoff
FROM earthquakes.raw.usgs_observations;

SELECT count(*) AS events, count(DISTINCT event_id) AS unique_events,
       min(event_time) AS first_event, max(event_time) AS last_event,
       min(magnitude) AS minimum_magnitude, max(magnitude) AS maximum_magnitude,
       max(data_as_of) AS data_as_of, max(refresh_at) AS refreshed_at,
       count(*) FILTER (WHERE NOT (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180)
                        OR NOT isfinite(magnitude) OR magnitude < 4.5
                        OR event_time > data_as_of OR event_type <> 'earthquake') AS invalid_events,
       count(*) FILTER (WHERE source = 'usgs_fdsn') AS usgs_events
FROM earthquakes.core.earthquake_events;

SELECT source, count(*) AS events FROM earthquakes.core.earthquake_events GROUP BY source ORDER BY source;
