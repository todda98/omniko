"""Motore di compattazione contesto a 3 livelli (ispirato a DeepSeek Harness / Claude Code).

Livello 1 (zero LLM) — Tool Result Pruner:
    Taglia gli output tool più vecchi sopra `tool_max_chars` (default 8192) tenendo
    4096 char di testa + marcatore + 1024 char di coda, preservando intatti gli ultimi tool.

Livello 2 (zero LLM) — Image Offload:
    Sostituisce le immagini base64 (`image_url`) nei turni utente precedenti (non l'ultimo)
    con un segnaposto leggero che conserva nome file, path nel workspace, OCR e descrizione visiva.

Livello 3 (strutturato + opzionale modello ausiliario) — Structured Checkpoint:
    Sintetizza i turni vecchi in un checkpoint strutturato:
    Obiettivo, Fatti/File verificati (con righe), File modificati, Errori incontrati, Prossimi passi.
    Budget dinamico legato al `context_window` reale del modello.
"""
from __future__ import annotations

import json
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx

DEFAULT_TOOL_MAX_CHARS = 8192
DEFAULT_TOOL_HEAD_CHARS = 4096
DEFAULT_TOOL_TAIL_CHARS = 1024


def estimate_content_chars(val: Any) -> int:
    if isinstance(val, list):
        total = 0
        for part in val:
            if isinstance(part, dict):
                if part.get("type") == "text":
                    total += len(str(part.get("text") or ""))
                elif part.get("type") == "image_url":
                    url = str((part.get("image_url") or {}).get("url") or "")
                    # Base64 inline pesa parecchio sul contesto visivo/token
                    total += min(len(url), 16000) if url.startswith("data:") else 1200
                else:
                    total += len(str(part))
            else:
                total += len(str(part))
        return total
    return len(str(val or ""))


def estimate_messages_tokens(messages: List[Dict[str, Any]]) -> int:
    """Stima conservativa dei token di una lista messaggi (~3.6 char/token)."""
    total_chars = 0
    for m in messages or []:
        total_chars += estimate_content_chars(m.get("content"))
        if m.get("tool_calls"):
            total_chars += len(str(m.get("tool_calls")))
        total_chars += 28
    return max(1, int(total_chars / 3.6))


def compute_dynamic_char_budget(context_window: int, *, ratio: float = 0.68) -> int:
    """Calcola il budget caratteri dinamico legato al context_window reale."""
    cw = max(4096, int(context_window or 32768))
    return max(14000, min(int(cw * ratio * 3.4), 220000))


def prune_tool_results(
    messages: List[Dict[str, Any]],
    *,
    max_chars: int = DEFAULT_TOOL_MAX_CHARS,
    head_chars: int = DEFAULT_TOOL_HEAD_CHARS,
    tail_chars: int = DEFAULT_TOOL_TAIL_CHARS,
    keep_recent_messages: int = 4,
) -> Tuple[List[Dict[str, Any]], int]:
    """Livello 1 (zero LLM): pota gli output tool > 8192 char mantenendo 4096 testa + 1024 coda."""
    out = [dict(m) for m in messages]
    pruned_count = 0
    cutoff = max(1, len(out) - max(0, keep_recent_messages))
    for i in range(cutoff):
        if out[i].get("role") != "tool":
            continue
        raw = str(out[i].get("content") or "")
        if len(raw) > max_chars:
            omitted = len(raw) - (head_chars + tail_chars)
            out[i]["content"] = (
                raw[:head_chars]
                + f"\n... [L1 tool output pruner: {omitted} caratteri omessi per preservare il contesto] ...\n"
                + raw[-tail_chars:]
            )
            pruned_count += 1
    return out, pruned_count


