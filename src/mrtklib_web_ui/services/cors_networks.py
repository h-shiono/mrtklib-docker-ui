"""CORS networks with a public archive: where their files and station lists are."""

import asyncio
import csv
import fnmatch
import html
import io
import json
import logging
import math
import re
import time
import tomllib
import unicodedata
from collections.abc import Callable, Iterable
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal

import httpx
from pydantic import BaseModel, ConfigDict, StringConstraints

from mrtklib_web_ui.services.stream_decoders.postext import ecef_to_llh

logger = logging.getLogger(__name__)

DEFINITIONS = Path(__file__).with_suffix(".toml")

HttpsUrl = Annotated[str, StringConstraints(pattern=r"^https://")]

# An IGS station without data for so long is marked
FORMER_AFTER = timedelta(days=60)

TIMEOUT = httpx.Timeout(60.0, connect=15.0)
MAX_TEXT_BYTES = 20_000_000
STATIONS_TTL = 24 * 3600.0


class NotInArchive(Exception):
    """The archive answered, and it does not have the file."""


class DailyFiles(BaseModel):
    """File names of a station and day, the preferred one first."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    name: str
    names: tuple[str, ...]


def expand(template: str, day: date, station: str = "") -> str:
    """Fill in the fields of a file name."""
    return template.format(
        station=station, site=station[:4].lower(), yyyy=f"{day:%Y}", yy=f"{day:%y}", ddd=f"{day:%j}",
    )


class Archive(DailyFiles):
    """Daily files below ``base/yyyy/ddd/``, listed by a web server."""

    base: HttpsUrl
    delay_s: float = 0

    def day_url(self, day: date) -> str:
        """The directory of a day."""
        return f"{self.base}/{day:%Y/%j}"

    def find(self, files: Iterable[str], day: date, station: str = "") -> str | None:
        """The preferred file of a station and day among the names in files."""
        files = sorted(files)
        for template in self.names:
            matches = re.compile(fnmatch.translate(expand(template, day, station))).match
            for name in files:
                if matches(name):
                    return name
        return None


class StationSource(BaseModel):
    """A published list of stations."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    url: HttpsUrl
    format: Literal["centipede-csv", "gsi-html", "igs-json"]


class NetworkInfo(DailyFiles):
    """What the form shows of a network, and the limits of a download."""

    region: str
    about: HttpsUrl
    first_year: int
    days_ago: int
    stations: StationSource
    id_length: int = 9
    terms: HttpsUrl | None = None
    notice: str | None = None
    delay_s: float = 0
    max_files: int = 1000
    account: Literal["gsi"] | None = None
    # Of each station, instead of the merged file of a day
    navigation_names: tuple[str, ...] = ()

    def is_station_id(self, text: str) -> bool:
        """True for an ID that may go into file names."""
        return re.fullmatch(rf"[A-Z0-9]{{{self.id_length}}}", text) is not None

    def files_per_day(self, stations: int, navigation: bool) -> int:
        """Files asked for. The form counts them the same way (CorsForm.tsx)."""
        if not navigation:
            return stations
        return stations * 2 if self.navigation_names else stations + 1


class ListedNetwork(NetworkInfo, Archive):
    """A network whose archive is a web server with directory listings."""


class SftpNetwork(NetworkInfo):
    """A network whose archive is GSI's SFTP server."""

    base: Annotated[str, StringConstraints(pattern=r"^sftp://")]
    directories: tuple[str, ...]


Network = ListedNetwork | SftpNetwork


class Station(BaseModel):
    """A reference station. Position in degrees and metres (ellipsoidal height).

    GEONET: latitude and longitude are good to about 1 km, and some former
    stations have none.
    """

    id: str
    name: str
    # More to find it by: GEONET has the prefecture and the full station number
    detail: str = ""
    # Shown, not searched
    note: str = ""
    lat: float | None = None
    lon: float | None = None
    height: float | None = None


@lru_cache(maxsize=1)
def _definitions() -> tuple[dict[str, Network], Archive]:
    with DEFINITIONS.open("rb") as f:
        data = tomllib.load(f)
    navigation = Archive(**data.pop("navigation"))
    return {
        key: SftpNetwork(**value) if value["base"].startswith("sftp:") else ListedNetwork(**value)
        for key, value in data.items()
    }, navigation


