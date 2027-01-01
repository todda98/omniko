"""Pure-Python RFC-5545 (.ics) parser & serializer for Calendar events."""
from __future__ import annotations

import hashlib
import re
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

try:
    from zoneinfo import ZoneInfo
except Exception:  # pragma: no cover
    ZoneInfo = None  # type: ignore[misc, assignment]

MAX_ICS_BYTES = 1_048_576  # 1 MB
MAX_ICS_VEVENTS = 2000


class IcsPayloadError(ValueError):
    """Raised on invalid or oversized .ics payloads."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def _unfold_lines(raw_text: str) -> List[str]:
    normalized = (raw_text or "").replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.split("\n")
    unfolded: List[str] = []
    for line in lines:
        if (line.startswith(" ") or line.startswith("\t")) and unfolded:
            unfolded[-1] += line[1:]
        else:
            unfolded.append(line)
    return unfolded


def _unescape_text(val: str) -> str:
    # RFC-5545 text unescaping: \\, \n/\N, \;, \,
    out = val.replace("\\N", "\n").replace("\\n", "\n")
    out = out.replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\")
    return out.strip()


def _escape_text(val: str) -> str:
    s = (val or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
    return s.replace("\r\n", "\n").replace("\r", "\n").replace("\n", "\\n")


def _fold_line(line: str) -> str:
    if len(line.encode("utf-8")) <= 75:
        return line
    chunks: List[str] = []
    current = ""
    limit = 75
    for ch in line:
        candidate = current + ch
        if len(candidate.encode("utf-8")) > limit:
            chunks.append(current)
            current = " " + ch
            limit = 75
        else:
            current = candidate
    if current:
        chunks.append(current)
    return "\r\n".join(chunks)


def _split_prop(line: str) -> Tuple[str, Dict[str, str], str]:
    """Parse `NAME;PARAM=VAL:VALUE` respecting quoted parameters."""
    in_quotes = False
    colon_idx = -1
    for i, ch in enumerate(line):
        if ch == '"':
            in_quotes = not in_quotes
        elif ch == ":" and not in_quotes:
            colon_idx = i
            break
    if colon_idx < 0:
        return "", {}, ""
    left = line[:colon_idx]
    value = line[colon_idx + 1 :]
    parts = left.split(";")
    name = parts[0].strip().upper()
    params: Dict[str, str] = {}
    for p in parts[1:]:
        if "=" in p:
            k, v = p.split("=", 1)
            params[k.strip().upper()] = v.strip().strip('"')
    return name, params, value


def _parse_ics_datetime(value: str, params: Dict[str, str]) -> Tuple[str, bool]:
    """Return `(iso_str, all_day)`."""
    raw = (value or "").strip()
    is_date = params.get("VALUE", "").upper() == "DATE" or bool(re.fullmatch(r"\d{8}", raw))
    if is_date:
        m = re.match(r"^(\d{4})(\d{2})(\d{2})", raw)
        if not m:
            raise IcsPayloadError(f"Invalid DATE value: {raw}", status_code=400)
        d = date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        return d.isoformat(), True

    m = re.match(r"^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$", raw)
    if not m:
        # Fallback for ISO-like strings occasionally emitted by tools
        try:
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.isoformat(), False
        except Exception as exc:
            raise IcsPayloadError(f"Invalid DATETIME value: {raw}", status_code=400) from exc

    dt = datetime(
        int(m.group(1)), int(m.group(2)), int(m.group(3)),
        int(m.group(4)), int(m.group(5)), int(m.group(6)),
    )
    if m.group(7) == "Z":
        return dt.replace(tzinfo=timezone.utc).isoformat(), False

    tzid = params.get("TZID", "").strip()
    if tzid and ZoneInfo is not None:
        try:
            dt_tz = dt.replace(tzinfo=ZoneInfo(tzid))
            return dt_tz.isoformat(), False
        except Exception:
            pass
    return dt.replace(tzinfo=timezone.utc).isoformat(), False


def _parse_rrule_freq(rrule_val: str) -> str:
    m = re.search(r"FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)", (rrule_val or "").upper())
    return m.group(1).lower() if m else ""


def _parse_valarm_trigger_minutes(trigger_val: str) -> Optional[int]:
    """Convert RFC-5545 TRIGGER duration like `-PT30M`, `-PT1H`, `-P1D` to minutes."""
    raw = (trigger_val or "").strip().upper()
    m = re.match(r"^-?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$", raw)
    if not m:
        return None
    weeks = int(m.group(1) or 0)
    days = int(m.group(2) or 0)
    hours = int(m.group(3) or 0)
    mins = int(m.group(4) or 0)
    secs = int(m.group(5) or 0)
    total = (weeks * 7 * 1440) + (days * 1440) + (hours * 60) + mins + (1 if secs >= 30 else 0)
    return max(0, min(10080, total))


def _synthesize_uid(summary: str, start_at: str, location: str) -> str:
    digest = hashlib.sha256(f"{summary}|{start_at}|{location}".encode("utf-8")).hexdigest()[:24]
    return f"{digest}@omniko.local"


def parse_ics(ics_text: str) -> List[Dict[str, Any]]:
    """Parse RFC-5545 `.ics` text into normalized event dictionaries."""
    if not ics_text or not ics_text.strip():
        raise IcsPayloadError("Empty .ics payload.", status_code=400)
    byte_len = len(ics_text.encode("utf-8", errors="ignore"))
    if byte_len > MAX_ICS_BYTES:
        raise IcsPayloadError(
            f".ics payload exceeds 1 MB limit ({byte_len} bytes).",
            status_code=413,
        )

    lines = _unfold_lines(ics_text)
    if not any(ln.strip().upper().startswith("BEGIN:VCALENDAR") for ln in lines):
        raise IcsPayloadError("Invalid .ics payload: missing BEGIN:VCALENDAR.", status_code=400)

    events: List[Dict[str, Any]] = []
    cur_event: Optional[Dict[str, Any]] = None
    in_alarm = False
    alarm_trigger: Optional[int] = None

    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            continue
        upper = line.upper()

        if upper == "BEGIN:VEVENT":
            if len(events) >= MAX_ICS_VEVENTS:
                raise IcsPayloadError(
                    f".ics payload exceeds max {MAX_ICS_VEVENTS} VEVENTs.",
                    status_code=400,
                )
            cur_event = {
                "uid": "",
                "title": "",
                "description": "",
                "location": "",
                "start_at": "",
                "end_at": "",
                "all_day": False,
                "recurrence": "",
                "reminder_minutes": 30,
                "category": "general",
                "source": "ics",
            }
            in_alarm = False
            alarm_trigger = None
            continue

        if upper == "END:VEVENT":
            if cur_event is not None:
                if cur_event["start_at"]:
                    if not cur_event["title"]:
                        cur_event["title"] = "(Untitled event)"
                    if not cur_event["uid"]:
                        cur_event["uid"] = _synthesize_uid(
                            cur_event["title"],
                            cur_event["start_at"],
                            cur_event["location"],
                        )
                    events.append(cur_event)
                cur_event = None
            in_alarm = False
            alarm_trigger = None
            continue

        if cur_event is None:
            continue

        if upper == "BEGIN:VALARM":
            in_alarm = True
            alarm_trigger = None
            continue

        if upper == "END:VALARM":
            if in_alarm and alarm_trigger is not None:
                cur_event["reminder_minutes"] = alarm_trigger
            in_alarm = False
            alarm_trigger = None
            continue

        prop_name, params, prop_val = _split_prop(line)
        if not prop_name:
            continue

        if in_alarm:
            if prop_name == "TRIGGER":
                parsed_min = _parse_valarm_trigger_minutes(prop_val)
                if parsed_min is not None:
                    alarm_trigger = parsed_min
            continue

        if prop_name == "UID":
            cur_event["uid"] = prop_val.strip()[:255]
        elif prop_name == "SUMMARY":
            cur_event["title"] = _unescape_text(prop_val)[:200]
        elif prop_name == "DESCRIPTION":
            cur_event["description"] = _unescape_text(prop_val)[:4000]
        elif prop_name == "LOCATION":
            cur_event["location"] = _unescape_text(prop_val)[:300]
        elif prop_name == "DTSTART":
            iso_s, is_all_day = _parse_ics_datetime(prop_val, params)
            cur_event["start_at"] = iso_s
            cur_event["all_day"] = is_all_day
        elif prop_name == "DTEND":
            iso_e, _ = _parse_ics_datetime(prop_val, params)
            cur_event["end_at"] = iso_e
        elif prop_name == "RRULE":
            cur_event["recurrence"] = _parse_rrule_freq(prop_val)
        elif prop_name == "CATEGORIES":
            cats = _unescape_text(prop_val).lower()
            for known in ("work", "fitness", "music", "social", "formal", "travel", "errand"):
                if known in cats:
                    cur_event["category"] = known
                    break

    return events


def _format_ics_dt(iso_str: str, all_day: bool) -> str:
    s = (iso_str or "").strip()
    if all_day:
        return s[:10].replace("-", "")
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        else:
            dt = dt.astimezone(timezone.utc)
        return dt.strftime("%Y%m%dT%H%M%SZ")
    except Exception:
        return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def export_ics(events: List[Dict[str, Any]], *, cal_name: str = "Omniko Calendar") -> str:
    """Serialize calendar events into RFC-5545 `.ics` format."""
    lines: List[str] = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Omniko Personal OS//Calendar//EN",
        "CALSCALE:GREGORIAN",
        f"X-WR-CALNAME:{_escape_text(cal_name)}",
    ]
    now_stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

    for ev in events:
        uid = str(ev.get("uid") or "").strip() or f"{ev.get('id', 'evt')}@omniko.local"
        all_day = bool(ev.get("all_day"))
        start_at = str(ev.get("start_at") or "")
        if not start_at:
            continue
        lines.append("BEGIN:VEVENT")
        lines.append(_fold_line(f"UID:{uid}"))
        lines.append(f"DTSTAMP:{now_stamp}")
        if all_day:
            lines.append(f"DTSTART;VALUE=DATE:{_format_ics_dt(start_at, True)}")
        else:
            lines.append(f"DTSTART:{_format_ics_dt(start_at, False)}")
        end_at = str(ev.get("end_at") or "").strip()
        if end_at:
            if all_day:
                lines.append(f"DTEND;VALUE=DATE:{_format_ics_dt(end_at, True)}")
            else:
                lines.append(f"DTEND:{_format_ics_dt(end_at, False)}")
        lines.append(_fold_line(f"SUMMARY:{_escape_text(str(ev.get('title') or ''))}"))
        if ev.get("description"):
            lines.append(_fold_line(f"DESCRIPTION:{_escape_text(str(ev['description']))}"))
        if ev.get("location"):
            lines.append(_fold_line(f"LOCATION:{_escape_text(str(ev['location']))}"))
        rec = str(ev.get("recurrence") or "").strip().upper()
        if rec in ("DAILY", "WEEKLY", "MONTHLY", "YEARLY"):
            lines.append(f"RRULE:FREQ={rec}")
        rem = int(ev.get("reminder_minutes") or 0)
        if rem > 0:
            lines.append("BEGIN:VALARM")
            lines.append("ACTION:DISPLAY")
            lines.append("DESCRIPTION:Reminder")
            lines.append(f"TRIGGER:-PT{rem}M")
            lines.append("END:VALARM")
        lines.append("END:VEVENT")

    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"