def offload_old_images(
    messages: List[Dict[str, Any]],
    *,
    keep_last_user_images: bool = True,
) -> Tuple[List[Dict[str, Any]], int]:
    """Livello 2 (zero LLM): scarica base64 image_url vecchie sostituendole con placeholder testuali."""
    out = [dict(m) for m in messages]
    offloaded = 0
    last_user_idx = -1
    if keep_last_user_images:
        for idx in range(len(out) - 1, -1, -1):
            if out[idx].get("role") == "user":
                last_user_idx = idx
                break

    for idx, msg in enumerate(out):
        if idx == last_user_idx:
            continue
        content = msg.get("content")
        if not isinstance(content, list):
            continue
        new_parts: List[Dict[str, Any]] = []
        changed = False
        img_counter = 0
        for part in content:
            if isinstance(part, dict) and part.get("type") == "image_url":
                url = str((part.get("image_url") or {}).get("url") or "")
                if url.startswith("data:") or len(url) > 256:
                    img_counter += 1
                    offloaded += 1
                    changed = True
                    new_parts.append({
                        "type": "text",
                        "text": f"[Immagine #{img_counter} scaricata dal contesto (L2 offload) — usa il percorso/OCR/analisi visiva già nel messaggio o `vision_describe` se serve rivederla]",
                    })
                    continue
            new_parts.append(part)
        if changed:
            # Se rimangono solo parti testuali, compatta in stringa pulita
            if all(isinstance(p, dict) and p.get("type") == "text" for p in new_parts):
                msg["content"] = "\n".join(str(p.get("text") or "") for p in new_parts).strip()
            else:
                msg["content"] = new_parts
    return out, offloaded