def networks() -> dict[str, Network]:
    """The networks by ID."""
    return _definitions()[0]


def navigation() -> Archive:
    """The merged broadcast ephemerides, for networks without navigation files."""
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
    return Station(
        id=station_id, name="", note=_igs_note(data.get("LastData")),
        lat=data["Latitude"], lon=data["Longitude"], height=data["Height"],
    )


def _igs_note(last_data: Any) -> str:
    """Marks a station without recent data."""
    if not last_data:  # 1 of 234 such stations had data on 2026/350
        return "no recent data"
    try:
        former = date.today() - date.fromisoformat(last_data) > FORMER_AFTER
    except (TypeError, ValueError):
        return ""
    return f"last data {last_data}" if former else ""


def _mesh_centre(code: str) -> tuple[float, float] | None:
    """Centre of the 1 km cell (JIS X 0410) in a GEONET point code.

    ``EL05239303501`` is cell 5239-30-35, with a 0 before and a serial number after.
    """
    match = re.fullmatch(r"EL0(\d\d)(\d\d)([0-7])([0-7])(\d)(\d)\d\d", code)
    if not match:
        return None
    lat1, lon1, lat2, lon2, lat3, lon3 = map(int, match.groups())
    return lat1 / 1.5 + lat2 / 12 + (lat3 + 0.5) / 120, 100 + lon1 + lon2 / 8 + (lon3 + 0.5) / 80


def _gsi_rows(text: str) -> Iterable[list[str]]:
    for row in re.split(r"<tr\b", text, flags=re.IGNORECASE)[1:]:
        cells = re.findall(r"<td[^>]*>(.*?)</td>", row, re.IGNORECASE | re.DOTALL)
        # Half-width and full-width forms of a letter become the same
        yield [unicodedata.normalize("NFKC", html.unescape(re.sub(r"<[^>]+>", "", c))).strip() for c in cells]


def _gsi_station(cells: list[str]) -> Station:
    number, code, name, prefecture = cells[:4]
    if not re.fullmatch(r"[A-Z0-9]{5,6}", number):
        raise ValueError("Not a station")
    lat, lon = _mesh_centre(code) or (None, None)
    # File names have the last four characters
    return Station(id=number[-4:], name=name, detail=f"{prefecture} {number}", lat=lat, lon=lon)


def _rows(text: str, source_format: str) -> tuple[Iterable[Any], Callable[[Any], Station]]:
    if source_format == "centipede-csv":
        return csv.DictReader(io.StringIO(text)), _centipede_station
    if source_format == "gsi-html":
        return _gsi_rows(text), _gsi_station
    return json.loads(text).items(), _igs_station


def parse_stations(text: str, network: Network) -> list[Station]:
    """Read a published list. Rows without a usable ID or with a bad position are left out."""
    rows, parse = _rows(text, network.stations.format)
    found: dict[str, Station] = {}
    for row in rows:
        try:
            station = parse(row)
        except (KeyError, TypeError, ValueError):
            continue
        position = [v for v in (station.lat, station.lon, station.height) if v is not None]
        if network.is_station_id(station.id) and all(map(math.isfinite, position)):
            found.setdefault(station.id, station)
    if not found:
        raise ValueError("No stations in the list")
    return sorted(found.values(), key=lambda s: s.id)


_stations: dict[str, tuple[float, list[Station]]] = {}
_locks: dict[str, asyncio.Lock] = {}


async def stations(network_id: str) -> list[Station]:
    """Stations of a network, read from its own list once a day."""
    network = networks()[network_id]
    async with _locks.setdefault(network_id, asyncio.Lock()):
        cached = _stations.get(network_id)
        if cached and time.monotonic() - cached[0] < STATIONS_TTL:
            return cached[1]
        try:
            async with _client() as client:
                text = await _get_text(client, network.stations.url)
            found = parse_stations(text, network)
        except (httpx.HTTPError, ValueError):
            if cached:
                logger.warning("Station list of %s not updated", network_id, exc_info=True)
                return cached[1]
            raise
        _stations[network_id] = (time.monotonic(), found)
        return found
