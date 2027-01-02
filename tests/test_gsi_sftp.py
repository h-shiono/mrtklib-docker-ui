"""GEONET over SFTP, against a local SFTP server (#296)."""

import asyncio
import gzip
import io
import tarfile
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from urllib.parse import urlsplit

import asyncssh
import pytest

from mrtklib_web_ui.api import downloader
from mrtklib_web_ui.services import cors_networks, gsi_sftp
from mrtklib_web_ui.services.gsi_sftp import GeonetClient, StationDay

GEONET = cors_networks.networks()["geonet"]
DAY = StationDay(GEONET, "0200", date(2026, 12, 16))
HOST_KEY = asyncssh.generate_private_key("ssh-ed25519")


def nav_archive(members):
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode="w:gz") as tar:
        for name, content in members.items():
            info = tarfile.TarInfo(name)
            info.size = len(content)
            tar.addfile(info, io.BytesIO(content))
    return data.getvalue()


@pytest.fixture
def archive(tmp_path, monkeypatch):
    """add(directory, name, content) puts a file of DAY on the server."""
    monkeypatch.setattr(downloader, "_download_history", [])
    root = tmp_path / "server"

    def add(directory, name, content):
        path = root / "data" / directory / "2026" / "350" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)

    add.root = root
    root.mkdir()
    return add


@asynccontextmanager
async def server(archive, monkeypatch, known_key=HOST_KEY, handler=None):
    """Run the SFTP server; yields the list of login attempts."""
    logins = []

    class Auth(asyncssh.SSHServer):
        def begin_auth(self, username):
            return True

        def password_auth_supported(self):
            return True

        def validate_password(self, username, password):
            logins.append(username)
            return (username, password) == ("user", "pw")

    def sftp(chan):
        return (handler or asyncssh.SFTPServer)(chan, chroot=str(archive.root))

    listener = await asyncssh.create_server(
        Auth, "127.0.0.1", 0, server_host_keys=[HOST_KEY], sftp_factory=sftp,
    )
    monkeypatch.setattr(gsi_sftp, "HOST", "127.0.0.1")
    monkeypatch.setattr(gsi_sftp, "PORT", listener.get_port())
    monkeypatch.setattr(gsi_sftp, "HOST_KEY", known_key.export_public_key().decode().strip())
    try:
        yield logins
    finally:
        listener.close()


async def fetch(client, dest, target=DAY):
    return [await f(client, target, dest) for f in (downloader._geonet_obs, downloader._geonet_nav)]


def run(archive, monkeypatch, dest, password="pw", **kwargs):
    async def main():
        async with server(archive, monkeypatch, **kwargs) as logins:
            client = GeonetClient("user", password)
            try:
                return await fetch(client, dest), await fetch(client, dest), logins
            finally:
                await client.close()

    return asyncio.run(main())


def names(path):
    return sorted(p.name for p in path.iterdir())


def test_observations_are_kept_and_navigation_is_unpacked(archive, monkeypatch, tmp_path):
    archive("GRJE_4.01", "02003500.26d.gz", b"obs")
    archive("GRJE_4.01", "02003500.26N.tar.gz", nav_archive({"02003500.26n": b"gps", "02003500.26g": b"glonass"}))
    dest = tmp_path / "out"
    first, second, logins = run(archive, monkeypatch, dest)

    assert [(e["status"], e["filename"], e["size_bytes"]) for e in first] == [
        ("completed", "02003500.26d.gz", 3), ("completed", "02003500.26n, .26g", 10),
    ]
    assert first[1]["dest"] == str(dest / "02003500.26n")  # not the archive, which is not kept
    assert first[0]["url"] == "sftp://127.0.0.1/data/GRJE_4.01/2026/350/02003500.26d.gz"
    assert names(dest) == ["02003500.26d.gz", "02003500.26g", "02003500.26n"]
    assert (dest / "02003500.26g").read_bytes() == b"glonass"
    assert [e["status"] for e in second] == ["skipped", "skipped"]
    assert logins == ["user"]  # one connection for all


def test_first_directory_with_the_station_gives_both_files(archive, monkeypatch, tmp_path):
    archive("GRJE_4.01", "99993500.26d.gz", b"another station")
    archive("GRJE_2.12", "02003500.26o.gz", b"plain")
    archive("GRJE_2.12", "02003500.26N.tar.gz", nav_archive({"02003500.26n": b"2.12"}))
    archive("G_2.11", "02003500.26d.gz", b"older")
    archive("G_2.11", "02003500.26n.gz", b"older")
    dest = tmp_path / "out"
    first, _, _ = run(archive, monkeypatch, dest)
    assert all("/GRJE_2.12/" in e["url"] for e in first)
    assert names(dest) == ["02003500.26n", "02003500.26o.gz"]


def test_gps_only_navigation_is_a_plain_file(archive, monkeypatch, tmp_path):
    archive("G_2.11", "02003500.26d.gz", b"obs")
    archive("G_2.11", "02003500.26n.gz", gzip.compress(b"gps"))
    dest = tmp_path / "out"
    _, second, _ = run(archive, monkeypatch, dest)
    assert names(dest) == ["02003500.26d.gz", "02003500.26n.gz"]
    assert [e["status"] for e in second] == ["skipped", "skipped"]


