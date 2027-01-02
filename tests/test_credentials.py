"""Stored credentials survive hostile values (#38 item 5)."""

import stat
import tomllib

import pytest

from mrtklib_web_ui.services import credentials
from mrtklib_web_ui.services.private_toml import toml_string


@pytest.fixture
def cred_file(tmp_path, monkeypatch):
    path = tmp_path / ".credentials.toml"
    monkeypatch.setattr(credentials, "CRED_FILE", path)
    monkeypatch.setattr(credentials, "_read_netrc", lambda service: None)
    for env in ("EARTHDATA_USER", "EARTHDATA_PASSWORD", "GSI_USER", "GSI_PASSWORD",
                "GSI_FTP_USER", "GSI_FTP_PASSWORD"):
        monkeypatch.delenv(env, raising=False)
    return path


@pytest.mark.parametrize("value", [
    'pa"ss', "back\\slash", "new\nline", "tab\tcr\r", "nul\x00del\x7f", "ünïcode",
    'x"\n[earthdata]\nusername = "evil"\npassword = "evil',
])
def test_toml_string_round_trips(value):
    assert tomllib.loads(f"v = {toml_string(value)}")["v"] == value


def test_injection_cannot_overwrite_other_service(cred_file):
    credentials.save_credential("earthdata", "alice", "secret")
    credentials.save_credential("gsi", "bob", 'x"\n[earthdata]\nusername = "evil"\npassword = "evil')

    assert credentials.get_credential("earthdata") == ("alice", "secret")
    assert credentials.get_credential("gsi") == ("bob", 'x"\n[earthdata]\nusername = "evil"\npassword = "evil')
    assert stat.S_IMODE(cred_file.stat().st_mode) == 0o600


def test_delete_keeps_other_services(cred_file):
    credentials.save_credential("earthdata", "alice", 'q"\\')
    credentials.save_credential("gsi", "bob", "pw")
    credentials.delete_credential("gsi")

    assert credentials.get_credential("gsi") is None
    assert credentials.get_credential("earthdata") == ("alice", 'q"\\')


def test_planted_tmp_symlink_is_not_written_through(cred_file):
    leak = cred_file.parent / "leak.txt"
    leak.write_text("")
    for name in (cred_file.name + ".tmp", f".{cred_file.name}.tmp"):
        (cred_file.parent / name).symlink_to(leak)
    credentials.save_credential("earthdata", "alice", "secret")

    assert leak.read_text() == ""
    assert credentials.get_credential("earthdata") == ("alice", "secret")
    assert stat.S_IMODE(cred_file.stat().st_mode) == 0o600
    assert not list(cred_file.parent.glob(f".{cred_file.name}.*.tmp"))


def test_failed_write_keeps_existing_file(cred_file, monkeypatch):
    credentials.save_credential("earthdata", "alice", "secret")

    def boom(*a, **kw):
        raise OSError("disk full")

    monkeypatch.setattr("mrtklib_web_ui.services.private_toml.os.fsync", boom)
    with pytest.raises(OSError):
        credentials.save_credential("gsi", "bob", "pw")

    assert credentials.get_credential("earthdata") == ("alice", "secret")
    assert not list(cred_file.parent.glob(f".{cred_file.name}.*.tmp"))


def test_source_names_where_the_user_set_them(cred_file, monkeypatch):
    assert credentials.get_credential_source("earthdata") is None
    credentials.save_credential("earthdata", "alice", "stored")
    assert credentials.get_credential_source("earthdata") == "stored"

    monkeypatch.setenv("EARTHDATA_USER", "alice")
    monkeypatch.setenv("EARTHDATA_PASSWORD", "env")
    assert credentials.get_credential_source("earthdata") == "env"
    assert credentials.get_credential("earthdata") == ("alice", "env")

    # setup_netrc_from_env() copied the variables: still set in the environment
    monkeypatch.setattr(credentials, "_read_netrc", lambda service: ("alice", "env"))
    assert credentials.get_credential_source("earthdata") == "env"

    monkeypatch.setattr(credentials, "_read_netrc", lambda service: ("alice", "netrc"))
    assert credentials.get_credential_source("earthdata") == "netrc"
    assert credentials.get_credential("earthdata") == ("alice", "netrc")


def test_an_overridden_stored_credential_is_still_reported(cred_file, monkeypatch):
    assert not credentials.has_stored_credential("gsi")
    credentials.save_credential("gsi", "bob", "pw")
    monkeypatch.setattr(credentials, "_read_netrc", lambda service: ("carol", "netrc"))
    assert credentials.has_stored_credential("gsi")
    credentials.delete_credential("gsi")
    assert not credentials.has_stored_credential("gsi")


def test_gsi_variables_have_an_old_and_a_new_name(cred_file, monkeypatch):
    monkeypatch.setenv("GSI_USER", "old")
    monkeypatch.setenv("GSI_PASSWORD", "pw")
    assert credentials.get_credential("gsi") == ("old", "pw")
    monkeypatch.setenv("GSI_FTP_USER", "new")
    assert credentials.get_credential("gsi") == ("old", "pw")  # not half of each
    monkeypatch.setenv("GSI_FTP_PASSWORD", "pw2")
    assert credentials.get_credential("gsi") == ("new", "pw2")
    assert credentials.get_credential_source("gsi") == "env"
