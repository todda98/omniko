"""Runtime LLM helpers: sampling presets (anti-drift Qwen/IQ4), auxiliary model, retry & KV-cache context.

Part of OmniLocal Core (AGPL-3.0). Zero Pro dependencies.
"""
from __future__ import annotations

import asyncio
import logging
import re
from datetime import datetime
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple, TypeVar

import httpx

logger = logging.getLogger("omnilocal.llm_runtime")

T = TypeVar("T")

TRANSIENT_HTTP_STATUSES = {429, 502, 503, 504}
_VRAM_OR_TRANSIENT_MARKERS = (
    "loading model",
    "model is loading",
    "reloading",
    "connection reset",
    "remote protocol error",
    "server disconnected",
    "temporarily unavailable",
    "bad gateway",
    "service unavailable",
    "gateway timeout",
    "vram",
)

# Ideogrammi CJK (Han) — usato per rilevare deriva linguistica in risposte italiane
_CJK_CHAR_RE = re.compile(r"[\u4e00-\u9fff\u3400-\u4dbf]")
_CODE_FENCE_RE = re.compile(r"```.*?```", re.DOTALL)


def detect_model_family(model_id: str) -> str:
    """Riconosce la famiglia del modello dal suo ID/nome per calibrare il preset di sampling `auto`."""
    low = (model_id or "").strip().lower()
    if not low:
        return "generic"
    if "qwen" in low:
        return "qwen"
    if "deepseek" in low:
        return "deepseek"
    if "gemma" in low:
        return "gemma"
    if "llama" in low or "mistral" in low or "mixtral" in low or "ministral" in low:
        return "llama"
    if "phi" in low or "glm" in low or "gpt-oss" in low or "command" in low:
        return "generic_local"
    return "generic"


def is_quantized_local_qwen(model_id: str, provider: str = "") -> bool:
    """Riconosce modelli locali quantizzati (Q4/IQ4/Qwen) soggetti a deriva di sampling."""
    low = (model_id or "").strip().lower()
    prov = (provider or "").strip().lower()
    if prov not in ("local", "strata", ""):
        # Anche su endpoint API locali (lmstudio/ollama/vllm) puo' girare Qwen GGUF
        if not any(tok in low for tok in ("iq4", "q4_k", "q4_0", "ud-iq4", "gguf")):
            return False
    return any(
        tok in low
        for tok in ("qwen4", "qwen3", "qwen2", "iq4", "q4_k", "q4_0", "ud-q4", "ud-iq4", "gguf")
    )


SAMPLING_PRESETS: Dict[str, Dict[str, Any]] = {
    "precise": {
        "temperature": 0.2,
        "top_p": 0.85,
        "min_p": 0.05,
        "repeat_penalty": 1.05,
        "presence_penalty": 0.0,
    },
    "balanced": {
        "temperature": 0.6,
        "top_p": 0.92,
        "min_p": 0.05,
        "repeat_penalty": 1.06,
        "presence_penalty": 0.05,
    },
    "creative": {
        "temperature": 0.9,
        "top_p": 0.95,
        "min_p": 0.03,
        "repeat_penalty": 1.05,
        "presence_penalty": 0.15,
    },
}


def _auto_family_profile(model_id: str, local_engine: bool, is_qwen_quant: bool) -> Dict[str, Any]:
    """Profilo consigliato per famiglia modello in modalità `sampling_preset='auto'`."""
    if not local_engine:
        return {}
    fam = detect_model_family(model_id)
    if fam == "gemma":
        return {
            "temperature": 0.7,
            "top_p": 0.95,
            "min_p": 0.05,
            "top_k": 64,
            "repeat_penalty": 1.08,
            "presence_penalty": 0.15,
            "dry_multiplier": 0.8,
            "dry_base": 1.75,
            "dry_allowed_length": 2,
            "dry_penalty_last_n": 256,
        }
    if fam == "qwen" or is_qwen_quant:
        return {
            "temperature": 0.55,
            "top_p": 0.9,
            "min_p": 0.05,
            "repeat_penalty": 1.08,
            "presence_penalty": 0.12,
            "dry_multiplier": 0.8,
            "dry_base": 1.75,
            "dry_allowed_length": 2,
            "dry_penalty_last_n": 256,
        }
    if fam == "deepseek":
        return {
            "temperature": 0.6,
            "top_p": 0.95,
            "min_p": 0.05,
            "repeat_penalty": 1.06,
            "presence_penalty": 0.08,
            "dry_multiplier": 0.8,
            "dry_base": 1.75,
            "dry_allowed_length": 2,
            "dry_penalty_last_n": 256,
        }
    if fam in ("llama", "generic_local"):
        return {
            "temperature": 0.65,
            "top_p": 0.92,
            "min_p": 0.05,
            "repeat_penalty": 1.07,
            "presence_penalty": 0.1,
            "dry_multiplier": 0.8,
            "dry_base": 1.75,
            "dry_allowed_length": 2,
            "dry_penalty_last_n": 256,
        }
    return {}