def test_a_missing_station_is_unavailable(archive, monkeypatch, tmp_path):
    first, _, _ = run(archive, monkeypatch, tmp_path / "out")
    assert [(e["status"], e["error"]) for e in first] == [("unavailable", "Not in the archive")] * 2


def test_reason_for_a_day_whose_file_is_not_made_yet():
    now = datetime(2026, 12, 17, 18, 0, tzinfo=timezone.utc)
    assert "Not published yet" in DAY.missing_reason(now)
    assert DAY.missing_reason(now.replace(day=18)) == "Not in the archive"


def test_a_failed_search_is_not_a_missing_file(archive, monkeypatch, tmp_path):
    class Broken(asyncssh.SFTPServer):
        def stat(self, path):
            raise asyncssh.SFTPFailure("Try later")

    first, _, _ = run(archive, monkeypatch, tmp_path / "out", handler=Broken)
    assert [e["status"] for e in first] == ["failed", "failed"]


def test_a_wrong_password_is_tried_once(archive, monkeypatch, tmp_path):
    first, second, logins = run(archive, monkeypatch, tmp_path / "out", password="secret-wrong")
    assert {e["status"] for e in first + second} == {"failed"}
    assert "refused the user name or password" in first[0]["error"] and "secret-wrong" not in first[0]["error"]
    assert logins == ["user"]


def test_another_host_key_gets_no_password(archive, monkeypatch, tmp_path):
    first, _, logins = run(
        archive, monkeypatch, tmp_path / "out", known_key=asyncssh.generate_private_key("ssh-ed25519"),
    )
    assert "host key" in first[0]["error"]
    assert logins == []


def test_the_definition_is_for_the_server_of_the_host_key():
    assert urlsplit(GEONET.base).netloc == gsi_sftp.HOST


def test_the_shipped_host_key_is_the_documented_one():
    key = asyncssh.import_public_key(gsi_sftp.HOST_KEY)
    assert key.get_fingerprint() == "SHA256:ntCeEOpf3YA+d+aWE3iBrKBNZZABDq0R70E4j/9E0TE"


def test_a_file_cut_short_is_not_kept(archive, monkeypatch, tmp_path):
    archive("GRJE_4.01", "02003500.26d.gz", b"x" * 1_000_000)
    dest = tmp_path / "out"

    class Short(asyncssh.SFTPServer):
        """Ends the file after 1000 bytes."""

        def read(self, file_obj, offset, size):
            file_obj.seek(offset)
            return file_obj.read(1000) if offset == 0 else b""

    (obs, _), _, _ = run(archive, monkeypatch, dest, handler=Short)
    assert (obs["status"], obs["size_bytes"]) == ("failed", 0)
    assert names(dest) == []


def test_cancel_within_a_file_leaves_nothing(archive, monkeypatch, tmp_path):
    archive("GRJE_4.01", "02003500.26d.gz", b"x" * 1_000_000)
    dest = tmp_path / "out"
    stalled = []

    class Slow(asyncssh.SFTPServer):
        """Sends the first 1000 bytes, and the rest after 5 s."""

        async def read(self, file_obj, offset, size):
            stalled.append(offset)
            if offset:
                await asyncio.sleep(5)
            file_obj.seek(offset)
            return file_obj.read(size if offset else 1000)

    async def main():
        async with server(archive, monkeypatch, handler=Slow):
            client = GeonetClient("user", "pw")
            task = asyncio.create_task(downloader._geonet_obs(client, DAY, dest))
            while not any(stalled):
                assert not task.done()
                await asyncio.sleep(0.01)
            assert len(list(dest.glob("*.part"))) == 1
            task.cancel()
            # At once, not when the server answers again
            done, _ = await asyncio.wait({task}, timeout=2)
            await asyncio.gather(task, return_exceptions=True)
            await client.close()
            assert done and task.cancelled()

    asyncio.run(main())
    assert names(dest) == []
    assert downloader._download_history[0]["status"] == "cancelled"


def test_navigation_archive_takes_only_the_expected_names():
    data = nav_archive({
        "../../evil": b"x", "/etc/passwd": b"x", "02003500.26o": b"obs", "99993500.26n": b"x", "02003500.26n": b"gps",
        "02003500.26q": b"qzss",
    })
    # "o" is a letter too, but an observation file does not belong here
    assert gsi_sftp.unpack_nav(data, DAY) == {"02003500.26q": b"qzss", "02003500.26n": b"gps"}
    with pytest.raises(ValueError, match="No navigation file"):
        gsi_sftp.unpack_nav(nav_archive({"other": b"x"}), DAY)


def test_navigation_archive_has_a_size_limit(monkeypatch):
    monkeypatch.setattr(gsi_sftp, "MAX_NAV_BYTES", 5)
    with pytest.raises(ValueError, match="too large"):
        gsi_sftp.unpack_nav(nav_archive({"02003500.26n": b"123456"}), DAY)
