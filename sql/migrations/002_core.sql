CREATE SCHEMA IF NOT EXISTS earthquakes.core;

-- lhbox: format-version=2
CREATE TABLE IF NOT EXISTS earthquakes.core.earthquake_events (
    event_id VARCHAR NOT NULL,
    event_time TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ,
    ingested_at TIMESTAMPTZ NOT NULL,
    latitude DOUBLE NOT NULL,
    longitude DOUBLE NOT NULL,
    depth_km DOUBLE,
    magnitude DOUBLE NOT NULL,
    magnitude_type VARCHAR,
    place VARCHAR,
    event_type VARCHAR NOT NULL,
    status VARCHAR,
    network VARCHAR,
    tsunami BOOLEAN,
    significance INTEGER,
    source VARCHAR NOT NULL,
    source_url VARCHAR NOT NULL,
    data_as_of TIMESTAMPTZ NOT NULL,
    refresh_at TIMESTAMPTZ NOT NULL
);
