"""API router for mrtk convert (convbin)."""

import asyncio
import json
import logging
import os
import secrets
from pathlib import Path
from typing import Any, Literal, Optional

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from mrtklib_web_ui.paths import (
    DATA_ROOT,
    WORKSPACE_ROOT,
    has_hidden_component,
    is_allowed_path,
    is_within,
    resolve_path,
)
from mrtklib_web_ui.services import hatanaka
from mrtklib_web_ui.services.mrtk_args import epoch_args

logger = logging.getLogger(__name__)

router = APIRouter()

# Connected WebSocket clients
_ws_clients: set[WebSocket] = set()
_process: Optional[asyncio.subprocess.Process] = None
# Background task of the current conversion (stream readers, saving the
# result). The slot stays busy until it finishes, not just until the child
# exits, or a new run could start while the previous one is still saving.
_job: Optional[asyncio.Task[None]] = None
# The process /stop terminated, so its task reports "stopped", not "failed".
_stopped: Optional[asyncio.subprocess.Process] = None
# Check-to-spawn must not interleave across /start and /hatanaka/start: both
# await before assigning _process, so two requests could otherwise both run.
_start_lock = asyncio.Lock()

# mrtk convert writes its trace, convbin.trace, to the working directory.
TRACE_WORKDIR = WORKSPACE_ROOT / "rtlog" / "convbin"


def _busy() -> bool:
    return (_process is not None and _process.returncode is None) or (_job is not None and not _job.done())


async def _broadcast(msg: dict[str, Any]) -> None:
    global _ws_clients
    text = json.dumps(msg)
    disconnected = set()
    for ws in list(_ws_clients):  # sends yield; handlers may discard meanwhile
        try:
            await ws.send_text(text)
        except Exception:
            disconnected.add(ws)
    _ws_clients -= disconnected


class ConvertRequest(BaseModel):
    input_file: str
    format: str | None = None
    receiver_options: str | None = None
    output_obs: str | None = None
    output_nav: str | None = None
    output_dir: str | None = None
    rinex_version: str = "3.04"
    # Expanded into output names via %r after -d is applied: no path characters
    station_id: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]*$")
    time_start: str | None = None
    time_end: str | None = None
    time_ref: str | None = None
    interval: float | None = None
    epoch_tolerance: float | None = None
    time_span: float | None = None
    frequencies: int = 5
    signal_mask: str | None = None
    signal_nomask: str | None = None
    exclude_sats: str | None = None
    exclude_sys: str | None = None
    include_doppler: bool = True
    include_snr: bool = True
    include_iono: bool = False
    include_time_corr: bool = False
    include_leap_sec: bool = False
    half_cycle: bool = False
    header_comment: str | None = None
    header_marker: str | None = None
    header_marker_no: str | None = None
    header_marker_type: str | None = None
    header_observer: str | None = None
    header_receiver: str | None = None
    header_antenna: str | None = None
    header_position: str | None = None
    header_delta: str | None = None
    trace_level: int = 0


def build_convert_cmd(req: ConvertRequest) -> list[str]:
    cmd = ["mrtk", "convert"]
    if req.format:
        cmd += ["-r", req.format]
    if req.receiver_options:
        cmd += ["-ro", req.receiver_options]
    if req.output_obs:
        cmd += ["-o", req.output_obs]
    if req.output_nav:
        cmd += ["-n", req.output_nav]
    if req.output_dir and not req.output_obs:
        cmd += ["-d", req.output_dir]
    if req.station_id:
        cmd += ["-c", req.station_id]
    cmd += ["-v", req.rinex_version]
    # -ts / -te / -tr take the date and the time as two arguments
    if req.time_start:
        cmd += epoch_args("-ts", req.time_start)
    if req.time_end:
        cmd += epoch_args("-te", req.time_end)
    if req.time_ref:
        cmd += epoch_args("-tr", req.time_ref)
    if req.interval and req.interval > 0:
        cmd += ["-ti", str(req.interval)]
    if req.epoch_tolerance is not None and req.epoch_tolerance != 0.005:
        cmd += ["-tt", str(req.epoch_tolerance)]
    if req.time_span and req.time_span > 0:
        cmd += ["-span", str(req.time_span)]
    cmd += ["-f", str(req.frequencies)]
    if not req.include_doppler:
        cmd.append("-od")
    if not req.include_snr:
        cmd.append("-os")
    if req.include_iono:
        cmd.append("-oi")
    if req.include_time_corr:
        cmd.append("-ot")
    if req.include_leap_sec:
        cmd.append("-ol")
    if req.half_cycle:
        cmd.append("-halfc")
    if req.signal_mask:
        cmd += ["-mask", req.signal_mask]
    if req.signal_nomask:
        cmd += ["-nomask", req.signal_nomask]
    if req.exclude_sats:
        for sat in req.exclude_sats.split():
            cmd += ["-x", sat]
    if req.exclude_sys:
        for sys_code in req.exclude_sys.split():
            cmd += ["-y", sys_code]
    for flag, val in [
        ("-hc", req.header_comment), ("-hm", req.header_marker),
        ("-hn", req.header_marker_no), ("-ht", req.header_marker_type),
        ("-ho", req.header_observer), ("-hr", req.header_receiver),
        ("-ha", req.header_antenna), ("-hp", req.header_position),
        ("-hd", req.header_delta),
    ]:
        if val:
            cmd += [flag, val]
    if req.trace_level > 0:
        cmd += ["-trace", str(req.trace_level)]
    cmd.append(req.input_file)
    return cmd