def extract_structured_checkpoint_data(messages: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Estrae fatti verificati, file letti con righe, file modificati, comandi, errori e obiettivo."""
    objective = ""
    modified_files: List[str] = []
    verified_files: List[str] = []
    commands_run: List[str] = []
    errors_seen: List[str] = []
    key_facts: List[str] = []

    for m in messages:
        role = m.get("role")
        raw_c = m.get("content")
        text_c = (
            " ".join(str(p.get("text") or "") for p in raw_c if isinstance(p, dict) and p.get("type") == "text")
            if isinstance(raw_c, list)
            else str(raw_c or "")
        )
        if role == "user" and not objective and text_c.strip():
            clean_u = re.sub(r"\s+", " ", text_c).strip()
            objective = clean_u[:500]
        if role == "assistant" and isinstance(m.get("tool_calls"), list):
            for tc in m["tool_calls"]:
                fn = (tc.get("function") or {}).get("name") or ""
                raw_args = (tc.get("function") or {}).get("arguments") or "{}"
                try:
                    parsed_a = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                except Exception:
                    parsed_a = {}
                if not isinstance(parsed_a, dict):
                    parsed_a = {}
                if fn in ("write_file", "edit_file", "apply_patch", "delete_path", "program_factory_write_files"):
                    p_str = str(parsed_a.get("path") or "")
                    if not p_str and isinstance(parsed_a.get("files"), list):
                        for fitem in parsed_a["files"][:6]:
                            fp = str((fitem or {}).get("path") or "")
                            if fp and fp not in modified_files:
                                modified_files.append(fp)
                    elif p_str and p_str not in modified_files:
                        modified_files.append(p_str)
                elif fn in ("read_file", "program_factory_read_file"):
                    p_str = str(parsed_a.get("path") or "")
                    if p_str:
                        sl = parsed_a.get("start_line")
                        el = parsed_a.get("end_line")
                        label = f"{p_str} (L{sl}-{el})" if sl or el else p_str
                        if label not in verified_files:
                            verified_files.append(label)
                elif fn == "run_command" and parsed_a.get("command"):
                    cmd = str(parsed_a["command"])[:110]
                    if cmd not in commands_run:
                        commands_run.append(cmd)
        elif role == "tool":
            if text_c.startswith("ERROR:"):
                err = re.sub(r"\s+", " ", text_c)[:180]
                if err not in errors_seen:
                    errors_seen.append(err)
            elif text_c.startswith("File: "):
                first_line = text_c.splitlines()[0][:140]
                if first_line not in verified_files:
                    verified_files.append(first_line)
        else:
            # Raccogli percorsi file e decisioni brevi anche in chat normale
            for fp in re.findall(r"[\w\-/\\]+\.(?:py|ts|tsx|js|jsx|json|md|html|css|sql|yaml|yml)\b", text_c):
                if fp not in verified_files and len(verified_files) < 16:
                    verified_files.append(fp)
            if role in ("user", "assistant") and text_c.strip() and len(key_facts) < 12:
                snippet = re.sub(r"\s+", " ", text_c).strip()
                if len(snippet) >= 24 and not snippet.startswith("[CONTESTO AUTO-COMPATTATO"):
                    prefix = "Utente" if role == "user" else "Assistente"
                    key_facts.append(f"{prefix}: {snippet[:200]}{'…' if len(snippet) > 200 else ''}")

    return {
        "objective": objective,
        "verified_files": verified_files[-14:],
        "modified_files": modified_files[-14:],
        "commands_run": commands_run[-8:],
        "errors_seen": errors_seen[-6:],
        "key_facts": key_facts[:10],
    }


def format_structured_checkpoint(data: Dict[str, Any], compacted_count: int) -> str:
    """Formatta il checkpoint Livello 3 in un blocco strutturato e leggibile dal modello."""
    lines = [
        f"[CHECKPOINT STRUTTURATO L3 — {compacted_count} messaggi precedenti compattati]"
    ]
    if data.get("objective"):
        lines.append(f"## Obiettivo\n{data['objective']}")
    if data.get("verified_files"):
        lines.append("## Fatti / File verificati\n" + "\n".join(f"- {x}" for x in data["verified_files"]))
    if data.get("modified_files"):
        lines.append("## File modificati\n" + "\n".join(f"- {x}" for x in data["modified_files"]))
    if data.get("commands_run"):
        lines.append("## Comandi eseguiti\n" + "\n".join(f"- `{x}`" for x in data["commands_run"]))
    if data.get("errors_seen"):
        lines.append("## Errori incontrati\n" + "\n".join(f"- {x}" for x in data["errors_seen"]))
    if data.get("key_facts"):
        lines.append("## Punti chiave emersi\n" + "\n".join(f"- {x}" for x in data["key_facts"]))
    lines.append(
        "## Prossimi passi\nContinua dal lavoro già verificato sopra senza ripetere inutilmente le letture già fatte."
    )
    return "\n".join(lines)[:4200]


def compact_working_messages_3level(
    msgs: List[Dict[str, Any]],
    *,
    context_window: int = 32768,
    max_total_chars: Optional[int] = None,
    keep_recent: int = 6,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Applica compattazione progressiva L1 -> L2 -> L3 ai working messages del loop agente."""
    budget = max_total_chars if max_total_chars is not None else compute_dynamic_char_budget(context_window)
    before_tokens = estimate_messages_tokens(msgs)

    def _total_chars(items: List[Dict[str, Any]]) -> int:
        return sum(estimate_content_chars(m.get("content")) + len(str(m.get("tool_calls") or "")) for m in items)

    # Livello 1: tool result pruner (>8192 -> 4096 + marker + 1024)
    working, l1_pruned = prune_tool_results(msgs, keep_recent_messages=4)
    # Livello 2: image offload su turni vecchi
    working, l2_offloaded = offload_old_images(working, keep_last_user_images=True)

    l3_applied = False
    checkpoint_data: Dict[str, Any] = {}
    if _total_chars(working) > budget and len(working) > keep_recent + 2:
        tail_start = max(1, len(working) - keep_recent)
        while tail_start > 1 and working[tail_start].get("role") == "tool":
            tail_start -= 1
        user_goal_msg: Optional[Dict[str, Any]] = None
        for idx_u in range(tail_start - 1, 0, -1):
            if working[idx_u].get("role") == "user":
                raw_u = working[idx_u].get("content")
                if isinstance(raw_u, str) and raw_u.strip():
                    user_goal_msg = {
                        "role": "user",
                        "content": raw_u[:2400] + ("\n... [richiesta troncata]" if len(raw_u) > 2400 else ""),
                    }
                    break
        middle = working[1:tail_start]
        tail = working[tail_start:]
        checkpoint_data = extract_structured_checkpoint_data(middle)
        checkpoint_text = format_structured_checkpoint(checkpoint_data, len(middle))
        rebuilt: List[Dict[str, Any]] = [working[0], {"role": "system", "content": checkpoint_text}]
        if user_goal_msg is not None:
            rebuilt.append(user_goal_msg)
        rebuilt.extend(tail)
        working = rebuilt
        l3_applied = True

    # Rete di sicurezza se ancora sopra budget
    if _total_chars(working) > budget:
        for i in range(1, len(working)):
            if working[i].get("role") == "tool":
                raw = str(working[i].get("content") or "")
                limit = 2400 if i >= len(working) - 2 else 600
                if len(raw) > limit:
                    working[i]["content"] = raw[:limit] + "\n... [compattato per budget contesto]"

    after_tokens = estimate_messages_tokens(working)
    stats = {
        "level_applied": 3 if l3_applied else (2 if l2_offloaded else (1 if l1_pruned else 0)),
        "l1_pruned_tools": l1_pruned,
        "l2_offloaded_images": l2_offloaded,
        "l3_checkpoint": l3_applied,
        "before_tokens": before_tokens,
        "after_tokens": after_tokens,
        "budget_chars": budget,
        "checkpoint_data": checkpoint_data,
    }
    return working, stats


def compact_conversation_history_3level(
    history: List[Dict[str, Any]],
    *,
    context_window: int = 32768,
    keep_recent: int = 10,
    threshold_ratio: float = 0.72,
    force: bool = False,
) -> Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]:
    """Compattazione a 3 livelli della cronologia DB della conversazione."""
    if not history or (not force and len(history) <= keep_recent):
        return list(history), None

    est_tokens = estimate_messages_tokens(history)
    token_limit = max(2048, int(context_window * threshold_ratio))
    # Trigger compaction based on real token budget (not an arbitrary 24-message cutoff on 98k+ contexts)
    needs_compact = force or (est_tokens > token_limit) or (len(history) > 80)
    if not needs_compact:
        return list(history), None

    # Livello 1 + 2 prima di tagliare
    step1, l1_pruned = prune_tool_results(history, keep_recent_messages=keep_recent)
    step2, l2_offloaded = offload_old_images(step1, keep_last_user_images=True)

    keep_n = min(keep_recent, max(2, len(step2) - 1)) if force else keep_recent
    if len(step2) <= keep_n:
        if l1_pruned or l2_offloaded:
            after_tokens = estimate_messages_tokens(step2)
            return step2, {
                "level_applied": 2 if l2_offloaded else 1,
                "compacted_messages": 0,
                "kept_recent": len(step2),
                "before_tokens": est_tokens,
                "after_tokens": after_tokens,
                "l1_pruned_tools": l1_pruned,
                "l2_offloaded_images": l2_offloaded,
                "summary_preview": f"Compattazione leggera: {l1_pruned} tool potati, {l2_offloaded} immagini scaricate.",
                "checkpoint_data": {},
            }
        return list(history), None

    older = step2[:-keep_n]
    recent = step2[-keep_n:]
    cp_data = extract_structured_checkpoint_data(older)
    compacted_text = format_structured_checkpoint(cp_data, len(older))
    compacted_msg = {"role": "system", "content": compacted_text}
    compacted = [compacted_msg] + list(recent)
    after_tokens = estimate_messages_tokens(compacted)
    info = {
        "level_applied": 3,
        "compacted_messages": len(older),
        "kept_recent": len(recent),
        "before_tokens": est_tokens,
        "after_tokens": after_tokens,
        "l1_pruned_tools": l1_pruned,
        "l2_offloaded_images": l2_offloaded,
        "summary_preview": compacted_text[:480],
        "checkpoint_text": compacted_text,
        "checkpoint_data": cp_data,
    }
    return compacted, info


