# Copyright 2026 Softwell S.r.l. - SPDX-License-Identifier: Apache-2.0
"""Contract: tests/fixtures/resolver-payloads.json is what genro-bag writes.

tests/resolver-payloads.test.js checks the same file against genro-bag-js.
"""
from resolver_payloads import FIXTURE, fixture_text


def test_fixture_is_the_python_payload():
    assert FIXTURE.read_text(encoding="utf-8") == fixture_text()
