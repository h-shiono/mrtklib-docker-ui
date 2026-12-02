"""CLAS to RTCM3 with a Browser serial input (#250): the relay reads the
page's bridge, its relay-back (the RTCM3) goes to the page, and the page
leaving stops the whole pipeline."""

import asyncio
import base64
import importlib
import json
import socket
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from mrtklib_web_ui.api import clas_pipeline as api
from mrtklib_web_ui.services import browser_bridge as bb
from mrtklib_web_ui.services import stream_session_service as sss
from mrtklib_web_ui.services.clas_pipeline_service import (
    CSSR_PID,
    PAGE_LEFT_MESSAGE,
    RELAY_PID,
    ClasPipelineService,
)
from mrtklib_web_ui.services.process_manager import ProcessState, process_manager
from test_stream_sessions import FakeRelay

svc_mod = importlib.import_module("mrtklib_web_ui.services.clas_pipeline_service")
LABEL = "USB 2E19:0000, 115200 baud"


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class FakeProcesses:
    """The relay as FakeRelay (it serves the bridge port); cssr2rtcm3 as a stub."""

    def __init__(self) -> None:
        self.relay = FakeRelay()
        self.args: dict[str, list[str]] = {}
        self.stopped: set[str] = set()

    async def start(self, command, args, process_id=None):
        self.args[process_id] = args
        self.stopped.discard(process_id)
        if process_id == RELAY_PID:
            return await self.relay.start(command, args, process_id)
        return SimpleNamespace(id=process_id, state=ProcessState.RUNNING)

    def peek_state(self, pid):
        if pid not in self.args:
            return ProcessState.IDLE
        return ProcessState.STOPPED if pid in self.stopped else ProcessState.RUNNING

    async def get_status(self, pid):
        if pid not in self.args:
            return None
        return SimpleNamespace(id=pid, state=self.peek_state(pid))

    async def stop(self, pid, timeout=5.0):
        if pid not in self.args:
            raise ValueError(pid)
        self.stopped.add(pid)
        server = self.relay.servers.pop(pid, None)
        if server is not None:
            server.close()


@pytest.fixture
def procs(monkeypatch):
    fake = FakeProcesses()
    monkeypatch.setattr(process_manager, "start", fake.start)
    monkeypatch.setattr(process_manager, "stop", fake.stop)
    monkeypatch.setattr(process_manager, "get_status", fake.get_status)
    monkeypatch.setattr(process_manager, "peek_state", fake.peek_state)
    monkeypatch.setattr(process_manager, "get_log", lambda pid: [])
    monkeypatch.setattr(sss, "TICK_S", 0.2)
    monkeypatch.setattr(svc_mod, "_BIND_GRACE_S", 0)
    svc = ClasPipelineService()
    monkeypatch.setattr(api, "clas_pipeline_service", svc)
    fake.svc = svc
    return fake


@pytest.fixture
def client():
    from mrtklib_web_ui.main import app

    with TestClient(app) as c:
        yield c


def _start(client, **kw):
    body = {"receiver_id": "septentrio-mosaic-g5", "browser_input": LABEL, "bridge_port": _free_port(), **kw}
    r = client.post("/api/clas-pipeline/start", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def _bridge_port(procs) -> int:
    run = procs.args[RELAY_PID]
    return int(run[run.index("-in") + 1].split("#")[0].rsplit(":", 1)[1])


def _ingest(token: str) -> str:
    return f"/api/mrtk-relay/browser/ingest?process_id={RELAY_PID}&token={token}"


def _wait(cond, timeout=3.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.05)
    return cond()


def test_the_relay_reads_the_page_and_relays_back(procs, client):
    st = _start(client)
    run = procs.args[RELAY_PID]
    assert run[run.index("-in") + 1].startswith("tcpcli://127.0.0.1:")
    assert run[run.index("-in") + 1].endswith("#sbf")
    assert run[run.index("-b") + 1] == "1"
    assert CSSR_PID in procs.args
    assert st["state"] == "running" and st["browser_token"]
    # The token is for the page that started it only.
    assert client.get("/api/clas-pipeline/status").json()["browser_token"] is None
    client.post("/api/clas-pipeline/stop")


def test_no_input_is_refused(procs, client):
    r = client.post("/api/clas-pipeline/start", json={"receiver_id": "septentrio-mosaic-g5"})
    assert r.status_code == 400
    assert procs.args == {}


def test_sbf_in_rtcm3_back_and_leaving_stops_the_pipeline(procs, client):
    st = _start(client)
    port = _bridge_port(procs)
    got = {}

    async def as_relay(page_bytes):
        # The relay's side of the bridge: SBF from the page, RTCM3 back.
        reader, writer = await asyncio.open_connection("127.0.0.1", port)
        got["relay"] = await asyncio.wait_for(reader.readexactly(len(page_bytes)), 5)
        writer.write(b"\xd3\x00\x13rtcm3")
        await writer.drain()
        await asyncio.sleep(0.2)
        writer.close()

    with client.websocket_connect(_ingest(st["browser_token"])) as ws:
        sbf = b"$@" + bytes(range(64))
        ws.send_bytes(sbf)
        client.portal.call(as_relay, sbf)
        msg = json.loads(ws.receive_text())
        assert msg["type"] == "write" and base64.b64decode(msg["data"]) == b"\xd3\x00\x13rtcm3"
    assert got["relay"] == sbf
    # The page left: both processes are stopped, and the status says why.
    assert _wait(lambda: {RELAY_PID, CSSR_PID} <= procs.stopped)
    status = client.get("/api/clas-pipeline/status").json()
    assert status["state"] == "stopped" and status["error_message"] == PAGE_LEFT_MESSAGE


def test_a_page_that_never_connects_stops_the_pipeline(procs, client, monkeypatch):
    monkeypatch.setattr(bb, "ATTACH_TIMEOUT_S", 0.2)
    _start(client)
    assert _wait(lambda: {RELAY_PID, CSSR_PID} <= procs.stopped)
    assert client.get("/api/clas-pipeline/status").json()["state"] == "stopped"


def test_stop_closes_the_page_socket(procs, client, monkeypatch):
    from mrtklib_web_ui.api import mrtk_relay

    # Closed by Stop itself, not by the socket's own check that the relay runs.
    monkeypatch.setattr(mrtk_relay, "_PROCESS_CHECK_S", 5.0)
    st = _start(client)
    with client.websocket_connect(_ingest(st["browser_token"])) as ws:
        ws.send_bytes(b"x")
        assert client.post("/api/clas-pipeline/stop").json()["state"] == "stopped"
        t0 = time.monotonic()
        with pytest.raises(WebSocketDisconnect) as closed:
            ws.receive_text()
        assert closed.value.code == 1000 and time.monotonic() - t0 < 2.0
    # A plain Stop is not reported as the page leaving.
    assert client.get("/api/clas-pipeline/status").json()["error_message"] is None


def test_a_serial_input_has_no_bridge(procs, client, monkeypatch):
    monkeypatch.setattr(svc_mod, "_device_accessible", lambda path, allow_url=False: (True, None))
    r = client.post("/api/clas-pipeline/start", json={
        "receiver_id": "septentrio-mosaic-g5", "input_device": "/dev/ttyACM0", "bridge_port": _free_port(),
    })
    assert r.status_code == 200 and r.json()["browser_token"] is None
    run = procs.args[RELAY_PID]
    assert run[run.index("-in") + 1].startswith("serial://ttyACM0:")
    assert bb.browser_bridges.get(RELAY_PID) is None
    client.post("/api/clas-pipeline/stop")
