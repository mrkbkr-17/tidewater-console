"""The sample's rooms (sample_rooms.py): a list the tool searches and pages, a room, and two bulbs side by side."""

from tidewater_console import sample_rooms as rooms


def test_the_list_searches_picks_and_pages() -> None:
    first = rooms.page("rooms", {})
    assert first and len(first["rows"]) == 25 and first["long"]["total"] == 60
    assert first["long"]["pager"] == {"page": 1, "pages": 3, "ask": "page", "from": 1, "to": 25, "total": 60, "previous": False, "next": True}
    last = rooms.page("rooms", {"page": "99"})
    assert last and last["long"]["pager"]["page"] == 3 and len(last["rows"]) == 10
    found = rooms.page("rooms", {"q": "Kitchen"})
    assert found and [r["key"] for r in found["rows"]] == ["kitchen"]
    need = rooms.page("rooms", {"show": "warn"})
    assert need and {r["tone"] for r in need["rows"]} <= {"attention", "broken"} and need["rows"]
    none = rooms.page("rooms", {"q": "no such room"})
    assert none and none["rows"] == [] and none["long"]["pager"]["from"] == 0 and "none" not in none


def test_odd_words_in_the_address_are_the_first_page() -> None:
    for page in ("0", "-1", "x", "²", "9" * 40):
        doc = rooms.page("rooms", {"page": page, "show": "x"})
        assert doc and doc["long"]["pager"]["page"] == 1 and doc["long"]["pick"]["value"] == "all"


def test_every_row_leads_to_a_room_and_a_room_to_a_bulb() -> None:
    from urllib.parse import unquote

    doc = rooms.page("rooms", {"page": "2"})
    assert doc
    room = rooms.page(unquote(doc["rows"][0]["open"].removeprefix("/v1/pages/")), {})
    assert room and room["board"][0]["panels"][0]["kind"] == "tile"
    bulb = rooms.page(unquote(room["board"][-1]["panels"][0]["rows"][0]["button"]["open"].removeprefix("/v1/pages/")), {"with": "Warm 6 W"})
    assert bulb and bulb["board"][0]["panels"][0]["columns"][1]["title"] == "Warm 6 W"
    assert rooms.page("room/nowhere", {}) is None


def test_the_empty_and_the_wrong_state() -> None:
    for key in ("rooms", "room/kitchen", "bulb/kitchen"):
        assert rooms.page(key, {"example": "empty"}) != rooms.page(key, {})
        wrong = rooms.page(key, {"example": "wrong"})
        assert wrong and wrong["board"][0]["panels"][0]["tone"] == "broken"
