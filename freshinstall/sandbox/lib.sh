# Shared by the sandbox scripts: dry run unless --apply, say what is done or would be done, never print a
# secret. Source it; then call fi_args "$@".
APPLY=no; WOULD=0
fi_args() { for a in "$@"; do case "$a" in --apply) APPLY=yes ;; -h|--help) sed -n '2,25p' "$0"; exit 0 ;; *) echo "unknown option $a" >&2; exit 2 ;; esac; done; }
ok()   { echo "  ok    $*"; }
act()  { local what="$1"; shift; if [[ $APPLY == yes ]]; then echo "  do    $what"; "$@" >/dev/null; else echo "  would $what"; WOULD=$((WOULD + 1)); fi; }
stop() { echo "STOP: $*" >&2; exit 3; }
mask() { local e="$1"; echo "${e:0:2}***@${e#*@}"; }
fi_done() { if [[ $APPLY == yes ]]; then echo "Done."; else echo "Dry run: $WOULD change(s) would be made. Add --apply to make them."; fi; }
