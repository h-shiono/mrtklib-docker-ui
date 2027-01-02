"""Data downloader API for GNSS data files."""

import asyncio
import contextlib
import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from functools import partial
from pathlib import Path
from typing import Annotated, Any, Literal, Self

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator

from mrtklib_web_ui.paths import WORKSPACE_ROOT, has_hidden_component, is_allowed_path, is_within, resolve_path
from mrtklib_web_ui.services import cors_networks, download_jobs, gsi_sftp, rinex_header
from mrtklib_web_ui.services.cors_networks import Archive, Listings, SftpNetwork
from mrtklib_web_ui.services.credentials import (
    get_credential,
    get_credential_source,
    has_stored_credential,
    save_credential,
    delete_credential,
)
from mrtklib_web_ui.services.gsi_sftp import GeonetClient, StationDay

logger = logging.getLogger(__name__)
router = APIRouter()

DOWNLOADS_DIR = WORKSPACE_ROOT / "downloads"

# In-memory history of files, newest first. Polled while a download runs, so it
# is smaller than the largest job; a job counts its files itself.
_download_history: list[dict[str, Any]] = []
MAX_HISTORY = 300
# Files of one request. Most sources have a file or more a day, so the same
# number of days is enough.
MAX_FILES = 1000
MAX_DAYS = MAX_FILES

GPS_EPOCH = date(1980, 1, 6)


# Request fields that end up in file names or remote paths
Day = Annotated[date, Field(ge=GPS_EPOCH, le=date(2099, 12, 31))]
SESSIONS = "abcdefghijklmnopqrstuvwx"  # one an hour
Session = Annotated[str, Field(pattern=r"^[a-x]$")]


class DayRange(BaseModel):
    """UTC days from start to end, both included."""

    start: Day
    end: Day

    @model_validator(mode="after")
    def _check_order(self) -> Self:
        if self.end < self.start:
            raise ValueError("the end is before the start")
        if (self.end - self.start).days >= MAX_DAYS:
            raise ValueError(f"at most {MAX_DAYS} days")
        return self

    def each_day(self) -> list[date]:
        """The days of the range, in order."""
        return [self.start + timedelta(days=i) for i in range((self.end - self.start).days + 1)]


class SessionRange(DayRange):
    """Hourly sessions, from one of the first day to one of the last day."""

    start_session: Session = "a"
    end_session: Session = "x"

    @model_validator(mode="after")
    def _check_sessions(self) -> Self:
        if self.start == self.end and self.end_session < self.start_session:
            raise ValueError("the end is before the start")
        return self

    def each_session(self) -> list[tuple[date, str]]:
        """The sessions of the range, in order."""
        slots = [(day, session) for day in self.each_day() for session in SESSIONS]
        first = SESSIONS.index(self.start_session)
        last = len(slots) - len(SESSIONS) + SESSIONS.index(self.end_session)
        return slots[first:last + 1]


def _dest_dir(value: str) -> Path:
    """Resolve a download directory; it must be inside /workspace."""
    path = resolve_path(value)
    inside = path == WORKSPACE_ROOT.resolve() or is_within(path, WORKSPACE_ROOT)
    if not inside or has_hidden_component(path):
        raise HTTPException(403, f"Destination must be within /workspace: {value}")
    return path


def _add_history(entry: dict[str, Any]) -> None:
    _download_history.insert(0, entry)
    while len(_download_history) > MAX_HISTORY:
        # The oldest file goes first, but one that failed stays longer
        drop = next(
            (i for i in range(len(_download_history) - 1, 0, -1)
             if _download_history[i]["status"] not in ("failed", "downloading")),
            len(_download_history) - 1,
        )
        del _download_history[drop]


def _new_entry(dest: Path, url: str) -> dict[str, Any]:
    """Add a file to the history, as downloading."""
    entry: dict[str, Any] = {
        "id": str(uuid.uuid4()),
        "filename": dest.name,
        "url": url,
        "dest": str(dest),
        "status": "downloading",
        "size_bytes": 0,
        "total_bytes": None,
        "timestamp": datetime.now(tz=timezone.utc).isoformat(),
        "error": None,
    }
    _add_history(entry)
    return entry


