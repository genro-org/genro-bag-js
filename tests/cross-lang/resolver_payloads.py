# Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0
"""Resolver payload cases written by genro-bag (Python).

The payload of a resolver is the text of ``encode_resolver``: the description
of ``BagResolver.serialize`` (every parameter, defaults included). genro-bag-js
must write the same bytes for the same resolver, built with keyword arguments
only. The cases are in ``tests/fixtures/resolver-payloads.json``.

Write the fixture again (only when genro-bag changes the payload)::

    python tests/cross-lang/resolver_payloads.py
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from genro_bag._resolver_wire import encode_resolver
from genro_bag.resolver import BagSyncResolver
from genro_bag.resolvers import UuidResolver

FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "resolver-payloads.json"


class CheckResolver(BagSyncResolver):
    """Resolver with parameters of its own, defined the same way in the JS test."""

    class_kwargs = {"depth": 1, "cache_time": 0, "read_only": True}

    def load(self) -> Any:
        return self._kw["depth"]


CheckResolver.__module__ = "resolver_payloads"

CLASSES = {"UuidResolver": UuidResolver, "CheckResolver": CheckResolver}

CASES = [
    ("uuid-defaults", "UuidResolver", {}),
    ("check-defaults", "CheckResolver", {"depth": 1}),
    ("check-overrides", "CheckResolver", {"depth": 3, "cache_time": 60, "read_only": False}),
    ("check-extra-kwarg", "CheckResolver", {"depth": 2, "label": "città"}),
]


def payload_cases() -> list[dict[str, Any]]:
    """Return each case with the payload that genro-bag writes."""
    return [
        {
            "name": name,
            "resolver_class": class_name,
            "kwargs": kwargs,
            "payload": encode_resolver(CLASSES[class_name](**kwargs)),
        }
        for name, class_name, kwargs in CASES
    ]


def fixture_text() -> str:
    return json.dumps({"cases": payload_cases()}, ensure_ascii=False, indent=2) + "\n"


if __name__ == "__main__":
    FIXTURE.write_text(fixture_text(), encoding="utf-8")
