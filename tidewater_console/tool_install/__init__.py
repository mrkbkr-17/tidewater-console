"""Installing the chosen tools during setup: the console asks a small helper on this computer, and the page asks the console.

link.py       one question to the helper over its file socket, one line back
state.py      the helper's state file, read as data
confirmed.py  in the first setup: only tools of the confirmed choice
api.py        what is really installed, the routes, and the log lines

The console never installs anything itself and holds no permission to: it names tools, the helper has its own fixed list.
"""
