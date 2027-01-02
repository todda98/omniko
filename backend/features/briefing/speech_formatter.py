"""Speech normalization for Daily Briefing & TTS output (EN & IT parity).

Converts markdown, snake_case tokens, URLs, separators, emojis, and technical
formatting characters into clean, natural spoken prose with appropriate pauses
for headings and lists. Deterministic and idempotent.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Dict, List, Tuple

_ENUM_MAP_EN: Tuple[Tuple[str, str], ...] = (
    ("active_block_then_light_admin", "active focus block followed by light admin"),
    ("low_friction_maintenance", "low-friction maintenance"),
    ("morning_deep_work", "morning deep work"),
    ("smart_casual", "smart casual"),
    ("warming_up", "warming up"),
    ("on_track", "on track"),
    ("drifting", "needs attention"),
    ("resting", "resting"),
)

_ENUM_MAP_IT: Tuple[Tuple[str, str], ...] = (
    ("active_block_then_light_admin", "blocco attivo seguito da attività leggere"),
    ("low_friction_maintenance", "manutenzione a basso carico"),
    ("morning_deep_work", "lavoro concentrato al mattino"),
    ("smart_casual", "smart casual"),
    ("warming_up", "in ripresa"),
    ("on_track", "in linea"),
    ("drifting", "da riprendere"),
    ("resting", "a riposo"),
)

_PRIORITY_MAP_EN: Dict[str, str] = {
    "high": "High priority: ",
    "medium": "Medium priority: ",
    "low": "Low priority: ",
}

_PRIORITY_MAP_IT: Dict[str, str] = {
    "high": "Priorità alta: ",
    "medium": "Priorità media: ",
    "low": "Priorità bassa: ",
}

_ALLOWED_PUNCT = set(".,;:!?%°/+'’()-")

_FENCED_CODE_RE = re.compile(r"```[\s\S]*?```")
_INLINE_CODE_RE = re.compile(r"`([^`\n]+)`")
_MD_IMAGE_RE = re.compile(r"!\[([^\]]*)\]\([^)]+\)")
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_URL_RE = re.compile(r"https?://[^\s)\]>,;!?\"']+(?:[.,;:!?](?=\S)[^\s)\]>,;!?\"']*)*")
_HR_LINE_RE = re.compile(r"^\s*([-*_])(?:\s*\1){2,}\s*$")
_TABLE_SEP_LINE_RE = re.compile(r"^\s*\|?\s*:?-{2,}:?(?:\s*\|\s*:?-{2,}:?)+\s*\|?\s*$")
_INLINE_HR_RE = re.compile(r"(?:^|\s)[-*_]{3,}(?=\s|$|[.,;:!?])")
_HEADING_RE = re.compile(r"^\s*#{1,6}\s+(.+?)\s*#*\s*$")
_BULLET_RE = re.compile(r"^\s*[-*•+]\s+(.+)$")
_NUMBERED_RE = re.compile(r"^\s*(\d+)[.)]\s+(.+)$")
_BLOCKQUOTE_RE = re.compile(r"^\s*(?:>\s*)+")
_PRIORITY_TAG_RE = re.compile(r"\[(high|medium|low)\]\s*", re.IGNORECASE)


def _norm_lang(lang: str) -> str:
    return "it" if (lang or "en").strip().lower().startswith("it") else "en"


def _replace_known_enums(text: str, is_it: bool) -> str:
    mapping = _ENUM_MAP_IT if is_it else _ENUM_MAP_EN
    out = text
    for key, label in mapping:
        out = re.sub(rf"\b{re.escape(key)}\b", label, out, flags=re.IGNORECASE)
    return out


def _replace_priority_tags(text: str, is_it: bool) -> str:
    pmap = _PRIORITY_MAP_IT if is_it else _PRIORITY_MAP_EN
    return _PRIORITY_TAG_RE.sub(lambda m: pmap[m.group(1).lower()], text)


def _strip_emphasis(text: str) -> str:
    out = text
    # Repeat briefly to unwrap nested markers like **_text_**
    for _ in range(3):
        prev = out
        out = re.sub(r"\*\*([^\n*]+?)\*\*", r"\1", out)
        out = re.sub(r"__([^\n_]+?)__", r"\1", out)
        out = re.sub(r"~~([^\n~]+?)~~", r"\1", out)
        out = re.sub(r"(?<!\w)\*([^\s*\n](?:[^\n*]*?[^\s*\n])?)\*(?!\w)", r"\1", out)
        out = re.sub(r"(?<!\w)_([^\s_\n](?:[^\n_]*?[^\s_\n])?)_(?!\w)", r"\1", out)
        if out == prev:
            break
    return out


def _ensure_terminal_pause(segment: str) -> str:
    s = segment.strip()
    if not s:
        return ""
    # Strip trailing weak separator before adding terminal stop
    s = re.sub(r"[,;:\-–—]+$", "", s).strip() if s.endswith((",", " -", " –", " —")) else s
    if not s:
        return ""
    if s[-1] in ".!?:;…":
        return s
    return f"{s}."


def _filter_to_natural_chars(text: str) -> str:
    chars: List[str] = []
    for ch in text:
        if ch in _ALLOWED_PUNCT or ch.isspace():
            chars.append(ch)
            continue
        cat = unicodedata.category(ch)
        # Keep Unicode letters (L*) and numbers (N*), drop symbols/pictographs/controls
        if cat[0] in ("L", "N"):
            chars.append(ch)
        else:
            chars.append(" ")
    return "".join(chars)


def _cleanup_hyphens_and_punctuation(text: str) -> str:
    out = text
    # Multi-hyphens -> comma pause
    out = re.sub(r"\s*-{2,}\s*", ", ", out)
    # Standalone spaced hyphen -> comma pause
    out = re.sub(r"\s+-\s+", ", ", out)
    # Remove leading/trailing hyphens not part of compound words or negative numbers
    out = re.sub(r"(?<!\w)-(?!\d)", " ", out)
    out = re.sub(r"(?<=\w)-(?!\w|\d)", " ", out)

    # Loop punctuation cleanup to a fixed point so multi-separator sequences
    # (e.g., `, . , .`) collapse identically on pass 1 and pass 2.
    for _ in range(6):
        prev = out
        out = re.sub(r"\s+", " ", out).strip()
        # Remove empty or punctuation-only parentheses (keep parens with letters/digits)
        out = re.sub(r"\(\s*[,.;:\-\s]*\s*\)", " ", out)
        # Remove space before punctuation
        out = re.sub(r"\s+([.,;:!?])", r"\1", out)
        # Collapse weak-before-strong punctuation BEFORE collapsing repeated dots
        out = re.sub(r"[,;:]+\s*([.!?:;])", r"\1", out)
        # Collapse strong-before-weak punctuation
        out = re.sub(r"([.!?:;])\s*[,;:]+", r"\1", out)
        out = re.sub(r"([!?])\s*\.+", r"\1", out)
        out = re.sub(r"\.+\s*([!?])", r"\1", out)
        # Collapse repeated punctuation
        out = re.sub(r"\.{2,}", ".", out)
        out = re.sub(r",{2,}", ",", out)
        out = re.sub(r";{2,}", ";", out)
        out = re.sub(r":{2,}", ":", out)
        # Ensure space after punctuation when followed by a letter (preserves 07:30, 18.5°C, 1,000)
        out = re.sub(r"([.,;:!?])(?=[^\W\d_])", r"\1 ", out)
        # Strip stray leading punctuation and trailing weak separators
        out = re.sub(r"^[.,;:!?]+\s*", "", out)
        out = re.sub(r"[,;:]+\s*$", "", out)
        out = re.sub(r"\s+", " ", out).strip()
        if out == prev:
            break
    return out


def format_briefing_for_speech(text: str, lang: str = "en") -> str:
    """Normalize briefing text (markdown or raw script) into clean spoken prose."""
    if not text or not str(text).strip():
        return ""

    is_it = _norm_lang(lang) == "it"
    s = str(text).replace("\r\n", "\n").replace("\r", "\n")

    # 1. Fenced code blocks -> localized spoken omission
    code_msg = " Blocco di codice omesso. " if is_it else " Code block omitted. "
    s = _FENCED_CODE_RE.sub(code_msg, s)

    # 2. Markdown images, links, bare URLs, inline code
    s = _MD_IMAGE_RE.sub(lambda m: f" {m.group(1).strip()} " if m.group(1).strip() else " ", s)
    s = _MD_LINK_RE.sub(r"\1", s)
    s = _URL_RE.sub(" link ", s)
    s = _INLINE_CODE_RE.sub(r"\1", s)

    # 3. Map known snake_case enum tokens before general underscore removal
    s = _replace_known_enums(s, is_it)

    # 4. Process line-by-line for headings, horizontal rules, blockquotes, lists
    spoken_lines: List[str] = []
    for raw_line in s.split("\n"):
        line = raw_line.strip()
        if not line:
            continue

        if _HR_LINE_RE.match(line) or _TABLE_SEP_LINE_RE.match(line):
            if spoken_lines:
                spoken_lines[-1] = _ensure_terminal_pause(spoken_lines[-1])
            continue

        line = _BLOCKQUOTE_RE.sub("", line).strip()
        if not line:
            continue

        m_head = _HEADING_RE.match(line)
        if m_head:
            head_body = _strip_emphasis(m_head.group(1))
            head_body = _replace_priority_tags(head_body, is_it)
            head_body = _ensure_terminal_pause(head_body)
            if head_body:
                spoken_lines.append(head_body)
            continue

        m_num = _NUMBERED_RE.match(line)
        if m_num:
            num, body = m_num.group(1), m_num.group(2)
            body = _strip_emphasis(body)
            body = _replace_priority_tags(body, is_it)
            formatted = _ensure_terminal_pause(f"{num}, {body}")
            if formatted:
                spoken_lines.append(formatted)
            continue

        m_bul = _BULLET_RE.match(line)
        if m_bul:
            body = _strip_emphasis(m_bul.group(1))
            body = _replace_priority_tags(body, is_it)
            formatted = _ensure_terminal_pause(body)
            if formatted:
                spoken_lines.append(formatted)
            continue

        line = _strip_emphasis(line)
        line = _replace_priority_tags(line, is_it)
        if line:
            spoken_lines.append(line)

    s = " ".join(spoken_lines)

    # 5. Inline horizontal rules, emphasis leftovers, and underscores
    s = _INLINE_HR_RE.sub(". ", s)
    s = _strip_emphasis(s)
    s = s.replace("_", " ")

    # 6. Naturalize separators (em-dash, en-dash, middle dot, pipe, double-hyphen, &)
    s = re.sub(r"\s*[·|]\s*", ", ", s)
    s = re.sub(r"\s*[—–]\s*", ", ", s)
    s = re.sub(r"\s+&\s+", " e " if is_it else " and ", s)

    # 7. Strip formatting symbols & emojis via natural-character filter
    s = _filter_to_natural_chars(s)

    # 8. Final punctuation & whitespace normalization
    return _cleanup_hyphens_and_punctuation(s)
