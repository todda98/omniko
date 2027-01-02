"""Challenger regression tests for R2 — Daily Briefing speech_formatter idempotency & table cleanup."""
from __future__ import annotations

import pytest

from features.briefing.speech_formatter import format_briefing_for_speech


@pytest.mark.parametrize("lang", ["en", "it"])
def test_challenger_table_and_piped_hr_idempotency(lang: str):
    table_md = "| Col1 | Col2 |\n| --- | --- |\n| val_1 | val_2 |"
    pass1 = format_briefing_for_speech(table_md, lang)
    pass2 = format_briefing_for_speech(pass1, lang)
    assert ".." not in pass1, f"Double dot survived: {pass1!r}"
    assert pass1 == pass2, f"Not idempotent: {pass1!r} != {pass2!r}"

    piped_hr = "A | B | C\n--- | --- | ---\n1 | 2 | 3"
    p1 = format_briefing_for_speech(piped_hr, lang)
    p2 = format_briefing_for_speech(p1, lang)
    assert ".." not in p1, f"Double dot survived: {p1!r}"
    assert p1 == p2, f"Not idempotent: {p1!r} != {p2!r}"
