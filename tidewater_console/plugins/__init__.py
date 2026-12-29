"""The console's plug-in loader (console plug-ins contract v1).

A plug-in is a running service plus a manifest. The console never imports a plug-in's code: it reads
registration files (registry.py), fetches and checks each manifest, calls the plug-in's fixed /v1/ endpoints
with a short-lived signed person header (client.py), and shows what they return with its own parts.

Framework only: nothing here decides who may change what. Between plan and apply there is one optional seam,
`before_apply` (hooks.py), which a separately installed module may fill; the framework holds its name and shape,
no logic.
"""
