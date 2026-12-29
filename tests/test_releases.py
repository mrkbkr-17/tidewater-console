import json
from pathlib import Path
import sys

import pytest

from tidewater_console import __version__, __main__, releases

EXAMPLE = Path(__file__).parents[1] / "releases/sets/example.json"


@pytest.mark.parametrize("field,value", [
    ("set", "2026.13.1"), ("channel", "beta"), ("contract", "v2"),
    ("min_upgrade_from", "2026.12.10"), ("parts", {}), ("sha256", {}),
    ("parts.tidewater-toolkit", "0.7.0"), ("parts.tidewater-toolkit", "0.5.9"),
    ("parts.example-tool", "01.0.0"), ("sha256.example-tool", "bad"),
    ("requires.tidewater-console.contracts", ["v2"]), ("requires.example-tool", None),
    ("requires.example-tool.contract", "v2"), ("requires.example-tool.toolkit", None),
    ("requires.example-tool.toolkit", ">=0.6,bad"), ("requires.example-tool.toolkit", "!=0.6.1"),
    ("requires.tidewater-console.toolkit", ">1"),
])
def test_incompatible(tmp_path, field, value):
    doc = json.loads(EXAMPLE.read_text())
    obj = doc
    *fields, last = field.split(".")
    for key in fields:
        obj = obj[key]
    obj[last] = value
    path = tmp_path / "set.json"
    path.write_text(json.dumps(doc))
    with pytest.raises(ValueError):
        releases.read_set(path)
    assert "problem" in releases.about(path)


def test_about(tmp_path):
    doc = releases.read_set(EXAMPLE)
    doc["parts"][releases.CONSOLE] = __version__
    doc.update(channel="stable", min_upgrade_from=None)
    path = tmp_path / "active.json"
    path.write_text(json.dumps(doc))
    assert releases.about(path) == {"console": __version__, "parts": doc["parts"],
                                    "channel": "stable", "set": doc["set"]}
    doc["parts"][releases.CONSOLE] = "99.0.0"
    path.write_text(json.dumps(doc))
    assert "different" in releases.about(path)["problem"]
    assert releases.about("") == {"console": __version__}


def test_about_before_the_first_update(tmp_path):
    """A set file named but not written yet (no update made): About shows the console's version, no problem."""
    assert releases.about(tmp_path / "release" / "active.json") == {"console": __version__}
    assert releases.about(str(tmp_path / "active.json")) == {"console": __version__}


def test_command(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(sys, "argv", ["console", "check-set", str(EXAMPLE)])
    __main__.main()
    assert "Compatible set 2026.12.2" in capsys.readouterr().out
    path = tmp_path / "bad.json"
    sys.argv[2] = str(path)
    for content in (None, "[]", '{"x":1,"x":2}', " " * 65537):
        if content:
            path.write_text(content)
        with pytest.raises(SystemExit) as exc:
            __main__.main()
        assert exc.value.code == 2


def test_part_names_cannot_be_paths(tmp_path):
    path = tmp_path / "set.json"
    path.write_text(EXAMPLE.read_text().replace("example-tool", "../example-tool"))
    with pytest.raises(ValueError, match="Invalid part name"):
        releases.read_set(path)
