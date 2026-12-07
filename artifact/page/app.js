import { lhbox } from '/_lhbox/lhbox.js';
import * as data from './queries.js';
import { bars, element, message, scatterChart, timeChart } from './charts.js';
import { seismicMap } from './map.js';
import land from './land.js';

const byId = id => document.getElementById(id);
const day = 86_400_000;
const number = value => value == null ? '—' : Number(value).toLocaleString('en-US');
const decimal = (value, digits = 1) => value == null ? '—' : Number(value).toFixed(digits);
const utcDate = value => new Date(value).toISOString().slice(0, 10);
const utcTime = value => value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—';
const iso = value => new Date(value).toISOString();
const set = (id, value) => { byId(id).textContent = value; };
const query = async (sql, params = []) => (await lhbox.query(sql, { params })).rows;

const magnitudeLabels = ['4.5–<5.5', '5.5–<6.5', '6.5–<7.5', '7.5–<8.5', '8.5+'];
const depthLabels = ['<0 km', '0–<70 km', '70–<300 km', '300+ km', 'Unknown'];
const regionLabels = ['180°W–120°W', '120°W–60°W', '60°W–0°', '0°–60°E', '60°E–120°E', '120°E–180°E'];
const exportColumns = ['event_id', 'event_time', 'updated_at', 'latitude', 'longitude', 'depth_km',
    'magnitude', 'magnitude_type', 'place', 'status', 'tsunami', 'significance', 'source', 'source_url'];
let coverage;
let filters;
let extent;
let page = 0;
let mapTimer;
let overviewVersion = 0;
let explorerVersion = 0;
let mapVersion = 0;
let timelineVersion = 0;
let detailVersion = 0;
let lastTimeline;

const map = seismicMap({
    canvas: byId('map'), tooltip: byId('map-tooltip'), onEvent: showDetail, onCluster: showCluster,
    onView() {
        clearTimeout(mapTimer);
        mapVersion++;
        if (filters) mapTimer = setTimeout(refreshMap, 120);
    }
});

function filterValue(id) {
    const input = byId(id);
    return input.value === '' ? null : input.valueAsNumber;
}

function filterSelection() {
    const period = byId('period').value;
    const cutoff = Date.parse(coverage.data_as_of);
    let start = null;
    let end = iso(cutoff + 1);
    if (period === 'custom') {
        if (!byId('start').value || !byId('end').value) throw new Error('Choose a start and end date.');
        start = iso(byId('start').valueAsNumber);
        end = iso(Math.min(byId('end').valueAsNumber + day, cutoff + 1));
        if (start >= end) throw new Error('Choose an end date on or after the start, within coverage.');
    } else if (period !== 'all') {
        if (period === 'year') {
            const yearStart = new Date(cutoff);
            yearStart.setUTCFullYear(yearStart.getUTCFullYear() - 1);
            start = yearStart.toISOString();
        } else {
            start = iso(cutoff - Number(period) * day);
        }
    }
    const minimum = filterValue('minimum') ?? 4.5;
    const maximum = filterValue('maximum');
    const shallow = filterValue('shallow');
    const deep = filterValue('deep');
    if (maximum != null && maximum < minimum) throw new Error('Maximum magnitude must be at least the minimum.');
    if (shallow != null && deep != null && deep < shallow) throw new Error('Maximum depth must be at least the minimum.');
    return { start, end, minimum, maximum, shallow, deep, extent };
}

function renderCoverage() {
    const cutoff = Date.parse(coverage.data_as_of);
    const stale = Date.now() - cutoff > 8 * day;
    const badge = byId('freshness');
    badge.dataset.state = stale ? 'stale' : 'ready';
    badge.textContent = stale ? 'Refresh overdue' : 'Weekly refresh';
    set('cutoff-label', `Data through ${utcTime(coverage.data_as_of)}`);
    set('coverage', `${utcDate(coverage.first_event)} to ${utcDate(coverage.last_event)}`);
    set('latest-event', utcTime(coverage.last_event));
    set('last-refresh', utcTime(coverage.refresh_at));
    set('stored-count', number(coverage.stored));
}

