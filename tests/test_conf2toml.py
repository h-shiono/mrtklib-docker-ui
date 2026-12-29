"""Legacy .conf import: options MRTKLIB removed are dropped (#267)."""

import tomllib

import pytest

from mrtklib_web_ui.services import conf2toml


def test_removed_option_is_dropped():
    text = conf2toml.convert_text("pos1-posopt8 =on\npos1-posopt9 =on # exclude QZS\nsome-key =1\n")
    t = tomllib.loads(text)
    assert t["positioning"]["corrections"] == {"shapiro_delay": True}
    # Kept as an unknown key, it would make mrtk warn on every run.
    assert t["unknown"] == {"some-key": "1"}


@pytest.mark.parametrize(
    ("conf", "alpha"),
    [
        # a .conf predates MRTKLIB 0.7.20, which used 5 % for 0.1% in PPP-RTK
        ("pos2-aralpha =0.1%\npos1-posmode =ppp-rtk\n", "5%"),
        ("pos1-posmode =9\npos2-aralpha =0\npos1-posopt9 =off\n", "5%"),
        ("pos2-aralpha =0.1%\n", "5%"),
        # VRS-RTK always applied it
        ("pos1-posmode =vrs-rtk\npos2-aralpha =0.1%\n", "0.1%"),
        ("pos2-aralpha =0\npos1-posmode =12\n", "0.1%"),
        # any other value is a choice
        ("pos1-posmode =ppp-rtk\npos2-aralpha =10%\n", "10%"),
    ],
)
def test_old_default_of_ar_significance_level(conf, alpha):
    toml = tomllib.loads(conf2toml.convert_text(conf))
    assert toml["ambiguity_resolution"]["thresholds"]["alpha"] == alpha
