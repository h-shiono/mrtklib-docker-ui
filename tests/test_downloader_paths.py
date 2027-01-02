"""Downloads only land inside /workspace (#38 item 4)."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mrtklib_web_ui.api import downloader


@pytest.fixture
def client(monkeypatch):
    async def fake_download(url, dest, auth=None, missing_codes=()):
        return {"url": url, "dest": str(dest)}

    monkeypatch.setattr(downloader, "_download_file", fake_download)
    monkeypatch.setattr(downloader, "get_credential", lambda svc: ("u", "p"))
    app = FastAPI()
    app.include_router(downloader.router, prefix="/api/downloader")
    return TestClient(app)


def test_default_destinations_ok(client):
    r = client.post("/api/downloader/qzss/clas", json={"year": 2026, "doy": 284})
    assert r.status_code == 200
    assert r.json()[0]["dest"] == "/workspace/downloads/clas/2026284a.l6"


@pytest.mark.parametrize("dest_dir", ["/workspace/../root", "/opt/mrtklib/corrections", "/workspace/.hidden"])
def test_dest_dir_outside_workspace_rejected(client, dest_dir):
    body = {"year": 2026, "doy": 284, "dest_dir": dest_dir}
    assert client.post("/api/downloader/qzss/clas", json=body).status_code == 403
    assert client.post("/api/downloader/qzss/madoca", json=body).status_code == 403
    assert client.post("/api/downloader/igs/products", json=body).status_code == 403
    assert client.post("/api/downloader/gsi/cors", json={**body, "station": "0001"}).status_code == 403


@pytest.mark.parametrize("path, body", [
    ("/api/downloader/gsi/cors", {"station": "../../etc"}),
    ("/api/downloader/qzss/clas", {"session": "../x"}),
    ("/api/downloader/qzss/madoca", {"prn": "../../x"}),
    ("/api/downloader/igs/products", {"product_type": "sp3", "analysis_center": "../"}),
    ("/api/downloader/qzss/clas", {"doy": 0}),
])
def test_path_bearing_fields_rejected(client, path, body):
    assert client.post(path, json={"year": 2026, "doy": 284, **body}).status_code == 422


@pytest.mark.parametrize("product_type, path", [
    ("brdc", "data/daily/2026/005/26p/BRDC00IGS_R_20260050000_01D_MN.rnx.gz"),
    ("sp3", "products/2400/IGS0OPSFIN_20260050000_01D_15M_ORB.SP3.gz"),
    ("clk", "products/2400/IGS0OPSFIN_20260050000_01D_30S_CLK.CLK.gz"),
    ("erp", "products/2400/IGS0OPSFIN_20260040000_07D_01D_ERP.ERP.gz"),
])
def test_igs_product_url(client, product_type, path):
    body = {"year": 2026, "doy": 5, "product_type": product_type}
    r = client.post("/api/downloader/igs/products", json=body)
    assert r.status_code == 200
    assert r.json()["url"] == f"https://cddis.nasa.gov/archive/gnss/{path}"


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
    r = client.post("/api/downloader/igs/products", json={"year": year, "doy": doy, "product_type": "erp"})
    assert r.json()["url"] == f"https://cddis.nasa.gov/archive/gnss/{name}"


def test_madoca_url_has_upper_case_session_and_numeric_prn(client):
    body = {"year": 2026, "doy": 350, "session": "a", "prn": "204"}
    r = client.post("/api/downloader/qzss/madoca", json=body)
    assert [e["url"] for e in r.json()] == ["https://l6msg.go.gnss.go.jp/archives/2026/350/2026350A.204.l6"]
    assert r.json()[0]["dest"] == "/workspace/downloads/madoca/2026350A.204.l6"


def test_madoca_all_covers_every_prn_and_session(client):
    r = client.post("/api/downloader/qzss/madoca", json={"year": 2026, "doy": 350, "session": "*", "prn": "all"})
    names = {e["url"].rsplit("/", 1)[1] for e in r.json()}
    assert len(names) == 24 * 9
    assert {"2026350A.200.l6", "2026350X.211.l6"} <= names


def test_madoca_old_prn_names_are_refused(client):
    r = client.post("/api/downloader/qzss/madoca", json={"year": 2026, "doy": 350, "prn": "Q01"})
    assert r.status_code == 422
