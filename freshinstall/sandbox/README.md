# The sandbox account

An empty AWS account only for the fresh-install test. Every script is safe to run again, a dry run unless
`--apply`, and says what it did or would do. Personal values (emails) are set in the shell, never in a file here.

| Step | Script | Account |
|---|---|---|
| 1. Account, budget, Identity Center group and permission set | `account.sh` | management (`TW_FI_MGMT_PROFILE`) |
| 2. Add the test user and yourself to the group | by hand, below | Identity Center |
| 3. Name the account `tidewater-sandbox` | `name.sh` | sandbox (`TW_FI_SANDBOX_PROFILE`) |
| 4. Fixtures: three roles, one queue | `fixtures.sh` | sandbox |
| 5. SAML app for the fresh console's sign-in | by hand, below | Identity Center |
| After each run | `cleanup.sh` | sandbox |

The sandbox profile in `~/.aws/config` uses Identity Center with the permission set `TidewaterSandboxAdmin`.
`cleanup.sh`, `fixtures.sh` and `name.sh` refuse any account whose alias is not `tidewater-sandbox` (and, if
`TW_FI_SANDBOX_ACCOUNT` is set, whose number differs). `name.sh` needs that number when the Organization does not tell it the account's name.

## Step 2: the test user (no API sets a first password or an authenticator)

1. IAM Identity Center > Users > Add user. Username `tw-check`, email a plus address of your own mail, first and
   last name `Tidewater` `Check`. Password: "Generate a one-time password". Add to group `tidewater-sandbox-check`.
2. Open the AWS access portal in a private window, sign in as `tw-check` with the one-time password, set a long
   random password. Save it on the machine that runs the check, in `~/.config/tidewater-console/freshinstall/check-password` (owner-only).
3. When asked to register an MFA device, pick "Authenticator app", then "Show secret key". Save the key in
   `~/.config/tidewater-console/freshinstall/check-totp` (owner-only), type the current code (any authenticator
   app with that key, or `node -e "import('./freshinstall/check/signin.mjs').then(m=>console.log(m.code(process.argv[1])))" KEY`).

## Step 5: the SAML app for the fresh console

As in `docs/sign-in.md` ("Setting up Identity Center (click by click)"), a second application named
`Tidewater fresh-install test`, with ACS URL `http://127.0.0.1:21090/signin/saml/acs` and audience
`tidewater-freshinstall`, assigned to `tidewater-sandbox-check` only. Its settings go into the owner-only file
`TW_FI_CONSOLE_ENV` (`TIDEWATER_CONSOLE_SAML_*`, `TIDEWATER_CONSOLE_ADMIN_GROUP=tidewater-sandbox-check`).

## Cost

Free when idle: the roles, the queue, Identity Center and the budget's first two alerts cost nothing. A live run
makes a few empty buckets for minutes (S3 bills stored bytes and requests: cents). `tw-s3 setup --kms` makes one KMS
key per region the first time ($1 a month each); cleanup keeps it so the next run finds it again.