def _part_path(dest: Path) -> Path:
    """Temp name a download is written to, renamed to dest on success.

    Unique per transfer: two requests for the same file must not write
    into (or rename / delete) each other's temp file.
    """
    return dest.with_name(f"{dest.name}.{uuid.uuid4().hex[:12]}.part")


def _discard(part: Path) -> None:
    """Remove a partial file, if its directory was ever made."""
    with contextlib.suppress(OSError):
        part.unlink(missing_ok=True)


# Bytes collected before deciding whether a response is an HTML page: the
# first network chunk can be as short as a few bytes.
HTML_SNIFF_BYTES = 512


def _looks_like_html(head: bytes, content_type: str) -> bool:
    """True for an HTML page (e.g. an Earthdata login page) instead of data."""
    if "text/html" in content_type.lower():
        return True
    start = head.lstrip()[:15].lower()
    return start.startswith((b"<!doctype html", b"<html"))


# NASA Earthdata Login. CDDIS redirects there to authenticate; httpx drops
# credentials on a cross-origin redirect, so they are re-attached for this
# host only (over https), never for any other redirect target.
EARTHDATA_LOGIN_HOST = "urs.earthdata.nasa.gov"


def _earthdata_auth_hook(auth: tuple[str, str]) -> Any:
    header = httpx.BasicAuth(*auth)

    async def hook(request: httpx.Request) -> None:
        if request.url.scheme == "https" and request.url.host == EARTHDATA_LOGIN_HOST:
            request.headers["Authorization"] = next(header.auth_flow(request)).headers["Authorization"]

    return hook


def _reject_html(head: bytes, content_type: str) -> None:
    if _looks_like_html(head, content_type):
        raise ValueError(
            "Server returned an HTML page instead of the file "
            "(login page or error page; check credentials)"
        )


def _error_text(e: Exception) -> str:
    """The reason of a failure for the user; httpx's own text repeats the URL."""
    if isinstance(e, httpx.HTTPStatusError):
        return f"HTTP {e.response.status_code} {e.response.reason_phrase}".rstrip()
    return str(e) or type(e).__name__


async def _download_file(
    url: str,
    dest: Path,
    auth: tuple[str, str] | None = None,
    missing_codes: tuple[int, ...] = (),
    overwrite: bool = False,
) -> dict[str, Any]:
    """Download a single file. Returns history entry.

    The entry's status is completed, skipped (already in dest), failed, or
    unavailable: the server answered with one of missing_codes, its way of
    saying that the archive does not have the file. While it is downloading,
    size_bytes grows, and total_bytes is the full size if the server tells it.
    If the task is cancelled, the status is cancelled and nothing is left.
    With overwrite, a file in dest is replaced once the new one is complete.
    """
    entry = _new_entry(dest, url)

    # Stream to a .part file and rename on success, so a failed or partial
    # transfer never leaves a file that the "already exists" check would skip.
    part = _part_path(dest)
    try:
        # Skip if already exists
        if not overwrite and dest.exists() and dest.stat().st_size > 0:
            entry["status"] = "skipped"
            entry["size_bytes"] = dest.stat().st_size
            return entry

        dest.parent.mkdir(parents=True, exist_ok=True)
        hooks = {"request": [_earthdata_auth_hook(auth)]} if auth else {}
        async with httpx.AsyncClient(timeout=120.0, follow_redirects=True, event_hooks=hooks) as client:
            kwargs: dict[str, Any] = {}
            if auth:
                kwargs["auth"] = auth
            async with client.stream("GET", url, **kwargs) as resp:
                resp.raise_for_status()
                content_type = resp.headers.get("content-type", "")
                # With a content encoding, the length is not that of the file
                length = resp.headers.get("content-length", "")
                if length.isdecimal() and "content-encoding" not in resp.headers:
                    entry["total_bytes"] = int(length)
                size = 0
                head = b""  # prefix held back until it is known not to be HTML
                sniffed = False
                with part.open("wb") as f:
                    async for chunk in resp.aiter_bytes():
                        size += len(chunk)
                        entry["size_bytes"] = size
                        if sniffed:
                            f.write(chunk)
                            continue
                        head += chunk
                        if len(head) >= HTML_SNIFF_BYTES:
                            _reject_html(head, content_type)
                            f.write(head)
                            sniffed = True
                    if not sniffed:  # short body: decide on all of it
                        _reject_html(head, content_type)
                        f.write(head)
            part.replace(dest)
            entry["status"] = "completed"
            entry["size_bytes"] = size
    except asyncio.CancelledError:
        _discard(part)
        entry["status"] = "cancelled"
        entry["size_bytes"] = 0
        raise
    except Exception as e:
        _discard(part)
        entry["status"] = "failed"
        entry["size_bytes"] = 0
        entry["error"] = _error_text(e)
        if isinstance(e, httpx.HTTPStatusError) and e.response.status_code in missing_codes:
            entry["status"] = "unavailable"
            entry["error"] = f"Not in the archive ({entry['error']})"
        logger.warning(f"Download failed {url}: {e}")

    return entry


