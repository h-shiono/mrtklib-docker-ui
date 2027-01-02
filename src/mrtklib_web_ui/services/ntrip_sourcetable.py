"""The source table of an NTRIP caster: its mountpoints (#301).

An NTRIP 1 caster answers ``SOURCETABLE 200 OK``, which is not an HTTP status
line and which httpx refuses, so the reply is read here. NTRIP 2 casters answer
as HTTP, some of them in chunks.
"""

import asyncio
import base64
import contextlib
import math
import re

from pydantic import BaseModel

DEFAULT_PORT = 2101
TIMEOUT_S = 15.0
# rtk2go, one of the largest casters, sends about 130 kB
MAX_BYTES = 4_000_000

END = b"ENDSOURCETABLE"
# In the reply as received: END on a line of its own
_END_LINE = re.compile(rb"(?:^|\n)ENDSOURCETABLE[ \t]*(?:\r?\n|$)")


class SourceTableError(Exception):
    """The table could not be read; the text is for the user."""


class Mountpoint(BaseModel):
    """One STR entry. Text is as the caster gives it, empty if it does not."""

    mountpoint: str
    identifier: str = ""
    format: str = ""
    format_details: str = ""
    nav_system: str = ""
    network: str = ""
    country: str = ""
    lat: float | None = None
    lon: float | None = None
    # The caster wants the client's position (GGA), as for a VRS
    nmea: bool = False
    # N: none, B: basic, D: digest
    authentication: str = ""
    bitrate: int | None = None


def _position(lat: str, lon: str) -> tuple[float | None, float | None]:
    try:
        la, lo = float(lat), float(lon)
    except ValueError:
        return None, None
    if not (math.isfinite(la) and math.isfinite(lo) and abs(la) <= 90 and -180 <= lo <= 360):
        return None, None
    if la == 0 and lo == 0:  # the usual way to say "not known"
        return None, None
    return la, round(lo - 360, 6) if lo > 180 else lo


def parse_sourcetable(text: str) -> list[Mountpoint]:
    """The STR entries. Lines that cannot be used are left out, and missing
    fields are left empty: many tables are written by hand."""
    found = []
    for line in text.splitlines():
        if not line.startswith("STR;"):
            continue
        f = [x.strip() for x in line.split(";")]
        f += [""] * (18 - len(f))
        # A name with these would change the stream path it is put into
        if not f[1] or re.search(r"[\s/@\x00-\x1f\x7f]", f[1]):
            continue
        lat, lon = _position(f[9], f[10])
        found.append(Mountpoint(
            mountpoint=f[1], identifier=f[2], format=f[3], format_details=f[4],
            nav_system=f[6], network=f[7], country=f[8], lat=lat, lon=lon,
            nmea=f[11] == "1", authentication=f[15].upper(),
            # 0 is a caster that does not know it
            bitrate=int(f[17]) or None if re.fullmatch(r"[0-9]{1,9}", f[17]) else None,
        ))
    return found


def _request(host: str, port: int, user: str, password: str) -> bytes:
    lines = [
        "GET / HTTP/1.0",
        f"Host: {host}:{port}",
        # NTRIP 1 casters refuse a client whose name does not start with NTRIP
        "User-Agent: NTRIP MRTKLIB-Web-UI",
        "Accept: */*",
        "Connection: close",
    ]
    if user or password:
        token = base64.b64encode(f"{user}:{password}".encode()).decode("ascii")
        lines.append(f"Authorization: Basic {token}")
    return ("\r\n".join(lines) + "\r\n\r\n").encode("ascii")


def _split(raw: bytes) -> tuple[str, dict[str, str], bytes]:
    """Status line, headers (names in lower case) and body."""
    head, _, body = raw.partition(b"\r\n\r\n")
    status, *lines = head.decode("latin-1").splitlines() or [""]
    pairs = (line.partition(":") for line in lines)
    return status.strip(), {k.strip().lower(): v.strip() for k, sep, v in pairs if sep}, body


