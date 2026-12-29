#!/usr/bin/env python3
"""Check that the nav in mkdocs.yml and the pages under docs/ match.

`zensical build --strict` fails on broken links and anchors, but not on a page
left out of the nav, nor on a nav entry whose page does not exist.

Usage: uv run --only-group docs python scripts/check_docs_nav.py
"""

from __future__ import annotations

import sys
from collections.abc import Iterator
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent


class _Loader(yaml.SafeLoader):
    """Reads mkdocs.yml without importing what its `!!python/name:` tags name."""


_Loader.add_multi_constructor(
    "tag:yaml.org,2002:python/name:", lambda loader, suffix, node: suffix
)


def nav_pages(item: object) -> Iterator[str]:
    """Yield the page paths in a nav entry, at any depth; external links are skipped."""
    if isinstance(item, str):
        if "://" not in item:
            yield item
    elif isinstance(item, dict):
        for value in item.values():
            yield from nav_pages(value)
    elif isinstance(item, list):
        for value in item:
            yield from nav_pages(value)


def nav_problems(root: Path) -> list[str]:
    """Return one line per page that is only in the nav or only under docs/."""
    config = yaml.load((root / "mkdocs.yml").read_text(encoding="utf-8"), _Loader)
    docs = root / "docs"
    nav = set(nav_pages(config["nav"]))
    pages = {p.relative_to(docs).as_posix() for p in docs.rglob("*.md")}
    return [f"in the nav, but not in docs/: {p}" for p in sorted(nav - pages)] + [
        f"in docs/, but not in the nav: {p}" for p in sorted(pages - nav)
    ]


def main() -> int:
    problems = nav_problems(ROOT)
    for problem in problems:
        print(f"mkdocs.yml: {problem}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
