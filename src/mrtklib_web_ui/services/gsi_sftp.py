"""GEONET observations from the SFTP server of the Geospatial Information Authority of Japan."""

import asyncio
import io
import re
import tarfile
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

import asyncssh

HOST = "terras.gsi.go.jp"
PORT = 22

# The server's only host key, read on 2027-01-02. GSI does not publish it or its
# fingerprint: SHA256:ntCeEOpf3YA+d+aWE3iBrKBNZZABDq0R70E4j/9E0TE
HOST_KEY = (
    "ssh-rsa "
    "AAAAB3NzaC1yc2EAAAADAQABAAACAQDTpmQppe+/Dp00D4DXZtXCHFLv2/OwObu52AWo90zRI9gPSxzr2Ft3DwBO"
    "ynI8COVnprBb/zHGyiHPuNcI9wW7NK/QPjyg1Y4yxBgXMV+AX5mg8HgObxiV2f8uCi7w9BxU1ivLeOBMhR78+2ug"
    "IBvrOz5QWlOS/0dJLSSR8TqZCKAwjHNAlAq2OxC+46xrPuzbol2bskx+VxB/Ic4zLfnYe0M0zod2tMFLKQQA45B2"
    "WgEe4ac73hmmFwHeSDmtCcRS56UDObwperOx4Wu3JKYB/76l1JnOTHqGVq0s/MS7i84JdFIUNhLivjkRgOQMTC75"
    "i5LCVEG5N4qyoK+/nAy6cUH8ZlRVoE5GJE3uLae2pfxYtmYEyflqPlKw6iAZIgZFXwpIUPCCxBS8IycRgsTJQ2GH"
    "y3PfSwhL7dJJ+J3cE4ffDgECb6Lvkm/dVN8Z4uVPwYJbXogtBY74j1GQZfvQLLZXy0qq2HNQrur2Zow6TQqFMda4"
    "4JiWZBVZz21jBOW4BvZjaUDt856TS907Q7/zxI/LpXoRXMv3zHGrArXfi6ctLd9+QE0bk7vhxuRVT54wY9qUoxRG"
    "1BGQ2sXww+o8HNPwALklG2vM/uxoSslky2QD321vHmPQvnW3Es6vjkW4DQroP4w7fEx7VJdiT7MHNg/N+Yf9za/r"
    "8YbybHbkAw=="
)

# 30 s RINEX, by year / day of year. Each directory covers a part of the archive,
# and they overlap: take the first one that has the station. Seen on 2027-01-02:
#   GRJE_4.01  2024/247 -
#   GRJE_3.02  2016/306 - 2024/246
#   GRJE_2.12  2012/194 - 2017/058
#   GR_2.11    2012/195 - 2016/305
#   G_2.11     1994/080 - (few stations in the last years)
DIRECTORIES = ("GRJE_4.01", "GRJE_3.02", "GRJE_2.12", "GR_2.11", "G_2.11")

MAX_NAV_BYTES = 50_000_000


class NotAvailable(Exception):
    """The archive does not have the file."""


class LoginFailed(Exception):
    """Trying again with the same account would fail too."""


@dataclass(frozen=True)
class StationDay:
    """The daily files of a station. The names are built here, not read from the server."""

    station: str
    day: date

    @property
    def stem(self) -> str:
        """``ssssddd0``: station, day of year, and session 0 for the whole day."""
        return f"{self.station}{self.day:%j}0"

    @property
    def obs_names(self) -> tuple[str, str]:
        """Hatanaka-compressed, or plain RINEX (GRJE_2.12)."""
        return f"{self.stem}.{self.day:%y}d.gz", f"{self.stem}.{self.day:%y}o.gz"

    @property
    def nav_names(self) -> tuple[str, str]:
        """One archive of all systems, or GPS only (G_2.11)."""
        return f"{self.stem}.{self.day:%y}N.tar.gz", f"{self.stem}.{self.day:%y}n.gz"

    def missing_reason(self, now: datetime | None = None) -> str:
        """Why there is no daily file."""
        now = now or datetime.now(tz=timezone.utc)
        if now.date() - self.day < timedelta(days=2):
            return "Not published yet (GSI makes the daily file at about 19:20 UTC of the next day)"
        return "Not in the archive"


