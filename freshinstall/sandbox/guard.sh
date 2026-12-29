# Refuse to touch anything but the sandbox account: its account alias must be TW_FI_SANDBOX_NAME
# (default tidewater-sandbox) and, when TW_FI_SANDBOX_ACCOUNT is set, its number must match too.
: "${TW_FI_SANDBOX_PROFILE:?set TW_FI_SANDBOX_PROFILE (a profile signed in to the sandbox account)}"
export AWS_PROFILE="$TW_FI_SANDBOX_PROFILE"
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
ALIAS=$(aws iam list-account-aliases --query 'AccountAliases[0]' --output text)
WANT="${TW_FI_SANDBOX_NAME:-tidewater-sandbox}"
if [[ "$ALIAS" != "$WANT" ]]; then
  if [[ "$ALIAS" == None && "${1:-}" != --set-alias ]]; then
    stop "this account has no alias; set it once with: freshinstall/sandbox/name.sh --apply (it names the account $WANT)"
  fi
  [[ "$ALIAS" == None ]] || stop "this account is called $ALIAS, not $WANT: the sandbox scripts only work in the sandbox"
fi
if [[ -n "${TW_FI_SANDBOX_ACCOUNT:-}" && "$ACCOUNT" != "$TW_FI_SANDBOX_ACCOUNT" ]]; then
  stop "this is not the sandbox account number in TW_FI_SANDBOX_ACCOUNT"
fi
