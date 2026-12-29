"""Connect AWS offers every standard AWS region the setup works in (tool_steps/connect_step.REGIONS), and each one is taken
all the way: the page's list, AWS's address, the setup file, the value that comes back. Offline."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from test_tool_steps_connect import VALUE, act, to_aws, wire, world  # noqa: F401
from tidewater_console import aws_disconnect as D
from tidewater_console.tool_steps import connect as C
from tidewater_console.tool_steps import connect_step as S

WORDS = Path(__file__).parents[1] / "web/src/pages/first-run/connect-words.ts"
PAIR = re.compile(r'"([a-z0-9-]+)": "([^"]+)"')


def test_every_entry_has_the_right_shape():
    assert len(S.REGIONS) == 34
    for region, name in S.REGIONS.items():
        assert S.standard(region), region
        assert re.fullmatch(r"[A-Z][A-Za-z ]+ \([A-Z][^()]+\)", name), name
    assert len(set(S.REGIONS.values())) == len(S.REGIONS)
    assert S.START_STATE["region"] in S.REGIONS


@pytest.mark.parametrize("region", ["cn-north-1", "us-gov-west-1", "us-iso-east-1", "us-isob-east-1", "eu-isoe-west-1", "mars-1", "", None, 7])
def test_regions_apart_from_the_standard_ones_are_not_taken(region):
    assert not S.standard(region)


def test_the_page_has_the_same_list_in_the_same_order():
    text = WORDS.read_text(encoding="utf-8")
    listed = text.split("export const REGIONS", 1)[1].split("};", 1)[0]
    assert PAIR.findall(listed) == list(S.REGIONS.items())
    off = re.findall(r'"([a-z0-9-]+)"', text.split("export const OFF_AT_FIRST", 1)[1].split("]);", 1)[0])
    assert off and set(off) < set(S.REGIONS) and "us-east-1" not in off


@pytest.mark.parametrize("region", S.REGIONS)
def test_each_region_goes_all_the_way(world, region):  # noqa: F811
    wire(world)
    state = to_aws(world, region=region)["state"]
    assert (state["page"], state["region"]) == ("aws", region)
    assert state["upload"].startswith(f"https://{region}.console.aws.amazon.com/")
    assert D.AWS_PAGE.fullmatch(C.upload_page(region))
    value = VALUE.replace("us-east-1", region)
    back = act(world, "returned", value=value, account=value.split(":")[2])["state"]
    assert back["page"] == "confirm" and back["returned"] == {"region": region, "stack": "tidewater", "account": value.split(":")[2]}
