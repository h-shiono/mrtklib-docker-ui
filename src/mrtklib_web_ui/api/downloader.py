"""Data downloader API for GNSS data files."""

import asyncio
import contextlib
import ftplib
import logging
import threading
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from functools import partial
from pathlib import Path
from typing import Annotated, Any, BinaryIO, Literal, Self

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator

from mrtklib_web_ui.paths import WORKSPACE_ROOT, has_hidden_component, is_within, resolve_path
from mrtklib_web_ui.services import download_jobs
from mrtklib_web_ui.services.credentials import (
    get_credential,
    get_credential_source,
    has_stored_credential,
    save_credential,
    delete_credential,
)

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
    entry = {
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


def _start(label: str, dest_dir: Path, fetches: list[download_jobs.Fetch]) -> dict[str, Any]:
    if len(fetches) > MAX_FILES:
        raise HTTPException(400, f"{len(fetches)} files are too many for one download (at most {MAX_FILES})")
    return download_jobs.start(label, str(dest_dir), fetches).to_dict()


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


# ── GSI CORS ────────────────────────────────────────────────────────────

class GsiCorsRequest(DayRange):
    station: str = Field(pattern=r"^[A-Za-z0-9_-]+$")
    dest_dir: str = str(DOWNLOADS_DIR / "gsi")


@router.post("/gsi/cors")
async def download_gsi_cors(body: GsiCorsRequest) -> dict[str, Any]:
    """Download GSI CORS data (requires GSI credentials)."""
    dest = _dest_dir(body.dest_dir)
    cred = get_credential("gsi")
    if not cred:
        raise HTTPException(401, "GSI FTP credentials required")
    return _start("GEONET", dest, [
        partial(_gsi_station_day, cred, day, body.station, dest) for day in body.each_day()
    ])


async def _gsi_station_day(cred: tuple[str, str], day: date, station: str, dest: Path) -> dict[str, Any]:
    """Fetch one station-day. Returns history entry."""
    name = f"{station}_{day:%Y%j}.obs"
    entry = {
        "id": str(uuid.uuid4()),
        "filename": name,
        "url": f"ftp://terras.gsi.go.jp/data/GPS_1sec/{day.year}/{day:%j}/{station}/",
        "dest": str(dest / name),
        "status": "downloading",
        "size_bytes": 0,
        "total_bytes": None,
        "timestamp": datetime.now(tz=timezone.utc).isoformat(),
        "error": None,
    }
    _add_history(entry)

    stop = threading.Event()
    try:
        # ftplib blocks: run it in a worker thread so the event loop (RT and
        # relay WebSockets included) keeps going during the transfer.
        entry["size_bytes"] = await asyncio.to_thread(
            _gsi_fetch_station_day, cred, day, station, dest, stop
        )
        entry["status"] = "completed"
    except asyncio.CancelledError:
        # The thread cannot be interrupted: it ends at its next block of data
        stop.set()
        entry["status"] = "cancelled"
        raise
    except Exception as e:
        entry["status"] = "failed"
        entry["error"] = _error_text(e)
        logger.warning(f"GSI CORS download failed: {e}")

    return entry


GSI_FTP_HOST = "terras.gsi.go.jp"
GSI_FTP_TIMEOUT = 60.0  # seconds per blocking socket operation


def _gsi_fetch_station_day(
    cred: tuple[str, str], day: date, station: str, dest: Path, stop: threading.Event,
) -> int:
    """Fetch one station-day directory from GSI FTP into dest (blocking).

    Returns the total size of this station-day's files in dest (fetched now
    or already present), not of everything else in the directory. Setting stop
    ends it, without a partial file.
    """
    def check_stop() -> None:
        if stop.is_set():
            raise InterruptedError("Download cancelled")

    dest.mkdir(parents=True, exist_ok=True)
    total = 0
    with ftplib.FTP(GSI_FTP_HOST, timeout=GSI_FTP_TIMEOUT) as ftp:
        ftp.login(cred[0], cred[1])
        ftp.cwd(f"/data/GPS_1sec/{day.year}/{day:%j}/{station}")
        for fname in ftp.nlst():
            check_stop()
            # Names come from the remote server; never let them leave dest
            if "/" in fname or "\\" in fname or fname.startswith("."):
                continue
            local_path = dest / fname
            if not (local_path.exists() and local_path.stat().st_size > 0):
                part = _part_path(local_path)
                try:
                    with part.open("wb") as f:
                        def write(block: bytes, out: BinaryIO = f) -> None:
                            check_stop()
                            out.write(block)

                        ftp.retrbinary(f"RETR {fname}", write)
                    part.replace(local_path)
                except BaseException:
                    _discard(part)
                    raise
            total += local_path.stat().st_size
    return total
