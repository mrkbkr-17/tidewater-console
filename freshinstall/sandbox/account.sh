#!/usr/bin/env bash
# The sandbox account for the fresh-install test, run in the MANAGEMENT account (the Organization's own).
# Safe to run again: it only adds what is missing and never removes or changes anything already there.
#
#   TW_FI_MGMT_PROFILE=<profile> freshinstall/sandbox/account.sh            # dry run
#   TW_FI_MGMT_PROFILE=<profile> TW_FI_SANDBOX_EMAIL=<address> TW_FI_BUDGET_EMAIL=<address> \
#     freshinstall/sandbox/account.sh --apply
#
# Makes (each only if missing):
#   1. A member account TW_FI_SANDBOX_NAME (default tidewater-sandbox). Its root email must be new to AWS: a plus
#      address of your own mail works. Creating takes a few minutes; run again to go on.
#   2. A monthly cost budget for that account only: TW_FI_BUDGET_USD (default 10), alerts at 50% and 100% of
#      actual spend to TW_FI_BUDGET_EMAIL.
#   3. In Identity Center: the group TW_FI_GROUP (default tidewater-sandbox-check), and the permission set
#      TidewaterSandboxAdmin (AWS managed AdministratorAccess, 1-hour sessions) assigned to it in the sandbox
#      account ONLY. People and the test user join the group by hand (README: no API sets a first password or
#      an authenticator).
# Emails are personal: set them in your shell, never in a file in this repository; they are shown masked.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"; fi_args "$@"
: "${TW_FI_MGMT_PROFILE:?set TW_FI_MGMT_PROFILE (a profile signed in to the management account)}"
export AWS_PROFILE="$TW_FI_MGMT_PROFILE"
NAME="${TW_FI_SANDBOX_NAME:-tidewater-sandbox}"; USD="${TW_FI_BUDGET_USD:-10}"
GROUP="${TW_FI_GROUP:-tidewater-sandbox-check}"; PSET=TidewaterSandboxAdmin
MGMT=$(aws sts get-caller-identity --query Account --output text)
[[ $(aws organizations describe-organization --query Organization.MasterAccountId --output text) == "$MGMT" ]] \
  || stop "this profile is not signed in to the management account"
echo "Sandbox account $NAME"

# 1. The account.
ID=$(aws organizations list-accounts --query "Accounts[?Name=='$NAME' && Status=='ACTIVE'] | [0].Id" --output text)
if [[ -n "$ID" && "$ID" != None ]]; then
  ok "account $NAME exists"
else
  PENDING=$(aws organizations list-create-account-status --states IN_PROGRESS \
    --query "CreateAccountStatuses[?AccountName=='$NAME'] | [0].Id" --output text)
  if [[ -n "$PENDING" && "$PENDING" != None ]]; then echo "  wait  account $NAME is being made; run again in a few minutes"; exit 0; fi
  [[ -n "${TW_FI_SANDBOX_EMAIL:-}" ]] || { echo "  would create account $NAME (set TW_FI_SANDBOX_EMAIL: its root email)"; WOULD=$((WOULD + 1)); fi_done; exit 0; }
  act "create account $NAME, root email $(mask "$TW_FI_SANDBOX_EMAIL")" \
    aws organizations create-account --account-name "$NAME" --email "$TW_FI_SANDBOX_EMAIL" --iam-user-access-to-billing DENY
  [[ $APPLY == yes ]] && echo "  note  the account is made in the background; run again in a few minutes for the budget and access"
  fi_done; exit 0
fi

# 2. Its budget (in the management account, filtered to the sandbox).
BUDGET="$NAME-monthly"
if aws budgets describe-budget --account-id "$MGMT" --budget-name "$BUDGET" >/dev/null 2>&1; then
  ok "budget $BUDGET exists"
