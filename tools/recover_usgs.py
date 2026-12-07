"""Prepare bounded USGS recovery batches for a separate, reviewed Iceberg append."""

import argparse
import json
import math
import re
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE = "https://earthquake.usgs.gov/fdsnws/event/1/"
LIMIT = 20_000
WINDOW = timedelta(days=30)
MILLISECOND = timedelta(milliseconds=1)
UTC = timezone.utc
EVENT_ID = re.compile(r"[A-Za-z0-9_-]+\Z")


def parse_time(value):
    date = datetime.fromisoformat(value)
    if date.tzinfo is None:
        raise argparse.ArgumentTypeError("Use an explicit time zone such as Z.")
    return date.astimezone(UTC)


def fetch(method, params):
    request = Request(BASE + method + "?" + urlencode(params),
                      headers={"User-Agent": "Earthquake-Observatory-Recovery/1.0"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=40) as response:
                return response.read()
        except HTTPError as error:
            if attempt == 2 or error.code not in {408, 429, 500, 502, 503, 504}:
                raise
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
        time.sleep(2 ** (attempt + 1))


def observations(start, end, extra):
    params = {"starttime": start.isoformat(), "endtime": end.isoformat(), **extra}
    expected = json.loads(fetch("count", {**params, "format": "geojson"}))["count"]
    if not expected:
        return
    if expected >= LIMIT:
        midpoint = start + (end - start) // 2
        midpoint = midpoint.replace(microsecond=midpoint.microsecond // 1000 * 1000)
        if midpoint <= start or midpoint >= end:
            raise ValueError("Too many USGS observations at the same origin time.")
        yield from observations(start, midpoint, extra)
        yield from observations(midpoint + MILLISECOND, end, extra)
        return
    response = fetch("query", {**params, "format": "geojson", "limit": LIMIT, "orderby": "time-asc"})
    document = json.loads(response)
    features = document["features"]
    if (document["type"] != "FeatureCollection" or document["metadata"]["status"] != 200
            or not isinstance(features, list) or len(features) != expected):
        raise ValueError("USGS query count changed or the response was incomplete. Run recovery again.")
    yield from features


def normalize(feature, deleted, recovered_at):
    event_id = feature["id"]
    if not event_id and deleted:
        return None
    if not isinstance(event_id, str) or not EVENT_ID.fullmatch(event_id):
        raise ValueError("Invalid USGS identifier.")
    p = feature["properties"]
    status = p.get("status")
    if deleted != (status == "deleted"):
        raise ValueError(f"Unexpected USGS deletion status for {event_id}.")
    geometry = feature.get("geometry") or {}
    longitude, latitude, depth = geometry.get("coordinates") or (None, None, None)
    magnitude = p.get("mag")
    origin = datetime.fromtimestamp(p["time"] / 1000, UTC)
    revised = datetime.fromtimestamp(p["updated"] / 1000, UTC)
    if revised < origin:
        raise ValueError(f"USGS revision preceded origin time for {event_id}.")
    if not deleted and (geometry.get("type") != "Point" or not -90 <= latitude <= 90
                        or not -180 <= longitude <= 180 or not math.isfinite(magnitude)
                        or magnitude < 4 or p.get("type") is None):
        raise ValueError(f"Invalid event values for {event_id}.")
    tsunami = p.get("tsunami")
    return {
        "event_id": event_id, "event_time": origin.isoformat(), "updated_at": revised.isoformat(),
        "latitude": latitude, "longitude": longitude, "depth_km": depth, "magnitude": magnitude,
        "magnitude_type": p.get("magType"), "place": p.get("place"), "event_type": p.get("type"),
        "status": status, "network": p.get("net"), "tsunami": None if tsunami not in (0, 1) else bool(tsunami),
        "significance": p.get("sig"), "batch_as_of": recovered_at.isoformat(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", required=True, type=parse_time)
    parser.add_argument("--end", required=True, type=parse_time)
    parser.add_argument("--updated-after", type=parse_time)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    now = datetime.now(UTC)
    if not datetime(2000, 1, 1, tzinfo=UTC) <= args.start < args.end <= now:
        parser.error("Use an increasing interval between 2000-01-01 and the present.")
    if args.output.exists():
        parser.error("Choose an output path that does not already exist.")
    if any(value.microsecond % 1000 for value in (args.start, args.end)):
        parser.error("Use millisecond or coarser boundaries.")
    extra = {"updatedafter": args.updated_after.isoformat()} if args.updated_after else {}
    args.output.parent.mkdir(exist_ok=True, parents=True)
    total = 0
    start = args.start
    # Stage output until every active and deletion window passes validation.
    with tempfile.TemporaryFile(mode="w+t", encoding="utf-8") as staged:
        while start < args.end:
            end = min(start + WINDOW, args.end)
            for deleted, mode in ((False, {"minmagnitude": 4}), (True, {"includedeleted": "only"})):
                for feature in observations(start, end, {**extra, **mode}):
                    row = normalize(feature, deleted, now)
                    if row is not None:
                        staged.write(json.dumps(row, ensure_ascii=False, allow_nan=False) + "\n")
                        total += 1
            start = end + MILLISECOND
        if total:
            staged.seek(0)
            with args.output.open("x", encoding="utf-8") as target:
                for line in staged:
                    target.write(line)
    print(f"Prepared {total} observations." if total else "The requested interval contained no matching observations.")


if __name__ == "__main__":
    try:
        main()
    except (HTTPError, URLError, TimeoutError, ValueError, KeyError, TypeError) as error:
        sys.exit(f"Recovery stopped: {error}")