def _is_chunked(headers: dict[str, str]) -> bool:
    return "chunked" in headers.get("transfer-encoding", "").lower()


def _dechunk(body: bytes) -> bytes:
    """Join the chunks; one that is cut off or broken ends the body."""
    out = bytearray()
    pos = 0
    while (eol := body.find(b"\r\n", pos)) >= 0:
        size = body[pos:eol].split(b";")[0].strip()
        if not re.fullmatch(rb"[0-9A-Fa-f]{1,8}", size) or int(size, 16) == 0:
            break
        start = eol + 2
        end = start + int(size, 16)
        out += body[start:end]
        pos = end + 2
    return bytes(out)


class _Reply:
    """A reply as it arrives, to know when all of it is there: some casters do
    not close the connection."""

    def __init__(self) -> None:
        self.raw = bytearray()
        self._body_at = 0  # 0 until the headers are complete
        self._headers: dict[str, str] = {}

    def add(self, chunk: bytes) -> None:
        self.raw += chunk
        if not self._body_at and (end := self.raw.find(b"\r\n\r\n")) >= 0:
            self._body_at = end + 4
            self._headers = _split(bytes(self.raw[:self._body_at]))[1]

    def is_complete(self) -> bool:
        if self._body_at:
            if _is_chunked(self._headers):
                return self.raw.endswith(b"0\r\n\r\n")
            length = self._headers.get("content-length", "")
            if length.isdecimal() and len(self.raw) - self._body_at >= int(length):
                return True
        return bool(_END_LINE.search(self.raw[-64:]))


async def _exchange(host: str, port: int, request: bytes) -> bytes:
    reader, writer = await asyncio.open_connection(host, port)
    try:
        writer.write(request)
        await writer.drain()
        reply = _Reply()
        while chunk := await reader.read(65536):
            reply.add(chunk)
            if len(reply.raw) > MAX_BYTES:
                raise SourceTableError("The reply is too large for a source table")
            if reply.is_complete():
                break
        return bytes(reply.raw)
    finally:
        writer.close()
        with contextlib.suppress(OSError):
            await writer.wait_closed()


def _table(raw: bytes) -> bytes:
    """The table in a reply, or SourceTableError. The reply itself is not
    repeated in the error: it can come from any server."""
    status, headers, body = _split(raw)
    if status.upper().startswith("SOURCETABLE 200"):
        # Without a blank line after the headers, the table is part of the head
        return _dechunk(body) if _is_chunked(headers) else raw
    http = re.match(r"HTTP/\d\.\d (\d{3})", status)
    code = int(http[1]) if http else None
    if code in (401, 403) or re.match(r"ERROR\b.*(password|auth)", status, re.IGNORECASE):
        raise SourceTableError("The caster refused the user name or password")
    if code is not None and code != 200:
        raise SourceTableError(f"The caster answered HTTP {code}")
    if code == 200:
        table = _dechunk(body) if _is_chunked(headers) else body
        if re.search(rb"^(STR|CAS|NET);|^" + END, table, re.MULTILINE):
            return table
    raise SourceTableError("The server did not answer with an NTRIP source table")


async def fetch_sourcetable(host: str, port: int, user: str = "", password: str = "") -> list[Mountpoint]:
    """Ask a caster for its mountpoints. Raises SourceTableError."""
    try:
        async with asyncio.timeout(TIMEOUT_S):
            raw = await _exchange(host, port, _request(host, port, user, password))
    except TimeoutError:
        raise SourceTableError(f"No complete answer from {host}:{port} within {TIMEOUT_S:.0f} s") from None
    except (OSError, UnicodeError) as e:
        reason = getattr(e, "strerror", None) or type(e).__name__
        raise SourceTableError(f"Cannot connect to {host}:{port}: {reason}") from None
    if not raw:
        raise SourceTableError(
            f"{host}:{port} closed the connection without an answer. Casters that need TLS are not supported",
        )
    table = _table(raw)
    try:
        text = table.decode("utf-8")
    except UnicodeDecodeError:
        text = table.decode("latin-1")
    return parse_sourcetable(text)
