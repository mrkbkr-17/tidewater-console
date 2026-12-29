"""Sign-in (docs/sign-in.md): through one identity provider, and the owner's own name and password beside it
(firstrun/, TIDEWATER_CONSOLE_LOCAL_SIGNIN). No other local accounts.

A provider sends a person to their identity provider and turns what comes back into (person, groups). The console
keeps the groups with the sign-in (session.py); roles are worked out from them on every request (people.py).
"""
