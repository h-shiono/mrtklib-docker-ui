"""CORS networks defined by data: a day directory, name patterns, a station list (#299)."""

import asyncio
import json
from datetime import date

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mrtklib_web_ui.api import downloader
from mrtklib_web_ui.services import cors_networks
from mrtklib_web_ui.services.cors_networks import Archive, Listings

DAY = date(2026, 12, 16)  # day of year 350
IGS = cors_networks.networks()["igs"]
CENTIPEDE = cors_networks.networks()["centipede"]
GEONET = cors_networks.networks()["geonet"]


@pytest.fixture
def serve(monkeypatch):
    """Answer every request with handler(request); yields the URLs asked for."""
    real_client = httpx.AsyncClient
    urls = []
    monkeypatch.setattr(downloader, "_download_history", [])
    monkeypatch.setattr(cors_networks, "_stations", {})
    monkeypatch.setattr(cors_networks, "_locks", {})

    def _serve(handler):
        def record(request):
            urls.append(str(request.url))
            return handler(request)

        monkeypatch.setattr(
            httpx, "AsyncClient", lambda *a, **kw: real_client(*a, transport=httpx.MockTransport(record), **kw),
        )
        return urls

    return _serve


def listing(*names):
    links = "".join(f'<a href="{name}">{name}</a>' for name in names)
    return httpx.Response(200, html=f'<html><a href="?C=N;O=D">Name</a><a href="/up/">Parent</a>{links}</html>')


def fetch(dest, *wanted):
    """Get (archive, day, station) one after the other, as a job does."""
    async def main():
        listings = Listings()
        return [await downloader._archive_file(listings, a, day, dest, station) for a, day, station in wanted]

    return asyncio.run(main())


@pytest.mark.parametrize("network, files, found", [
    (IGS, ["AAAA00FRA_S_20263500000_01D_30S_MO.crx.gz", "AAAA00FRA_R_20263500000_01D_30S_MO.crx.gz"], 1),
    (IGS, ["aaaa3500.26d.gz", "AAAA00FRA_S_20263500000_01D_30S_MO.crx.gz"], 1),
    (IGS, ["aaaa3500.26n.gz", "aaaa3500.26d.Z"], 1),
    (CENTIPEDE, ["AAAA00FRA_S_20263500700_01D_30S_MO.crx.gz"], 0),
    # Another station, day, rate, or kind of data
    (IGS, ["AAAB00FRA_R_20263500000_01D_30S_MO.crx.gz", "AAAA00FRA_R_20263490000_01D_30S_MO.crx.gz",
           "AAAA00FRA_R_20263500000_01D_01S_MO.crx.gz", "AAAA00FRA_R_20263500000_01D_MN.rnx.gz"], None),
])
def test_preferred_file_of_a_station(network, files, found):
    assert network.find(files, DAY, "AAAA00FRA") == (None if found is None else files[found])


@pytest.mark.parametrize("day, files, found", [
    (DAY, ["BRDC00WRD_R_20263500000_01D_MN.rnx.gz", "BRDC00IGS_R_20263500000_01D_MN.rnx.gz"], 1),
    (date(2010, 4, 10), ["brdc1000.10g.Z", "brdc1000.10n.Z"], 1),
])
def test_merged_navigation_file(day, files, found):
    assert cors_networks.navigation().find(files, day) == files[found]


def test_files_of_a_day_share_one_listing(serve, tmp_path):
    a, b = (f"{s}00FRA_R_20263500000_01D_30S_MO.crx.gz" for s in ("AAAA", "BBBB"))
    urls = serve(lambda r: listing(a, b) if r.url.path.endswith("/") else httpx.Response(200, content=b"data"))
    wanted = [(IGS, DAY, "AAAA00FRA"), (IGS, DAY, "BBBB00FRA"), (IGS, DAY, "CCCC00FRA")]
    entries = fetch(tmp_path, *wanted)
    assert [e["status"] for e in entries] == ["completed", "completed", "unavailable"]
    assert urls == [f"{IGS.base}/2026/350/", f"{IGS.base}/2026/350/{a}", f"{IGS.base}/2026/350/{b}"]
    assert sorted(p.name for p in tmp_path.iterdir()) == [a, b]

    # Files that are there are skipped without the archive
    urls.clear()
    assert [e["status"] for e in fetch(tmp_path, *wanted[:2])] == ["skipped", "skipped"]
    assert urls == []