# ── Credential endpoints ──────────────────────────────────────────────────

@router.get("/credentials")
async def get_credentials() -> dict[str, dict[str, Any]]:
    """Get credential status for all services (never returns passwords)."""
    services = ["earthdata", "gsi"]
    result = {}
    for svc in services:
        source = get_credential_source(svc)
        result[svc] = {
            "configured": source is not None,
            "source": source,
            # Saved in the UI, even if .netrc or the environment override it
            "stored": has_stored_credential(svc),
        }
    return result


class CredentialSaveRequest(BaseModel):
    username: str
    password: str


@router.post("/credentials/{service}")
async def save_cred(service: str, body: CredentialSaveRequest) -> dict[str, bool]:
    """Save credentials for a service."""
    if service not in ("earthdata", "gsi"):
        raise HTTPException(400, "Unknown service")
    save_credential(service, body.username, body.password)
    return {"ok": True}


@router.delete("/credentials/{service}")
async def delete_cred(service: str) -> dict[str, str]:
    """Delete stored credentials for a service."""
    delete_credential(service)
    return {"status": "deleted"}


# ── Download status ─────────────────────────────────────────────────────

@router.get("/status")
async def download_status() -> dict[str, Any]:
    """Running and recent jobs, and the files of all of them, newest first."""
    return {
        "jobs": [job.to_dict() for job in download_jobs.list_jobs()],
        "files": _download_history,
    }


@router.post("/jobs/{job_id}/cancel")
async def cancel_job(job_id: str) -> dict[str, Any]:
    """Stop a running download. The files it has finished stay."""
    job = await download_jobs.cancel(job_id)
    if job is None:
        raise HTTPException(404, "No such download")
    return job.to_dict()


@dataclass(frozen=True)
class RemoteFile:
    """One file to fetch over HTTPS."""

    url: str
    dest: Path
    auth: tuple[str, str] | None = field(default=None, repr=False)
    missing_codes: tuple[int, ...] = ()
    overwrite: bool = False


def _start_files(label: str, dest_dir: Path, remote: list[RemoteFile]) -> dict[str, Any]:
    # A weekly file is asked for once, however many days of its week are in the range
    unique = list(dict.fromkeys(remote))
    return _start(label, dest_dir, [
        partial(
            _download_file, f.url, f.dest,
            auth=f.auth, missing_codes=f.missing_codes, overwrite=f.overwrite,
        )
        for f in unique
    ])


def _check_count(files: int, limit: int = MAX_FILES) -> None:
    if files > limit:
        raise HTTPException(400, f"{files} files are too many for one download (at most {limit})")


def _start(
    label: str, dest_dir: Path, fetches: list[download_jobs.Fetch], close: download_jobs.Close | None = None,
) -> dict[str, Any]:
    _check_count(len(fetches))
    return download_jobs.start(label, str(dest_dir), fetches, close).to_dict()


# ── QZSS downloads ──────────────────────────────────────────────────────

class QzssClasRequest(SessionRange):
    dest_dir: str = str(DOWNLOADS_DIR / "clas")


@router.post("/qzss/clas")
async def download_qzss_clas(body: QzssClasRequest) -> dict[str, Any]:
    """Download QZSS CLAS L6 files."""
    dest_dir = _dest_dir(body.dest_dir)
    remote = []
    for day, ses in body.each_session():
        filename = f"{day:%Y%j}{ses}.l6"
        remote.append(RemoteFile(f"https://sys.qzss.go.jp/archives/l6/{day:%Y}/{filename}", dest_dir / filename))
    return _start_files("QZSS CLAS", dest_dir, remote)


