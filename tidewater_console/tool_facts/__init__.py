"""What each tool may do, and its region question, known before the tool is installed.

shipped.py   made by releases/tool_facts.py from each tool's own package, never by hand
facts.py     reads it, asks an installed tool for its own page, and compares the two
web.py       GET /api/v1/setup/tool-facts

The shipped texts are for showing only. A person agrees to what the console shows, and the tool's package makes the real AWS rules: once
the tool is installed, ToolFacts.compare says whether the tool's own page still says what was agreed to. The setup file always comes
from the tool.
"""
