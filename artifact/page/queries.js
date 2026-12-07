const table = 'earthquakes.core.earthquake_events';
const fields = 'event_id, event_time, updated_at, latitude, longitude, depth_km, magnitude, magnitude_type, place, status, tsunami, significance, source, source_url';
export const pageSize = 25;

export const statusSql = `SELECT count(*) AS stored, min(event_time) AS first_event,
    max(event_time) AS last_event, max(data_as_of) AS data_as_of, max(refresh_at) AS refresh_at
    FROM ${table}`;

export function where(filters, { dates = true, search = '', extent } = {}) {
    const conditions = ['magnitude >= ?'];
    const params = [filters.minimum];
    function add(expression, value) {
        if (value !== null && value !== undefined) {
            conditions.push(expression);
            params.push(value);
        }
    }
    if (dates) {
        add('event_time >= CAST(? AS TIMESTAMPTZ)', filters.start);
        add('event_time < CAST(? AS TIMESTAMPTZ)', filters.end);
    }
    add('magnitude <= ?', filters.maximum);
    add('depth_km >= ?', filters.shallow);
    add('depth_km <= ?', filters.deep);
    for (const bounds of [filters.extent, extent].filter(Boolean)) {
        add('latitude >= ?', bounds.south);
        add('latitude <= ?', bounds.north);
        if (bounds.west !== -180 || bounds.east !== 180) {
            conditions.push(bounds.west > bounds.east
                ? '(longitude >= ? OR longitude <= ?)'
                : 'longitude BETWEEN ? AND ?');
            params.push(bounds.west, bounds.east);
        }
    }
    if (search) {
        conditions.push("contains(lower(coalesce(place, '')), lower(?)) OR contains(lower(event_id), lower(?))");
        params.push(search, search);
    }
    return { clause: conditions.map(condition => `(${condition})`).join(' AND '), params };
}

function filtered(filters, options) {
    const { clause, params } = where(filters, options);
    return { source: `FROM ${table} WHERE ${clause}`, params };
}

export function overview(query, filters) {
    const { source, params } = filtered(filters);
    return query(`SELECT count(*) AS events, max(magnitude) AS strongest,
        avg(magnitude) AS mean_mag, avg(depth_km) AS mean_depth,
        count(*) FILTER(WHERE magnitude >= 6) AS major, max(event_time) AS latest ${source}`, params);
}

export function periods(query, filters, weekEnd, weekStart, twoWeeksEarlier, previousStart) {
    const { source, params } = filtered(filters, { dates: false });
    const start = "CAST(? AS TIMESTAMPTZ)";
    return query(`SELECT
        count(*) FILTER(WHERE event_time >= ${start} AND event_time < ${start}) AS week_recent,
        count(*) FILTER(WHERE event_time >= ${start} AND event_time < ${start}) AS week_previous,
        count(*) FILTER(WHERE event_time >= ${start} AND event_time < ${start}) AS selection_recent,
        count(*) FILTER(WHERE event_time >= ${start} AND event_time < ${start}) AS selection_previous
        ${source} AND event_time >= least(${start}, coalesce(${start}, ${start}))
        AND event_time < greatest(${start}, coalesce(${start}, ${start}))`,
        [weekStart, weekEnd, twoWeeksEarlier, weekStart, filters.start, filters.end, previousStart,
            filters.start, ...params, twoWeeksEarlier, previousStart, twoWeeksEarlier, weekEnd, filters.end, weekEnd]);
}

export function mapEvents(query, filters, extent, step) {
    const { source, params } = filtered(filters, { extent });
    return query(`WITH visible AS (
        SELECT event_id, magnitude, latitude, longitude, place, event_time,
               floor(least(longitude, 179.999999) / ?) AS cell_x, floor(latitude / ?) AS cell_y
        ${source}
    ) SELECT count(*) AS events, avg(longitude) AS longitude, avg(latitude) AS latitude,
             max(magnitude) AS magnitude, min(event_id) AS event_id, min(place) AS place,
             min(longitude) AS west, max(longitude) AS east, min(latitude) AS south, max(latitude) AS north
      FROM visible GROUP BY cell_x, cell_y ORDER BY events DESC, magnitude, event_id`, [step, step, ...params]);
}

const orders = {
    newest: 'event_time DESC, event_id',
    oldest: 'event_time ASC, event_id',
    strongest: 'magnitude DESC, event_time DESC, event_id',
    deepest: 'depth_km DESC NULLS LAST, event_time DESC, event_id'
};

export function eventRows(query, filters, { search = '', sort = 'newest', limit = pageSize, offset = 0, extent } = {}) {
    const { source, params } = filtered(filters, { search, extent });
    const order = Object.hasOwn(orders, sort) ? orders[sort] : orders.newest;
    return query(`SELECT ${fields} ${source} ORDER BY ${order} LIMIT ? OFFSET ?`,
        [...params, limit, offset]);
}

export function eventCount(query, filters, search) {
    const { source, params } = filtered(filters, { search });
    return query(`SELECT count(*) AS events ${source}`, params);
}

export function eventDetails(query, id) {
    return query(`SELECT ${fields} FROM ${table} WHERE event_id = ?`, [id]);
}

const buckets = { day: 'day', week: 'week', month: 'month', year: 'year' };

export function timeline(query, filters, resolution, data) {
    const { source, params } = filtered(filters);
    const unit = Object.hasOwn(buckets, resolution) ? buckets[resolution] : buckets.month;
    return query(`WITH ticks AS (
        SELECT tick::DATE AS bucket
        FROM generate_series(date_trunc('${unit}', CAST(? AS TIMESTAMP)),
            date_trunc('${unit}', CAST(? AS TIMESTAMP) - INTERVAL 1 MICROSECOND), INTERVAL 1 ${unit}) t(tick)
    ), counts AS (
        SELECT date_trunc('${unit}', timezone('UTC', event_time))::DATE AS bucket, count(*) AS events
        ${source} GROUP BY 1
    )
    SELECT CAST(bucket AS VARCHAR) AS label, coalesce(events, 0) AS events
    FROM ticks LEFT JOIN counts USING (bucket) ORDER BY bucket`,
    [filters.start ?? data.first_event, filters.end ?? data.data_as_of, ...params]);
}

export function distributions(query, filters) {
    const { source, params } = filtered(filters);
    return query(`WITH selected AS MATERIALIZED (SELECT magnitude, depth_km, longitude ${source})
        SELECT 'magnitude' AS series, least(4, floor(magnitude - 4.5))::INTEGER AS bucket, count(*) AS events
        FROM selected GROUP BY 2
        UNION ALL
        SELECT 'depth', CASE WHEN depth_km IS NULL THEN 4 WHEN depth_km < 0 THEN 0
                             WHEN depth_km < 70 THEN 1 WHEN depth_km < 300 THEN 2 ELSE 3 END, count(*)
        FROM selected GROUP BY 2
        UNION ALL
        SELECT 'region', least(5, floor((longitude + 180) / 60))::INTEGER, count(*)
        FROM selected GROUP BY 2 ORDER BY series, bucket`, params);
}

export function scatter(query, filters) {
    const { source, params } = filtered(filters);
    return query(`SELECT depth_km, magnitude, place, event_id ${source}
        AND depth_km IS NOT NULL ORDER BY hash(event_id), event_id LIMIT 450`, params);
}