# PRNs in the MADOCA-PPP archive (the same nine on days 2025/100, 2026/100,
# 2026/350 and 2026/364). L6E: orbit, clock and bias; L6D: ionosphere.
MADOCA_L6E_PRNS = ("204", "205", "206", "207", "209", "210", "211")
MADOCA_L6D_PRNS = ("200", "201")
# The archive answers 403, not 404, for a file it does not have.
MADOCA_MISSING = (403, 404)


class QzssMadocaRequest(SessionRange):
    # Any PRN is accepted, so a new satellite works before it is in the lists
    prn: str = Field(default=MADOCA_L6E_PRNS[0], pattern=r"^(2[0-9]{2}|19[0-9]|all)$")
    dest_dir: str = str(DOWNLOADS_DIR / "madoca")


@router.post("/qzss/madoca")
async def download_qzss_madoca(body: QzssMadocaRequest) -> dict[str, Any]:
    """Download QZSS MADOCA L6 files."""
    dest_dir = _dest_dir(body.dest_dir)
    prns = [*MADOCA_L6E_PRNS, *MADOCA_L6D_PRNS] if body.prn == "all" else [body.prn]
    remote = []
    for day, ses in body.each_session():
        for prn in prns:
            # Upper-case session and numeric PRN: the archive is case-sensitive
            filename = f"{day:%Y%j}{ses.upper()}.{prn}.l6"
            remote.append(RemoteFile(
                f"https://l6msg.go.gnss.go.jp/archives/{day:%Y/%j}/{filename}",
                dest_dir / filename,
                missing_codes=MADOCA_MISSING,
            ))
    return _start_files("QZSS MADOCA", dest_dir, remote)


# ── IGS downloads ───────────────────────────────────────────────────────

@router.post("/igs/atx")
async def download_igs_atx() -> dict[str, Any]:
    """Download latest igs20.atx file."""
    dest_dir = DOWNLOADS_DIR / "atx"
    url = "https://files.igs.org/pub/station/general/igs20.atx"
    # The IGS updates the file under the same name
    return _start_files("igs20.atx", dest_dir, [RemoteFile(url, dest_dir / "igs20.atx", overwrite=True)])


class IgsProductRequest(DayRange):
    product_type: Literal["brdc", "sp3", "clk", "erp"] = "brdc"
    analysis_center: str = Field(default="IGS", pattern=r"^[A-Za-z0-9]{3}$")
    dest_dir: str = str(DOWNLOADS_DIR / "igs")


# First GPS week (2022-11-27) whose IGS products have long file names
IGS_LONG_NAMES_WEEK = 2238
CDDIS_ARCHIVE = "https://cddis.nasa.gov/archive/gnss"


def _igs_final_erp_name(gps_week: int) -> str:
    """Name of the final ERP: one file a week, dated by the week's first day."""
    week_start = GPS_EPOCH + timedelta(weeks=gps_week)
    if gps_week < IGS_LONG_NAMES_WEEK:
        return f"igs{week_start:%y}P{gps_week}.erp.Z"
    return f"IGS0OPSFIN_{week_start:%Y%j}0000_07D_01D_ERP.ERP.gz"


def _igs_product_path(product_type: str, center: str, day: date) -> str:
    """Path of a product below CDDIS_ARCHIVE."""
    if product_type == "brdc":
        # The merged broadcast file is under data/daily/YYYY/DDD/YYp/, not products/<week>/.
        return f"data/daily/{day:%Y/%j/%y}p/BRDC00IGS_R_{day:%Y%j}0000_01D_MN.rnx.gz"
    gps_week = (day - GPS_EPOCH).days // 7
    name = {
        "sp3": f"{center}0OPSFIN_{day:%Y%j}0000_01D_15M_ORB.SP3.gz",
        "clk": f"{center}0OPSFIN_{day:%Y%j}0000_01D_30S_CLK.CLK.gz",
        "erp": _igs_final_erp_name(gps_week),
    }[product_type]
    return f"products/{gps_week}/{name}"


