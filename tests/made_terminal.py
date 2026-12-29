"""A program run in a made terminal, so a test can type what a person would (releases/signing_key.py asks in the terminal only).

    python3 tests/made_terminal.py TIMES TEXT COMMAND...     types TEXT the first TIMES times it asks; gives its output and exit code

For throwaway passphrases alone: here the text is an argument, which everybody on the computer can read.
"""

from __future__ import annotations

import os
import pty
import select
import sys
import time


class Terminal:
    """A program with a terminal of its own; said is everything the terminal showed."""

    def __init__(self, args: list[str], env: dict[str, str] | None = None) -> None:
        self.said = ""
        self.pid, self.fd = pty.fork()
        if not self.pid:
            try:
                os.execvpe(args[0], args, {**os.environ, **(env or {})})
            finally:
                os._exit(127)

    def read(self, seconds: float) -> bool:
        """Takes in what it shows next; False when it closed the terminal. A program can stand still until somebody reads."""
        if select.select([self.fd], [], [], seconds)[0]:
            try:
                data = os.read(self.fd, 4096)
            except OSError:   # Linux says so when the program has ended
                return False
            self.said += data.decode(errors="replace")
            return bool(data)
        return True

    def answer(self, question: str, text: str, seconds: float = 60) -> None:
        """Waits for the question after what was shown so far, then types text. The question comes once typing is hidden."""
        start, end = len(self.said), time.monotonic() + seconds
        while question not in self.said[start:]:
            if not self.read(0.2) or time.monotonic() > end:
                raise AssertionError(f"it never asked {question!r}: {self.said}")
        os.write(self.fd, text.encode())

    def end(self) -> int:
        """Its exit code, once it is done."""
        while self.read(1):
            pass
        code = os.waitstatus_to_exitcode(os.waitpid(self.pid, 0)[1])
        os.close(self.fd)
        return code


if __name__ == "__main__":
    terminal = Terminal(sys.argv[3:])
    try:
        for _ in range(int(sys.argv[1])):
            terminal.answer("assphrase", f"{sys.argv[2]}\n")
    except AssertionError:
        pass   # it stopped before it asked: its own words and exit code say why
    result = terminal.end()
    print(terminal.said, end="")
    sys.exit(result)