function renderList(target, rows) {
    if (!rows.length) {
        target.replaceChildren(element('li', 'No matching earthquakes.', 'empty'));
        return;
    }
    target.replaceChildren(...rows.map(row => {
        const li = element('li');
        const button = element('button', undefined, 'event-row');
        button.type = 'button';
        const main = element('span', row.place || row.event_id);
        main.append(element('small', utcTime(row.event_time)));
        const arrow = element('span', '›');
        arrow.setAttribute('aria-hidden', 'true');
        button.append(element('span', decimal(row.magnitude), `mag-chip${row.magnitude >= 6 ? ' major' : ''}`), main, arrow);
        button.addEventListener('click', () => showDetail(row.event_id));
        li.append(button);
        return li;
    }));
}

function comparePeriods() {
    const cutoff = new Date(coverage.data_as_of);
    const midnight = Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth(), cutoff.getUTCDate());
    const weekEnd = midnight - (cutoff.getUTCDay() + 6) % 7 * day;
    const candidate = filters.start
        ? Date.parse(filters.start) - (Date.parse(filters.end) - Date.parse(filters.start))
        : null;
    const prior = candidate !== null && candidate >= Date.parse(coverage.first_event) ? iso(candidate) : null;
    return { weekEnd: iso(weekEnd), weekStart: iso(weekEnd - 7 * day), oldWeek: iso(weekEnd - 14 * day), prior };
}

function updateComparison(result, prior) {
    const latest = Number(result.week_recent);
    const previous = Number(result.week_previous);
    const percent = previous ? (latest - previous) / previous * 100 : null;
    set('weekly-change', percent === null ? '—' : `${percent > 0 ? '+' : ''}${decimal(percent)}%`);
    set('weekly-label', `${number(latest)} vs ${number(previous)} · complete UTC weeks`);
    if (prior) {
        bars(byId('comparison'), [
            { label: 'Selected period', events: Number(result.selection_recent) },
            { label: 'Previous period', events: Number(result.selection_previous) }
        ]);
    } else message(byId('comparison'), 'Choose a period with an equally long preceding interval in the catalog.');
}

function usePanel(id, run, onError) {
    const panel = byId(id);
    return lhbox.panel(panel, async () => {
        try { await run(); }
        catch { onError(); }
    });
}

function refreshOverview() {
    const version = ++overviewVersion;
    const selected = filters;
    const current = () => version === overviewVersion;
    const comparison = comparePeriods();
    byId('metrics').setAttribute('aria-busy', 'true');
    for (const id of ['event-count', 'strongest', 'mean-magnitude', 'mean-depth', 'major-count', 'weekly-change', 'latest-selection']) set(id, '—');
    set('weekly-label', 'Last two complete UTC weeks');
    for (const id of ['recent', 'ranking']) byId(id).replaceChildren(element('li', 'Loading observations…', 'empty'));
    for (const id of ['magnitude-chart', 'depth-chart', 'region-chart', 'scatter', 'comparison']) message(byId(id), 'Loading observations…');

    usePanel('metrics', async () => {
        try {
            const [[overview], [periods]] = await Promise.all([
                data.overview(query, selected),
                data.periods(query, selected, comparison.weekEnd, comparison.weekStart, comparison.oldWeek, comparison.prior)
            ]);
            if (!current()) return;
            set('event-count', number(overview.events));
            set('strongest', overview.strongest == null ? '—' : 'M' + decimal(overview.strongest));
            set('mean-magnitude', decimal(overview.mean_mag, 2));
            set('mean-depth', overview.mean_depth == null ? '—' : decimal(overview.mean_depth) + ' km');
            set('major-count', number(overview.major));
            set('latest-selection', utcTime(overview.latest));
            updateComparison(periods, comparison.prior);
        } finally {
            if (current()) byId('metrics').setAttribute('aria-busy', 'false');
        }
    }, () => {
        if (!current()) return;
        set('weekly-label', 'Overview unavailable. Reapply filters to retry.');
        message(byId('comparison'), 'Period comparison unavailable.');
    });

    clearTimeout(mapTimer);
    refreshMap();
    for (const [id, sort, limit] of [['recent', 'newest', 7], ['ranking', 'strongest', 5]]) {
        usePanel(id, async () => {
            const rows = await data.eventRows(query, selected, { sort, limit });
            if (current()) renderList(byId(id), rows);
        }, () => {
            if (current()) byId(id).replaceChildren(element('li', 'Observations unavailable.', 'empty'));
        });
    }

    const groups = [
        ['magnitude', 'magnitude-chart', magnitudeLabels], ['depth', 'depth-chart', depthLabels],
        ['region', 'region-chart', regionLabels]
    ];
    usePanel('magnitude-chart', async () => {
        const rows = await data.distributions(query, selected);
        if (!current()) return;
        for (const [series, id, labels] of groups) {
            const counts = new Map(rows.filter(row => row.series === series).map(row => [Number(row.bucket), Number(row.events)]));
            bars(byId(id), labels.map((label, index) => ({ label, events: counts.get(index) ?? 0 })), { seismic: series === 'magnitude' });
        }
    }, () => {
        if (current()) for (const [, id] of groups) message(byId(id), 'Distribution unavailable.');
    });
    usePanel('scatter', async () => {
        const rows = await data.scatter(query, selected);
        if (current()) scatterChart(byId('scatter'), rows);
    }, () => {
        if (current()) message(byId('scatter'), 'Scatter plot unavailable.');
    });
    refreshTimeline();
    refreshExplorer();
}

