"""Legacy .conf import: options MRTKLIB removed are dropped (#267)."""

import tomllib

from mrtklib_web_ui.services import conf2toml


def test_removed_option_is_dropped():
    text = conf2toml.convert_text("pos1-posopt8 =on\npos1-posopt9 =on # exclude QZS\nsome-key =1\n")
    t = tomllib.loads(text)
    assert t["positioning"]["corrections"] == {"shapiro_delay": True}
    # Kept as an unknown key, it would make mrtk warn on every run.
    assert t["unknown"] == {"some-key": "1"}
