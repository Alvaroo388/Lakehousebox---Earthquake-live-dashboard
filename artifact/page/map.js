function wrap(longitude) {
    return ((longitude + 180) % 360 + 360) % 360 - 180;
}

export function unwrapRing(ring, reference = ring[0][0]) {
    let previous = reference;
    return ring.map(([longitude, latitude]) => {
        previous += wrap(longitude - previous);
        return [previous, latitude];
    });
}

function prepareLand(polygons) {
    return polygons.map(polygon => {
        const outer = unwrapRing(polygon[0]);
        const west = Math.min(...outer.map(point => point[0]));
        const east = Math.max(...outer.map(point => point[0]));
        const rings = [outer, ...polygon.slice(1).map(ring => unwrapRing(ring, (west + east) / 2))];
        const winding = outer.at(-1)[0] - outer[0][0];
        if (Math.abs(winding) < 180) return { west, east, rings, fills: rings };
        const pole = outer[0][1] > 0 ? 90 : -90;
        const cap = [...outer, [outer.at(-1)[0], pole], [outer[0][0], pole], outer[0]];
        return { west, east, rings, fills: [cap, ...rings.slice(1)] };
    });
}

export function seismicMap({ canvas, tooltip, onView, onEvent, onCluster }) {
    const ctx = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    let zoom = 1;
    let center = { lon: 0, lat: 0 };
    let points = [];
    let marks = [];
    let polygons = [];
    let pointer;
    const scale = () => Math.min(width / 360, height / 180) * zoom;
    const x = lon => width / 2 + (lon - center.lon) * scale();
    const y = lat => height / 2 - (lat - center.lat) * scale();

    function bounds() {
        const halfWidth = width / (2 * scale());
        const halfHeight = height / (2 * scale());
        return {
            west: halfWidth >= 180 ? -180 : wrap(center.lon - halfWidth),
            east: halfWidth >= 180 ? 180 : wrap(center.lon + halfWidth),
            south: Math.max(-90, center.lat - halfHeight),
            north: Math.min(90, center.lat + halfHeight)
        };
    }

    function drawLand() {
        const halfWidth = width / (2 * scale());
        ctx.fillStyle = '#1e3549';
        ctx.strokeStyle = '#38556d';
        ctx.lineWidth = .65;
        for (const polygon of polygons) {
            const first = Math.ceil((center.lon - halfWidth - polygon.east) / 360);
            const last = Math.floor((center.lon + halfWidth - polygon.west) / 360);
            function trace(rings, copy, close) {
                ctx.beginPath();
                for (const ring of rings) {
                    ctx.moveTo(x(ring[0][0] + 360 * copy), y(ring[0][1]));
                    for (let i = 1; i < ring.length; i++) {
                        ctx.lineTo(x(ring[i][0] + 360 * copy), y(ring[i][1]));
                    }
                    if (close) ctx.closePath();
                }
            }
            for (let copy = first; copy <= last; copy++) {
                trace(polygon.fills, copy, true);
                ctx.fill('evenodd');
                trace(polygon.rings, copy, false);
                ctx.stroke();
            }
        }
    }

    function draw() {
        if (!width || !height) return;
        ctx.fillStyle = '#0c192a';
        ctx.fillRect(0, 0, width, height);
        drawLand();
        ctx.strokeStyle = 'rgba(126,157,191,.25)';
        ctx.lineWidth = .55;
        ctx.beginPath();
        for (let lon = Math.floor((center.lon - width / (2 * scale())) / 30) * 30; x(lon) <= width; lon += 30) {
            ctx.moveTo(x(lon), Math.max(0, y(90)));
            ctx.lineTo(x(lon), Math.min(height, y(-90)));
        }
        for (let lat = -60; lat <= 60; lat += 30) {
            ctx.moveTo(0, y(lat));
            ctx.lineTo(width, y(lat));
        }
        ctx.stroke();
        marks = [];
        for (const point of points) {
            const clustered = Number(point.events) > 1;
            const magnitude = Number(point.magnitude);
            const radius = clustered ? Math.min(17, 7 + Math.log2(Number(point.events)) * 1.15)
                : 2.8 + (magnitude - 4.5) * 1.9;
            const px = x(center.lon + wrap(Number(point.longitude) - center.lon));
            const py = y(Number(point.latitude));
            const world = 360 * scale();
            const first = Math.ceil((-radius - px) / world);
            const last = Math.floor((width + radius - px) / world);
            for (let copy = first; copy <= last; copy++) {
                if (py < -radius || py > height + radius) continue;
                const markerX = px + copy * world;
                ctx.beginPath();
                ctx.arc(markerX, py, radius, 0, Math.PI * 2);
                ctx.fillStyle = clustered ? '#315580' : magnitude >= 7 ? '#ff777d' : magnitude >= 6 ? '#f98263' : '#f0ad6f';
                ctx.strokeStyle = clustered ? '#86abe0' : '#533631';
                ctx.lineWidth = clustered ? 1 : .65;
                ctx.fill();
                ctx.stroke();
                if (clustered) {
                    ctx.fillStyle = '#eff6ff';
                    ctx.font = '600 9px system-ui';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(Number(point.events).toLocaleString('en-US'), markerX, py);
                }
                marks.push({ point, x: markerX, y: py, radius: Math.max(7, radius) });
            }
        }
    }

    function notify() {
        tooltip.hidden = true;
        draw();
        onView(bounds(), zoom);
    }

    function move(lon, lat) {
        const maxLatitude = Math.max(0, 90 - height / (2 * scale()));
        center = { lon: wrap(lon), lat: Math.max(-maxLatitude, Math.min(maxLatitude, lat)) };
    }

    function changeZoom(factor, point) {
        zoom = Math.min(64, Math.max(1, zoom * factor));
        move(point?.longitude ?? center.lon, point?.latitude ?? center.lat);
        notify();
    }

    function hit(event) {
        const frame = canvas.getBoundingClientRect();
        const px = event.clientX - frame.left;
        const py = event.clientY - frame.top;
        let closest;
        let distance = Infinity;
        for (const mark of marks) {
            const candidate = Math.hypot(px - mark.x, py - mark.y);
            if (candidate <= mark.radius && candidate <= distance) {
                closest = mark;
                distance = candidate;
            }
        }
        return { closest, px, py };
    }

    canvas.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        pointer = { x: event.clientX, y: event.clientY, center, moved: false };
        canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
        if (pointer && event.isPrimary) {
            const dx = event.clientX - pointer.x;
            const dy = event.clientY - pointer.y;
            if (Math.hypot(dx, dy) > 3) pointer.moved = true;
            if (pointer.moved) {
                tooltip.hidden = true;
                move(pointer.center.lon - dx / scale(), pointer.center.lat + dy / scale());
                draw();
            }
            return;
        }
        const { closest, px, py } = hit(event);
        tooltip.hidden = !closest;
        if (!closest) return;
        const point = closest.point;
        tooltip.textContent = Number(point.events) > 1
            ? `${Number(point.events).toLocaleString('en-US')} earthquakes · click to ${zoom >= 64 ? 'inspect' : 'zoom'}`
            : `M${Number(point.magnitude).toFixed(1)} · ${point.place || point.event_id}`;
        tooltip.style.left = `${Math.min(px + 12, Math.max(8, width - tooltip.offsetWidth - 8))}px`;
        tooltip.style.top = `${Math.max(4, py - tooltip.offsetHeight - 8)}px`;
    });
    canvas.addEventListener('pointerleave', () => { tooltip.hidden = true; });
    canvas.addEventListener('pointercancel', () => { pointer = undefined; notify(); });
    canvas.addEventListener('pointerup', event => {
        if (!pointer || !event.isPrimary) return;
        const { moved } = pointer;
        pointer = undefined;
        if (moved) { notify(); return; }
        const point = hit(event).closest?.point;
        if (!point) return;
        if (Number(point.events) > 1) {
            if (zoom >= 64) onCluster(point);
            else changeZoom(2, point);
        }
        else onEvent(point.event_id);
    });
    canvas.addEventListener('keydown', event => {
        const step = 18 / zoom;
        const movement = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
        if (movement) {
            move(center.lon + movement[0], center.lat + movement[1]);
            notify();
        } else if (['+', '=', '-'].includes(event.key)) {
            changeZoom(event.key === '-' ? .5 : 2);
        } else return;
        event.preventDefault();
    });

    new ResizeObserver(() => {
        const frame = canvas.getBoundingClientRect();
        if (!frame.width || !frame.height) return;
        width = frame.width;
        height = frame.height;
        const pixelRatio = Math.min(devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * pixelRatio);
        canvas.height = Math.round(height * pixelRatio);
        ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        move(center.lon, center.lat);
        notify();
    }).observe(canvas);

    return {
        get bounds() { return bounds(); },
        get zoomLevel() { return zoom; },
        zoom: changeZoom,
        reset() { zoom = 1; move(0, 0); notify(); },
        setLand(value) { polygons = prepareLand(value); draw(); },
        setPoints(value) { points = value; draw(); }
    };
}
