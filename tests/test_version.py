"""版の番号が CHANGELOG・pyproject・画面の設定でそろっているか"""
import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_versions_match():
    top = re.search(r"^## (\d+\.\d+\.\d+)", (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), re.M).group(1)
    py = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    js = re.search(r"VERSION:\s*'([^']+)'", (ROOT / "site/js/config.js").read_text(encoding="utf-8")).group(1)
    assert top == py == js
