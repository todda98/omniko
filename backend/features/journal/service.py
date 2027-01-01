"""Daily Journal service: deterministic indirect-signal synthesis + optional AI reflection."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from features.profile import service as profile_service
from hybrid_engine import deterministic as det
from hybrid_engine import orchestrator as orch
from . import repository as repo
from . import signals as sig_mod


def _build_deterministic_draft(
    *,
    date_str: str,
    sig: Dict[str, Any],
    indices: Dict[str, Any],
    profile: Dict[str, Any],
    lang: str,
) -> Dict[str, Any]:
    is_it = (lang or "en").strip().lower().startswith("it")
    archetype = str(profile.get("archetype") or "balanced")
    readiness = indices["readiness_index"]
    rhythm = indices["rhythm_index"]
    load = indices["load_index"]
    observed = int(indices.get("observed_signals_count") or 0)

    bullets: List[str] = []
    tags: List[str] = [archetype, "indirect-signals"]

    if sig.get("sleep_min") is not None:
        hrs = float(sig["sleep_min"]) / 60.0
        eff = sig.get("sleep_efficiency")
        if is_it:
            bullets.append(
                f"- **Sonno:** {hrs:.1f}h" + (f" (efficienza {eff:.0f}%)" if eff is not None else "")
            )
        else:
            bullets.append(
                f"- **Sleep:** {hrs:.1f}h" + (f" ({eff:.0f}% efficiency)" if eff is not None else "")
            )
        tags.append("sleep")

    if sig.get("steps") is not None or sig.get("workout_min") is not None:
        parts = []
        if sig.get("steps") is not None:
            parts.append(f"{int(sig['steps'])} " + ("passi" if is_it else "steps"))
        if sig.get("workout_min") is not None:
            parts.append(f"{float(sig['workout_min']):.0f} min " + ("allenamento" if is_it else "workout"))
        bullets.append(("- **Movimento:** " if is_it else "- **Activity:** ") + ", ".join(parts))
        tags.append("activity")

    if sig.get("resting_hr") is not None or sig.get("hrv_ms") is not None:
        hr_parts = []
        if sig.get("resting_hr") is not None:
            hr_parts.append(f"RHR {float(sig['resting_hr']):.0f} bpm")
        if sig.get("hrv_ms") is not None:
            hr_parts.append(f"HRV {float(sig['hrv_ms']):.0f} ms")
        bullets.append(("- **Recupero:** " if is_it else "- **Recovery:** ") + ", ".join(hr_parts))

    cal_cnt = int(sig.get("calendar_events_count") or 0)
    cal_min = int(sig.get("calendar_busy_min") or 0)
    if cal_cnt > 0:
        bullets.append(
            f"- **Agenda:** {cal_cnt} eventi ({cal_min} min impegnati)"
            if is_it else
            f"- **Schedule:** {cal_cnt} events ({cal_min} min committed)"
        )
        tags.append("agenda")

    craft_min = float(sig.get("craft_minutes") or 0.0)
    turns = int(sig.get("app_turns_count") or 0)
    if craft_min > 0 or turns > 0:
        bullets.append(
            f"- **Focus / Pratica:** {craft_min:.0f} min stimati ({turns} interazioni locali)"
            if is_it else
            f"- **Craft & Focus:** {craft_min:.0f} min estimated ({turns} local interactions)"
        )
        tags.append("craft")

    if not bullets:
        bullets.append(
            "- **Baseline neutra:** nessun segnale passivo registrato oggi; pronto per note manuali."
            if is_it else
            "- **Neutral baseline:** no passive signals recorded today; ready for your manual reflection."
        )

    if is_it:
        title = f"Diario del {date_str} · Ritmo {rhythm:.0f}/100"
        header = (
            f"### Sintesi Segnali Indiretti ({date_str})\n"
            f"- **Prontezza:** {readiness:.0f}/100 · **Ritmo:** {rhythm:.0f}/100 · **Carico:** {load:.0f}/100"
            + (f" ({observed} segnali osservati)" if observed else " (baseline neutra)")
        )
        closing = (
            "\n\n**Spunto di riflessione:** "
            + (
                "Giornata ad alto carico: proteggi un blocco di decompressione stasera."
                if load >= 70.0 else
                "Buona prontezza: ideale per avanzare sulle tue priorita' principali."
                if readiness >= 68.0 else
                "Ritmo moderato: mantieni focus leggero e priorita' essenziali."
            )
        )
    else:
        title = f"Daily Journal {date_str} · Rhythm {rhythm:.0f}/100"
        header = (
            f"### Indirect Signal Summary ({date_str})\n"
            f"- **Readiness:** {readiness:.0f}/100 · **Rhythm:** {rhythm:.0f}/100 · **Load:** {load:.0f}/100"
            + (f" ({observed} observed signals)" if observed else " (neutral baseline)")
        )
        closing = (
            "\n\n**Reflection prompt:** "
            + (
                "High load day: protect an unscheduled decompression window tonight."
                if load >= 70.0 else
                "Strong readiness: great window to push forward on your core craft."
                if readiness >= 68.0 else
                "Steady pace: keep commitments focused and protect evening recovery."
            )
        )

    summary_md = "\n".join([header, *bullets]) + closing
    return {
        "title": title,
        "summary_md": summary_md,
        "tags": list(dict.fromkeys(tags)),
    }


def get_overview(owner_id: str, *, days: int = 14) -> Dict[str, Any]:
    today_str = datetime.now(timezone.utc).date().isoformat()
    prof = profile_service.get_adaptive_profile(owner_id)["profile"]
    today_sig = sig_mod.aggregate_indirect_signals(owner_id, today_str)
    indices = det.compute_indirect_indices(today_sig, prof.get("signal_weights"))
    entries = repo.list_entries(owner_id, days=days)
    snapshots = repo.list_snapshots(owner_id, days=days)
    notes = repo.list_notes(owner_id, limit=200)
    return {
        "owner_id": owner_id,
        "date": today_str,
        "today_signals": today_sig,
        "indices": indices,
        "entries": entries,
        "notes": notes,
        "snapshots": snapshots,
        "trace": indices["trace"],
    }


async def generate_journal_entry(
    owner_id: str,
    *,
    date_str: Optional[str] = None,
    lang: str = "en",
    use_ai: bool = True,
    overwrite: bool = False,
) -> Dict[str, Any]:
    d_str = (date_str or datetime.now(timezone.utc).date().isoformat())[:10]
    prof = profile_service.get_adaptive_profile(owner_id)["profile"]
    effective_local_only = bool(prof.get("local_only"))

    agg = sig_mod.aggregate_indirect_signals(owner_id, d_str)
    indices = det.compute_indirect_indices(agg, prof.get("signal_weights"))
    agg["readiness_index"] = indices["readiness_index"]
    agg["rhythm_index"] = indices["rhythm_index"]
    agg["load_index"] = indices["load_index"]
    snapshot = repo.upsert_snapshot(owner_id, d_str, agg)

    existing = repo.get_entry_by_date(owner_id, d_str)
    if existing and existing.get("user_edited") and not overwrite:
        return {
            "ok": True,
            "entry": existing,
            "snapshot": snapshot,
            "indices": indices,
            "preserved_user_edited": True,
            "trace": indices["trace"],
        }

    base_draft = _build_deterministic_draft(
        date_str=d_str,
        sig=agg,
        indices=indices,
        profile=prof,
        lang=lang,
    )

    generation_mode = "deterministic"
    trace = indices["trace"]
    title = base_draft["title"]
    summary_md = base_draft["summary_md"]

    if use_ai:
        polished = await orch.polish_journal_reflection(
            base_draft,
            signals={
                "date": d_str,
                "readiness_index": indices["readiness_index"],
                "rhythm_index": indices["rhythm_index"],
                "load_index": indices["load_index"],
                "sleep_min": agg.get("sleep_min"),
                "steps": agg.get("steps"),
                "workout_min": agg.get("workout_min"),
                "calendar_events_count": agg.get("calendar_events_count"),
            },
            profile=prof,
            lang=lang,
            local_only=effective_local_only,
            timeout_s=8.0,
        )
        title = polished["title"]
        summary_md = polished["summary_md"]
        generation_mode = polished["generation_mode"]
        trace = polished["trace"]

    entry = repo.upsert_generated_entry(
        owner_id,
        d_str,
        {
            "title": title,
            "summary_md": summary_md,
            "tags": base_draft["tags"],
            "signals_snapshot_id": snapshot["id"],
            "generation_mode": generation_mode,
        },
        overwrite=overwrite,
    )
    return {
        "ok": True,
        "entry": entry,
        "snapshot": snapshot,
        "indices": indices,
        "preserved_user_edited": False,
        "trace": trace,
    }


def update_entry(owner_id: str, entry_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    return repo.update_entry_manual(owner_id, entry_id, patch)


def delete_entry(owner_id: str, entry_id: str) -> bool:
    return repo.delete_entry(owner_id, entry_id)


def ingest_signals(owner_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    return sig_mod.ingest_indirect_signals(owner_id, payload)


def list_notes(owner_id: str, limit: int = 200) -> List[Dict[str, Any]]:
    return repo.list_notes(owner_id, limit=limit)


def create_note(owner_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    return repo.create_note(owner_id, payload)


def update_note(owner_id: str, note_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    return repo.update_note(owner_id, note_id, patch)


def delete_note(owner_id: str, note_id: str) -> bool:
    return repo.delete_note(owner_id, note_id)
