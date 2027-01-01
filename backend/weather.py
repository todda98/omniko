"""
OmniLocal AI - Dati meteo reali via Open-Meteo (gratis, senza API key).

Fornisce sia `get_weather_context(query)` per il prompt chat sia
`get_weather_struct(city, ...)` con cache SQLite (`weather_cache`), supporto
bilingue EN/IT e protezione rigorosa `local_only=True` (zero HTTP in uscita).
"""
from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import database

_UA = {"User-Agent": "OmniLocal-AI/1.0 (meteo sidecar)"}
_TIMEOUT = 8

# Parole da rimuovere per isolare il nome della citta' dalla domanda.
_STOPWORDS = re.compile(
    r"\b(che|com'?e|com'?[eè]|il|la|fa|far[àa]|sar[àa]|prevend[ea]|oggi|domani|dopo|fra|tra|prossim[oi]|"
    r"meteo|tempo|prevision[ei]|previsioni|dimmi|dammi|ho|chiesto|chiesti|vuoi|sapere|"
    r"qual[eè]|come|d[']?accordo|[eè]|a|di|per|su|in|d|del|della|dei|delle)\b",
    re.IGNORECASE,
)

# Codici WMO -> descrizione in italiano.
_WMO_CODES_IT: Dict[int, str] = {
    0: "sereno",
    1: "poco nuvoloso",
    2: "parzialmente nuvoloso",
    3: "coperto",
    45: "nebbia",
    48: "nebbia con brina",
    51: "pioggia leggera (pioviggine)",
    53: "pioggia leggera",
    55: "pioggia intensa debole",
    56: "pioggia gelata leggera",
    57: "pioggia gelata",
    61: "pioggia debole",
    63: "pioggia moderata",
    65: "pioggia forte",
    66: "pioggia gelata",
    67: "pioggia gelata forte",
    71: "neve debole",
    73: "neve moderata",
    75: "neve forte",
    77: "granelli di neve",
    80: "rovesci deboli",
    81: "rovesci moderati",
    82: "rovesci violenti",
    85: "roveschi di neve deboli",
    86: "roveschi di neve forti",
    95: "temporale",
    96: "temporale con grandine debole",
    99: "temporale con grandine forte",
}
_WMO_CODES = _WMO_CODES_IT

_WMO_CODES_EN: Dict[int, str] = {
    0: "clear sky",
    1: "mainly clear",
    2: "partly cloudy",
    3: "overcast",
    45: "fog",
    48: "depositing rime fog",
    51: "light drizzle",
    53: "moderate drizzle",
    55: "dense drizzle",
    56: "light freezing drizzle",
    57: "dense freezing drizzle",
    61: "slight rain",
    63: "moderate rain",
    65: "heavy rain",
    66: "light freezing rain",
    67: "heavy freezing rain",
    71: "slight snow",
    73: "moderate snow",
    75: "heavy snow",
    77: "snow grains",
    80: "slight rain showers",
    81: "moderate rain showers",
    82: "violent rain showers",
    85: "slight snow showers",
    86: "heavy snow showers",
    95: "thunderstorm",
    96: "thunderstorm with slight hail",
    99: "thunderstorm with heavy hail",
}

_RAIN_WMO_CODES = {51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99}


def _http_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=_UA)
    with urllib.request.urlopen(req, timeout=_TIMEOUT) as resp:
        return json.loads(resp.read().decode("utf-8"))


def extract_city(query: str) -> str:
    """Isola il nome della citta' da una domanda meteo ('meteo a Preganziolo' -> 'Preganziolo')."""
    cleaned = _STOPWORDS.sub(" ", query or "")
    cleaned = re.sub(r"[^\w\s'\-]", " ", cleaned)
    return " ".join(cleaned.split()).strip()


def _geocode(city: str, language: str = "it"):
    """Ritorna (nome, paese, lat, lon) preferendo i risultati italiani."""
    q = urllib.parse.quote(city)
    lang_param = "it" if (language or "").lower().startswith("it") else "en"
    data = _http_json(
        f"https://geocoding-api.open-meteo.com/v1/search?name={q}&count=5&language={lang_param}&format=json"
    )
    results = data.get("results") or []
    if not results:
        return None
    if lang_param == "it":
        for r in results:
            if (r.get("country_code") or "").upper() == "IT":
                return (r.get("name") or city, r.get("country") or "IT", r["latitude"], r["longitude"])
    r = results[0]
    return (r.get("name") or city, r.get("country") or "", r["latitude"], r["longitude"])


def _forecast_json(lat: float, lon: float) -> dict:
    return _http_json(
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat}&longitude={lon}"
        "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m"
        "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,precipitation_probability_max"
        "&forecast_days=4&timezone=auto"
    )


