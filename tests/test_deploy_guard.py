# -*- coding: utf-8 -*-
"""배포 관문과 커밋 훅 — 걸려 있는지, 제대로 막는지."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from scripts import deploy_guard

ROOT = Path(__file__).resolve().parents[1]
GUARD = "python -m scripts.deploy_guard"


class DeployGuardTests(unittest.TestCase):
    def test_every_deploy_target_runs_the_guard_first(self):
        cfg = json.loads((ROOT / "firebase.json").read_text(encoding="utf-8"))
        targets = [*cfg["hosting"], cfg["functions"], cfg["firestore"], cfg["storage"]]
        for t in targets:
            self.assertEqual(t["predeploy"][0], GUARD)

    def test_only_deployed_paths_block(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            subprocess.run(["git", "init", "-q"], cwd=root, check=True)
            (root / "docs").mkdir()
            (root / "docs" / "a.md").write_text("x", encoding="utf-8")
            self.assertEqual(deploy_guard.dirty(root), [])
            (root / "web").mkdir()
            (root / "web" / "새화면.js").write_text("x", encoding="utf-8")
            self.assertEqual(deploy_guard.dirty(root), ["?? web/새화면.js"])

    def test_commit_hook_checks_for_real_names(self):
        raw = (ROOT / ".githooks" / "pre-commit").read_bytes()
        self.assertTrue(raw.startswith(b"#!/bin/sh"))
        self.assertIn(b"tests.test_repo_is_publishable", raw)


if __name__ == "__main__":
    unittest.main()