else
  [[ -n "${TW_FI_BUDGET_EMAIL:-}" ]] || stop "set TW_FI_BUDGET_EMAIL (where the budget's alerts go)"
  subs="[{\"SubscriptionType\":\"EMAIL\",\"Address\":\"$TW_FI_BUDGET_EMAIL\"}]"
  notes="[{\"Notification\":{\"NotificationType\":\"ACTUAL\",\"ComparisonOperator\":\"GREATER_THAN\",\"Threshold\":50,\"ThresholdType\":\"PERCENTAGE\"},\"Subscribers\":$subs},{\"Notification\":{\"NotificationType\":\"ACTUAL\",\"ComparisonOperator\":\"GREATER_THAN\",\"Threshold\":100,\"ThresholdType\":\"PERCENTAGE\"},\"Subscribers\":$subs}]"
  act "create budget $BUDGET at \$$USD a month for $NAME only, alerts at 50% and 100% to $(mask "$TW_FI_BUDGET_EMAIL")" \
    aws budgets create-budget --account-id "$MGMT" \
      --budget "{\"BudgetName\":\"$BUDGET\",\"BudgetLimit\":{\"Amount\":\"$USD\",\"Unit\":\"USD\"},\"TimeUnit\":\"MONTHLY\",\"BudgetType\":\"COST\",\"CostFilters\":{\"LinkedAccount\":[\"$ID\"]}}" \
      --notifications-with-subscribers "$notes"
fi

# 3. Identity Center: group, permission set, assignment in the sandbox only.
read -r INSTANCE STORE < <(aws sso-admin list-instances --query 'Instances[0].[InstanceArn,IdentityStoreId]' --output text)
[[ -n "$INSTANCE" && "$INSTANCE" != None ]] || stop "no Identity Center instance in this Organization"
GID=$(aws identitystore list-groups --identity-store-id "$STORE" \
  --filters "AttributePath=DisplayName,AttributeValue=$GROUP" --query 'Groups[0].GroupId' --output text)
if [[ -n "$GID" && "$GID" != None ]]; then ok "group $GROUP exists"; else
  act "create Identity Center group $GROUP" aws identitystore create-group --identity-store-id "$STORE" \
    --display-name "$GROUP" --description "Fresh-install test: admin in the sandbox account only"
  GID=$(aws identitystore list-groups --identity-store-id "$STORE" \
    --filters "AttributePath=DisplayName,AttributeValue=$GROUP" --query 'Groups[0].GroupId' --output text 2>/dev/null || echo None)
fi
PSARN=""
for arn in $(aws sso-admin list-permission-sets --instance-arn "$INSTANCE" --query 'PermissionSets[]' --output text); do
  [[ $(aws sso-admin describe-permission-set --instance-arn "$INSTANCE" --permission-set-arn "$arn" \
        --query PermissionSet.Name --output text) == "$PSET" ]] && PSARN="$arn"
done
if [[ -n "$PSARN" ]]; then ok "permission set $PSET exists"; else
  act "create permission set $PSET (AdministratorAccess, 1-hour sessions)" aws sso-admin create-permission-set \
    --instance-arn "$INSTANCE" --name "$PSET" --session-duration PT1H --description "Fresh-install test sandbox only"
  if [[ $APPLY == yes ]]; then
    PSARN=$(aws sso-admin list-permission-sets --instance-arn "$INSTANCE" --query 'PermissionSets[]' --output text | tr '\t' '\n' | while read -r arn; do
      [[ $(aws sso-admin describe-permission-set --instance-arn "$INSTANCE" --permission-set-arn "$arn" --query PermissionSet.Name --output text) == "$PSET" ]] && echo "$arn"; done)
    act "attach AdministratorAccess to $PSET" aws sso-admin attach-managed-policy-to-permission-set --instance-arn "$INSTANCE" \
      --permission-set-arn "$PSARN" --managed-policy-arn arn:aws:iam::aws:policy/AdministratorAccess
  else echo "  would attach AdministratorAccess to $PSET"; WOULD=$((WOULD + 1)); fi
fi
if [[ -n "$PSARN" && -n "$GID" && "$GID" != None ]]; then
  HAVE=$(aws sso-admin list-account-assignments --instance-arn "$INSTANCE" --account-id "$ID" --permission-set-arn "$PSARN" \
    --query "AccountAssignments[?PrincipalId=='$GID'] | length(@)" --output text)
  if [[ "$HAVE" != 0 ]]; then ok "$GROUP has $PSET in $NAME"; else
    act "give $GROUP the permission set $PSET in $NAME (and nowhere else)" aws sso-admin create-account-assignment \
      --instance-arn "$INSTANCE" --target-id "$ID" --target-type AWS_ACCOUNT --permission-set-arn "$PSARN" \
      --principal-type GROUP --principal-id "$GID"
  fi
else
  echo "  would give $GROUP the permission set $PSET in $NAME (after the two above exist)"; WOULD=$((WOULD + 1))
fi
fi_done
