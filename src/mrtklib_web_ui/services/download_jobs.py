"""Background jobs of the Data Downloader: one per request, files in sequence."""

import asyncio
import logging
import uuid
from collections import Counter
from collections.abc import Awaitable, Callable, Sequence
from datetime import datetime, timezone
from typing import Any

logger = logging.getLogger(__name__)

# Fetches one file and returns its history entry, whose "status" says how it
# ended. It raises only when the job is cancelled.
Fetch = Callable[[], Awaitable[dict[str, Any]]]

# Ends what the files of a job share, such as a connection
Close = Callable[[], Awaitable[None]]

# Finished jobs kept for a page that asks late
MAX_FINISHED = 20


class DownloadJob:
    """A running or finished request for one or more files."""

    def __init__(self, label: str, dest_dir: str, total: int) -> None:
        self.id = str(uuid.uuid4())
        self.label = label
        self.dest_dir = dest_dir
        self.total = total
        self.started = datetime.now(tz=timezone.utc).isoformat()
        # running, done (also with failed files), cancelled
        self.status = "running"
        self.counts: Counter[str] = Counter()
        self._failure: str | None = None
        self._missing: str | None = None
        self.task: asyncio.Task[None] | None = None

    def record(self, entry: dict[str, Any]) -> None:
        """Count one file that has ended."""
        status = entry["status"]
        self.counts[status] += 1
        reason = f"{entry['filename']}: {entry['error']}"
        if status == "failed":
            self._failure = self._failure or reason
        elif status == "unavailable":
            self._missing = self._missing or reason

    def to_dict(self) -> dict[str, Any]:
        """The job as the API returns it."""
        return {
            "id": self.id,
            "label": self.label,
            "dest_dir": self.dest_dir,
            "status": self.status,
            "total": self.total,
            "counts": dict(self.counts),
            # A real failure says more than a file the archive does not have
            "problem": self._failure or self._missing,
            "started": self.started,
        }


_jobs: dict[str, DownloadJob] = {}  # oldest first


async def _run(job: DownloadJob, fetches: Sequence[Fetch], close: Close | None) -> None:
    try:
        for fetch in fetches:
            job.record(await fetch())
    finally:
        if close:
            await close()


def _finish(job: DownloadJob, task: asyncio.Task[None]) -> None:
    # A callback, because a task cancelled before its first step runs no code
    if task.cancelled():
        job.status = "cancelled"
    else:
        job.status = "done"
        error = task.exception()
        if error is not None:
            logger.error("Download job %s stopped", job.label, exc_info=error)
            job.record({"status": "failed", "filename": job.label, "error": str(error) or type(error).__name__})
    finished = [j.id for j in _jobs.values() if j.status != "running"]
    for job_id in finished[:-MAX_FINISHED]:
        del _jobs[job_id]


def start(label: str, dest_dir: str, fetches: Sequence[Fetch], close: Close | None = None) -> DownloadJob:
    """Start fetching in the background."""
    job = DownloadJob(label, dest_dir, len(fetches))
    _jobs[job.id] = job
    job.task = asyncio.create_task(_run(job, fetches, close))
    job.task.add_done_callback(lambda task: _finish(job, task))
    return job


def list_jobs() -> list[DownloadJob]:
    """Running and recent jobs, newest first."""
    return list(reversed(_jobs.values()))


async def cancel(job_id: str) -> DownloadJob | None:
    """Stop a job and wait until it has removed its partial file."""
    job = _jobs.get(job_id)
    if job and job.task and not job.task.done():
        job.task.cancel()
        await asyncio.wait({job.task}, timeout=5.0)
    return job


async def cancel_all() -> None:
    """Stop every job (server shutdown)."""
    for job in list(_jobs.values()):
        await cancel(job.id)
