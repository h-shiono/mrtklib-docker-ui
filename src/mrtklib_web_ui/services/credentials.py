"""Credential management for data download services."""

import os
from pathlib import Path

from mrtklib_web_ui.paths import WORKSPACE_ROOT
from mrtklib_web_ui.services.private_toml import dumps_tables, write_private_toml

CRED_FILE = WORKSPACE_ROOT / ".credentials.toml"


def _netrc_path() -> Path:
    """The running user's .netrc (the container no longer runs as root)."""
    return Path.home() / ".netrc"

NETRC_HOSTS = {
    "earthdata": "urs.earthdata.nasa.gov",
    "gsi": "terras.gsi.go.jp",
}

# The first pair that is set wins. GSI_USER is the name up to v0.5.3.
ENV_MAP = {
    "earthdata": [("EARTHDATA_USER", "EARTHDATA_PASSWORD")],
    "gsi": [("GSI_FTP_USER", "GSI_FTP_PASSWORD"), ("GSI_USER", "GSI_PASSWORD")],
}


def _read_env(service: str) -> tuple[str, str] | None:
    for names in ENV_MAP.get(service, []):
        user, password = (os.getenv(name) for name in names)
        if user and password:
            return (user, password)
    return None


def _read_stored(service: str) -> tuple[str, str] | None:
    """The credentials saved from the UI, whether or not they are the ones in use."""
    if not CRED_FILE.exists():
        return None
    import tomllib
    try:
        with open(CRED_FILE, "rb") as f:
            svc = tomllib.load(f).get(service, {})
        if svc.get("username") and svc.get("password"):
            return (svc["username"], svc["password"])
    except Exception:
        pass
    return None


def get_credential(service: str) -> tuple[str, str] | None:
    """Get credentials for a service. Priority: .netrc > env > stored."""
    return _read_netrc(service) or _read_env(service) or _read_stored(service)


def get_credential_source(service: str) -> str | None:
    """Get the source of credentials without returning actual values."""
    netrc_cred = _read_netrc(service)
    env_cred = _read_env(service)
    # setup_netrc_from_env() copies the variables to .netrc on start: name the
    # place the user set them in.
    if netrc_cred and netrc_cred != env_cred:
        return "netrc"
    if env_cred:
        return "env"
    return "stored" if _read_stored(service) else None


def has_stored_credential(service: str) -> bool:
    """True if the UI saved credentials, also when .netrc or env override them."""
    return _read_stored(service) is not None


def save_credential(service: str, username: str, password: str) -> None:
    """Save credentials to /workspace/.credentials.toml."""
    existing: dict = {}
    if CRED_FILE.exists():
        import tomllib
        try:
            with open(CRED_FILE, "rb") as f:
                existing = tomllib.load(f)
        except Exception:
            pass

    existing[service] = {"username": username, "password": password}
    _write_cred_file(existing)


def delete_credential(service: str) -> None:
    """Remove credentials for a service."""
    if not CRED_FILE.exists():
        return
    import tomllib
    try:
        with open(CRED_FILE, "rb") as f:
            existing = tomllib.load(f)
    except Exception:
        return
    existing.pop(service, None)
    _write_cred_file(existing)


def _write_cred_file(existing: dict) -> None:
    """Rewrite the credentials file with every value properly escaped."""
    tables = {
        svc: {"username": str(v.get("username", "")), "password": str(v.get("password", ""))}
        for svc, v in existing.items()
        if isinstance(v, dict)
    }
    write_private_toml(CRED_FILE, dumps_tables(tables))


def setup_netrc_from_env() -> None:
    """Generate ~/.netrc entries from environment variables."""
    entries = []
    for service, host in NETRC_HOSTS.items():
        cred = _read_env(service)
        if cred:
            entries.append(f"machine {host} login {cred[0]} password {cred[1]}")

    if entries:
        netrc_path = _netrc_path()
        if not netrc_path.exists() or netrc_path.stat().st_size == 0:
            netrc_path.write_text("\n".join(entries) + "\n")
            netrc_path.chmod(0o600)


def _read_netrc(service: str) -> tuple[str, str] | None:
    host = NETRC_HOSTS.get(service)
    if not host:
        return None
    netrc_path = _netrc_path()
    if not netrc_path.exists():
        return None
    try:
        import netrc as netrc_lib
        n = netrc_lib.netrc(str(netrc_path))
        auth = n.authenticators(host)
        if auth:
            return (auth[0], auth[2])
    except Exception:
        pass
    return None