@router.post("/igs/products")
async def download_igs_products(body: IgsProductRequest) -> dict[str, Any]:
    """Download IGS products (requires NASA Earthdata credentials)."""
    dest_dir = _dest_dir(body.dest_dir)
    cred = get_credential("earthdata")
    if not cred:
        raise HTTPException(401, "NASA Earthdata credentials required")
    remote = []
    for day in body.each_day():
        path = _igs_product_path(body.product_type, body.analysis_center.upper(), day)
        remote.append(RemoteFile(f"{CDDIS_ARCHIVE}/{path}", dest_dir / path.rsplit("/", 1)[1], auth=cred))
    return _start_files(f"IGS {body.product_type}", dest_dir, remote)


# ── CORS networks ─────────────────────────────────────────────────────

@router.get("/cors/networks")
async def cors_network_list() -> list[dict[str, Any]]:
    """The CORS networks, as the form needs them."""
    return [
        {
            "id": key,
            "station_navigation": bool(network.navigation_names),
            **network.model_dump(include={
                "name", "region", "about", "terms", "notice", "first_year", "days_ago", "delay_s", "max_files",
                "id_length", "account",
            }),
        }
        for key, network in cors_networks.networks().items()
    ]


@router.get("/cors/networks/{network}/stations")
async def cors_station_list(network: str) -> list[cors_networks.Station]:
    """Stations of a network, from its own published list."""
    if network not in cors_networks.networks():
        raise HTTPException(404, "Unknown network")
    try:
        return await cors_networks.stations(network)
    except (httpx.HTTPError, ValueError) as e:
        raise HTTPException(502, f"Could not read the station list: {_error_text(e)}") from e


@router.get("/cors/position")
async def observation_file_position(path: str) -> dict[str, float]:
    """Approximate position in the header of an observation file, to find near stations."""
    target = resolve_path(path)
    if not is_allowed_path(target) or has_hidden_component(target):
        raise HTTPException(403, "Access denied")
    if not target.is_file():
        raise HTTPException(404, "File not found")
    try:
        lat, lon = await asyncio.to_thread(rinex_header.approx_position, target)
    except (OSError, ValueError) as e:
        raise HTTPException(400, _error_text(e)) from e
    return {"lat": lat, "lon": lon}


class CorsRequest(DayRange):
    network: str
    stations: list[str] = Field(min_length=1, max_length=MAX_FILES)
    navigation: bool = True
    dest_dir: str


@router.post("/cors")
async def download_cors(body: CorsRequest) -> dict[str, Any]:
    """Download daily observations of stations, and navigation data."""
    network = cors_networks.networks().get(body.network)
    if network is None:
        raise HTTPException(404, "Unknown network")
    dest_dir = _dest_dir(body.dest_dir)
    stations = list(dict.fromkeys(body.stations))
    for station in stations:
        if not network.is_station_id(station):
            raise HTTPException(422, f"Not a station ID of {network.name}: {station[:20]!r}")
    days = body.each_day()
    _check_count(len(days) * network.files_per_day(len(stations), body.navigation), network.max_files)
    if isinstance(network, SftpNetwork):
        return _start_sftp(network, stations, days, dest_dir, body.navigation)
    listings = Listings()
    fetches: list[download_jobs.Fetch] = []
    for day in days:
        fetches += [partial(_archive_file, listings, network, day, dest_dir, station) for station in stations]
        if body.navigation:
            fetches.append(partial(_archive_file, listings, cors_networks.navigation(), day, dest_dir))
    return _start(network.name, dest_dir, fetches)


def _start_sftp(
    network: SftpNetwork, stations: list[str], days: list[date], dest_dir: Path, navigation: bool,
) -> dict[str, Any]:
    cred = get_credential(network.account) if network.account else None
    if not cred:
        raise HTTPException(401, "GSI SFTP credentials required")
    client = GeonetClient(*cred)
    kinds = (_geonet_obs, _geonet_nav) if navigation else (_geonet_obs,)
    targets = [StationDay(network, station, day) for day in days for station in stations]
    fetches = [partial(fetch, client, target, dest_dir) for target in targets for fetch in kinds]
    return _start(network.name, dest_dir, fetches, close=client.close)