def unpack_nav(data: bytes, target: StationDay) -> dict[str, bytes]:
    """The navigation files in an ``N.tar.gz``, by name. GPS is the last one."""
    expected = re.compile(rf"{re.escape(target.stem)}\.{target.day:%y}(?![do])[a-z]")
    files: dict[str, bytes] = {}
    size = 0
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        for member in tar:
            size += member.size
            if size > MAX_NAV_BYTES:
                raise ValueError("The navigation archive is too large")
            # Names come from the server: take only what belongs to this station and day
            if member.isfile() and expected.fullmatch(member.name):
                content = tar.extractfile(member)
                if content is not None:
                    files[member.name] = content.read()
    if not files:
        raise ValueError("No navigation file in the archive")
    return dict(sorted(files.items(), key=lambda item: item[0].endswith("n")))


class GeonetClient:
    """One connection for the files of a download, opened when it is first needed."""

    def __init__(self, username: str, password: str) -> None:
        self._login = (username, password)
        self._connection: asyncssh.SSHClientConnection | None = None
        self._sftp: asyncssh.SFTPClient | None = None
        self._refused: LoginFailed | None = None
        self._found: dict[StationDay, tuple[str, str | None] | None] = {}

    async def _client(self) -> asyncssh.SFTPClient:
        # A wrong password is tried once, not once for each file
        if self._refused:
            raise self._refused
        if self._sftp and self._connection and not self._connection.is_closed():
            return self._sftp
        await self.close()
        username, password = self._login
        try:
            self._connection = await asyncssh.connect(
                HOST,
                PORT,
                username=username,
                password=password,
                known_hosts=asyncssh.import_known_hosts(f"{HOST} {HOST_KEY}\n"),
                preferred_auth="password",
                # Nothing from the user's own SSH setup
                config=None,
                client_keys=None,
                agent_path=None,
                connect_timeout=30,
                login_timeout=30,
                keepalive_interval=15,
            )
        except asyncssh.PermissionDenied as e:
            self._refused = LoginFailed("The GSI server refused the user name or password of the SFTP account")
            raise self._refused from e
        except asyncssh.HostKeyNotVerifiable as e:
            self._refused = LoginFailed(f"Not connected: the host key of {HOST} is not the expected one")
            raise self._refused from e
        self._sftp = await self._connection.start_sftp_client()
        return self._sftp

    async def close(self) -> None:
        """Close the connection, if there is one."""
        connection, self._connection, self._sftp = self._connection, None, None
        if connection:
            connection.close()

    async def _find(self, target: StationDay) -> tuple[str, str | None] | None:
        """Paths of the observation and navigation files, from the same directory."""
        if target not in self._found:
            sftp = await self._client()

            async def first(directory: str, names: tuple[str, ...]) -> str | None:
                for name in names:
                    path = f"/data/{directory}/{target.day:%Y/%j}/{name}"
                    if await sftp.isfile(path):
                        return path
                return None

            found = None
            for directory in DIRECTORIES:
                obs = await first(directory, target.obs_names)
                if obs:
                    found = obs, await first(directory, target.nav_names)
                    break
            # Only a finished search: one that failed says nothing about the archive
            self._found[target] = found
        return self._found[target]

    async def obs_path(self, target: StationDay) -> str:
        """Path of the observation file on the server."""
        found = await self._find(target)
        if not found:
            raise NotAvailable(target.missing_reason())
        return found[0]

    async def nav_path(self, target: StationDay) -> str:
        """Path of the navigation file on the server."""
        found = await self._find(target)
        if not found or not found[1]:
            raise NotAvailable(target.missing_reason())
        return found[1]

    async def get(self, path: str, local: str, progress: Callable[[int, int], None]) -> None:
        """Copy a file; progress is called with the bytes done and the full size."""
        sftp = await self._client()
        copy = asyncio.ensure_future(
            sftp.get(
                path,
                local,
                # With sparse on (the default), a file cut short is not an error
                sparse=False,
                progress_handler=lambda _src, _dst, done, total: progress(done, total),
            )
        )
        try:
            await asyncio.shield(copy)
        except asyncio.CancelledError:
            # A cancelled copy first waits for the server to close the file, which
            # a stalled server never does: end the connection under it.
            if self._connection:
                self._connection.abort()
            await asyncio.gather(copy, return_exceptions=True)
            raise
