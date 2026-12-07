-- Retain below-threshold revisions so the core can remove events corrected below M4.5.
WITH request AS MATERIALIZED (
    SELECT date_trunc('second', now()) AS cutoff,
           'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&limit=20000&orderby=time-asc'
           || '&starttime=' || strftime(timezone('UTC', now() - INTERVAL 30 DAY), '%Y-%m-%dT%H:%M:%S')
           || '&endtime=' || strftime(timezone('UTC', now()), '%Y-%m-%dT%H:%M:%S') AS url
),
response AS MATERIALIZED (
    SELECT cutoff, 'active' AS batch_kind, http_get(url || '&minmagnitude=4') AS result FROM request
    UNION ALL
    SELECT cutoff, 'deleted', http_get(url || '&includedeleted=only') FROM request
),
document AS MATERIALIZED (
    SELECT cutoff, batch_kind,
           CASE WHEN result.status = 200 THEN result.body::JSON
                WHEN result.status = 204 AND batch_kind = 'deleted'
                    THEN '{"type":"FeatureCollection","metadata":{"status":200},"features":[]}'::JSON
                ELSE error('USGS returned HTTP ' || result.status) END AS body
    FROM response
),
batch AS MATERIALIZED (
    SELECT cutoff, batch_kind,
           CASE WHEN (body->>'type') = 'FeatureCollection'
                     AND json_type(body, '$.features') = 'ARRAY'
                     AND try_cast(body->>'$.metadata.status' AS INTEGER) = 200
                     AND (body->>'$.metadata.count' IS NULL
                          OR try_cast(body->>'$.metadata.count' AS INTEGER) = json_array_length(body->'features'))
                     AND json_array_length(body->'features') < 20000
                     AND (batch_kind = 'deleted' OR json_array_length(body->'features') > 0)
                THEN from_json(body->'features', '["JSON"]')
                ELSE error('Invalid, empty or truncated USGS batch') END AS features
    FROM document
),
features AS (
    SELECT cutoff, batch_kind, unnest(features) AS feature FROM batch
),
parsed AS (
    SELECT cutoff, batch_kind, feature->>'id' AS event_id,
           (feature->>'$.properties.time')::BIGINT AS origin_ms,
           (feature->>'$.properties.updated')::BIGINT AS revised_ms,
           (feature->>'$.geometry.coordinates[1]')::DOUBLE AS latitude,
           (feature->>'$.geometry.coordinates[0]')::DOUBLE AS longitude,
           (feature->>'$.geometry.coordinates[2]')::DOUBLE AS depth_km,
           (feature->>'$.properties.mag')::DOUBLE AS magnitude,
           feature->>'$.properties.magType' AS magnitude_type,
           feature->>'$.properties.place' AS place,
           feature->>'$.properties.type' AS event_type,
           feature->>'$.geometry.type' AS geometry_type,
           feature->>'$.properties.status' AS status,
           feature->>'$.properties.net' AS network,
           (feature->>'$.properties.tsunami')::INTEGER AS tsunami_code,
           (feature->>'$.properties.sig')::INTEGER AS significance
    FROM features
),
events AS MATERIALIZED (
    SELECT CASE WHEN regexp_full_match(event_id, '[A-Za-z0-9_-]+')
                       AND origin_ms BETWEEN epoch_ms(cutoff - INTERVAL 30 DAY) - 1000 AND epoch_ms(cutoff)
                       AND revised_ms >= origin_ms
                       AND ((batch_kind = 'deleted' AND status = 'deleted')
                            OR (batch_kind = 'active' AND status IS DISTINCT FROM 'deleted'
                                AND geometry_type = 'Point' AND latitude BETWEEN -90 AND 90
                                AND longitude BETWEEN -180 AND 180
                                AND isfinite(magnitude) AND magnitude >= 4 AND event_type IS NOT NULL))
                THEN event_id ELSE error('Invalid USGS event fields') END AS event_id,
           make_timestamptz(origin_ms * 1000) AS event_time,
           make_timestamptz(revised_ms * 1000) AS updated_at,
           latitude, longitude, CASE WHEN isfinite(depth_km) THEN depth_km END AS depth_km,
           magnitude, magnitude_type, place, event_type,
           status, network, CASE tsunami_code WHEN 1 THEN true WHEN 0 THEN false END AS tsunami,
           significance, cutoff AS batch_as_of
    FROM parsed
    -- Some explicit deletion records have an empty ID and cannot be reconciled.
    WHERE batch_kind <> 'deleted' OR nullif(event_id, '') IS NOT NULL
)
SELECT * FROM events
UNION ALL
SELECT NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, cutoff
FROM request
WHERE (SELECT count(features) FROM batch) = 2;