def _validate_convert_paths(req: ConvertRequest) -> str | None:
    """Resolve the request's paths in place; return an error message if any is not allowed.

    Without -d, convbin writes the outputs not named by -o/-n next to the
    input file, so the input must come from /workspace or the read-only
    /data mount. Outputs must be inside /workspace.
    """
    inp = resolve_path(req.input_file)
    if not (is_within(inp, WORKSPACE_ROOT) or is_within(inp, DATA_ROOT)) or has_hidden_component(inp):
        return f"Input file must be within /workspace or /data: {req.input_file}"
    req.input_file = str(inp)
    for field, label in (("output_obs", "Observation file"), ("output_nav", "Navigation file")):
        value = getattr(req, field)
        if not value:
            continue
        out = resolve_path(value)
        if not is_within(out, WORKSPACE_ROOT) or has_hidden_component(out):
            return f"{label} must be within /workspace: {value}"
        setattr(req, field, str(out))
    if req.output_dir:
        out_dir = resolve_path(req.output_dir)
        inside = out_dir == WORKSPACE_ROOT.resolve() or is_within(out_dir, WORKSPACE_ROOT)
        if not inside or has_hidden_component(out_dir):
            return f"Output directory must be within /workspace: {req.output_dir}"
        req.output_dir = str(out_dir)
    return None


class ConvertResponse(BaseModel):
    status: str
    message: str
    command: str = ""


async def _read_stream(stream: asyncio.StreamReader, prefix: str = "") -> None:
    """Broadcast a process stream line by line (\r or \n); throttle progress lines."""
    import time as _time
    buf = b""
    last_progress_time = 0.0
    while True:
        chunk = await stream.read(4096)
        if not chunk:
            break
        buf += chunk
        # Split on \r or \n
        while b"\r" in buf or b"\n" in buf:
            r_pos = buf.find(b"\r")
            n_pos = buf.find(b"\n")
            if r_pos == -1:
                pos = n_pos
            elif n_pos == -1:
                pos = r_pos
            else:
                pos = min(r_pos, n_pos)
            line = buf[:pos].decode("utf-8", errors="replace").strip()
            # Skip \r\n combo
            if pos + 1 < len(buf) and buf[pos:pos + 2] == b"\r\n":
                buf = buf[pos + 2:]
            else:
                buf = buf[pos + 1:]
            if not line:
                continue
            # Throttle CR-delimited progress lines (max 1/sec)
            is_progress = line.startswith("scanning:") or (": O=" in line) or (": E=" in line) or (": S=" in line)
            if is_progress:
                now = _time.monotonic()
                if now - last_progress_time >= 1.0:
                    last_progress_time = now
                    await _broadcast({"type": "progress", "message": f"{prefix}{line}"})
            else:
                await _broadcast({"type": "log", "message": f"{prefix}{line}"})
    # Flush remaining
    if buf.strip():
        text = buf.decode("utf-8", errors="replace").strip()
        if text:
            await _broadcast({"type": "log", "message": f"{prefix}{text}"})


