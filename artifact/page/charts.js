const svgNS = 'http://www.w3.org/2000/svg';
const count = value => Number(value).toLocaleString('en-US');

export function element(tag, value, className) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (className) node.className = className;
    return node;
}

function svg(tag, attributes = {}, text) {
    const node = document.createElementNS(svgNS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
}

export function message(target, text) {
    target.replaceChildren(element('p', text, 'empty'));
}

export function bars(target, values, { seismic = false } = {}) {
    if (!values.some(item => item.events > 0)) { message(target, 'No matching observations.'); return; }
    const max = Math.max(...values.map(item => item.events));
    const list = element('div', undefined, 'bar-list' + (seismic ? ' seismic' : ''));
    for (const item of values) {
        const row = element('div', undefined, 'bar-row');
        const track = element('div', undefined, 'bar-track');
        const fill = element('div', undefined, 'bar-fill');
        track.setAttribute('aria-hidden', 'true');
        fill.style.width = `${100 * item.events / max}%`;
        track.append(fill);
        row.append(element('span', item.label), track, element('strong', count(item.events)));
        list.append(row);
    }
    target.replaceChildren(list);
}

function chart(target, label, top, bottom, format, width, height) {
    const frame = { left: 47, right: width - 14, top: 10, bottom: height - 31 };
    const graph = svg('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label });
    const y = v => frame.top + (top - v) / (top - bottom) * (frame.bottom - frame.top);
    for (let i = 0; i <= 4; i++) {
        const v = bottom + i * (top - bottom) / 4;
        graph.append(svg('line', { x1: frame.left, y1: y(v), x2: frame.right, y2: y(v), class: 'grid' }),
            svg('text', { x: frame.left - 7, y: y(v) + 4, 'text-anchor': 'end' }, format(v)));
    }
    target.replaceChildren(graph);
    return { graph, frame, y };
}

export function timeChart(target, rows) {
    if (!rows.some(row => Number(row.events))) { message(target, 'No matching observations.'); return; }
    const width = Math.max(300, Math.min(1200, target.clientWidth - 26));
    const maximum = Math.max(...rows.map(row => Number(row.events)));
    const rawStep = maximum / 4;
    const power = 10 ** Math.floor(Math.log10(rawStep));
    const step = Math.max(1, Math.ceil(rawStep / power) * power);
    const label = `Earthquakes per period. Peak ${count(maximum)} from ${rows[0].label} to ${rows.at(-1).label}.`;
    const { graph, frame, y } = chart(target, label, step * 4, 0, count, width, 185);
    const dx = (frame.right - frame.left) / rows.length;
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const x = frame.left + i * dx;
        const bar = svg('rect', { x, y: y(row.events), width: Math.max(.15, dx * .8), height: frame.bottom - y(row.events), class: 'bar' });
        bar.append(svg('title', {}, `${row.label} UTC · ${count(row.events)} earthquakes`));
        graph.append(bar);
    }
    const ticks = Math.min(width < 550 ? 3 : 6, rows.length);
    for (let i = 0; i < ticks; i++) {
        const index = ticks === 1 ? 0 : Math.round(i * (rows.length - 1) / (ticks - 1));
        const anchor = i === 0 ? 'start' : i === ticks - 1 ? 'end' : 'middle';
        graph.append(svg('text', { x: frame.left + index * dx, y: frame.bottom + 18, 'text-anchor': anchor }, rows[index].label));
    }
}

export function scatterChart(target, rows) {
    if (!rows.length) { message(target, 'No matching observations with a recorded depth.'); return; }
    const low = Math.min(0, ...rows.map(row => Math.floor(row.depth_km / 20) * 20));
    const high = Math.max(20, ...rows.map(row => Math.ceil(row.depth_km / 20) * 20));
    const top = Math.max(6.5, ...rows.map(row => Math.ceil(row.magnitude)));
    const { graph, frame, y } = chart(target, `Magnitude against hypocentre depth for ${rows.length} sampled events.`,
        top, 4.5, v => v.toFixed(1), 500, 217);
    const x = v => frame.left + (v - low) / (high - low) * (frame.right - frame.left);
    for (const row of rows) {
        const dot = svg('circle', { cx: x(row.depth_km), cy: y(row.magnitude), r: 2.9, class: 'dot' });
        dot.append(svg('title', {}, `M${row.magnitude} · ${row.depth_km} km · ${row.place || row.event_id}`));
        graph.append(dot);
    }
    for (const depth of [low, Math.round((low + high) / 2), high]) {
        graph.append(svg('text', { x: x(depth), y: frame.bottom + 14, 'text-anchor': 'middle' }, depth));
    }
    graph.append(svg('text', { x: (frame.left + frame.right) / 2, y: frame.bottom + 29, 'text-anchor': 'middle' }, 'Hypocentre depth (km)'));
}
