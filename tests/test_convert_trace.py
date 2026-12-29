"""mrtk convert writes convbin.trace to its working directory (#267)."""

import asyncio
from types import SimpleNamespace

import pytest

from mrtklib_web_ui.api import convert


@pytest.fixture
def started(monkeypatch, tmp_path):
    """Start a conversion with a fake mrtk; gives its cwd and the log lines."""
    monkeypatch.setattr(convert, "TRACE_WORKDIR", tmp_path / "rtlog" / "convbin")
    seen = SimpleNamespace(cwd="not started", log=[])

    async def broadcast(msg):
        seen.log.append(msg.get("message", ""))

    async def spawn(*cmd, cwd=None, **kw):
        seen.cwd = cwd

        async def wait():
            return 0

        out, err = asyncio.StreamReader(), asyncio.StreamReader()
        out.feed_eof()
        err.feed_eof()
        return SimpleNamespace(stdout=out, stderr=err, returncode=0, wait=wait)

    monkeypatch.setattr(convert, "_broadcast", broadcast)
    monkeypatch.setattr(convert.asyncio, "create_subprocess_exec", spawn)

    def run(**kw):
        async def go():
            r = await convert._start_convert_locked(convert.ConvertRequest(input_file="/data/rover.ubx", **kw))
            await convert._job
            return r

        assert asyncio.run(go()).status == "ok"
        return seen

    yield run
    convert._process = convert._job = None


def test_trace_goes_to_a_folder_the_user_can_open(started, tmp_path):
    seen = started(trace_level=3)
    assert seen.cwd == tmp_path / "rtlog" / "convbin"
    assert seen.cwd.is_dir()
    assert f"[INFO] Trace file: {seen.cwd / 'convbin.trace'}" in seen.log


def test_without_trace_nothing_is_created(started, tmp_path):
    seen = started()
    assert seen.cwd is None
    assert not (tmp_path / "rtlog").exists()
    assert not [line for line in seen.log if "Trace" in line]


def test_the_folder_is_in_workspace():
    assert str(convert.TRACE_WORKDIR) == "/workspace/rtlog/convbin"
