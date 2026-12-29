import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))


import socketserver
import tempfile

import pytest
from starlette.testclient import TestClient

# A stand-in tool looks for its stop every hundredth of a second, not every half: about 760 tests each waited for that.
socketserver.BaseServer.serve_forever.__defaults__ = (0.01,)

_client_init = TestClient.__init__


def _like_the_consoles_own_page(self, *args, **kw):
    """Every test client names the console in Origin, as a browser on one of its pages does: without it every change is
    refused (same_site.py). tests/test_same_site.py takes it off again, or sends another."""
    _client_init(self, *args, **kw)
    if "origin" not in self.headers:
        self.headers["origin"] = str(self.base_url).rstrip("/")


TestClient.__init__ = _like_the_consoles_own_page


@pytest.fixture(autouse=True, scope="session")
def _sample_folders_under_pytests_own(tmp_path_factory):
    """Sample mode makes its tags, naming and tools folders with tempfile.mkdtemp (in /tmp); every sample console
    of every test run left three there, about 100,000 a day, until /tmp ran out of inodes and nothing could start
    (2026-12-17). Tests make them under pytest's own temporary folder,
    which pytest clears after three runs."""
    old = tempfile.tempdir
    tempfile.tempdir = str(tmp_path_factory.mktemp("sample-mode"))
    yield
    tempfile.tempdir = old


def pytest_configure(config):
    config.addinivalue_line("markers", "end_user_services: with End user services in the console (end_user_services.OFFERED), which the "
                            "release leaves out; its code and its tests are kept for the add-on")


def pytest_runtest_setup(item):
    """Before any fixture, those of a whole module too. A test without the mark sees the console as it is released."""
    from tidewater_console import end_user_services
    end_user_services.OFFERED = item.get_closest_marker("end_user_services") is not None


@pytest.fixture(autouse=True)
def _never_the_real_state_folder(tmp_path_factory, monkeypatch):
    """A live console writes down who signed in (people.py): a test that names no state folder must not write made-up
    people into the one of a console that really runs on this machine."""
    from tidewater_console import people
    real = people.folder_of

    def folder_of(settings):
        return tmp_path_factory.mktemp("state") if settings.state_dir == type(settings).state_dir else real(settings)

    monkeypatch.setattr(people, "folder_of", folder_of)
