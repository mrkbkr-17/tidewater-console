# Read by the scripts here that start a sample console ("source scripts/sample-console.sh"): a free port, and the console itself.

free_port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }

# sample_console FOLDER PORT LOG [NAME=VALUE ...]: starts one in the background; its process is in $! afterwards. Its plug-ins and its key are in FOLDER.
# Sample mode refuses to start beside cloud credentials, and never needs them; tags and naming are its own made-up files. So whatever this
# computer has set of these is not handed on. NAME=VALUE: more settings of the console.
sample_console() {
  local folder="$1" port="$2" log="$3"; shift 3
  env -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u AWS_SESSION_TOKEN -u AWS_PROFILE -u AZURE_CLIENT_SECRET \
    -u GOOGLE_APPLICATION_CREDENTIALS -u TIDEWATER_CONSOLE_TAGS_FILE -u TIDEWATER_TAGS_FILE -u TIDEWATER_CONSOLE_NAMING_FILE \
    -u TIDEWATER_NAMING_FILE \
    TIDEWATER_CONSOLE_MODE=sample TIDEWATER_CONSOLE_PORT="$port" TIDEWATER_CONSOLE_PLUGINS_DIR="$folder/plugins" \
    TIDEWATER_CONSOLE_SESSION_KEY_FILE="$folder/session.key" "$@" \
    uv run --no-project --with-requirements requirements-dev.txt python -m tidewater_console >>"$log" 2>&1 &
}
