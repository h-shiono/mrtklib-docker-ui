"""The source table of an NTRIP caster, read from a local server (#301)."""

import asyncio
import base64

import pytest
from fastapi.testclient import TestClient

from mrtklib_web_ui.main import app
from mrtklib_web_ui.services import ntrip_sourcetable as nst

VRS = "STR;VRS1;Town;RTCM 3.2;1005(1),1077(1);2;GPS+GLO;NET;JPN;42.90;141.62;1;1;gen;none;B;N;9600;misc"
BASE = "STR;BASE;Hill;RTCM 3.3;;2;GPS;;FRA;45.5;359.5;0;0;;none;N;N;;"
TABLE = f"CAS;caster.test;2101;x\r\nNET;n;op\r\n{VRS}\r\n{BASE}\r\nENDSOURCETABLE\r\n"
V1 = f"SOURCETABLE 200 OK\r\nServer: x\r\nContent-Type: text/plain\r\n\r\n{TABLE}"


def serve(reply: bytes, keep_open: bool = False, **kwargs):
    """Ask a server that sends `reply`. Returns (mountpoints, its request)."""
    async def run():
        got = bytearray()
        done = asyncio.Event()

        async def handle(reader, writer):
            got.extend(await reader.readuntil(b"\r\n\r\n"))
            writer.write(reply)
            await writer.drain()
            if keep_open:
                await done.wait()
            writer.close()

        server = await asyncio.start_server(handle, "127.0.0.1", 0)
        try:
            port = server.sockets[0].getsockname()[1]
            return await nst.fetch_sourcetable("127.0.0.1", port, **kwargs), bytes(got)
        finally:
            done.set()
            server.close()

    return asyncio.run(run())


def chunked(body: str, size: int = 50) -> str:
    parts = [body[i:i + size] for i in range(0, len(body), size)]
    return "".join(f"{len(p):x}\r\n{p}\r\n" for p in parts) + "0\r\n\r\n"


def test_entry_fields():
    vrs, base = nst.parse_sourcetable(TABLE)
    assert vrs.model_dump() == {
        "mountpoint": "VRS1", "identifier": "Town", "format": "RTCM 3.2", "format_details": "1005(1),1077(1)",
        "nav_system": "GPS+GLO", "network": "NET", "country": "JPN", "lat": 42.9, "lon": 141.62,
        "nmea": True, "authentication": "B", "bitrate": 9600,
    }
    assert (base.lon, base.nmea, base.bitrate) == (-0.5, False, None)


def test_malformed_lines_do_not_fail_the_table():
    table = "\n".join([
        "STR", "STR;", "STR;;no name", "STR;SHORT", "STR;a b;space", "STR;a/b;slash", "STR;x@y;at",
        "STR;ZERO;;;;;;;;0.00;0.00;", "STR;TEXT;;;;;;;;north;east;yes;;;;;;fast", "STR;FAR;;;;;;;;95;500", VRS,
    ])
    found = {m.mountpoint: m for m in nst.parse_sourcetable(table)}
    assert list(found) == ["SHORT", "ZERO", "TEXT", "FAR", "VRS1"]
    assert all(found[n].lat is None and found[n].lon is None for n in ("SHORT", "ZERO", "TEXT", "FAR"))
    assert (found["TEXT"].nmea, found["TEXT"].bitrate) == (False, None)


@pytest.mark.parametrize("reply", [
    V1,
    V1.replace("\r\n", "\n"),
    f"SOURCETABLE 200 OK\r\n{TABLE}",
    V1.replace("ENDSOURCETABLE\r\n", ""),
    f"HTTP/1.1 200 OK\r\nContent-Type: gnss/sourcetable\r\n\r\n{TABLE}",
    f"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{chunked(TABLE)}",
    f"SOURCETABLE 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{chunked(TABLE)}",
], ids=["v1", "v1-lf", "v1-no-headers", "v1-no-end", "v2", "v2-chunked", "v1-chunked"])
def test_replies(reply):
    found, _ = serve(reply.encode())
    assert [m.mountpoint for m in found] == ["VRS1", "BASE"]