def test_requests_to_an_archive_keep_its_delay(serve, tmp_path, monkeypatch):
    clock = [1000.0]
    started = []

    async def sleep(seconds):
        clock[0] += seconds

    monkeypatch.setattr(cors_networks, "_next_turn", {})
    monkeypatch.setattr(cors_networks.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(cors_networks.asyncio, "sleep", sleep)
    a, b = (f"{s}00FRA_S_20263500000_01D_30S_MO.crx.gz" for s in ("AAAA", "BBBB"))
    (tmp_path / b).write_bytes(b"there")

    def handler(request):
        started.append(clock[0] - 1000)
        return listing(a, b) if request.url.path.endswith("/") else httpx.Response(200, content=b"data")

    serve(handler)
    fetch(tmp_path, (CENTIPEDE, DAY, "AAAA00FRA"), (CENTIPEDE, DAY, "BBBB00FRA"))
    assert started == [0, 9]  # the listing and one file; the other one needs no request
    (tmp_path / a).unlink()
    fetch(tmp_path, (CENTIPEDE, DAY, "AAAA00FRA"))  # another download
    assert started == [0, 9, 18, 27]


def test_listings_of_a_long_range_are_not_all_kept(serve):
    serve(lambda r: listing("a.gz"))

    async def main():
        listings = Listings()
        for day in range(1, 31):
            await listings.files(IGS, date(2026, 6, day))
            await listings.files(cors_networks.navigation(), date(2026, 6, day))
        return len(listings._days)

    assert asyncio.run(main()) == cors_networks.KEPT_LISTINGS


def test_a_day_without_a_directory_is_unavailable(serve, tmp_path):
    urls = serve(lambda r: httpx.Response(404))
    entries = fetch(tmp_path, (IGS, DAY, "AAAA00FRA"), (IGS, DAY, "BBBB00FRA"))
    assert [(e["status"], e["error"]) for e in entries] == [("unavailable", "The archive has no files of this day")] * 2
    assert entries[0]["filename"] == "AAAA00FRA 2026-12-16"
    assert len(urls) == 1


def test_a_listing_that_fails_is_not_a_missing_file(serve, tmp_path):
    name = "AAAA00FRA_R_20263500000_01D_30S_MO.crx.gz"
    answers = [httpx.Response(503), listing(name), httpx.Response(200, content=b"data")]
    serve(lambda r: answers.pop(0))
    entries = fetch(tmp_path, (IGS, DAY, "AAAA00FRA"), (IGS, DAY, "AAAA00FRA"))
    assert [(e["status"], e["error"]) for e in entries] == [("failed", "HTTP 503 Service Unavailable"), ("completed", None)]


def test_names_with_a_path_are_not_taken(serve, tmp_path):
    archive = Archive(name="x", base="https://x.test", names=("????????????",))
    serve(lambda r: listing("../../../etc", "%2e%2e%2fab.txt", "sub/file.txt", ".hidden.txt_"))
    assert fetch(tmp_path, (archive, DAY, ""))[0]["status"] == "unavailable"


def test_definitions_use_https():
    with pytest.raises(ValueError):
        Archive(name="x", base="http://x.test", names=())


CSV = """MARKER NAME,MOUNTPOINT,X,Y,Z
BBBB00FRA,LAKE,6378137.0,0.0,0.0
AAAA00FRA,PEAK,0.0,6378237.0,0.0
BBBB00FRA,TWICE,0.0,6378137.0,0.0
CCCC00FRA,NOWHERE,,,
../../etc,PATH,6378137.0,0.0,0.0
"""


def test_centipede_station_list():
    a, b = cors_networks.parse_stations(CSV, CENTIPEDE)
    assert (a.id, a.name, b.id, b.name) == ("AAAA00FRA", "PEAK", "BBBB00FRA", "LAKE")
    assert (a.lat, a.lon, a.height) == pytest.approx((0, 90, 100))


def test_igs_station_list():
    text = json.dumps({
        "AAAA00FRA": {"Latitude": "45.5", "Longitude": "-6.25", "Height": "100.5", "LastData": str(date.today())},
        "BBBB00FRA": {"Latitude": "", "Longitude": "", "Height": ""},
        "CCCC00FRA": {"Latitude": "1", "Longitude": "2", "Height": "3", "LastData": "2023-05-03"},
        "DDDD00FRA": {"Latitude": "1", "Longitude": "2", "Height": "3", "LastData": ""},
        "EEEE00FRA": {"Latitude": "1", "Longitude": "2", "Height": "3", "LastData": "May 2023"},
    })
    station, *former = cors_networks.parse_stations(text, IGS)
    assert (station.id, station.lat, station.lon, station.height) == ("AAAA00FRA", 45.5, -6.25, 100.5)
    assert [s.note for s in (station, *former)] == ["", "last data 2023-05-03", "no recent data", ""]


HTML = """<table><tr><td colspan="9"><b>電子基準点</b></td></tr>
<tr><td nowrap><b>局番号</b></td><td><b>基準点コード</b></td><td><b>局名称</b></td><td><b>県名</b></td></tr>
<tr> <td nowrap>950200</td> <td nowrap>EL05640371201</td> <td nowrap>山１Ａ</td> <td>北県</td> <td>ﾋﾙ &amp; 谷</td> </tr>
<TR><TD>07S001</TD><TD>EL05440057701</TD><TD>Ｓ川</TD><TD>南県</TD></TR>
<tr><td>92001</td><td></td><td>旧局</td><td>南県</td></tr>
<tr><td>../../x</td><td></td><td>x</td><td>x</td></tr>
<tr><td>short</td></tr></table>"""


def test_gsi_station_list():
    stations = cors_networks.parse_stations(HTML, GEONET)
    assert [(s.id, s.name, s.detail) for s in stations] == [
        ("0200", "山1A", "北県 950200"), ("2001", "旧局", "南県 92001"), ("S001", "S川", "南県 07S001"),
    ]
    first, former, _ = stations
    # Cell 5640-37-12: 56 / 1.5 + 3 x 5' + 1 x 30", 140 + 7 x 7.5' + 2 x 45", and half a cell
    assert (first.lat, first.lon) == pytest.approx((37.595833, 140.90625), abs=1e-5)
    assert (former.lat, former.lon, former.height) == (None, None, None)


@pytest.mark.parametrize("page", ["", "<html>Under maintenance</html>", HTML.split("<tr> <td")[0] + "</table>"])
def test_a_gsi_page_without_stations_is_an_error(page):
    with pytest.raises(ValueError, match="No stations"):
        cors_networks.parse_stations(page, cors_networks.networks()["geonet"])


@pytest.fixture
def client(monkeypatch, tmp_path):
    """The API; a download answers with the number of its files."""
    monkeypatch.setattr(downloader, "_start", lambda label, dest_dir, fetches, close=None: {"label": label, "files": len(fetches)})
    monkeypatch.setattr(downloader, "get_credential", lambda service: ("u", "p"))
    app = FastAPI()
    app.include_router(downloader.router, prefix="/api/downloader")
    return TestClient(app)


REQUEST = {
    "network": "igs", "stations": ["AAAA00FRA", "BBBB00FRA", "AAAA00FRA"],
    "start": "2026-12-16", "end": "2026-12-18", "dest_dir": "/workspace/downloads/cors/igs",
}


def test_request_counts_stations_and_navigation(client):
    assert client.post("/api/downloader/cors", json=REQUEST).json() == {"label": "IGS", "files": 9}
    assert client.post("/api/downloader/cors", json={**REQUEST, "navigation": False}).json()["files"] == 6


def test_geonet_has_navigation_data_of_each_station(client, monkeypatch):
    request = {**REQUEST, "network": "geonet", "stations": ["0200", "S001", "0200"]}
    assert client.post("/api/downloader/cors", json=request).json() == {"label": "GEONET", "files": 12}
    assert client.post("/api/downloader/cors", json={**request, "navigation": False}).json()["files"] == 6
    monkeypatch.setattr(downloader, "get_credential", lambda service: None)
    assert client.post("/api/downloader/cors", json=request).status_code == 401
    assert client.post("/api/downloader/cors", json=REQUEST).status_code == 200


@pytest.mark.parametrize("change, status", [
    ({"network": "geonet"}, 422),  # IDs of 9 characters
    ({"network": "geonet", "stations": ["../x"]}, 422),
    ({"network": "geonet", "stations": ["0200\n"]}, 422),
    ({"stations": ["0200"]}, 422),
    ({"network": "nowhere"}, 404),
    ({"network": "navigation"}, 404),
    ({"stations": []}, 422),
    ({"stations": ["../../etc"]}, 422),
    ({"stations": ["????00FRA"]}, 422),
    ({"stations": ["{yyyy}0FRA"]}, 422),
    ({"dest_dir": "/workspace/../etc"}, 403),
    ({"start": "2024-12-18"}, 400),
    ({"network": "centipede", "start": "2026-11-01"}, 400),  # 144 files
    # 1004 files: GEONET has two per station and day
    ({"network": "geonet", "stations": ["0200", "S001"], "start": "2026-01-01", "end": "2026-09-08"}, 400),
])
def test_bad_requests(client, change, status):
    assert client.post("/api/downloader/cors", json={**REQUEST, **change}).status_code == status


def test_station_list_is_read_once_and_kept_if_it_cannot_be_updated(client, serve, monkeypatch):
    answers = [httpx.Response(503), httpx.Response(200, text=CSV), httpx.Response(200, text="<html>")]
    urls = serve(lambda r: answers.pop(0))
    url = "/api/downloader/cors/networks/centipede/stations"
    failed = client.get(url)
    assert (failed.status_code, failed.json()["detail"]) == (
        502, "Could not read the station list: HTTP 503 Service Unavailable",
    )
    assert [s["id"] for s in client.get(url).json()] == ["AAAA00FRA", "BBBB00FRA"]
    assert len(client.get(url).json()) == 2 and len(urls) == 2
    monkeypatch.setattr(cors_networks, "STATIONS_TTL", -1)
    assert len(client.get(url).json()) == 2 and len(urls) == 3


def test_network_list(client):
    found = {n["id"]: n for n in client.get("/api/downloader/cors/networks").json()}
    assert set(found) == {"centipede", "geonet", "igs"}
    assert found["igs"]["first_year"] == 1992
    assert found["centipede"]["terms"] == "https://www.centipede-rtk.org/terms-conditions"
    assert (found["centipede"]["delay_s"], found["centipede"]["max_files"]) == (9, 100)
    assert [(k, n["id_length"], n["account"], n["station_navigation"]) for k, n in found.items()] == [
        ("centipede", 9, None, False), ("geonet", 4, "gsi", True), ("igs", 9, None, False),
    ]
    assert client.get("/api/downloader/cors/networks/nowhere/stations").status_code == 404