async def summarize_checkpoint_with_llm(
    older_messages: List[Dict[str, Any]],
    *,
    llm_target: Dict[str, Any],
    fallback_text: str,
) -> str:
    """Usa il modello ausiliario (o principale) per raffinare il checkpoint L3, con fallback immediato."""
    if not llm_target or not llm_target.get("v1_url") or not llm_target.get("model_id"):
        return fallback_text
    excerpt_lines: List[str] = []
    for m in older_messages[-20:]:
        role = m.get("role") or "user"
        txt = re.sub(r"\s+", " ", str(m.get("content") or "")).strip()
        if txt:
            excerpt_lines.append(f"{role}: {txt[:320]}")
    if not excerpt_lines:
        return fallback_text
    prompt = (
        "Sintetizza questa cronologia in un CHECKPOINT STRUTTURATO conciso in italiano con 4 sezioni:\n"
        "## Obiettivo\n## Fatti verificati e file/righe\n## Modifiche effettuate\n## Prossimi passi\n"
        "Non inventare nulla, massimo 15 righe.\n\n" + "\n".join(excerpt_lines)
    )
    try:
        payload = {
            "model": llm_target["model_id"],
            "messages": [
                {"role": "system", "content": "Sei un compattatore tecnico di sessione. Output breve, fattuale, strutturato."},
                {"role": "user", "content": prompt},
            ],
            "temperature": 0.2,
            "max_tokens": 550,
        }
        async with httpx.AsyncClient(timeout=18.0) as client:
            resp = await client.post(
                f"{llm_target['v1_url']}/chat/completions",
                json=payload,
                headers=llm_target.get("headers") or {"Content-Type": "application/json"},
            )
            if resp.status_code == 200:
                raw = str((resp.json().get("choices") or [{}])[0].get("message", {}).get("content") or "").strip()
                raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()
                if len(raw) >= 40:
                    return raw[:3600]
    except Exception:
        pass
    return fallback_text
