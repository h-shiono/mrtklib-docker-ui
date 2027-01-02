"""Downloads stream to a .part file, reject HTML pages, and GSI FTP runs off the loop (#74)."""

import asyncio
import threading
from datetime import date

import httpx
import pytest

from mrtklib_web_ui.api import downloader


@pytest.fixture
def serve(monkeypatch):
    """Route downloader's httpx client to a handler: serve(handler)."""
    real_client = httpx.AsyncClient

    def _serve(handler):
        def client(*args, **kwargs):
            return real_client(*args, transport=httpx.MockTransport(handler), **kwargs)

        monkeypatch.setattr(downloader.httpx, "AsyncClient", client)

    return _serve


def _get(url, dest):
    return asyncio.run(downloader._download_file(url, dest))


def test_binary_download_completes(serve, tmp_path):
    body = b"\x1f\x8b" + b"x" * 300_000
    serve(lambda req: httpx.Response(200, content=body, headers={"content-type": "application/octet-stream"}))
    dest = tmp_path / "a.gz"
    entry = _get("https://example.test/a.gz", dest)
    assert entry["status"] == "completed" and entry["size_bytes"] == len(body)
    assert dest.read_bytes() == body
    assert not list(tmp_path.glob("*.part"))


@pytest.mark.parametrize("content, ctype", [
    (b"<!DOCTYPE html><html>login</html>", "application/octet-stream"),
    (b"  <html><body>Earthdata Login</body></html>", ""),
    (b"anything", "text/html; charset=utf-8"),
])
def test_html_page_is_rejected(serve, tmp_path, content, ctype):
    serve(lambda req: httpx.Response(200, content=content, headers={"content-type": ctype}))
    dest = tmp_path / "b.gz"
    entry = _get("https://example.test/b.gz", dest)
    assert entry["status"] == "failed" and "HTML" in entry["error"]
    assert not dest.exists() and not list(tmp_path.glob("*.part"))


async def _chunks(*parts):
    for part in parts:
        await asyncio.sleep(0)
        yield part


@pytest.mark.parametrize("parts", [
    (b"<ht", b"ml><body>Earthdata Login</body></html>"),  # split opening tag
    (b"  ", b"<!DOC", b"TYPE html>", b"x" * 2000),        # long page, tiny first chunks
])
def test_html_split_across_chunks_is_rejected(serve, tmp_path, parts):
    serve(lambda req: httpx.Response(200, content=_chunks(*parts)))
    entry = _get("https://example.test/s.gz", tmp_path / "s.gz")
    assert entry["status"] == "failed" and "HTML" in entry["error"]
    assert list(tmp_path.iterdir()) == []


def test_chunked_binary_is_written_whole(serve, tmp_path):
    parts = [b"\x1f\x8b", b"a" * 100, b"b" * 1000, b"c" * 7]
    serve(lambda req: httpx.Response(200, content=_chunks(*parts)))
    entry = _get("https://example.test/k.gz", tmp_path / "k.gz")
    assert entry["status"] == "completed" and entry["size_bytes"] == sum(map(len, parts))
    assert (tmp_path / "k.gz").read_bytes() == b"".join(parts)


def test_concurrent_downloads_of_one_file_do_not_clash(serve, tmp_path):
    body = [b"\x1f\x8b"] + [bytes([65 + i]) * 1000 for i in range(20)]
    serve(lambda req: httpx.Response(200, content=_chunks(*body)))
    dest = tmp_path / "same.gz"

    async def both():
        return await asyncio.gather(*(downloader._download_file("https://example.test/same.gz", dest) for _ in range(2)))

    entries = asyncio.run(both())
    assert [e["status"] for e in entries] == ["completed", "completed"]
    assert dest.read_bytes() == b"".join(body)
    assert not list(tmp_path.glob("*.part"))


def test_http_error_leaves_nothing(serve, tmp_path):
    serve(lambda req: httpx.Response(404, content=b"not found"))
    dest = tmp_path / "c.gz"
    entry = _get("https://example.test/c.gz", dest)
    assert entry["status"] == "failed" and entry["error"] == "HTTP 404 Not Found"
    assert list(tmp_path.iterdir()) == []


def test_file_missing_in_the_archive_is_unavailable(serve, tmp_path):
    codes = iter([403, 500])
    serve(lambda req: httpx.Response(next(codes)))

    def get():
        return asyncio.run(downloader._download_file("https://example.test/d.l6", tmp_path / "d.l6", missing_codes=(403, 404)))

    missing = get()
    assert missing["status"] == "unavailable" and "HTTP 403" in missing["error"]
    assert get()["status"] == "failed"  # a server error is still a failure
    assert list(tmp_path.iterdir()) == []


