# Licences

The console is under the Functional Source License, FSL-1.1-ALv2 (`LICENSE`, `NOTICE`): each version may also be used under Apache 2.0 two years after it comes out. While `LICENSE` names no owner, `scripts/licence_owner.py` stops every package but a try. The pages' npm packages are checked by `web/scripts/licences.mjs` on every
build, and `web/licence-texts.ts` writes their licence texts into the built pages; a package without a text stops the build. This page lists what the Debian package ships besides the console.

| Part | Licence | Where its text is |
|---|---|---|
| The pages' packages (MIT, ISC, BSD, Apache-2.0) and fonts (OFL-1.1) | As listed in the file | `licences.txt` in the folder `web` of `tidewater_console` |
| Python, as built by python-build-standalone | PSF-2.0 | `python/lib/python3.13/LICENSE.txt` in `/opt/tidewater/console` |
| The libraries built into that Python: OpenSSL (Apache-2.0), SQLite (public domain), Expat, libffi, ncurses (MIT), bzip2, libedit, libuuid, mpdecimal (BSD), liblzma (0BSD), zlib (Zlib) | As listed | `LICENSE-libraries.txt` beside it, put in by the toolkit's `tw-deb` |
| libiconv, built into lxml | LGPL-2.1: shipped unchanged, as it comes in lxml's package | as above |
| Berkeley DB (Sleepycat licence) | Not shipped: the toolkit's `tw-deb` leaves Python's module `_dbm`, the only part with it, out | |
| annotated-doc, annotated-types, anyio, fastapi, h11, pydantic, pydantic-core, typing-inspection | MIT | Each one's `dist-info` folder |
| cffi | MIT-0 | as above |
| click, idna, lxml, pycparser, segno, starlette, uvicorn | BSD-3-Clause | as above |
| cryptography | Apache-2.0 or BSD-3-Clause | as above |
| opentelemetry-api, python-multipart, signxml | Apache-2.0 | as above |
| typing-extensions | PSF-2.0 | as above |
| certifi (a list of certificate authorities, needed by signxml) | MPL-2.0: shipped unchanged; only changes to its own files would have to be published | as above |

Used only to build: nfpm (MIT), aptly (MIT), uv (Apache-2.0 or MIT), GnuPG and lintian (GPL, signing and checks only).