def _forecast_text(name: str, country: str, lat: float, lon: float) -> str:
    data = _http_json(
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat}&longitude={lon}"
        "&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m"
        "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,precipitation_probability_max"
        "&forecast_days=4&timezone=Europe/Rome"
    )
    cur = data.get("current") or {}
    daily = data.get("daily") or {}
    lines = [f"LUOGO: {name}{', ' + country if country else ''}"]
    if cur:
        desc = _WMO_CODES_IT.get(int(cur.get("weather_code", -1)), "condizioni variabili")
        lines.append(
            f"ADESSO: {desc}, {cur.get('temperature_2m')}°C (percepiti {cur.get('apparent_temperature')}°C), "
            f"umidità {cur.get('relative_humidity_2m')}%, vento {cur.get('wind_speed_10m')} km/h, "
            f"precipitazioni {cur.get('precipitation')} mm"
        )
    days = daily.get("time") or []
    if days:
        lines.append("PREVISIONI:")
        for i, day in enumerate(days):
            ddesc = _WMO_CODES_IT.get(int((daily.get("weather_code") or ["-1"])[i]), "condizioni variabili")
            pmax = (daily.get("precipitation_probability_max") or [None])[i]
            ptxt = f", probabilità pioggia {pmax}%" if pmax is not None else ""
            lines.append(
                f"- {day}: {ddesc}, max {daily['temperature_2m_max'][i]}°C / min {daily['temperature_2m_min'][i]}°C, "
                f"pioviggine totale {daily['precipitation_sum'][i]} mm{ptxt}"
            )
    return "\n".join(lines)


def get_weather_context(query: str) -> str:
    """Blocco meteo per il prompt; '' se non disponibile."""
    city = extract_city(query)
    candidates = []
    if city and len(city) >= 2:
        candidates.append(city)
        words = city.split()
        if len(words) > 1:
            # Fallback: le stopwords a volte lasciano verbi/pronomi appiccicati
            # ("farà Preganziol"): proviamo le ultime due poi l'ultima parola.
            candidates.append(" ".join(words[-2:]))
            candidates.append(words[-1])
    if not candidates:
        raw = (query or "").strip()
        if raw:
            candidates.append(raw)
    for cand in candidates:
        try:
            placed = _geocode(cand)
        except Exception:
            placed = None
        if not placed:
            continue
        name, country, lat, lon = placed
        try:
            return _forecast_text(name, country, lat, lon)
        except Exception:
            continue
    return ""