function refreshTimeline() {
    if (!filters) return;
    const version = ++timelineVersion;
    const id = 'timeline';
    lastTimeline = undefined;
    message(byId(id), 'Loading observations…');
    usePanel(id, async () => {
        const rows = await data.timeline(query, filters, byId('resolution').value, coverage);
        if (version === timelineVersion) {
            lastTimeline = rows;
            timeChart(byId(id), rows);
        }
    }, () => {
        if (version === timelineVersion) message(byId(id), 'Timeline unavailable.');
    });
}

function refreshMap() {
    const version = ++mapVersion;
    const bounds = map.bounds;
    if (!Number.isFinite(bounds.west)) return;
    set('map-count', 'Loading observations…');
    map.setPoints([]);
    usePanel('map-count', async () => {
        const zoom = map.zoomLevel;
        let rows = await data.mapEvents(query, filters, bounds, 7 / zoom);
        if (zoom >= 64 && rows.some(row => Number(row.events) > 1)) {
            rows = await data.mapEvents(query, filters, bounds, .008);
        }
        if (version !== mapVersion) return;
        map.setPoints(rows);
        const total = rows.reduce((sum, row) => sum + Number(row.events), 0);
        set('map-count', total ? `${number(total)} earthquakes in view` : 'No matching earthquakes in view');
    }, () => {
        if (version === mapVersion) set('map-count', 'Map observations unavailable. Pan or zoom to retry.');
    });
}

function sourceButton(row, label) {
    const button = element('button', label);
    button.type = 'button';
    button.addEventListener('click', () => {
        if (/^[A-Za-z0-9_-]+$/.test(row.event_id)) {
            lhbox.open('https://earthquake.usgs.gov/earthquakes/eventpage/' + row.event_id);
        }
    });
    return button;
}

function explorerQuery() {
    return { search: byId('search').value.trim(), sort: byId('sort').value };
}

function tableMessage(value) {
    const tr = element('tr');
    const td = element('td', value);
    td.colSpan = 8;
    tr.append(td);
    byId('events').replaceChildren(tr);
}

function refreshExplorer() {
    if (!filters) return;
    const version = ++explorerVersion;
    const selected = filters;
    const options = explorerQuery();
    for (const id of ['previous', 'next', 'export']) byId(id).disabled = true;
    tableMessage('Loading observations…');
    usePanel('pagination', async () => {
        const offset = page * data.pageSize;
        const [[summary], rows] = await Promise.all([
            data.eventCount(query, selected, options.search),
            data.eventRows(query, selected, { ...options, offset })
        ]);
        if (version !== explorerVersion) return;
        const total = Number(summary.events);
        set('pagination', total ? `${number(offset + 1)}–${number(offset + rows.length)} of ${number(total)} earthquakes` : '0 earthquakes');
        byId('previous').disabled = page === 0;
        byId('next').disabled = offset + rows.length >= total;
        byId('export').disabled = total === 0;
        if (!rows.length) { tableMessage('No matching earthquakes.'); return; }
        byId('events').replaceChildren(...rows.map(row => {
            const tr = element('tr');
            const location = element('td');
            const button = element('button', row.place || row.event_id);
            button.type = 'button';
            button.addEventListener('click', () => showDetail(row.event_id));
            location.append(button, element('small', row.event_id));
            const source = element('td');
            source.append(sourceButton(row, 'USGS'));
            tr.append(location, element('td', utcTime(row.event_time)),
                element('td', `M${decimal(row.magnitude)}${row.magnitude_type ? ' ' + row.magnitude_type : ''}`),
                element('td', decimal(row.depth_km)), element('td', `${decimal(row.latitude, 3)}, ${decimal(row.longitude, 3)}`),
                element('td', row.status || '—'), element('td', row.tsunami == null ? '—' : row.tsunami ? 'Flagged' : 'No flag'),
                source);
            return tr;
        }));
    }, () => {
        if (version !== explorerVersion) return;
        set('pagination', 'Records unavailable');
        tableMessage('Records could not be loaded. Reapply filters to retry.');
    });
}

