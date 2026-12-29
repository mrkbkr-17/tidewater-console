"""The server and the web app send people to the same place, under the name the menu shows."""
import re
from pathlib import Path

from tidewater_console.plugins import api
from tidewater_console.plugins.menu_places import OPERATE, OPERATE_PLACE

PLACES = Path(__file__).parent.parent / "web" / "src" / "lib" / "menu-places.ts"


def test_the_server_and_the_web_app_name_the_same_place():
    text = PLACES.read_text(encoding="utf-8")
    assert re.search(r'OPERATE = "([^"]+)"', text).group(1) == OPERATE
    assert re.search(r"OPERATE_PLACE = `([^`]+)`", text).group(1).replace("${OPERATE}", OPERATE) == OPERATE_PLACE


def test_a_slow_tool_points_to_that_place():
    assert api.LOOK == f"look at the tool under {OPERATE_PLACE}"
