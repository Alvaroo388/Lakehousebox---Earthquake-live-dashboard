CREATE SCHEMA IF NOT EXISTS earthquakes.raw;

-- lhbox: format-version=2
CREATE TABLE IF NOT EXISTS earthquakes.raw.historical_earthquakes (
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
    network VARCHAR
);

-- lhbox: format-version=2
CREATE TABLE IF NOT EXISTS earthquakes.raw.usgs_observations (
    event_id VARCHAR,
    event_time TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    latitude DOUBLE,
    longitude DOUBLE,
    depth_km DOUBLE,
    magnitude DOUBLE,
    magnitude_type VARCHAR,
    place VARCHAR,
    event_type VARCHAR,
    status VARCHAR,
    network VARCHAR,
    tsunami BOOLEAN,
    significance INTEGER,
    batch_as_of TIMESTAMPTZ NOT NULL
);
