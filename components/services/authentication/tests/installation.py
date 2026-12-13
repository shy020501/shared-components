"""Run each case in its own external host alongside basic.py, before test dependencies."""

import subprocess
import sys
import unittest
from importlib.util import find_spec
from pathlib import Path


class Installation(unittest.TestCase):
    def example(self):
        return subprocess.check_output(
            [sys.executable, Path(__file__).with_name("basic.py")], text=True
        ).strip()

    def test_base(self):
        self.assertIsNone(find_spec("aiosqlite"))
        self.assertIsNone(find_spec("asyncpg"))
        self.assertEqual(
            self.example(),
            "me 401 | login 403 | SQLite demo requires [sqlite] or aiosqlite>=0.22.1,<1",
        )

    def test_sqlite(self):
        self.assertIsNotNone(find_spec("aiosqlite"))
        self.assertEqual(self.example(), "register 202 | login 200 | me 200 | logout 204 | me 401")
