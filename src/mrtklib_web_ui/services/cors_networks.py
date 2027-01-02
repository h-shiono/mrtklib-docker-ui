"""CORS networks with a public archive: where their files and station lists are."""

import asyncio
import csv
import fnmatch
import io
import json
import logging
import math
import re
import time
import tomllib
from collections.abc import Callable, Iterable
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal

import httpx
from pydantic import BaseModel, ConfigDict, StringConstraints

from mrtklib_web_ui.services.stream_decoders.postext import ecef_to_llh

logger = logging.getLogger(__name__)

DEFINITIONS = Path(__file__).with_suffix(".toml")

# RINEX 3 station ID: site, monument and receiver number, country
STATION_ID = r"^[A-Z0-9]{9}$"

HttpsUrl = Annotated[str, StringConstraints(pattern=r"^https://")]

TIMEOUT = httpx.Timeout(60.0, connect=15.0)
MAX_TEXT_BYTES = 20_000_000
STATIONS_TTL = 24 * 3600.0


class NotInArchive(Exception):
    """The archive answered, and it does not have the file."""


class Archive(BaseModel):
    """Daily files below ``base/yyyy/ddd/``."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    name: str
    base: HttpsUrl
    names: tuple[str, ...]
    delay_s: float = 0

    def day_url(self, day: date) -> str:
        """The directory of a day."""
        return f"{self.base}/{day:%Y/%j}"

    def find(self, files: Iterable[str], day: date, station: str = "") -> str | None:
        """The preferred file of a station and day among the names in files."""
        files = sorted(files)
        for template in self.names:
            pattern = template.format(
                station=station, site=station[:4].lower(), yyyy=f"{day:%Y}", yy=f"{day:%y}", ddd=f"{day:%j}",
            )
            matches = re.compile(fnmatch.translate(pattern)).match
            for name in files:
                if matches(name):
                    return name
        return None


class StationSource(BaseModel):
    """A published list of stations."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    url: HttpsUrl
    format: Literal["centipede-csv", "igs-json"]


class Network(Archive):
    """An archive of reference stations."""

    region: str
    about: HttpsUrl
    first_year: int
    days_ago: int
    stations: StationSource
    terms: HttpsUrl | None = None
    notice: str | None = None
    max_files: int = 1000


class Station(BaseModel):
    """A reference station. Position in degrees and metres (ellipsoidal height)."""

    id: str
    name: str
    lat: float
    lon: float
    height: float


@lru_cache(maxsize=1)
def _definitions() -> tuple[dict[str, Network], Archive]:
    with DEFINITIONS.open("rb") as f:
        data = tomllib.load(f)
    navigation = Archive(**data.pop("navigation"))
    return {key: Network(**value) for key, value in data.items()}, navigation


def networks() -> dict[str, Network]:
    """The networks by ID."""
    return _definitions()[0]


def navigation() -> Archive:
    """The merged broadcast ephemerides, which fit every network."""
    return _definitions()[1]


async def _get_text(client: httpx.AsyncClient, url: str) -> str:
    async with client.stream("GET", url) as resp:
        resp.raise_for_status()
        body = bytearray()
        async for chunk in resp.aiter_bytes():
            body += chunk
            if len(body) > MAX_TEXT_BYTES:
                raise ValueError(f"The answer of {resp.url.host} is too large")
    return body.decode("utf-8", errors="replace")


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True)


# When the next request to an archive may start, by base URL; for all downloads
_next_turn: dict[str, float] = {}


async def wait_turn(archive: Archive) -> None:
    """Wait until the archive's delay since the last request has passed."""
    if not archive.delay_s:
        return
    now = time.monotonic()
    turn = max(now, _next_turn.get(archive.base, now))
    _next_turn[archive.base] = turn + archive.delay_s
    await asyncio.sleep(turn - now)


# Links to files. Other links (sorting, parent directory) have a `?` or `/`.
_LINK = re.compile(r'href="([A-Za-z0-9_][A-Za-z0-9._-]*)"', re.IGNORECASE)


# A download goes day by day, and needs the stations and the navigation data of one
KEPT_LISTINGS = 4


class Listings:
    """File names of the days of an archive, read once for each download."""

    def __init__(self) -> None:
        self._days: dict[str, frozenset[str]] = {}

    async def files(self, archive: Archive, day: date) -> frozenset[str]:
        """Names in the directory of a day; empty if the archive has no such day."""
        url = f"{archive.day_url(day)}/"
        if url not in self._days:
            await wait_turn(archive)
            try:
                async with _client() as client:
                    text = await _get_text(client, url)
            except httpx.HTTPStatusError as e:
                # Any other error says nothing about the archive: not kept
                if e.response.status_code != 404:
                    raise
                text = ""
            if len(self._days) >= KEPT_LISTINGS:
                del self._days[next(iter(self._days))]  # the oldest
            self._days[url] = frozenset(_LINK.findall(text))
        return self._days[url]

    async def find(self, archive: Archive, day: date, station: str = "") -> str:
        """Name of the file of a station and day."""
        files = await self.files(archive, day)
        name = archive.find(files, day, station)
        if name is None:
            raise NotInArchive("Not in the archive" if files else "The archive has no files of this day")
        return name


def _centipede_station(row: dict[str, Any]) -> Station:
    lat, lon, height = ecef_to_llh(float(row["X"]), float(row["Y"]), float(row["Z"]))
    return Station(id=row["MARKER NAME"], name=row["MOUNTPOINT"] or "", lat=lat, lon=lon, height=height)


def _igs_station(item: tuple[str, dict[str, Any]]) -> Station:
    station_id, data = item
    return Station(id=station_id, name="", lat=data["Latitude"], lon=data["Longitude"], height=data["Height"])


def parse_stations(text: str, source_format: str) -> list[Station]:
    """Read a published list. Stations without a usable ID or position are left out."""
    rows: Iterable[Any]
    parse: Callable[[Any], Station]
    if source_format == "centipede-csv":
        rows, parse = csv.DictReader(io.StringIO(text)), _centipede_station
    else:
        rows, parse = json.loads(text).items(), _igs_station
    found: dict[str, Station] = {}
    for row in rows:
        try:
            station = parse(row)
        except (KeyError, TypeError, ValueError):
            continue
        if re.fullmatch(STATION_ID, station.id) and math.isfinite(station.lat + station.lon + station.height):
            found.setdefault(station.id, station)
    if not found:
        raise ValueError("No stations in the list")
    return sorted(found.values(), key=lambda s: s.id)


_stations: dict[str, tuple[float, list[Station]]] = {}
_locks: dict[str, asyncio.Lock] = {}


async def stations(network_id: str) -> list[Station]:
    """Stations of a network, read from its own list once a day."""
    source = networks()[network_id].stations
    async with _locks.setdefault(network_id, asyncio.Lock()):
        cached = _stations.get(network_id)
        if cached and time.monotonic() - cached[0] < STATIONS_TTL:
            return cached[1]
        try:
            async with _client() as client:
                text = await _get_text(client, source.url)
            found = parse_stations(text, source.format)
        except (httpx.HTTPError, ValueError):
            if cached:
                logger.warning("Station list of %s not updated", network_id, exc_info=True)
                return cached[1]
            raise
        _stations[network_id] = (time.monotonic(), found)
        return found
