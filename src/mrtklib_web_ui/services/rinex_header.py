"""Approximate position from the header of a RINEX observation file."""

import gzip
import zlib
from pathlib import Path
from typing import BinaryIO, cast

from mrtklib_web_ui.services.stream_decoders.postext import ecef_to_llh

# A header is a few hundred lines at most, after decompression too
MAX_HEADER_BYTES = 1_000_000

_GZIP = b"\x1f\x8b"
_OTHER_ARCHIVES = (b"\x1f\x9d", b"PK")  # .Z, .zip


def _read_header(path: Path) -> list[str]:
    """Header lines, each with its label from column 61. Hatanaka files have
    the RINEX header as it was, after two lines of their own."""
    with path.open("rb") as f:
        magic = f.read(2)
        if magic in _OTHER_ARCHIVES:
            raise ValueError("Only plain and .gz files can be read here: unpack this one first")
        f.seek(0)
        source = cast(BinaryIO, gzip.open(f)) if magic == _GZIP else f
        try:
            text = source.read(MAX_HEADER_BYTES).decode("ascii", errors="replace")
        except (EOFError, gzip.BadGzipFile, zlib.error) as e:
            raise ValueError("The .gz file is damaged") from e
    lines = text.splitlines()
    end = next((i for i, line in enumerate(lines) if line[60:].startswith("END OF HEADER")), None)
    version = next((line for line in lines[:end] if line[60:].startswith("RINEX VERSION / TYPE")), "")
    if end is None or version[20:21] != "O":
        raise ValueError("Not a RINEX observation file")
    return lines[:end]


def approx_position(path: Path) -> tuple[float, float]:
    """Latitude and longitude in degrees. Raises ValueError if there is none."""
    for line in _read_header(path):
        if not line[60:].startswith("APPROX POSITION XYZ"):
            continue
        try:
            x, y, z = (float(v) for v in line[:60].split())
        except ValueError:
            break
        # Receivers write zeros until they have a position
        if 6.0e6 < (x * x + y * y + z * z) ** 0.5 < 7.0e6:
            lat, lon, _ = ecef_to_llh(x, y, z)
            return lat, lon
        break
    raise ValueError("The header of this file has no approximate position")
