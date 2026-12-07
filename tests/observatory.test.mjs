import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as app from '../artifact/page/queries.js';
import { unwrapRing } from '../artifact/page/map.js';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const fixture = `
ATTACH ':memory:' AS earthquakes;
SET TimeZone = 'UTC';
${read('sql/migrations/001_raw.sql')}
${read('sql/migrations/002_core.sql')}
ALTER TABLE earthquakes.raw.usgs_observations ADD COLUMN __ingest_ts TIMESTAMPTZ;

INSERT INTO earthquakes.raw.historical_earthquakes
    (event_id,event_time,updated_at,ingested_at,latitude,longitude,magnitude,event_type,place)
VALUES
    ('west','2026-03-03T08:00:00Z','2026-03-03T09:00:00Z',now(),1,-178,6.2,'earthquake','West island'),
    ('east','2026-03-02T08:00:00Z','2026-03-02T09:00:00Z',now(),1,178,4.6,'earthquake','East island'),
    ('past','2026-02-25T08:00:00Z','2026-02-25T09:00:00Z',now(),0,0,5.2,'earthquake','Older event'),
    ('lowered','2026-03-01T08:00:00Z','2026-03-01T09:00:00Z',now(),0,0,4.5,'earthquake','Corrected event'),
    ('removed','2026-03-03T10:00:00Z','2026-03-03T11:00:00Z',now(),1,178,7,'earthquake','Deleted event');

INSERT INTO earthquakes.raw.usgs_observations
    (event_id,event_time,updated_at,latitude,longitude,depth_km,magnitude,event_type,status,place,batch_as_of,__ingest_ts)
VALUES
    ('west','2026-03-03T08:00:00Z','2026-03-04T00:00:00Z',2,-177,400,6.6,'earthquake','reviewed','West island',now(),now()),
    ('west','2026-03-03T08:00:00Z','2026-03-04T00:00:00Z',2,-177,400,6.6,'earthquake','reviewed','West island',now(),now()),
    ('west','2026-03-03T08:00:00Z','2026-03-03T10:00:00Z',3,-177,200,7,'earthquake','reviewed','West island',now(),now()),
    ('lowered','2026-03-01T08:00:00Z','2026-03-02T00:00:00Z',0,0,3,4.4,'earthquake','reviewed','Corrected event',now(),now()),
    ('removed','2026-03-03T10:00:00Z','2026-03-04T00:00:00Z',NULL,NULL,NULL,NULL,NULL,'deleted',NULL,now(),now()),
    (NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,now(),now());
`;
const consolidate = read('sql/transformations/consolidate.sql');
const sqlValue = value => value == null ? 'NULL' : typeof value === 'number' ? String(value) : "'" + value.replaceAll("'", "''") + "'";

function run(sql) {
    return spawnSync(process.env.DUCKDB || 'duckdb', ['-batch', '-bail', '-json'], {
        input: fixture + sql,
        encoding: 'utf8',
        maxBuffer: 8 * 1024 * 1024
    });
}

function parse(result) {
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim() ? JSON.parse(result.stdout) : [];
}

const cutoff = { first_event: '2026-02-25T08:00:00Z', data_as_of: '2026-03-05T00:00:00Z' };
const filters = { start: '2026-03-01T00:00:00Z', end: cutoff.data_as_of, minimum: 4.5 };
function query(sql, params = []) {
    const statement = params.length
        ? `PREPARE dashboard_query AS ${sql}; EXECUTE dashboard_query (${params.map(sqlValue).join(',')});`
        : sql + ';';
    return parse(run(`INSERT INTO earthquakes.core.earthquake_events ${consolidate}\n${statement}`));
}

test('core keeps the newest revision, preserves history, and applies explicit removals and threshold corrections', () => {
    const rows = parse(run(consolidate));
    assert.deepEqual(rows.map(row => row.event_id), ['past', 'east', 'west']);
    assert.equal(rows[2].magnitude, 6.6);
    assert.equal(rows[2].latitude, 2);
    assert.equal(rows[2].depth_km, 400);
    assert.equal(rows[2].source, 'usgs_fdsn');
    assert.equal(rows[0].tsunami, null);
});

test('a stale batch cannot replace a successful core snapshot', () => {
    const seed = `INSERT INTO earthquakes.core.earthquake_events ${consolidate}`;
    const result = run(`${seed}
        UPDATE earthquakes.raw.usgs_observations SET batch_as_of = now() - INTERVAL 4 HOUR;
        ${consolidate}`);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /fresh committed USGS batch/);
});

test('shared filters split the dateline and preserve nulls unless a depth filter is active', () => {
    const extent = { west: 170, east: -170, north: 5, south: -5 };
    const [window] = app.overview(query, { ...filters, extent });
    assert.equal(window.events, 2);
    assert.equal(window.major, 1);
    assert.equal(window.mean_depth, 400);
    assert.equal(app.overview(query, { ...filters, extent, deep: 500 })[0].events, 1);
    assert.equal(app.mapEvents(query, filters, extent, 5).reduce((sum, row) => sum + row.events, 0), 2);
});

test('comparison uses equal complete UTC weeks and the preceding selected interval', () => {
    const [row] = app.periods(query, filters, '2026-03-09T00:00:00Z', '2026-03-02T00:00:00Z',
        '2026-02-23T00:00:00Z', '2026-02-25T00:00:00Z');
    assert.deepEqual(row, { week_recent: 2, week_previous: 1, selection_recent: 2, selection_previous: 1 });
});

test('charts zero-fill days, split distributions, and use only known depths for scatter', () => {
    assert.deepEqual(app.timeline(query, filters, 'day', cutoff).map(row => row.events), [0, 1, 1, 0]);
    const groups = app.distributions(query, filters);
    for (const series of ['magnitude', 'depth', 'region']) {
        assert.equal(groups.filter(row => row.series === series).reduce((sum, row) => sum + row.events, 0), 2);
    }
    assert.equal(app.scatter(query, filters)[0].event_id, 'west');
});

test('search literals cannot alter prepared SQL and explorer pagination is deterministic', () => {
    assert.equal(app.eventCount(query, filters, "' OR 1 = 1 --")[0].events, 0);
    assert.equal(app.eventCount(query, filters, 'ISLAND')[0].events, 2);
    assert.equal(app.eventRows(query, filters, { sort: 'strongest', limit: 1 })[0].event_id, 'west');
    assert.equal(app.eventRows(query, filters, { limit: 1, offset: 1 })[0].event_id, 'east');
    assert.equal(app.eventDetails(query, 'east')[0].depth_km, null);
});

test('filter buttons work in the Artifact sandbox and do not shadow form methods', () => {
    const markup = read('artifact/page/index.html');
    const form = markup.match(/<form id="filters"[\s\S]*?<\/form>/)[0];
    assert.match(form, /id="apply-filters" type="button"/);
    assert.match(form, /id="reset-filters" type="button"/);
    assert.doesNotMatch(form, /(?:id|name)="(?:reset|submit|reportValidity)"/);
});

test('coastlines crossing the date line use the nearest world copy', () => {
    const ring = [[179, 52], [-179, 51], [-178, 52], [179, 52]];
    assert.deepEqual(unwrapRing(ring), [[179, 52], [181, 51], [182, 52], [179, 52]]);
});