async function showDetail(eventId) {
    const version = ++detailVersion;
    const dialog = byId('detail');
    const body = byId('detail-body');
    if (!dialog.open) dialog.showModal();
    message(body, 'Loading event…');
    await usePanel('detail-body', async () => {
        const [row] = await data.eventDetails(query, eventId);
        if (version !== detailVersion) return;
        if (!row) { message(body, 'This event is no longer in the catalog.'); return; }
        const list = element('dl');
        const fields = [
            ['Event ID', row.event_id], ['Origin time', utcTime(row.event_time)], ['Source revision', utcTime(row.updated_at)],
            ['Magnitude', `M${decimal(row.magnitude)} ${row.magnitude_type || ''}`], ['Depth', row.depth_km == null ? '—' : decimal(row.depth_km) + ' km'],
            ['Latitude, longitude', `${decimal(row.latitude, 4)}, ${decimal(row.longitude, 4)}`], ['Review status', row.status || '—'],
            ['USGS tsunami flag', row.tsunami == null ? 'Not available' : row.tsunami ? 'Flagged' : 'No flag'], ['USGS significance', number(row.significance)]
        ];
        for (const [label, value] of fields) {
            const pair = element('div');
            pair.append(element('dt', label), element('dd', value));
            list.append(pair);
        }
        body.replaceChildren(element('h3', row.place || row.event_id), list, sourceButton(row, 'Open USGS event page'));
    }, () => {
        if (version === detailVersion) message(body, 'Event details could not be loaded.');
    });
}

async function showCluster(point) {
    const version = ++detailVersion;
    const dialog = byId('detail');
    const body = byId('detail-body');
    if (!dialog.open) dialog.showModal();
    message(body, 'Loading cluster…');
    await usePanel('detail-body', async () => {
        const rows = await data.eventRows(query, filters, { extent: point, limit: 50 });
        if (version !== detailVersion) return;
        const list = element('ul', undefined, 'event-list');
        renderList(list, rows);
        const title = rows.length < Number(point.events)
            ? `Showing ${number(rows.length)} of ${number(point.events)} earthquakes`
            : `${number(point.events)} earthquakes in this cluster`;
        body.replaceChildren(element('h3', title), list);
    }, () => {
        if (version === detailVersion) message(body, 'Cluster events could not be loaded.');
    });
}

function csvCell(value) {
    if (value == null) return '';
    const text = typeof value === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : String(value);
    return '"' + text.replaceAll('"', '""') + '"';
}

async function download() {
    const button = byId('export');
    button.disabled = true;
    const selected = filters;
    const options = explorerQuery();
    const exportVersion = explorerVersion;
    const encoder = new TextEncoder();
    const header = exportColumns.join(',') + '\r\n';
    const chunkLimit = 12 * 1024 * 1024;
    let chunk = [header];
    let bytes = header.length;
    let part = 0;
    let exported = 0;
    const save = async () => {
        part++;
        return lhbox.download(`earthquakes-${utcDate(coverage.data_as_of)}-part-${part}.csv`, chunk.join(''));
    };
    try {
        set('export-state', 'Preparing matching records…');
        const [{ events }] = await data.eventCount(query, selected, options.search);
        for (let offset = 0; offset < Number(events); offset += 4000) {
            const rows = await data.eventRows(query, selected, { ...options, limit: 4000, offset });
            for (const row of rows) {
                const line = exportColumns.map(key => csvCell(row[key])).join(',') + '\r\n';
                const size = encoder.encode(line).length;
                if (bytes + size > chunkLimit) {
                    if (!(await save())) { set('export-state', 'CSV export canceled.'); return; }
                    chunk = [header];
                    bytes = header.length;
                }
                chunk.push(line);
                bytes += size;
                exported++;
            }
            set('export-state', `Prepared ${number(exported)} matching records…`);
        }
        if (exported && !(await save())) { set('export-state', 'CSV export canceled.'); return; }
        set('export-state', `Exported ${number(exported)} matching ${exported === 1 ? 'record' : 'records'} in ${part} CSV ${part === 1 ? 'file' : 'files'}.`);
    } catch { set('export-state', 'CSV export failed. Try again or narrow the selection.'); }
    finally { if (exportVersion === explorerVersion) button.disabled = false; }
}

