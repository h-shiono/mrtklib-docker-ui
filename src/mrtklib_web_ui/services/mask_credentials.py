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
_STREAM_SCHEME = re.compile(r"([\w-]+)://")
_STREAM_PASSWORD = re.compile(r"^([^:]*):(.*)@", re.DOTALL)
# No credentials: a local path, or a Browser serial port's display name
# ("USB 1546:01A9 @115200"), which would read as user and password.
_PLAIN_SCHEMES = {"file", "browser", "browser-serial"}
# path=... in mrtk errors and trace lines ("str1 open error path=u:pass@addr"),
# path = "..." in TOML. mrtk does not quote the value, so it may contain spaces
# and is read to the end of the line; mrtk puts at most one path on a line.
# A quote ends the value only before a TOML delimiter, as it may be part of the
# password; an escaped quote (\") never does.
_PATH_VALUE = re.compile(
    r"""(\bpath\s*=\s*)("(?:[^"\\]|\\.)*"(?=\s*(?:[,}\]#]|$))|"[^"]*"(?=\s*(?:[,}\]#]|$))|'[^']*'(?=\s*(?:[,}\]#]|$))|\S.*)"""
)
# ?token=... / &api_key=... in URLs
_QUERY_SECRET = re.compile(
    r"([?&](?:password|passwd|pass|pwd|token|access_token|api_key|apikey|key|secret)=)[^&\s]+",
    re.IGNORECASE,
)
# password = "...", api_key: '...' (TOML / config dumps); the key may carry a
# prefix such as `user_password` or `GSI_PASSWORD`. The first form is a quoted
# value inside a TOML string, where its quotes are escaped:
# start_cmd = "PASSWORD=\"a b\" run.sh"; a quote in the value itself is \\\".
_ASSIGNED_SECRET = re.compile(
    r"""(\b\w*(?:password|passwd|token|api_key|apikey|secret)\w*\s*[=:]\s*)(\\"(?:\\\\(?:\\.|[^"\\])|\\[^"\\]|[^"\\])*(?:\\"|(?="|$))|"(?:[^"\\]|\\.)*"|"[^"]*"|'[^']*'|[^\s,&]+)""",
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
    quote = next((q for q in ('\\"', '"', "'") if value.startswith(q)), "")
    if len(value) < 2 * len(quote) or not value.endswith(quote):
        quote = ""
    return f"{m.group(1)}{quote}***{quote}"


def mask_stream_arg(arg: str) -> str:
    """Mask the password of one stream argument, keeping scheme and user.

    The argument is not embedded in a line, so nothing has to be guessed about
    where it ends: a user or password may contain any character. Local paths
    and Browser serial port names are returned as they are.
    """
    m = _STREAM_SCHEME.match(arg)
    if arg.startswith("/") or (m and m.group(1) in _PLAIN_SCHEMES):
        return arg
    prefix = m.group() if m else ""
    return prefix + _STREAM_PASSWORD.sub(r"\1:***@", arg[len(prefix):], count=1)


def _mask_path_value(m: re.Match[str]) -> str:
    value = m.group(2)
    quote = value[0] if len(value) > 1 and value[0] in "'\"" and value[-1] == value[0] else ""
    inner = value[1:-1] if quote else value
    return f"{m.group(1)}{quote}{mask_stream_arg(inner)}{quote}"


def mask_log_line(line: str) -> str:
    """Mask credentials in a log line (user:pass@, secret query params,
    secret-looking assignments and Authorization headers).

    A password with a space is only recognised after "path=": elsewhere in a
    line nothing tells where it ends. Mask arguments with `mask_stream_arg`
    before joining them into a line.
    """
    line = _PATH_VALUE.sub(_mask_path_value, line)
    line = _USERINFO.sub(lambda m: f"{m.group(1)}:***@", line)
    line = _QUERY_SECRET.sub(lambda m: f"{m.group(1)}***", line)
    line = _ASSIGNED_SECRET.sub(_mask_assigned, line)
    return _AUTH_HEADER.sub(lambda m: f"{m.group(1)}***", line)
