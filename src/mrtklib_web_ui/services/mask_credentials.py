"""Mask credentials in log output to prevent leaking passwords."""

import re

# user:pass@ (NTRIP / stream paths, URLs). The password runs to the last '@'
# of the whitespace-free token, so one containing '@' or '/' is masked whole.
# The user must start a token (line start, whitespace, quote, '=', or after
# "scheme://"), and "scheme://" itself is skipped, so "ntrip://user:pass@" is
# not read as user "ntrip". The user may be empty: an NTRIP Server path is
# ":passwd@addr" ("ntrips://:secret@caster"). The user may also contain '@':
# NTRIP casters such as rtk2go use an e-mail address as the user name.
_USERINFO = re.compile(r"""(?:^|(?<=[\s"'=])|(?<=//))([^:/\s"']*):(?!//)(\S*)@""")
# scheme://[user[:passwd]@]addr... as one whole argument, split as mrtk does
# (decodetcppath): the password runs from the first ':' to the last '@'.
_STREAM_SCHEME = re.compile(r"\w+://")
_STREAM_PASSWORD = re.compile(r"^([^:]*):(.*)@", re.DOTALL)
# ?token=... / &api_key=... in URLs
_QUERY_SECRET = re.compile(
    r"([?&](?:password|passwd|pass|pwd|token|access_token|api_key|apikey|key|secret)=)[^&\s]+",
    re.IGNORECASE,
)
# password = "...", api_key: '...' (TOML / config dumps); the key may carry a
# prefix such as `user_password` or `GSI_PASSWORD`.
_ASSIGNED_SECRET = re.compile(
    r"""(\b\w*(?:password|passwd|token|api_key|apikey|secret)\w*\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,&]+)""",
    re.IGNORECASE,
)
# "Authorization: Bearer|Basic <value>", or a bare "Bearer <long token>".
# "Basic" alone is an ordinary word ("Basic Strategy"), so it needs the header.
_AUTH_HEADER = re.compile(
    r"(\bAuthorization:\s*(?:Bearer|Basic)\s+|\bBearer\s+(?=[A-Za-z0-9._~+/=-]{16,}))"
    r"[A-Za-z0-9._~+/=-]+",
    re.IGNORECASE,
)


def _mask_assigned(m: re.Match[str]) -> str:
    value = m.group(2)
    quote = value[0] if value[:1] in ("'", '"') else ""
    return f"{m.group(1)}{quote}***{quote}"


def mask_stream_arg(arg: str) -> str:
    """Mask the password of one stream argument, keeping scheme and user.

    The argument is not embedded in a line, so nothing has to be guessed about
    where it ends: a user or password may contain any character. Local paths
    have no credentials and are returned as they are.
    """
    m = _STREAM_SCHEME.match(arg)
    scheme = m.group() if m else ""
    rest = arg[len(scheme):]
    if scheme == "file://" or (not scheme and rest.startswith("/")):
        return arg
    return scheme + _STREAM_PASSWORD.sub(r"\1:***@", rest, count=1)


def mask_log_line(line: str) -> str:
    """Mask credentials in a log line (user:pass@, secret query params,
    secret-looking assignments and Authorization headers)."""
    line = _USERINFO.sub(lambda m: f"{m.group(1)}:***@", line)
    line = _QUERY_SECRET.sub(lambda m: f"{m.group(1)}***", line)
    line = _ASSIGNED_SECRET.sub(_mask_assigned, line)
    return _AUTH_HEADER.sub(lambda m: f"{m.group(1)}***", line)