async def _archive_file(
    listings: Listings, archive: Archive, day: date, dest_dir: Path, station: str = "",
) -> dict[str, Any]:
    """Fetch the file of a station and day, whatever its exact name. Returns history entry."""
    url = archive.day_url(day)
    try:
        # One that is there is skipped without asking the archive
        present = (p.name for p in dest_dir.iterdir()) if dest_dir.is_dir() else ()
        name = archive.find(present, day, station)
        if name is None:
            name = await listings.find(archive, day, station)
            await cors_networks.wait_turn(archive)
    except (cors_networks.NotInArchive, httpx.HTTPError, OSError, ValueError) as e:
        entry = _new_entry(dest_dir / f"{station or archive.name} {day}", f"{url}/")
        missing = isinstance(e, cors_networks.NotInArchive)
        entry.update(status="unavailable" if missing else "failed", error=_error_text(e))
        return entry
    return await _download_file(f"{url}/{name}", dest_dir / name, missing_codes=(404,))


# ── GEONET ────────────────────────────────────────────────────────────

async def _geonet_obs(client: GeonetClient, target: StationDay, dest_dir: Path) -> dict[str, Any]:
    """Fetch the observation file, as it is in the archive. Returns history entry."""
    async def fetch(entry: dict[str, Any]) -> None:
        def progress(done: int, total: int) -> None:
            entry["size_bytes"], entry["total_bytes"] = done, total

        path = await client.obs_path(target)
        dest = dest_dir / path.rsplit("/", 1)[1]
        entry.update(filename=dest.name, url=f"sftp://{gsi_sftp.HOST}{path}", dest=str(dest))
        part = _part_path(dest)
        try:
            await client.get(path, str(part), progress)
            part.replace(dest)
        finally:
            _discard(part)
        entry["size_bytes"] = dest.stat().st_size

    return await _geonet_file(dest_dir, target.obs_names, target.obs_names, fetch)


async def _geonet_nav(client: GeonetClient, target: StationDay, dest_dir: Path) -> dict[str, Any]:
    """Fetch the navigation data, one file for each system. Returns history entry."""
    async def fetch(entry: dict[str, Any]) -> None:
        path = await client.nav_path(target)
        name = path.rsplit("/", 1)[1]
        entry.update(filename=name, url=f"sftp://{gsi_sftp.HOST}{path}", dest=str(dest_dir / name))
        part = _part_path(dest_dir / name)
        try:
            await client.get(path, str(part), lambda done, total: None)
            if not name.endswith(".tar.gz"):
                entry["size_bytes"] = part.stat().st_size
                part.replace(dest_dir / name)
                return
            files = await asyncio.to_thread(lambda: gsi_sftp.unpack_nav(part.read_bytes(), target))
        finally:
            _discard(part)
        # GPS comes last: its file says that the others are there too
        for nav_name, content in files.items():
            nav_part = _part_path(dest_dir / nav_name)
            try:
                nav_part.write_bytes(content)
                nav_part.replace(dest_dir / nav_name)
            finally:
                _discard(nav_part)
        # Name what is there now: the archive itself is not kept
        first, *others = reversed(files)
        entry.update(
            filename=", ".join([first, *(Path(other).suffix for other in others)]),
            dest=str(dest_dir / first),
            size_bytes=sum(map(len, files.values())),
        )

    gps = f"{target.stem}.{target.day:%y}n"
    return await _geonet_file(dest_dir, target.nav_names, (gps, f"{gps}.gz"), fetch)


async def _geonet_file(
    dest_dir: Path,
    names: tuple[str, ...],
    present: tuple[str, ...],
    fetch: Callable[[dict[str, Any]], Awaitable[None]],
) -> dict[str, Any]:
    """Run fetch, unless a file of present is in dest_dir. Returns history entry."""
    entry = _new_entry(dest_dir / names[0], f"sftp://{gsi_sftp.HOST}/data/")
    try:
        for name in present:
            path = dest_dir / name
            if path.exists() and path.stat().st_size > 0:
                entry.update(filename=name, dest=str(path), status="skipped", size_bytes=path.stat().st_size)
                return entry
        dest_dir.mkdir(parents=True, exist_ok=True)
        await fetch(entry)
        entry["status"] = "completed"
    except asyncio.CancelledError:
        entry.update(status="cancelled", size_bytes=0)
        raise
    except cors_networks.NotInArchive as e:
        entry.update(status="unavailable", error=str(e))
    except Exception as e:
        entry.update(status="failed", size_bytes=0, error=_error_text(e))
        logger.warning(f"GEONET download failed {entry['filename']}: {entry['error']}")
    return entry