@router.post("/start")
async def start_convert(request: ConvertRequest) -> ConvertResponse:
    """Start mrtk convert process."""
    async with _start_lock:
        return await _start_convert_locked(request)


async def _start_convert_locked(request: ConvertRequest) -> ConvertResponse:
    global _process, _job
    if _busy():
        return ConvertResponse(status="error", message="Conversion already running")

    if err := _validate_convert_paths(request):
        return ConvertResponse(status="error", message=err)

    try:
        cmd = build_convert_cmd(request)
    except ValueError as e:  # a malformed time
        return ConvertResponse(status="error", message=str(e))
    cmd_str = " ".join(cmd)
    await _broadcast({"type": "log", "message": f"[CMD] {cmd_str}"})

    try:
        workdir: Path | None = None
        if request.trace_level > 0:
            try:
                TRACE_WORKDIR.mkdir(parents=True, exist_ok=True)
                workdir = TRACE_WORKDIR
            except OSError as e:  # e.g. local dev without /workspace
                await _broadcast({"type": "log", "message": f"[WARN] Cannot create {TRACE_WORKDIR} ({e})"})
            trace_file = (workdir or Path.cwd()) / "convbin.trace"
            await _broadcast({"type": "log", "message": f"[INFO] Trace file: {trace_file}"})
        _process = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=workdir,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )

        # Run stream readers and wait for process in background
        async def run_and_wait():
            global _process
            proc = _process
            if not proc:
                return
            # Read stdout/stderr concurrently, then wait for exit
            await asyncio.gather(
                _read_stream(proc.stdout, ""),
                _read_stream(proc.stderr, "[STDERR] "),
            )
            await proc.wait()
            rc = proc.returncode
            if _stopped is proc:
                pass  # /stop reports it
            elif rc == 0:
                await _broadcast({"type": "status", "status": "completed"})
                await _broadcast({"type": "log", "message": "[INFO] Conversion completed successfully"})
            else:
                await _broadcast({"type": "status", "status": "failed"})
                await _broadcast({"type": "log", "message": f"[ERROR] Conversion failed with exit code {rc}"})
            if _process is proc:
                _process = None

        _job = asyncio.create_task(run_and_wait())

        return ConvertResponse(status="ok", message="Conversion started", command=cmd_str)

    except Exception as e:
        logger.exception("Failed to start conversion")
        return ConvertResponse(status="error", message=str(e))


# ── Hatanaka compression (rnx2crx / crx2rnx, #81) ──────────────────────────


class HatanakaRequest(BaseModel):
    input_file: str
    output_file: str
    direction: Literal["compress", "decompress"]
    gzip_output: bool = False
    skip_strange: bool = False
    # rnx2crx -e: restart the differencing every N epochs (compress only)
    reset_epochs: int | None = Field(default=None, ge=1, le=1_000_000)
    overwrite: bool = False


def _validate_hatanaka_paths(req: HatanakaRequest) -> str | None:
    """Resolve the request's paths in place; return an error message if not allowed.

    The tools run as filters, so the output can go anywhere in /workspace
    whatever the input's location.
    """
    inp = resolve_path(req.input_file)
    if not (is_within(inp, WORKSPACE_ROOT) or is_within(inp, DATA_ROOT)) or has_hidden_component(inp):
        return f"Input file must be within /workspace or /data: {req.input_file}"
    out = resolve_path(req.output_file)
    if not is_within(out, WORKSPACE_ROOT) or has_hidden_component(out):
        return f"Output file must be within /workspace: {req.output_file}"
    if out == inp:
        return "Output file must differ from the input file"
    req.input_file, req.output_file = str(inp), str(out)
    return None


def _hatanaka_command_str(args: list[str], src: Path, dst: Path, gzip_in: bool, gzip_out: bool) -> str:
    tool = " ".join([Path(args[0]).name, *args[1:]])
    cmd = f"{tool} < {src} > {dst}"
    notes = [n for n, on in (("gunzip input", gzip_in), ("gzip output", gzip_out)) if on]
    return cmd + (f"  ({', '.join(notes)})" if notes else "")


