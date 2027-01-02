"""Approximate position of an observation file, for the near stations of CORS Stations."""

import gzip

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mrtklib_web_ui import paths
from mrtklib_web_ui.api import downloader


def line(text: str, label: str) -> str:
    return f"{text:<60}{label}\n"


def rinex(position: str | None = "  6378137.0000        0.0000        0.0000", kind: str = "OBSERVATION DATA") -> str:
    return "".join([
        line(f"{'     3.04':<20}{kind:<20}M: MIXED", "RINEX VERSION / TYPE"),
        line("APPROX POSITION XYZ", "COMMENT"),
        *([] if position is None else [line(position, "APPROX POSITION XYZ")]),
        line("", "END OF HEADER"),
        "> 2026 12 16 00 00  0.0000000  0  1\n",
    ])


HATANAKA = line("3.0                 COMPACT RINEX FORMAT", "CRINEX VERS   / TYPE") + line("RNX2CRX", "CRINEX PROG / DATE")


@pytest.fixture
def workspace(monkeypatch, tmp_path):
    root = (tmp_path / "workspace").resolve()
    root.mkdir()
    monkeypatch.setattr(paths, "WORKSPACE_ROOT", root)
    monkeypatch.setattr(paths, "ALLOWED_ROOTS", [root])
    return root


@pytest.fixture
def ask(workspace):
    app = FastAPI()
    app.include_router(downloader.router, prefix="/api/downloader")
    client = TestClient(app)
    return lambda path: client.get("/api/downloader/cors/position", params={"path": str(path)})


@pytest.mark.parametrize("data", [
    rinex().encode(),
    gzip.compress(rinex().encode()),
    gzip.compress((HATANAKA + rinex()).encode()),
    rinex().replace("\n", "\r\n").encode() + b"\xff\x00",
])
def test_position_of_an_observation_file(workspace, ask, data):
    (workspace / "rover.obs").write_bytes(data)
    assert ask(workspace / "rover.obs").json() == {"lat": 0, "lon": 0}


def test_position_is_in_degrees(workspace, ask):
    (workspace / "rover.obs").write_text(rinex("        0.0000 -4517590.8789  4487348.4089"))
    found = ask(workspace / "rover.obs").json()
    assert (round(found["lat"], 3), round(found["lon"], 3)) == (45.0, -90.0)


@pytest.mark.parametrize("data, detail", [
    (rinex("        0.0000        0.0000        0.0000").encode(), "no approximate position"),
    (rinex(None).encode(), "no approximate position"),
    (rinex("  not a number").encode(), "no approximate position"),
    (rinex(kind="N: GNSS NAV DATA").encode(), "Not a RINEX observation file"),
    (rinex().split("> ")[0].replace("END OF HEADER", "").encode(), "Not a RINEX observation file"),
    (b"\xb5\x62\x02\x15" * 100, "Not a RINEX observation file"),
    (b"", "Not a RINEX observation file"),
    (b"\x1f\x9d\x90", "unpack this one first"),
    (gzip.compress(rinex().encode())[:40], "damaged"),
])
def test_files_without_a_position(workspace, ask, data, detail):
    (workspace / "rover.obs").write_bytes(data)
    answer = ask(workspace / "rover.obs")
    assert answer.status_code == 400 and detail in answer.json()["detail"]


def test_only_files_that_may_be_read(workspace, ask, tmp_path):
    (tmp_path / "outside.obs").write_text(rinex())
    (workspace / ".hidden.obs").write_text(rinex())
    (workspace / "link.obs").symlink_to(tmp_path / "outside.obs")
    assert ask(workspace / "../outside.obs").status_code == 403
    assert ask(workspace / ".hidden.obs").status_code == 403
    assert ask(workspace / "link.obs").status_code == 403
    assert ask(workspace / "missing.obs").status_code == 404
    assert ask(workspace).status_code == 404
