"""Downloads run as background jobs: progress, cancel, file limit (#298)."""

import asyncio
import time

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mrtklib_web_ui.api import downloader
from mrtklib_web_ui.services import download_jobs

HEAD = b"\x1f\x8b" + b"x" * 1000


@pytest.fixture
def api(monkeypatch, tmp_path):
    """api(handler) serves the remote files; downloads go to tmp_path."""
    monkeypatch.setattr(download_jobs, "_jobs", {})
    monkeypatch.setattr(downloader, "_download_history", [])
    monkeypatch.setattr(downloader, "_dest_dir", lambda value: tmp_path)
    monkeypatch.setattr(downloader, "get_credential", lambda svc: ("u", "p"))
    real_client = httpx.AsyncClient
    app = FastAPI()
    app.include_router(downloader.router)

    with TestClient(app) as client:  # one event loop for all requests, as in the server
        def _api(handler):
            monkeypatch.setattr(
                downloader.httpx, "AsyncClient",
                lambda *a, **kw: real_client(*a, transport=httpx.MockTransport(handler), **kw),
            )
            return client

        yield _api


def sessions(start, start_session, end, end_session):
    return {"start": start, "start_session": start_session, "end": end, "end_session": end_session}


def wait_for(client, condition):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        status = client.get("/status").json()
        if condition(status):
            return status
        time.sleep(0.01)
    raise AssertionError(f"timed out: {status}")


def ended(status):
    return status["jobs"][0]["status"] != "running"


def test_request_answers_at_once_and_the_job_counts_its_files(api):
    def handler(req):
        if "365x" in req.url.path:
            return httpx.Response(500)
        return httpx.Response(200, content=HEAD)

    client = api(handler)
    job = client.post("/qzss/clas", json=sessions("2026-12-31", "w", "2027-01-01", "a")).json()
    assert (job["status"], job["total"], job["label"]) == ("running", 3, "QZSS CLAS")

    status = wait_for(client, ended)
    assert status["jobs"][0]["id"] == job["id"]
    assert status["jobs"][0]["status"] == "done"
    assert status["jobs"][0]["counts"] == {"completed": 2, "failed": 1}
    assert status["jobs"][0]["problem"] == "2026365x.l6: HTTP 500 Internal Server Error"
    assert [f["filename"] for f in status["files"]] == ["2027001a.l6", "2026365x.l6", "2026365w.l6"]


async def _endless():
    yield HEAD
    while True:
        await asyncio.sleep(0.01)
        yield b"more"


def test_cancel_stops_the_job_and_keeps_finished_files(api, tmp_path):
    def handler(req):
        if req.url.path.endswith("2026001a.l6"):
            return httpx.Response(200, content=HEAD)
        return httpx.Response(200, content=_endless(), headers={"content-length": "1000000"})

    client = api(handler)
    job = client.post("/qzss/clas", json=sessions("2026-01-01", "a", "2026-01-01", "c")).json()
    status = wait_for(client, lambda s: len(s["files"]) == 2 and s["files"][0]["size_bytes"] > len(HEAD))
    assert status["files"][0]["status"] == "downloading"
    assert status["files"][0]["total_bytes"] == 1_000_000
    assert list(tmp_path.glob("*.part"))

    cancelled = client.post(f"/jobs/{job['id']}/cancel").json()
    assert cancelled["status"] == "cancelled" and cancelled["counts"] == {"completed": 1}
    assert [p.name for p in tmp_path.iterdir()] == ["2026001a.l6"]
    assert [f["status"] for f in client.get("/status").json()["files"]] == ["cancelled", "completed"]
    # Cancelling an ended job changes nothing
    assert client.post(f"/jobs/{job['id']}/cancel").json()["status"] == "cancelled"


def test_cancel_of_an_unknown_job(api):
    assert api(lambda req: httpx.Response(200)).post("/jobs/nope/cancel").status_code == 404


def test_job_cancelled_before_its_first_step_ends():
    async def never():
        raise AssertionError("not reached")

    async def run():
        job = download_jobs.start("x", "/workspace", [never])
        await download_jobs.cancel(job.id)
        return job.status

    assert asyncio.run(run()) == "cancelled"


def test_shutdown_stops_every_job(monkeypatch):
    monkeypatch.setattr(download_jobs, "_jobs", {})

    async def run():
        jobs = [download_jobs.start(str(i), "/workspace", [lambda: asyncio.sleep(60)]) for i in range(2)]
        await asyncio.sleep(0)
        await download_jobs.cancel_all()
        return [job.status for job in jobs]

    assert asyncio.run(run()) == ["cancelled", "cancelled"]


def test_too_many_files_are_refused_before_the_start(api):
    client = api(lambda req: httpx.Response(200, content=HEAD))
    r = client.post("/qzss/madoca", json={"start": "2026-01-01", "end": "2026-01-05", "prn": "all"})
    assert r.status_code == 400 and "1080 files" in r.json()["detail"]
    assert client.get("/status").json() == {"jobs": [], "files": []}


def test_a_weekly_file_is_fetched_once(api):
    client = api(lambda req: httpx.Response(200, content=HEAD))
    # Sunday 2026-01-04 starts GPS week 2400: one day of 2399, then 2400
    job = client.post("/igs/products", json={"start": "2026-01-03", "end": "2026-01-10", "product_type": "erp"}).json()
    assert job["total"] == 2
    assert wait_for(client, ended)["jobs"][0]["counts"] == {"completed": 2}


def test_a_destination_that_cannot_be_written_is_a_failure(api, tmp_path, monkeypatch):
    blocked = tmp_path / "file"
    blocked.write_text("")
    monkeypatch.setattr(downloader, "_dest_dir", lambda value: blocked / "sub")
    client = api(lambda req: httpx.Response(200, content=HEAD))
    client.post("/qzss/clas", json=sessions("2026-01-01", "a", "2026-01-01", "b"))
    assert wait_for(client, ended)["jobs"][0]["counts"] == {"failed": 2}


def test_history_drops_finished_files_before_failures(monkeypatch):
    monkeypatch.setattr(downloader, "_download_history", [])
    monkeypatch.setattr(downloader, "MAX_HISTORY", 3)
    for name, status in [("a", "failed"), ("b", "completed"), ("c", "completed"), ("d", "completed")]:
        downloader._add_history({"filename": name, "status": status})
    assert [e["filename"] for e in downloader._download_history] == ["d", "c", "a"]


def test_atx_update_replaces_the_file_only_when_complete(api, tmp_path, monkeypatch):
    monkeypatch.setattr(downloader, "DOWNLOADS_DIR", tmp_path)
    atx = tmp_path / "atx" / "igs20.atx"
    atx.parent.mkdir()
    atx.write_bytes(b"old")

    client = api(lambda req: httpx.Response(500))
    client.post("/igs/atx")
    assert wait_for(client, ended)["jobs"][0]["counts"] == {"failed": 1}
    assert atx.read_bytes() == b"old"

    client = api(lambda req: httpx.Response(200, content=b"new"))
    client.post("/igs/atx")
    assert wait_for(client, ended)["jobs"][0]["counts"] == {"completed": 1}
    assert atx.read_bytes() == b"new"
    assert [p.name for p in atx.parent.iterdir()] == ["igs20.atx"]
