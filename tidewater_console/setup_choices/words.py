"""Every sentence of this part that the server sends. The ones the console had already are taken from where they are."""

from ..tool_steps.tool_page import IS_ON, NOT_YET, REGION_NEEDED
from ..tool_steps.tool_page_api import NOT_THERE

PICK_ONE = "Pick one."
IN_SETTINGS = "Change it in Settings, Sign-in."
CHANGED = "Your choices changed after you opened this page. Check them again."
HAS_RUN = "The setup file was already used in AWS, so this can’t be changed now."
INSTALLING = "You can change this when the installation is done."

__all__ = ["CHANGED", "HAS_RUN", "INSTALLING", "IN_SETTINGS", "IS_ON", "NOT_THERE", "NOT_YET", "PICK_ONE", "REGION_NEEDED"]