def _parse_opt_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    s = str(val).strip().lower()
    if not s or s in ("auto", "none", "null"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _parse_opt_int(val: Any) -> Optional[int]:
    if val is None:
        return None
    s = str(val).strip().lower()
    if not s or s in ("auto", "none", "null"):
        return None
    try:
        return int(float(s))
    except ValueError:
        return None


def build_sampling_params(
    settings: Dict[str, Any],
    *,
    model_id: str = "",
    provider: str = "local",
    is_local_llama: bool = False,
    temperature_override: Optional[float] = None,
) -> Dict[str, Any]:
    """Costruisce i parametri di sampling completi in base a `sampling_preset` e famiglia modello.

    Modalità `sampling_preset`:
      - `auto` (default): calibra automaticamente su Qwen, DeepSeek, Gemma, Llama/Mistral locali.
      - `precise`: deterministico / codice (`T=0.2`, `top_p=0.85`).
      - `balanced`: uso quotidiano equilibrato (`T=0.6`, `top_p=0.92`).
      - `creative`: scrittura creativa / brainstorming (`T=0.9`, `top_p=0.95`).
      - `custom`: usa strettamente i valori manuali dell'utente senza override automatici.

    Su API cloud invia solo parametri standard OpenAI (`temperature`, `top_p`, `presence_penalty`)
    per evitare errori 400 da provider rigidi.
    """
    cfg = settings or {}
    prov = (provider or cfg.get("llm_provider") or "local").strip().lower()
    local_engine = bool(is_local_llama) or prov == "strata"
    is_qwen_quant = is_quantized_local_qwen(model_id, prov)
    preset_key = str(cfg.get("sampling_preset") or "auto").strip().lower()
    if preset_key not in ("auto", "precise", "balanced", "creative", "custom"):
        preset_key = "auto"

    raw_temp = temperature_override if temperature_override is not None else _parse_opt_float(cfg.get("temperature"))
    temp = 0.7 if raw_temp is None else raw_temp

    top_p = _parse_opt_float(cfg.get("top_p"))
    min_p = _parse_opt_float(cfg.get("min_p"))
    top_k = _parse_opt_int(cfg.get("top_k"))
    repeat_penalty = _parse_opt_float(cfg.get("repeat_penalty"))
    presence_penalty = _parse_opt_float(cfg.get("presence_penalty"))
    dry_multiplier: Optional[float] = None
    dry_base: Optional[float] = None
    dry_allowed_length: Optional[int] = None
    dry_penalty_last_n: Optional[int] = None

    if preset_key in SAMPLING_PRESETS:
        prof = SAMPLING_PRESETS[preset_key]
        if temperature_override is None:
            temp = float(prof["temperature"])
        if top_p is None:
            top_p = prof.get("top_p")
        if min_p is None:
            min_p = prof.get("min_p")
        if top_k is None and prof.get("top_k") is not None:
            top_k = int(prof["top_k"])
        if repeat_penalty is None:
            repeat_penalty = prof.get("repeat_penalty")
        if presence_penalty is None:
            presence_penalty = prof.get("presence_penalty")
    elif preset_key == "auto":
        prof = _auto_family_profile(model_id, local_engine, is_qwen_quant)
        if prof:
            if temperature_override is None and abs(temp - 0.7) < 1e-6:
                temp = float(prof["temperature"])
            if top_p is None and prof.get("top_p") is not None:
                top_p = float(prof["top_p"])
            if min_p is None and prof.get("min_p") is not None:
                min_p = float(prof["min_p"])
            if top_k is None and prof.get("top_k") is not None:
                top_k = int(prof["top_k"])
            if repeat_penalty is None and prof.get("repeat_penalty") is not None:
                repeat_penalty = float(prof["repeat_penalty"])
            if presence_penalty is None and prof.get("presence_penalty") is not None:
                presence_penalty = float(prof["presence_penalty"])
            if prof.get("dry_multiplier") is not None:
                dry_multiplier = float(prof["dry_multiplier"])
                dry_base = float(prof.get("dry_base", 1.75))
                dry_allowed_length = int(prof.get("dry_allowed_length", 2))
                dry_penalty_last_n = int(prof.get("dry_penalty_last_n", 256))

    out: Dict[str, Any] = {
        "temperature": max(0.0, min(2.0, round(float(temp), 3))),
    }
    if top_p is not None and 0.0 < top_p <= 1.0:
        out["top_p"] = round(float(top_p), 3)
    if presence_penalty is not None and -2.0 <= presence_penalty <= 2.0:
        out["presence_penalty"] = round(float(presence_penalty), 3)

    if local_engine:
        if min_p is not None and 0.0 <= min_p <= 1.0:
            out["min_p"] = round(float(min_p), 3)
        if top_k is not None and top_k > 0:
            out["top_k"] = int(top_k)
        if repeat_penalty is not None and 0.8 <= repeat_penalty <= 2.0:
            out["repeat_penalty"] = round(float(repeat_penalty), 3)
        if dry_multiplier is not None and dry_multiplier > 0.0:
            out["dry_multiplier"] = round(float(dry_multiplier), 3)
            if dry_base is not None:
                out["dry_base"] = round(float(dry_base), 3)
            if dry_allowed_length is not None:
                out["dry_allowed_length"] = int(dry_allowed_length)
            if dry_penalty_last_n is not None:
                out["dry_penalty_last_n"] = int(dry_penalty_last_n)
    return out


def resolve_auxiliary_target(
    settings: Dict[str, Any],
    main_target: Dict[str, Any],
    llama_manager: Any = None,
) -> Dict[str, Any]:
    """Risolve il target LLM ausiliario per task leggeri (compattazione, titoli, memoria).

    Se `auxiliary_model` non e' configurato, fa fallback trasparente su `main_target`.
    """
    cfg = settings or {}
    aux_model = str(cfg.get("auxiliary_model") or "").strip()
    if not aux_model:
        return dict(main_target)

    aux_provider = str(cfg.get("auxiliary_provider") or "").strip().lower()
    if not aux_provider or aux_provider == main_target.get("provider"):
        target = dict(main_target)
        target["model_id"] = aux_model
        target["label"] = f"Aux · {aux_model}"
        return target

    try:
        import llm_providers
        aux_cfg = dict(cfg)
        aux_cfg["llm_provider"] = aux_provider
        if aux_provider == "api":
            aux_cfg["api_model"] = aux_model
        elif aux_provider == "strata":
            aux_cfg["strata_model"] = aux_model
        elif aux_provider == "local":
            aux_cfg["default_chat_model"] = aux_model
        resolved = llm_providers.resolve_active_llm_target(aux_cfg, llama_manager, requested_model=aux_model)
        if resolved.get("configured"):
            return resolved
    except Exception:
        pass
    return dict(main_target)


def is_transient_error(exc: Optional[BaseException] = None, status_code: Optional[int] = None, body: str = "") -> bool:
    """True se l'errore HTTP/rete e' transitorio (502/503/504/429, reset socket, reload VRAM)."""
    if status_code is not None and int(status_code) in TRANSIENT_HTTP_STATUSES:
        return True
    if isinstance(exc, (httpx.ConnectError, httpx.RemoteProtocolError, httpx.ReadTimeout, httpx.ConnectTimeout, ConnectionResetError)):
        return True
    low = f"{exc or ''} {body or ''}".lower()
    return any(m in low for m in _VRAM_OR_TRANSIENT_MARKERS)


async def request_with_retry(
    coro_factory: Callable[[], Awaitable[T]],
    *,
    max_retries: int = 3,
    base_delay: float = 0.75,
    max_delay: float = 6.0,
) -> T:
    """Esegue una chiamata HTTP async con backoff esponenziale su errori transitori."""
    last_exc: Optional[BaseException] = None
    attempts = max(1, int(max_retries))
    for attempt in range(attempts):
        try:
            return await coro_factory()
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            if attempt >= attempts - 1 or not is_transient_error(exc=exc):
                raise
            delay = min(max_delay, base_delay * (2 ** attempt))
            logger.warning("Errore LLM transitorio (tentativo %d/%d): %s — retry tra %.2fs", attempt + 1, attempts, exc, delay)
            await asyncio.sleep(delay)
    assert last_exc is not None
    raise last_exc


def has_unexpected_cjk_drift(assistant_text: str, user_text: str = "") -> bool:
    """Rileva deriva CJK inattesa in risposte italiane (es. caratteri cinesi spuri su Q4/IQ4).

    Non segnala se l'utente ha scritto in CJK o ha chiesto esplicitamente cinese/giapponese/kanji.
    """
    if not assistant_text:
        return False
    if _CJK_CHAR_RE.search(user_text or ""):
        return False
    low_u = (user_text or "").lower()
    if any(k in low_u for k in ("cinese", "mandarino", "giapponese", "kanji", "hanzi", "chinese", "japanese", "cjk", "unicode")):
        return False
    cleaned = _CODE_FENCE_RE.sub("", assistant_text)
    hits = _CJK_CHAR_RE.findall(cleaned)
    return len(hits) >= 2


def build_runtime_context_block(
    *,
    now_dt: Optional[datetime] = None,
    cwd: Optional[str] = None,
    language: str = "it",
    is_web_focus: bool = False,
    sandbox_mode: str = "workspace-write",
    active_goal: Optional[Dict[str, Any]] = None,
    extra_notes: Optional[List[str]] = None,
) -> str:
    """Costruisce un blocco dinamico `<runtime_context>` da appendere in coda al turno utente.

    Mantiene il system prompt prefisso statico e stabile tra turni per massimizzare il KV-cache hit
    su llama.cpp e Strata (niente timestamp mutevoli nel prefisso di sistema).
    """
    dt = now_dt or datetime.now()
    lines = [
        "<runtime_context>",
        f"current_datetime: {dt.strftime('%Y-%m-%d %H:%M')}",
        f"current_year: {dt.year}",
        f"response_language: {language or 'it'}",
        f"sandbox_mode: {sandbox_mode or 'workspace-write'}",
    ]
    if cwd:
        lines.append(f"workspace_cwd: {cwd}")
    if is_web_focus:
        lines.append(f"temporal_hint: Per notizie/prezzi live usa l'anno corrente ({dt.year}).")
    if active_goal and active_goal.get("title"):
        lines.append(f"active_goal: {active_goal.get('title')} (status={active_goal.get('status', 'active')})")
        if active_goal.get("criteria"):
            lines.append(f"goal_criteria: {str(active_goal['criteria'])[:400]}")
    for note in (extra_notes or []):
        clean = str(note or "").strip()
        if clean:
            lines.append(f"note: {clean}")
    lines.append("</runtime_context>")
    return "\n".join(lines)


def extract_usage_tokens(chunk_or_response: Dict[str, Any]) -> Tuple[int, int, Optional[float]]:
    """Estrae `(prompt_tokens, completion_tokens, tps)` da payload OpenAI o llama.cpp."""
    prompt_t = 0
    comp_t = 0
    tps: Optional[float] = None
    if not isinstance(chunk_or_response, dict):
        return 0, 0, None
    timings = chunk_or_response.get("timings")
    if isinstance(timings, dict):
        if timings.get("prompt_n"):
            prompt_t = int(timings["prompt_n"])
        if timings.get("predicted_n"):
            comp_t = int(timings["predicted_n"])
        if timings.get("predicted_per_second"):
            tps = round(float(timings["predicted_per_second"]), 1)
    usage = chunk_or_response.get("usage")
    if isinstance(usage, dict):
        if usage.get("prompt_tokens") and prompt_t == 0:
            prompt_t = int(usage["prompt_tokens"])
        if usage.get("completion_tokens") and comp_t == 0:
            comp_t = int(usage["completion_tokens"])
    return prompt_t, comp_t, tps