def _ensure_weather_cache_table(conn: Any) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS weather_cache (
            cache_key TEXT PRIMARY KEY,
            city TEXT NOT NULL,
            lang TEXT NOT NULL DEFAULT 'en',
            payload_json TEXT NOT NULL,
            fetched_at TEXT NOT NULL
        )"""
    )


def _read_cached_weather(cache_key: str, ttl_seconds: int) -> Optional[Dict[str, Any]]:
    try:
        with database.get_connection() as conn:
            _ensure_weather_cache_table(conn)
            row = conn.execute(
                "SELECT payload_json, fetched_at FROM weather_cache WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
        if not row:
            return None
        fetched_raw = str(row["fetched_at"] or "").strip()
        if not fetched_raw:
            return None
        fetched_dt = datetime.fromisoformat(fetched_raw.replace("Z", "+00:00"))
        if fetched_dt.tzinfo is None:
            fetched_dt = fetched_dt.replace(tzinfo=timezone.utc)
        age_s = (datetime.now(timezone.utc) - fetched_dt).total_seconds()
        if age_s > max(0, int(ttl_seconds)):
            return None
        payload = json.loads(row["payload_json"] or "{}")
        if not isinstance(payload, dict) or not payload.get("available"):
            return None
        out = dict(payload)
        out["cached"] = True
        return out
    except Exception:
        return None


def _write_cached_weather(cache_key: str, city: str, lang: str, payload: Dict[str, Any]) -> None:
    try:
        fetched_at = str(payload.get("fetched_at") or datetime.now(timezone.utc).isoformat())
        with database.get_connection() as conn:
            _ensure_weather_cache_table(conn)
            conn.execute(
                """INSERT INTO weather_cache (cache_key, city, lang, payload_json, fetched_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(cache_key) DO UPDATE SET
                    city = excluded.city,
                    lang = excluded.lang,
                    payload_json = excluded.payload_json,
                    fetched_at = excluded.fetched_at""",
                (cache_key, city, lang, json.dumps(payload, ensure_ascii=False), fetched_at),
            )
            conn.commit()
    except Exception:
        pass


def _build_weather_struct(
    *,
    city_name: str,
    country: str,
    lang: str,
    forecast: Dict[str, Any],
) -> Dict[str, Any]:
    cur = forecast.get("current") or {}
    daily = forecast.get("daily") or {}
    is_it = lang == "it"
    codes_map = _WMO_CODES_IT if is_it else _WMO_CODES_EN

    def _f(v: Any) -> Optional[float]:
        if v is None or v == "":
            return None
        try:
            return float(v)
        except (TypeError, ValueError):
            return None

    def _i(v: Any, default: int = -1) -> int:
        try:
            return int(v)
        except (TypeError, ValueError):
            return default

    wmo_code = _i(cur.get("weather_code"), -1)
    condition_text = codes_map.get(wmo_code, "condizioni variabili" if is_it else "variable conditions")
    temp_c = _f(cur.get("temperature_2m"))
    apparent_c = _f(cur.get("apparent_temperature"))
    humidity_pct = _f(cur.get("relative_humidity_2m"))
    wind_kmh = _f(cur.get("wind_speed_10m"))
    precip_mm = _f(cur.get("precipitation")) or 0.0

    prob_list = daily.get("precipitation_probability_max") or []
    daily_precip_list = daily.get("precipitation_sum") or []
    daily_codes = daily.get("weather_code") or []
    precip_prob_max = _f(prob_list[0]) if prob_list else None
    daily_precip = _f(daily_precip_list[0]) if daily_precip_list else 0.0
    daily_wmo = _i(daily_codes[0], -1) if daily_codes else -1

    is_rain_likely = bool(
        wmo_code in _RAIN_WMO_CODES
        or daily_wmo in _RAIN_WMO_CODES
        or precip_mm >= 0.3
        or (daily_precip is not None and daily_precip >= 1.0)
        or (precip_prob_max is not None and precip_prob_max >= 50.0)
    )
    ref_temp = apparent_c if apparent_c is not None else temp_c
    is_cold = bool(ref_temp is not None and ref_temp <= 11.0)
    is_hot = bool(ref_temp is not None and ref_temp >= 27.0)

    loc_label = f"{city_name}, {country}" if country else city_name
    temp_txt = f"{temp_c:.1f}°C" if temp_c is not None else "N/A"
    if is_it:
        rain_note = f", prob. pioggia {int(precip_prob_max)}%" if precip_prob_max is not None else ""
        summary_text = f"{loc_label}: {condition_text}, {temp_txt}{rain_note}"
    else:
        rain_note = f", rain prob {int(precip_prob_max)}%" if precip_prob_max is not None else ""
        summary_text = f"{loc_label}: {condition_text}, {temp_txt}{rain_note}"

    return {
        "available": True,
        "city": city_name,
        "country": country,
        "lang": lang,
        "weather_code": wmo_code,
        "condition_text": condition_text,
        "temp_c": temp_c,
        "apparent_c": apparent_c,
        "humidity_pct": humidity_pct,
        "wind_kmh": wind_kmh,
        "precip_mm": precip_mm,
        "precip_prob_max": precip_prob_max,
        "is_rain_likely": is_rain_likely,
        "is_cold": is_cold,
        "is_hot": is_hot,
        "summary_text": summary_text,
        "cached": False,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }


def get_weather_struct(
    city: str,
    *,
    lang: str = "en",
    local_only: bool = False,
    ttl_seconds: int = 1800,
) -> Dict[str, Any]:
    """Return structured weather for `city` with SQLite cache and `local_only` guard."""
    clean_city = " ".join((city or "").strip().split())
    norm_lang = "it" if (lang or "en").strip().lower().startswith("it") else "en"
    if not clean_city:
        return {"available": False, "reason": "no_city", "city": "", "cached": False}

    cache_key = f"{clean_city.lower()}:{norm_lang}"
    cached = _read_cached_weather(cache_key, ttl_seconds)
    if cached is not None:
        return cached

    if local_only:
        return {
            "available": False,
            "reason": "local_only",
            "city": clean_city,
            "lang": norm_lang,
            "cached": False,
        }

    try:
        placed = _geocode(clean_city, language=norm_lang)
        if not placed:
            return {
                "available": False,
                "reason": "city_not_found",
                "city": clean_city,
                "lang": norm_lang,
                "cached": False,
            }
        name, country, lat, lon = placed
        forecast = _forecast_json(lat, lon)
        payload = _build_weather_struct(
            city_name=name,
            country=country,
            lang=norm_lang,
            forecast=forecast,
        )
        _write_cached_weather(cache_key, clean_city, norm_lang, payload)
        return payload
    except Exception:
        return {
            "available": False,
            "reason": "weather_unavailable",
            "city": clean_city,
            "lang": norm_lang,
            "cached": False,
        }


if __name__ == "__main__":
    import sys

    q = sys.argv[1] if len(sys.argv) > 1 else "che tempo fa a Preganziolo?"
    print(get_weather_context(q) or "(nessun dato)")
