#!/usr/bin/env bash
# What the S3 scenarios point at, made once in the SANDBOX account and kept between runs (all free):
#   roles tw-check-reader, tw-check-app, tw-check-log-writer (no permissions of their own; nobody can switch to
#   them), and the SQS queue tw-check-events that S3 in this account may send events to.
# Safe to run again; dry run unless --apply. Refuses any account but the sandbox.
#
#   TW_FI_SANDBOX_PROFILE=<profile> freshinstall/sandbox/fixtures.sh [--apply]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"; fi_args "$@"
source "$here/guard.sh"
REGION="${TW_FI_REGION:-us-east-1}"
NOBODY='{"Version":"2012-10-17","Statement":[{"Effect":"Deny","Principal":{"AWS":"*"},"Action":"sts:AssumeRole"}]}'
for role in tw-check-reader tw-check-app tw-check-log-writer; do
  if aws iam get-role --role-name "$role" >/dev/null 2>&1; then ok "role $role exists"; else
    act "create role $role (no permissions; no one may switch to it)" aws iam create-role --role-name "$role" \
      --assume-role-policy-document "$NOBODY" --description "Fresh-install test fixture" \
      --tags Key=Project,Value=tidewater-freshinstall
  fi
done
Q=tw-check-events
URL=$(aws sqs get-queue-url --region "$REGION" --queue-name "$Q" --query QueueUrl --output text 2>/dev/null || true)
if [[ -n "$URL" ]]; then ok "queue $Q exists"; else
  ARN="arn:aws:sqs:$REGION:$ACCOUNT:$Q"
  ACCESS="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"s3.amazonaws.com\"},\"Action\":\"sqs:SendMessage\",\"Resource\":\"$ARN\",\"Condition\":{\"StringEquals\":{\"aws:SourceAccount\":\"$ACCOUNT\"}}}]}"
  attrs=$(python3 -c 'import json,sys; print(json.dumps({"Policy": sys.argv[1], "MessageRetentionPeriod": "3600", "SqsManagedSseEnabled": "true"}))' "$ACCESS")
  act "create queue $Q in $REGION (S3 in this account may send; messages kept 1 hour)" \
    aws sqs create-queue --region "$REGION" --queue-name "$Q" --attributes "$attrs" --tags Project=tidewater-freshinstall
fi
echo "For the check: TW_CHECK_ACCOUNT=$ACCOUNT TW_CHECK_QUEUE_ARN=arn:aws:sqs:$REGION:$ACCOUNT:$Q"
fi_done