async def _run_hatanaka(
    proc: asyncio.subprocess.Process,
    src: Path,
    dst: Path,
    *,
    gzip_out: bool,
    decompress: bool,
    overwrite: bool = False,
) -> None:
    global _process
    # Visible name (like the downloader's), so a file left by a crash can be
    # found and deleted in the File Browser; startup cleanup is #124.
    part = dst.with_name(f"{dst.name}.{secrets.token_hex(4)}.part")
    try:
        err = await hatanaka.pump(
            proc, src, part,
            gzip_in=hatanaka.is_gzip_name(src),
            gzip_out=gzip_out,
            read_stderr=lambda s: _read_stream(s, "[STDERR] "),
        )
        if err is not None:
            if proc.returncode is None:
                proc.kill()
            await _broadcast({"type": "log", "message": f"[ERROR] {type(err).__name__}: {err}"})
        rc = await proc.wait()
        if _stopped is proc:
            return  # /stop reports it
        if err is None and rc in (0, hatanaka.EXIT_WARNING):
            try:
                await asyncio.to_thread(_save_output, part, dst, overwrite)
            except OSError as e:
                await _broadcast({"type": "log", "message": f"[ERROR] Could not save {dst}: {e}"})
                await _broadcast({"type": "status", "status": "failed"})
                return
            if rc == hatanaka.EXIT_WARNING:
                await _broadcast({"type": "log", "message": "[WARN] Finished with warnings (see the messages above)"})
            await _broadcast({"type": "log", "message": f"[INFO] Wrote {dst}"})
            if decompress and not gzip_out:
                await _broadcast({"type": "output_files", "obs": str(dst)})
            await _broadcast({"type": "status", "status": "completed"})
        else:
            await _broadcast({"type": "log", "message": f"[ERROR] {'Decompression' if decompress else 'Compression'} failed (exit code {rc})"})
            await _broadcast({"type": "status", "status": "failed"})
    finally:
        try:
            await asyncio.to_thread(part.unlink, missing_ok=True)
        except OSError:
            logger.warning("Could not remove %s", part)
        if _process is proc:
            _process = None


def _save_output(part: Path, dst: Path, overwrite: bool) -> None:
    """Move the finished temp file to `dst`.

    Without overwrite the move must not replace a file that appeared during
    the run (the start-time check is not enough): a hard link fails if `dst`
    exists, atomically. Where links are unsupported, fall back to a checked
    rename.
    """
    if overwrite:
        os.replace(part, dst)
        return
    try:
        os.link(part, dst)
    except FileExistsError:
        raise FileExistsError(f"{dst} was created during the conversion; enable Overwrite to replace it") from None
    except OSError:
        if dst.exists():
            raise FileExistsError(f"{dst} was created during the conversion; enable Overwrite to replace it") from None
        os.replace(part, dst)
        return
    os.unlink(part)


@router.post("/hatanaka/start")
async def start_hatanaka(request: HatanakaRequest) -> ConvertResponse:
    """Run rnx2crx / crx2rnx on one file; logs and status go to /ws."""
    async with _start_lock:
        return await _start_hatanaka_locked(request)


