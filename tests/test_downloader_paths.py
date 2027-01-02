"""Downloads only land inside /workspace (#38 item 4)."""

from datetime import date, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mrtklib_web_ui.api import downloader


@pytest.fixture
def client(monkeypatch):
    """The API, answering with the files a request would fetch."""
    monkeypatch.setattr(
        downloader, "_start_files",
        lambda label, dest_dir, remote: {"files": [{"url": f.url, "dest": str(f.dest)} for f in remote]},
    )
    monkeypatch.setattr(downloader, "get_credential", lambda svc: ("u", "p"))
    app = FastAPI()
    app.include_router(downloader.router, prefix="/api/downloader")
    return TestClient(app)


def day(year, doy):
    """A range of one day."""
    iso = (date(year, 1, 1) + timedelta(days=doy - 1)).isoformat()
    return {"start": iso, "end": iso}


def test_default_destinations_ok(client):
    r = client.post("/api/downloader/qzss/clas", json={**day(2026, 284)})
    assert r.status_code == 200
    assert r.json()["files"][0]["dest"] == "/workspace/downloads/clas/2026284a.l6"
    assert len(r.json()["files"]) == 24


@pytest.mark.parametrize("dest_dir", ["/workspace/../root", "/opt/mrtklib/corrections", "/workspace/.hidden"])
def test_dest_dir_outside_workspace_rejected(client, dest_dir):
    body = {**day(2026, 284), "dest_dir": dest_dir}
    assert client.post("/api/downloader/qzss/clas", json=body).status_code == 403
    assert client.post("/api/downloader/qzss/madoca", json=body).status_code == 403
    assert client.post("/api/downloader/igs/products", json=body).status_code == 403
    assert client.post("/api/downloader/cors", json={**body, "network": "geonet", "stations": ["0001"]}).status_code == 403


@pytest.mark.parametrize("path, body", [
    ("/api/downloader/cors", {"network": "geonet", "stations": ["../../etc"], "dest_dir": "/workspace/x"}),
    ("/api/downloader/qzss/clas", {"start_session": "../x"}),
    ("/api/downloader/qzss/madoca", {"prn": "../../x"}),
    ("/api/downloader/igs/products", {"product_type": "sp3", "analysis_center": "../"}),
    ("/api/downloader/igs/products", {"product_type": "../"}),
    ("/api/downloader/qzss/clas", {"start": "1970-01-01", "end": "1970-01-01"}),
    ("/api/downloader/qzss/clas", {"start": "2026-10-12"}),
    ("/api/downloader/qzss/clas", {"end": "2029-07-07"}),
])
def test_path_bearing_fields_rejected(client, path, body):
    assert client.post(path, json={**day(2026, 284), **body}).status_code == 422


@pytest.mark.parametrize("product_type, path", [
    ("brdc", "data/daily/2026/005/26p/BRDC00IGS_R_20260050000_01D_MN.rnx.gz"),
    ("sp3", "products/2400/IGS0OPSFIN_20260050000_01D_15M_ORB.SP3.gz"),
    ("clk", "products/2400/IGS0OPSFIN_20260050000_01D_30S_CLK.CLK.gz"),
    ("erp", "products/2400/IGS0OPSFIN_20260040000_07D_01D_ERP.ERP.gz"),
])
def test_igs_product_url(client, product_type, path):
    body = {**day(2026, 5), "product_type": product_type}
    r = client.post("/api/downloader/igs/products", json=body)
    assert r.status_code == 200
    assert [f["url"] for f in r.json()["files"]] == [f"https://cddis.nasa.gov/archive/gnss/{path}"]


@pytest.mark.parametrize("year, doy, name", [
    # On the BKG mirror (weeks 2445 and 2447): a day inside the week, and its last one
    (2026, 322, "products/2445/IGS0OPSFIN_20263190000_07D_01D_ERP.ERP.gz"),
    (2026, 339, "products/2447/IGS0OPSFIN_20263330000_07D_01D_ERP.ERP.gz"),
    # The week starts in the year before
    (2026, 1, "products/2399/IGS0OPSFIN_20253620000_07D_01D_ERP.ERP.gz"),
    # Short names before week 2238
    (2022, 330, "products/2237/igs22P2237.erp.Z"),
    (2022, 331, "products/2238/IGS0OPSFIN_20223310000_07D_01D_ERP.ERP.gz"),
])
def test_igs_erp_is_dated_by_the_week_start(client, year, doy, name):
    r = client.post("/api/downloader/igs/products", json={**day(year, doy), "product_type": "erp"})
    assert [f["url"] for f in r.json()["files"]] == [f"https://cddis.nasa.gov/archive/gnss/{name}"]


def test_madoca_url_has_upper_case_session_and_numeric_prn(client):
    body = {**day(2026, 350), "end_session": "a", "prn": "204"}
    r = client.post("/api/downloader/qzss/madoca", json=body)
    assert [e["url"] for e in r.json()["files"]] == ["https://l6msg.go.gnss.go.jp/archives/2026/350/2026350A.204.l6"]
    assert r.json()["files"][0]["dest"] == "/workspace/downloads/madoca/2026350A.204.l6"


def test_madoca_all_covers_every_prn_and_session(client):
    r = client.post("/api/downloader/qzss/madoca", json={**day(2026, 350), "prn": "all"})
    names = {e["url"].rsplit("/", 1)[1] for e in r.json()["files"]}
    assert len(names) == 24 * 9
    assert {"2026350A.200.l6", "2026350X.211.l6"} <= names


def test_madoca_old_prn_names_are_refused(client):
    r = client.post("/api/downloader/qzss/madoca", json={**day(2026, 350), "prn": "Q01"})
    assert r.status_code == 422


def test_a_range_covers_each_day_across_the_year_end(client):
    r = client.post("/api/downloader/igs/products", json={"start": "2026-12-30", "end": "2027-01-01"})
    days = [f["url"].split("/daily/")[1][:8] for f in r.json()["files"]]
    assert days == ["2026/364", "2026/365", "2027/001"]


@pytest.mark.parametrize("first, last, names", [
    (("2026-12-31", "w"), ("2027-01-01", "b"), ["2026365w", "2026365x", "2027001a", "2027001b"]),
    (("2026-01-01", "c"), ("2026-01-01", "e"), ["2026001c", "2026001d", "2026001e"]),
    (("2026-01-01", "c"), ("2026-01-01", "c"), ["2026001c"]),
])
def test_sessions_run_from_the_first_to_the_last(client, first, last, names):
    body = {"start": first[0], "start_session": first[1], "end": last[0], "end_session": last[1]}
    r = client.post("/api/downloader/qzss/clas", json=body)
    assert [f["url"].rsplit("/", 1)[1] for f in r.json()["files"]] == [f"{n}.l6" for n in names]


def test_sessions_in_reverse_order_are_refused(client):
    body = {**day(2026, 1), "start_session": "c", "end_session": "b"}
    assert client.post("/api/downloader/qzss/clas", json=body).status_code == 422
