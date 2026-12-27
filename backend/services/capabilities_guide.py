"""Self-help guide loader for OmniLocal AI ("come usarti meglio" / capabilities guide).

Reads `OMNILOCAL_FEATURES_GUIDE.md` from the repository root, annotates it with
the live Open-Core / Pro status (`pro_bridge.get_pro_capabilities()`), and
exposes both a lightweight intent matcher for `routers/chat.py` and a helper
for the `get_omnilocal_guide` agent tool.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Dict, Optional

import pro_bridge

GUIDE_PATH = Path(__file__).resolve().parents[2] / "OMNILOCAL_FEATURES_GUIDE.md"

_SELF_HELP_RE = re.compile(
    r"("
    r"\bcome\s+(?:posso\s+)?usart[ie]\s*(?:al\s+)?meglio\b|"
    r"\bcome\s+ti\s+(?:uso|posso\s+usare)\b|"
    r"\bcosa\s+sai\s+fare\b|"
    r"\bche\s+cosa\s+(?:sai|puoi)\s+fare\b|"
    r"\bquali\s+(?:funzioni|funzionalit[àa]|comandi|tool|strumenti)\s+(?:hai|offri|esistono|ci\s+sono)\b|"
    r"\bguida\s+(?:di\s+|a\s+)?omnilocal\b|"
    r"\bcomandi\s+disponibili\b|"
    r"\bmostrami\s+(?:la\s+)?guida\b|"
    r"\bhow\s+(?:do\s+i|to)\s+use\s+you\s+best\b|"
    r"\bwhat\s+can\s+you\s+do\b|"
    r"\bomnilocal\s+(?:help|guide|features)\b"
    r")",
    re.IGNORECASE,
)


def is_self_help_query(text: str) -> bool:
    """Return True when the user is asking how to use OmniLocal or what features it has."""
    clean = (text or "").strip()
    if not clean or len(clean) > 260:
        return False
    return bool(_SELF_HELP_RE.search(clean))


def _section_slice(markdown: str, topic: str) -> str:
    """Extract a specific section by heading keyword if requested, else return full guide."""
    q = (topic or "").strip().lower()
    if not q:
        return markdown
    sections = re.split(r"(?m)^(?=##\s+)", markdown)
    matched = [s for s in sections if q in s.splitlines()[0].lower() or q in s.lower()]
    if matched:
        return "\n\n".join(matched)
    return markdown


def load_omnilocal_guide(topic: str = "", max_chars: int = 12000) -> str:
    """Return the Markdown guide annotated with the live Core vs Pro availability."""
    try:
        raw = GUIDE_PATH.read_text(encoding="utf-8")
    except OSError:
        raw = (
            "# Guida OmniLocal AI\n"
            "Chat locale, provider LLM (locali e API), voce, allegati PDF/immagini, "
            "compattazione `/compact`, `/goal`, fork chat e feedback 👍/👎."
        )

    caps: Dict[str, object] = pro_bridge.get_pro_capabilities()
    pro_on = bool(caps.get("pro_available"))
    mods = caps.get("modules") if isinstance(caps.get("modules"), dict) else {}
    enabled_mods = sorted(k for k, v in mods.items() if v)
    locked_mods = sorted(k for k, v in mods.items() if not v)

    header_lines = [
        "[STATO LIVE ISTANZA OMNILOCAL]:",
        f"- Edizione attiva: {'OmniLocal Pro (Core + omnilocal_pro/ attivi)' if pro_on else 'OmniLocal Open-Source Core (AGPL-3.0)'}",
    ]
    if enabled_mods:
        header_lines.append(f"- Moduli Pro attivi su questo server: {', '.join(enabled_mods)}")
    if locked_mods and not pro_on:
        header_lines.append(
            f"- Moduli riservati a OmniLocal Pro (non installati su questa istanza Core): {', '.join(locked_mods)}"
        )

    body = _section_slice(raw, topic)
    combined = "\n".join(header_lines) + "\n\n" + body
    if len(combined) > max_chars:
        combined = combined[:max_chars].rstrip() + "\n\n[...guida troncata; usa topic specifici per approfondire...]"
    return combined


def build_self_help_context(user_message: str) -> Optional[str]:
    """If the message triggers self-help, return a prompt block grounded in OMNILOCAL_FEATURES_GUIDE.md."""
    if not is_self_help_query(user_message):
        return None
    guide_text = load_omnilocal_guide(max_chars=11000)
    return (
        "[GUIDA UFFICIALE OMNILOCAL AI — FONTE DI VERITÀ]:\n"
        "L'utente sta chiedendo cosa sai fare o come usarti al meglio. "
        "Rispondi in italiano in modo chiaro, concreto e personalizzato basandoti SOLO sulle funzioni "
        "realmente attive indicate qui sotto (distinguendo chiaramente tra funzioni attive ora e moduli Pro se non installati):\n\n"
        f"{guide_text}"
    )
