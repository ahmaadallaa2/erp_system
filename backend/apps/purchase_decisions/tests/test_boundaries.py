"""Rules of the design that a review could miss."""

import ast
import sys
from pathlib import Path
from unittest import TestCase

ENGINE = Path(__file__).resolve().parents[1] / "engine"


class EngineBoundaryTests(TestCase):
    def test_the_engine_uses_only_the_standard_library_and_itself(self):
        files = sorted(ENGINE.glob("**/*.py"))
        self.assertGreater(len(files), 4)
        for path in files:
            for node in ast.walk(ast.parse(path.read_text())):
                if isinstance(node, ast.ImportFrom) and node.level:
                    self.assertEqual(node.level, 1, path.name)  # never out of engine/
                    continue
                names = [node.module] if isinstance(node, ast.ImportFrom) else []
                names += [alias.name for alias in node.names] if isinstance(node, ast.Import) else []
                for name in names:
                    self.assertIn(name.split(".")[0], sys.stdlib_module_names, path.name)
