#!/usr/bin/env bash
# Name the new sandbox account once (its IAM account alias), so every other sandbox script can tell it apart from
# any other account. Refuses an account that already has another name. Dry run unless --apply.
#
#   TW_FI_SANDBOX_PROFILE=<profile> freshinstall/sandbox/name.sh [--apply]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"; fi_args "$@"
source "$here/guard.sh" --set-alias
if [[ "$ALIAS" == "$WANT" ]]; then ok "account is named $WANT"; else
  # A member account is mostly not allowed to ask the Organization for its name. Then the number has to be given (guard.sh has compared
  # it): cleanup.sh empties whatever account carries this name, so none may get it unchecked.
  CALLED=$(aws organizations describe-account --account-id "$ACCOUNT" --query Account.Name --output text 2>/dev/null || true)
  if [[ -z "$CALLED" ]]; then
    [[ -n "${TW_FI_SANDBOX_ACCOUNT:-}" ]] || stop "the Organization did not say what this account is called; set TW_FI_SANDBOX_ACCOUNT to the sandbox account's number"
  elif [[ "$CALLED" != "$WANT" ]]; then
    stop "the Organization calls this account something else; is this the sandbox?"
  fi
  act "name this account $WANT" aws iam create-account-alias --account-alias "$WANT"
fi
fi_done