function applyFilters() {
    if (!coverage) return;
    try {
        filters = filterSelection();
    } catch (error) {
        set('filter-info', error.message);
        return;
    }
    const region = extent ? ' · Map extent applied' : '';
    const window = filters.start ? `${utcTime(filters.start)} to ${utcTime(new Date(Date.parse(filters.end) - 1))}` : 'All available history';
    set('filter-info', window + region);
    byId('resolution').value = byId('period').value === 'all' ? 'month' : byId('period').value === 'year' ? 'week' : 'day';
    page = 0;
    refreshOverview();
}

async function start() {
    byId('startup-error').hidden = true;
    byId('freshness').dataset.state = 'waiting';
    set('freshness', 'Connecting to catalog');
    let timer;
    await usePanel('freshness', async () => {
        const opening = (async () => {
            await lhbox.ready();
            set('freshness', 'Starting DuckDB');
            await query('SELECT 1 AS ready');
            set('freshness', 'Reading catalog');
            return query(data.statusSql);
        })();
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Catalog startup timed out')), 150_000);
        });
        const [result] = await Promise.race([opening, timeout]).finally(() => clearTimeout(timer));
        if (!result?.data_as_of) {
            set('freshness', 'Awaiting first refresh');
            set('cutoff-label', 'No consolidated observations are available');
            return;
        }
        coverage = result;
        renderCoverage();
        applyFilters();
    }, () => {
        byId('startup-error').hidden = false;
        set('freshness', 'Catalog unavailable');
        byId('freshness').dataset.state = 'stale';
        set('cutoff-label', 'Data could not be loaded');
        message(byId('timeline'), 'Awaiting a catalog connection.');
        byId('metrics').setAttribute('aria-busy', 'false');
    });
}

function applyValidatedFilters() {
    if (byId('filters').reportValidity()) applyFilters();
}

byId('apply-filters').addEventListener('click', applyValidatedFilters);
byId('filters').addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
        event.preventDefault();
        applyValidatedFilters();
    }
});
byId('explorer-controls').addEventListener('submit', event => event.preventDefault());
byId('period').addEventListener('change', () => {
    const custom = byId('period').value === 'custom';
    for (const label of document.querySelectorAll('.custom')) label.hidden = !custom;
    if (custom && coverage) {
        byId('start').value ||= utcDate(Date.parse(coverage.data_as_of) - 30 * day);
        byId('end').value ||= utcDate(coverage.data_as_of);
    }
});
byId('reset-filters').addEventListener('click', () => {
    byId('filters').reset();
    byId('explorer-controls').reset();
    for (const label of document.querySelectorAll('.custom')) label.hidden = true;
    extent = undefined;
    map.reset();
    applyFilters();
});
byId('use-extent').addEventListener('click', () => { extent = map.bounds; applyFilters(); });
byId('zoom-in').addEventListener('click', () => map.zoom(2));
byId('zoom-out').addEventListener('click', () => map.zoom(.5));
byId('map-reset').addEventListener('click', () => map.reset());
byId('resolution').addEventListener('change', refreshTimeline);
byId('sort').addEventListener('change', () => { page = 0; refreshExplorer(); });
let searchTimer;
byId('search').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { page = 0; refreshExplorer(); }, 230);
});
byId('previous').addEventListener('click', () => { page--; refreshExplorer(); });
byId('next').addEventListener('click', () => { page++; refreshExplorer(); });
byId('export').addEventListener('click', download);
byId('retry').addEventListener('click', start);
byId('close-detail').addEventListener('click', () => byId('detail').close());
new ResizeObserver(() => { if (lastTimeline) timeChart(byId('timeline'), lastTimeline); }).observe(byId('timeline'));
for (const id of ['previous', 'next', 'export']) byId(id).disabled = true;
map.setLand(land);
start();