@pytest.mark.parametrize("reply", [
    V1,
    f"HTTP/1.1 200 OK\r\nContent-Length: {len(TABLE)}\r\n\r\n{TABLE}",
    f"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n{chunked(TABLE)}",
], ids=["end-line", "length", "chunked"])
def test_does_not_wait_for_a_caster_that_keeps_the_connection(reply, monkeypatch):
    monkeypatch.setattr(nst, "TIMEOUT_S", 3.0)
    assert len(serve(reply.encode(), keep_open=True)[0]) == 2


def test_empty_table_and_latin1():
    assert serve(b"SOURCETABLE 200 OK\r\n\r\nENDSOURCETABLE\r\n")[0] == []
    found, _ = serve("SOURCETABLE 200 OK\r\n\r\nSTR;M;Orléans\r\nENDSOURCETABLE\r\n".encode("latin-1"))
    assert found[0].identifier == "Orléans"


def test_account_is_sent_only_if_given():
    _, request = serve(V1.encode())
    assert request.startswith(b"GET / HTTP/1.0\r\n")
    assert b"\r\nUser-Agent: NTRIP " in request
    assert b"Authorization" not in request
    _, request = serve(V1.encode(), user="me@example.test", password="p:é\r\nX: 1")
    line = next(x for x in request.split(b"\r\n") if x.startswith(b"Authorization: Basic "))
    assert base64.b64decode(line.split()[-1]).decode() == "me@example.test:p:é\r\nX: 1"
    assert b"\r\nX: 1" not in request


@pytest.mark.parametrize("reply, expected", [
    ("HTTP/1.1 401 Unauthorized\r\n\r\n", "refused the user name or password"),
    ("ERROR - Bad Password\r\n", "refused the user name or password"),
    ("HTTP/1.1 404 Not Found\r\n\r\nsecret page", "answered HTTP 404"),
    ("HTTP/1.1 200 OK\r\n\r\n<html>secret page</html>", "did not answer with an NTRIP source table"),
    ("SSH-2.0-secret\r\n", "did not answer with an NTRIP source table"),
    ("", "without an answer"),
])
def test_other_replies_are_explained_but_not_repeated(reply, expected):
    with pytest.raises(nst.SourceTableError) as e:
        serve(reply.encode())
    assert expected in str(e.value)
    assert "secret" not in str(e.value)


def test_limits(monkeypatch):
    monkeypatch.setattr(nst, "TIMEOUT_S", 0.2)
    with pytest.raises(nst.SourceTableError, match="No complete answer"):
        serve(b"SOURCETABLE 200 OK\r\n\r\nSTR;A;", keep_open=True)
    monkeypatch.setattr(nst, "MAX_BYTES", 1000)
    with pytest.raises(nst.SourceTableError, match="too large"):
        serve(b"SOURCETABLE 200 OK\r\n\r\n" + b"x" * 5000, keep_open=True)


def test_route(monkeypatch):
    asked = []

    async def fetch(*args):
        asked.append(args)
        if args[3] == "bad":
            raise nst.SourceTableError("The caster refused the user name or password")
        return nst.parse_sourcetable(VRS)

    monkeypatch.setattr("mrtklib_web_ui.api.ntrip.fetch_sourcetable", fetch)
    client = TestClient(app)
    r = client.post("/api/ntrip/sourcetable", json={"host": "caster.test"})
    assert r.status_code == 200
    assert r.json()[0]["mountpoint"] == "VRS1"
    assert asked == [("caster.test", 2101, "", "")]
    r = client.post("/api/ntrip/sourcetable", json={"host": "caster.test", "user": "u", "password": "bad"})
    assert r.status_code == 502  # not 401, which the page takes for its own sign-in
    assert "refused" in r.json()["detail"]


@pytest.mark.parametrize("body", [
    {"host": ""}, {"host": "a b"}, {"host": "a\r\nX: 1"}, {"host": "a\n"}, {"host": "u:p@a"}, {"host": "a/b"},
    {"host": "a", "port": 0}, {"host": "a", "port": 70000},
])
def test_route_refuses_a_bad_caster(body):
    assert TestClient(app).post("/api/ntrip/sourcetable", json=body).status_code == 422