class FakeFTP:
    files = {"0001a.26o": b"obs-a", "0001b.26o": b"obs-bb", "../evil": b"x"}
    fail_on: str | None = None
    threads: list[str] = []

    def __init__(self, host, timeout=None):
        assert timeout
        FakeFTP.threads.append(threading.current_thread().name)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def login(self, user, pw):
        pass

    def cwd(self, path):
        self.path = path

    def nlst(self):
        return list(self.files)

    def retrbinary(self, cmd, cb):
        name = cmd.split(" ", 1)[1]
        cb(self.files[name][:2])
        if name == self.fail_on:
            raise OSError("connection reset")
        cb(self.files[name][2:])


def test_gsi_runs_in_thread_and_counts_only_its_files(monkeypatch, tmp_path):
    monkeypatch.setattr(downloader.ftplib, "FTP", FakeFTP)
    (tmp_path / "unrelated.bin").write_bytes(b"z" * 1000)
    (tmp_path / "0001b.26o").write_bytes(b"obs-bb")  # already present: skipped, still counted
    FakeFTP.threads = []

    entry = asyncio.run(downloader._gsi_station_day(("u", "p"), date(2026, 10, 11), "0001", tmp_path))

    assert entry["status"] == "completed"
    assert entry["size_bytes"] == len(b"obs-a") + len(b"obs-bb")
    assert (tmp_path / "0001a.26o").read_bytes() == b"obs-a"
    assert FakeFTP.threads and FakeFTP.threads[0] != threading.main_thread().name
    assert not (tmp_path.parent / "evil").exists()


def _gsi_fetch(dest, stop=None):
    return downloader._gsi_fetch_station_day(("u", "p"), date(2026, 10, 11), "0001", dest, stop or threading.Event())


def test_gsi_path_has_year_and_day_of_year(monkeypatch, tmp_path):
    paths = []
    monkeypatch.setattr(downloader.ftplib, "FTP", FakeFTP)
    monkeypatch.setattr(FakeFTP, "cwd", lambda self, path: paths.append(path))
    _gsi_fetch(tmp_path)
    assert paths == ["/data/GPS_1sec/2026/284/0001"]


def test_gsi_failed_transfer_leaves_no_partial(monkeypatch, tmp_path):
    monkeypatch.setattr(downloader.ftplib, "FTP", FakeFTP)
    monkeypatch.setattr(FakeFTP, "fail_on", "0001a.26o")
    with pytest.raises(OSError):
        _gsi_fetch(tmp_path)
    assert list(tmp_path.iterdir()) == []


def test_gsi_stops_within_a_file(monkeypatch, tmp_path):
    stop = threading.Event()

    def retrbinary(self, cmd, cb):
        cb(b"first")
        stop.set()
        cb(b"second")

    monkeypatch.setattr(downloader.ftplib, "FTP", FakeFTP)
    monkeypatch.setattr(FakeFTP, "retrbinary", retrbinary)
    with pytest.raises(InterruptedError):
        _gsi_fetch(tmp_path, stop)
    assert list(tmp_path.iterdir()) == []


def test_earthdata_redirect_keeps_credentials_for_urs_only(serve, tmp_path):
    seen = []

    def handler(req):
        seen.append((req.url.host, req.headers.get("authorization")))
        if req.url.host == "cddis.example" and "code" not in req.url.params:
            return httpx.Response(302, headers={"location": "https://urs.earthdata.nasa.gov/oauth/authorize?x=1"})
        if req.url.host == "urs.earthdata.nasa.gov":
            if not req.headers.get("authorization"):
                return httpx.Response(200, content=b"<html>login</html>", headers={"content-type": "text/html"})
            return httpx.Response(302, headers={"location": "https://cddis.example/proxyauth?code=abc"})
        return httpx.Response(200, content=b"\x1f\x8bdata")

    serve(handler)
    dest = tmp_path / "p.gz"
    entry = asyncio.run(downloader._download_file("https://cddis.example/f.gz", dest, auth=("user", "pw")))
    assert entry["status"] == "completed", entry
    assert dest.read_bytes() == b"\x1f\x8bdata"
    auth_by_host = {}
    for host, a in seen:
        auth_by_host.setdefault(host, []).append(a)
    assert all(auth_by_host["urs.earthdata.nasa.gov"])
    # Only the original request to the data host carries the user's credentials.
    assert auth_by_host["cddis.example"][1:] == [None]
