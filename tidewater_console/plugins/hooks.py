"""The one seam between plan and apply (contract v1, section 6).

The framework knows only that a `before_apply` hook may exist: its name and its shape, no logic. A module
installed beside the console may register one function::

    def before_apply(plugin: str, body: dict, person: dict) -> dict | None

called with the plug-in's id, the body about to be sent to its /v1/apply (the sealed plan, and the typed name
for a removal), and the person (id, name, roles). Return None to let the apply go ahead now, or a JSON-ready
dict to answer instead (for example {"status": "held", "message": "..."}); the module then takes over and may
call the apply itself later. Without a hook, the person's own confirm is the only step.
"""

from __future__ import annotations

from typing import Any, Callable

BeforeApply = Callable[[str, dict[str, Any], dict[str, Any]], "dict[str, Any] | None"]

_HOOK: BeforeApply | None = None


def register_before_apply(fn: BeforeApply | None) -> None:
    """Set (or with None, clear) the hook. One hook: a second registration replaces the first."""
    global _HOOK
    _HOOK = fn


def before_apply(plugin: str, body: dict[str, Any], person: dict[str, Any]) -> dict[str, Any] | None:
    """Asks the hook about this apply: its answer when it holds the change, None to go ahead (also when there is no hook)."""
    return _HOOK(plugin, body, person) if _HOOK is not None else None


def installed() -> bool:
    """Whether a module has registered a hook."""
    return _HOOK is not None
