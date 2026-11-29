"""mrtk and RNXCMP are run by name, so the build on PATH is the one used."""

import asyncio
import importlib
import stat
from pathlib import Path

import pytest

from mrtklib_web_ui.api.convert import ConvertRequest, build_convert_cmd
from mrtklib_web_ui.services import hatanaka, mrtk_post_service, mrtk_run_service
from mrtklib_web_ui.services.mrtk_post_service import (
    MrtkPostConfig,
    MrtkPostInputFiles,
    MrtkPostJob,
    MrtkPostService,
)
from mrtklib_web_ui.services.mrtk_run_service import MrtkRunService, MrtkRunStartRequest
from mrtklib_web_ui.services.process_manager import ProcessManager

main = importlib.import_module("mrtklib_web_ui.main")
pm_mod = importlib.import_module("mrtklib_web_ui.services.process_manager")


def _put_on_path(tmp_path, monkeypatch, name, body="#!/bin/sh\n"):
    """Install an executable `name` in a fresh dir and make that dir the whole PATH."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    exe = bin_dir / name
    exe.write_text(body)
    exe.chmod(exe.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setenv("PATH", str(bin_dir))
    return exe


class Stop(Exception):
    pass


def _capture_exec(monkeypatch, module):
    captured: list[str] = []

    async def fake_exec(*cmd, **kw):
        captured.extend(cmd)
        raise Stop

    monkeypatch.setattr(module.asyncio, "create_subprocess_exec", fake_exec)
    return captured


def _post_job(tmp_path):
    for name in ("rover.obs", "nav.nav"):
        (tmp_path / name).write_text("")
    return MrtkPostJob(
        input_files=MrtkPostInputFiles(
            rover_obs_file=str(tmp_path / "rover.obs"),
            nav_file=str(tmp_path / "nav.nav"),
            output_file=str(tmp_path / "out.pos"),
        ),
        config=MrtkPostConfig(),
    )


def test_convert_runs_mrtk_by_name():
    assert build_convert_cmd(ConvertRequest(input_file="/data/rover.ubx"))[:2] == ["mrtk", "convert"]


@pytest.mark.parametrize("direction, tool", [("decompress", "crx2rnx"), ("compress", "rnx2crx")])
def test_hatanaka_runs_rnxcmp_by_name(tmp_path, monkeypatch, direction, tool):
    # With the tool on PATH, a resolve-it-first implementation would return its absolute path.
    _put_on_path(tmp_path, monkeypatch, tool)
    assert hatanaka.build_args(direction, False, None)[0] == tool


def test_process_manager_runs_mrtk_by_name(monkeypatch):
    captured = _capture_exec(monkeypatch, pm_mod)
    with pytest.raises(Stop):
        asyncio.run(ProcessManager().start("str2str", ["-in", "serial://ttyACM0"]))
    assert captured[:2] == ["mrtk", "relay"]


def test_process_manager_without_mrtk_reports_not_found(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", str(tmp_path))
    with pytest.raises(ValueError, match="Command not found"):
        asyncio.run(ProcessManager().start("str2str", []))


def test_post_runs_mrtk_by_name(tmp_path, monkeypatch):
    captured = _capture_exec(monkeypatch, mrtk_post_service)
    with pytest.raises(Stop):
        asyncio.run(MrtkPostService().run_mrtk_post(_post_job(tmp_path)))
    assert captured[:2] == ["mrtk", "post"]


def test_post_executes_the_mrtk_on_path(tmp_path, monkeypatch):
    # A real exec: the default name resolves through PATH, not a fixed directory.
    marker = tmp_path / "ran"
    _put_on_path(tmp_path, monkeypatch, "mrtk", f"#!/bin/sh\n: > '{marker}'\n")
    result = asyncio.run(asyncio.wait_for(MrtkPostService().run_mrtk_post(_post_job(tmp_path)), timeout=20))
    assert result.returncode == 0
    assert marker.exists()


def test_run_service_runs_mrtk_by_name(tmp_path, monkeypatch):
    monkeypatch.setattr(mrtk_run_service, "RUN_WORKDIR", tmp_path / "rt")
    captured = _capture_exec(monkeypatch, mrtk_run_service)
    service = MrtkRunService()
    try:
        with pytest.raises(Stop):
            asyncio.run(service.start(MrtkRunStartRequest(config={})))
    finally:
        if service._config_path:
            Path(service._config_path).unlink(missing_ok=True)
    assert captured[:2] == ["mrtk", "run"]


def test_version_endpoint_finds_mrtk_on_path(tmp_path, monkeypatch):
    _put_on_path(tmp_path, monkeypatch, "mrtk", "#!/bin/sh\necho 'mrtk (MRTKLIB ver.0.7.17)'\n")
    monkeypatch.setattr(main, "_mrtk_version_cache", None)
    info = asyncio.run(main.mrtklib_version())
    assert info["binary"] == "mrtk"
    assert info["version"] == "0.7.17"
    assert "post" in info["subcommands"]


def test_version_endpoint_without_mrtk(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.setattr(main, "_mrtk_version_cache", None)
    info = asyncio.run(main.mrtklib_version())
    assert info["binary"] == ""
    assert info["subcommands"] == []
