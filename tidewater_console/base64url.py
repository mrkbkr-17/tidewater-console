"""Base64 as signed notes and tokens write it: the letters that are safe in an address, and no = at the end. The toolkit's own, as the tools
read with it what the console signs. encode: bytes to text; decode: text to bytes, ValueError for text that is not base64.
tests/test_one_place.py holds what they answer."""

from tidewater_toolkit.serve import from_base64url as decode, to_base64url as encode

__all__ = ["decode", "encode"]