async def _start_hatanaka_locked(request: HatanakaRequest) -> ConvertResponse:
    global _process, _job
    if _busy():
        return ConvertResponse(status="error", message="Conversion already running")
    if err := _validate_hatanaka_paths(request):
        return ConvertResponse(status="error", message=err)

    src, dst = Path(request.input_file), Path(request.output_file)
    if not src.is_file():
        return ConvertResponse(status="error", message=f"Input file not found: {src}")
    if dst.is_dir():
        return ConvertResponse(status="error", message=f"Output path is a directory: {dst}")
    if dst.exists() and not request.overwrite:
        return ConvertResponse(status="error", message=f"Output file exists (enable Overwrite to replace it): {dst}")

    args = hatanaka.build_args(request.direction, request.skip_strange, request.reset_epochs)
    cmd_str = _hatanaka_command_str(args, src, dst, hatanaka.is_gzip_name(src), request.gzip_output)
    await _broadcast({"type": "log", "message": f"[CMD] {cmd_str}"})
    try:
        await asyncio.to_thread(dst.parent.mkdir, parents=True, exist_ok=True)
        _process = await asyncio.create_subprocess_exec(
            *args,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
    except Exception as e:
        logger.exception("Failed to start %s", args[0])
        return ConvertResponse(status="error", message=str(e))

    _job = asyncio.create_task(_run_hatanaka(
        _process, src, dst,
        gzip_out=request.gzip_output,
        decompress=request.direction == "decompress",
        overwrite=request.overwrite,
    ))
    return ConvertResponse(status="ok", message="Conversion started", command=cmd_str)


@router.post("/stop")
async def stop_convert() -> ConvertResponse:
    """Stop running conversion."""
    global _process, _stopped
    if not _process or _process.returncode is not None:
        return ConvertResponse(status="error", message="No conversion running")
    _stopped = _process
    try:
        _process.terminate()
        await asyncio.wait_for(_process.wait(), timeout=5.0)
    except asyncio.TimeoutError:
        _process.kill()
    _process = None
    await _broadcast({"type": "status", "status": "stopped"})
    return ConvertResponse(status="ok", message="Conversion stopped")


@router.get("/status")
async def convert_status() -> dict[str, Any]:
    """Get conversion status."""
    return {"running": _busy()}


@router.websocket("/ws")
async def websocket_convert(websocket: WebSocket) -> None:
    """WebSocket for conversion log streaming."""
    global _ws_clients
    await websocket.accept()
    _ws_clients.add(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        _ws_clients.discard(websocket)


# ── Preview endpoint ────────────────────────────────────────────────────────



def _parse_rinex_preview(path: Path, max_epochs: int = 5) -> dict[str, Any]:
    with open(path, "r", errors="replace") as f:
        # Read only enough lines (header + data for max_epochs).
        # For safety, cap at 50_000 lines to avoid loading huge files.
        lines: list[str] = []
        for i, line in enumerate(f):
            lines.append(line)
            if i >= 50_000:
                break

    total_lines = len(lines)

    # Check first line is printable ASCII (strip whitespace since readlines keeps \n)
    if lines and not lines[0].strip().isprintable() and lines[0].strip():
        raise HTTPException(status_code=400, detail="File does not appear to be a text/RINEX file")

    # Find END OF HEADER
    header_end = 0
    for i, line in enumerate(lines):
        if "END OF HEADER" in line:
            header_end = i + 1
            break

    header = "".join(lines[:header_end])

    # Detect RINEX type from header
    rinex_type = "UNKNOWN"
    for line in lines[:header_end]:
        if "RINEX VERSION / TYPE" in line:
            type_char = line[20].strip() if len(line) > 20 else ""
            rinex_type = {"O": "OBS", "N": "NAV", "G": "GNAV"}.get(type_char, "UNKNOWN")
            break

    # Extract first N epochs from data section
    data_lines = lines[header_end:]
    epoch_count = 0
    preview_lines: list[str] = []

    for line in data_lines:
        is_epoch_marker = line.startswith(">") or (
            len(line) > 25 and line[0] == " " and line[1:3].strip().isdigit()
        )
        if is_epoch_marker:
            epoch_count += 1
            if epoch_count > max_epochs:
                break
        preview_lines.append(line)

    data_preview = "".join(preview_lines)

    # Count total epochs for truncation check
    total_epochs = sum(
        1
        for ln in data_lines
        if ln.startswith(">") or (len(ln) > 25 and ln[0] == " " and ln[1:3].strip().isdigit())
    )
    truncated = epoch_count <= total_epochs and epoch_count > max_epochs or total_epochs > max_epochs

    return {
        "filename": path.name,
        "rinex_type": rinex_type,
        "header": header,
        "data_preview": data_preview,
        "total_lines": total_lines,
        "header_lines": header_end,
        "truncated": truncated,
    }


@router.get("/preview")
async def preview_rinex(
    path: str = Query(..., description="Absolute path to RINEX file"),
    max_epochs: int = Query(default=5, ge=1, le=10, description="Number of epochs to preview"),
) -> dict[str, Any]:
    """Preview a RINEX file (header + first N epochs)."""
    target = Path(path).resolve()

    if not is_allowed_path(target) or has_hidden_component(target):
        raise HTTPException(status_code=403, detail="Access denied: path outside allowed directories")

    if not target.exists():
        raise HTTPException(status_code=404, detail="File not found")

    if not target.is_file():
        raise HTTPException(status_code=400, detail="Path is not a file")

    try:
        return _parse_rinex_preview(target, max_epochs)
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Failed to preview RINEX file")
        raise HTTPException(status_code=500, detail=str(e))
