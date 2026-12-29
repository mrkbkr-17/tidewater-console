# The Tidewater console image. Small, runs as a normal user, no cloud SDK inside.
# Stage 1 builds the web app (Node is a build tool only), stage 2 installs the server with exactly what uv.lock names, and stage 3 is
# the server with the built app. The toolkit comes from its repository; while that is private, give a git settings file with
# access to it: docker build --secret id=gitconfig,src=FILE . (it is in no layer).
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS web
WORKDIR /web
COPY web/package.json web/package-lock.json web/.npmrc ./
RUN npm ci
COPY web/ ./
# The sign-in pages' words and the list of tools, one file each for the server and the web app.
COPY tidewater_console/catalog.json /tidewater_console/catalog.json
COPY tidewater_console/signin/page-words.json /tidewater_console/signin/page-words.json
RUN node scripts/licences.mjs && npm test && npm run build

FROM python:3.13.18-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7 AS server
RUN apt-get update && apt-get install -y --no-install-recommends git && pip install --no-cache-dir uv==0.13.9
WORKDIR /app
COPY pyproject.toml uv.lock README.md LICENSE NOTICE ./
COPY tidewater_console ./tidewater_console
RUN --mount=type=secret,id=gitconfig,target=/root/.gitconfig \
    UV_PYTHON_DOWNLOADS=never uv sync --frozen --no-dev --no-editable --no-cache --compile-bytecode

FROM python:3.13.18-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7
LABEL org.opencontainers.image.title="tidewater-console" org.opencontainers.image.licenses="FSL-1.1-ALv2"
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY LICENSE NOTICE ./
COPY --from=server /app/.venv ./.venv
COPY --from=web /web/dist ./web
RUN groupadd -g 10001 console && useradd -u 10001 -g 10001 -M -s /usr/sbin/nologin console \
    && mkdir -p /home/console/.config/tidewater-console/plugins.d && chown -R console:console /home/console
USER console
ENV PATH=/app/.venv/bin:$PATH HOME=/home/console TIDEWATER_CONSOLE_WEB_DIR=/app/web TIDEWATER_CONSOLE_HOST=0.0.0.0
EXPOSE 21090
HEALTHCHECK CMD python -c "import urllib.request,os;urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('TIDEWATER_CONSOLE_PORT','21090')+'/healthz',timeout=3)"
CMD ["tidewater-console"]
