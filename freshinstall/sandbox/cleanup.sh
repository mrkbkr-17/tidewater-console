#!/usr/bin/env bash
# Empty the sandbox account after a fresh-install run, so the next run starts from nothing. Dry run unless --apply.
# Refuses any account but the sandbox (guard.sh: its alias and, if set, its number).
#
#   TW_FI_SANDBOX_PROFILE=<profile> freshinstall/sandbox/cleanup.sh [--apply]
#
# Removes:
#   - every S3 bucket in the account, in every region (object versions and delete markers first; a bucket
#     whose objects are still under an object lock is reported and left, never forced);
#   - what `tw-s3 setup` and the console's Install made: the role TW_S3_ROLE (default tidewater-buckets) with its
#     inline and attached permissions, and IAM users named tidewater-*-runner with their access keys;
# Keeps: the fixtures (fixtures.sh), the account's KMS keys (a key cannot be removed at once; the tool finds its
#   alias again), the budget and Identity Center (account.sh, management account).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"; fi_args "$@"
source "$here/guard.sh"
ROLE="${TW_S3_ROLE:-tidewater-buckets}"
LEFT=0
echo "Cleaning sandbox account $WANT"

for b in $(aws s3api list-buckets --query 'Buckets[].Name' --output text); do
  region=$(aws s3api get-bucket-location --bucket "$b" --query LocationConstraint --output text)
  [[ "$region" == None || -z "$region" ]] && region=us-east-1
  count=$(aws s3api list-object-versions --region "$region" --bucket "$b" \
    --query 'length(not_null(Versions, `[]`)) + length(not_null(DeleteMarkers, `[]`))' --output text 2>/dev/null || echo 0)
  if [[ "$count" != 0 ]]; then
    if [[ $APPLY == yes ]]; then
      echo "  do    remove $count object version(s) from $b"
      if ! python3 "$here/empty_bucket.py" "$b" "$region"; then
        echo "  LEFT  $b: some versions are still locked (object lock); remove it after the lock runs out"; LEFT=$((LEFT + 1)); continue
      fi
    else
      echo "  would remove $count object version(s) from $b"; WOULD=$((WOULD + 1))
    fi
  fi
  act "delete bucket $b ($region)" aws s3api delete-bucket --region "$region" --bucket "$b"
done

if aws iam get-role --role-name "$ROLE" >/dev/null 2>&1; then
  for p in $(aws iam list-role-policies --role-name "$ROLE" --query 'PolicyNames[]' --output text); do
    act "remove inline permissions $p from role $ROLE" aws iam delete-role-policy --role-name "$ROLE" --policy-name "$p"
  done
  for p in $(aws iam list-attached-role-policies --role-name "$ROLE" --query 'AttachedPolicies[].PolicyArn' --output text); do
    act "detach $p from role $ROLE" aws iam detach-role-policy --role-name "$ROLE" --policy-arn "$p"
  done
  act "delete role $ROLE" aws iam delete-role --role-name "$ROLE"
else
  ok "no role $ROLE"
fi
for u in $(aws iam list-users --query "Users[?starts_with(UserName, 'tidewater-') && ends_with(UserName, '-runner')].UserName" --output text); do
  for k in $(aws iam list-access-keys --user-name "$u" --query 'AccessKeyMetadata[].AccessKeyId' --output text); do
    act "delete an access key of $u" aws iam delete-access-key --user-name "$u" --access-key-id "$k"
  done
  for p in $(aws iam list-user-policies --user-name "$u" --query 'PolicyNames[]' --output text); do
    act "remove inline permissions $p from $u" aws iam delete-user-policy --user-name "$u" --policy-name "$p"
  done
  act "delete user $u" aws iam delete-user --user-name "$u"
done
fi_done
[[ $LEFT == 0 ]] || { echo "$LEFT bucket(s) left (locked)."; exit 1; }
