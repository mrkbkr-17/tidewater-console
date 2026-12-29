"""The console's first run and its owner sign-in (docs/first-run.md).

    state.py        the state folder: owner-only files written whole, and a command run with sudo dropped to its owner
    kdf.py          slow salted hashes (scrypt, the standard library)
    setup_code.py   the setup code: made at install or by `sudo tidewater-console setup-code`, used once
    owner.py        the owner: name, password, authenticator app, wrong tries and the lock
    totp.py         authenticator app codes (RFC 6238)
    progress.py     setup progress, one small API for the setup steps (which step is done, resume)
    tls.py          the certificate for HTTPS on the local network, and this machine's addresses
    identity_center.py  IAM Identity Center set up from the console: metadata files, test sign-in, switch on
    account_number.py   the number of the AWS account to manage, shown beside the AWS steps
    web.py          the routes: setup code, owner, authenticator, owner sign-in, Identity Center
    cli.py          `tidewater-console setup-code`, `prepare`, `address`, `certificate`
"""
