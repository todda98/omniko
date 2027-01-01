import os
import re
import json
import time
import html
import hashlib
import shutil
import asyncio
import fnmatch
import platform
import subprocess
from datetime import datetime
from pathlib import Path
from typing import Any, AsyncGenerator, Callable, Dict, List, Optional, Tuple

import httpx

import search as web_search_mod
import database
import pro_bridge
import tool_approval

memory_manager = pro_bridge.optional_import("memory_manager")

from pc_agent_intent import (  # noqa: F401 (re-export API storica)
    classify_intent,
    has_pantry_intent,
    is_confirmation_reply,
    is_external_web_query,
    wants_computer_control,
)
from pc_agent_catalog import AGENT_TOOLS, SLASH_COMMANDS, get_slash_commands, resolve_slash_command  # noqa: F401

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent
DEFAULT_CWD = PROJECT_ROOT
WORKSPACE_ROOT = DEFAULT_CWD

HOST_OS = platform.system()  # "Windows", "Linux", "Darwin"
IS_WINDOWS = HOST_OS == "Windows"

MAX_AGENT_STEPS = 80
MAX_OUTPUT_CHARS = 32000
DEFAULT_CMD_TIMEOUT = 60
MAX_CMD_TIMEOUT = 150

_BACKGROUND_TASKS: Dict[str, Dict[str, Any]] = {}
_TASK_SEQ = 0

SKIP_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".gradle",
    ".idea",
}

DANGEROUS_CMD_PATTERNS = [
    r"\bformat\s+[a-z]:",
    r"\bdiskpart\b",
    r"\bbcdedit\b",
    r"\bshutdown\s+/[sr]",
    r"\bshutdown\s+(-h|-r|now)\b",
    r"\brestart-computer\b",
    r"\bstop-computer\b",
    r"\brm\s+-rf\s+/(\s|$|\*)",
    r"\bmkfs(\.[a-z0-9]+)?\b",
    r"\bdd\s+if=.*of=/dev/(sd|nvme|vd|disk)",
    r"\b(rd|rmdir)\s+/s\s+/q\s+[a-z]:\\",
    r"\bdel\s+/[fqsa\s]*[a-z]:\\",
    r"\bremove-item\b.*-recurse.*[a-z]:\\(windows|program files|users)?\b['\"]?\s*$",
    r"\bcipher\s+/w:",
]

# Blocklist HARDCODATA e invalicabile (spec Fase 1.1): formattazione dischi,
# wipe partizioni, modifica bootloader, scritture raw su device. Sempre attiva,
# anche quando l'utente sceglie access_level = "full".
HARD_BLOCKED_CMD_PATTERNS = [
    r"\bformat\s+[a-z]:",
    r"\bdiskpart\b",
    r"\bbcdedit\b",
    r"\bmkfs(\.[a-z0-9]+)?\b",
    r"\bwipefs\b",
    r"\bdd\s+if=.*of=/dev/(sd|nvme|vd|xvd|hd|disk)",
    r"\bformat-volume\b",
    r"\bclear-disk\b",
    r"\bremove-all-partitions\b",
    r"\bset-boot\b.*-f",
]

# Radici "scratch" dove l'agente può scrivere/cancellare senza approvazione umana.
SCRATCH_ROOTS = [
    PROJECT_ROOT / "scratch",
    BACKEND_DIR / "media" / "scratch",
]

# Tool che richiedono sempre l'approvazione umana (human-in-the-loop).
ALWAYS_APPROVAL_TOOLS = {"run_command", "computer_control", "email_send_message", "google_calendar_create_event", "calendar_create_event", "program_factory_create", "program_factory_write_files"}

_SAFE_DEV_CMD_RE = re.compile(
    r"^\s*(?:(?:python|python3|py|pytest|node|npm(?:\.cmd)?|npx(?:\.cmd)?|git\s+(?:status|diff|log|branch|show)|"
    r"get-childitem|get-content|select-string|dir|ls|type|cat|where|which)\b|"
    r"(?:powershell|pwsh)(?:\.exe)?\s+|\$[a-z_][a-z0-9_]*\s*=)",
    re.IGNORECASE,
)
_DESTRUCTIVE_SHELL_RE = re.compile(
    r"\b(rm|rmdir|remove-item|del|erase|format|shutdown|restart-computer|stop-process|taskkill|"
    r"git\s+(?:push|reset\s+--hard|clean\s+-f)|reg\s+(?:add|delete)|netsh|sc\s+(?:stop|delete)|"
    r"invoke-expression|iex|set-executionpolicy|chmod|chown|mkfs|dd)\b",
    re.IGNORECASE,
)
# Strumenti che possono uscire dalla macchina o delegare ad altri motori:
# con `local_only` attivo non vengono mai esposti al modello.
LOCAL_ONLY_BLOCKED_TOOLS = {
    "web_search",
    "fetch_url",
    "browser_inspect",
    "computer_control",
    "run_command",
    "network_security_audit",
    "email_list_messages",
    "email_read_message",
    "email_send_message",
    "google_calendar_list_events",
    "google_calendar_create_event",
    "ask_agent",
    "delegate_subagent",
    "manage_task",
}
# Tool mutativi su file: approvazione richiesta solo fuori dalle scratch root.
FILE_MUTATION_TOOLS = {"write_file", "edit_file", "apply_patch", "delete_path", "make_dir", "rename_file"}


def _get_trusted_folders() -> List[Path]:
    """Legge le cartelle fidate (settings `trusted_folders`, separate da `;` o lista JSON)."""
    out: List[Path] = []
    try:
        raw = str(database.get_settings().get("trusted_folders") or "").strip()
    except Exception:
        raw = ""
    if not raw:
        return out
    items: List[str] = []
    if raw.startswith("["):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                items = [str(x).strip() for x in parsed if str(x).strip()]
        except Exception:
            items = []
    else:
        items = [x.strip() for x in raw.split(";") if x.strip()]
    for item in items:
        try:
            out.append(Path(item).expanduser().resolve())
        except OSError:
            continue
    return out


def _is_trusted_folder_path(target: Path) -> bool:
    try:
        resolved = target.resolve()
    except OSError:
        return False
    for tf in _get_trusted_folders():
        try:
            resolved.relative_to(tf)
            return True
        except ValueError:
            continue
    return False

# --- Phase 2.1: Safe Filesystem (read-before-edit tracking per sessione) ---
_SESSION_FILE_SNAPSHOTS: Dict[str, Dict[str, Tuple[int, str]]] = {}

# --- Phase 2.4: Persistent Shell state per sessione (cwd + env) ---
_PERSISTENT_SHELL_STATE: Dict[str, Dict[str, Any]] = {}


def _file_snapshot(target: Path) -> Optional[Tuple[int, str]]:
    try:
        st = target.stat()
        digest = hashlib.sha256(target.read_bytes()).hexdigest()
        return (int(st.st_mtime_ns), digest)
    except Exception:
        return None


def _record_file_snapshot(conv_id: str, target: Path) -> None:
    if not conv_id:
        return
    snap = _file_snapshot(target)
    if snap is not None:
        _SESSION_FILE_SNAPSHOTS.setdefault(conv_id, {})[str(target.resolve())] = snap


def _check_file_staleness(conv_id: str, target: Path) -> Optional[str]:
    """Verifica che il file non sia cambiato esternamente dall'ultima read_file nella stessa sessione."""
    if not conv_id or not target.exists():
        return None
    sess_map = _SESSION_FILE_SNAPSHOTS.get(conv_id) or {}
    key = str(target.resolve())
    prev = sess_map.get(key)
    if prev is None:
        return None
    cur = _file_snapshot(target)
    if cur is None:
        return None
    if cur[0] != prev[0] and cur[1] != prev[1]:
        return (
            f"ERROR: Il file `{target}` è stato modificato esternamente dopo l'ultima `read_file` "
            f"(mtime/hash cambiati). Rileggilo con `read_file` prima di applicare modifiche per evitare sovrascritture."
        )
    return None


def _normalize_tool_signature(name: str, args: Any) -> str:
    """Normalizza argomenti (spazi, ordine chiavi, stringhe ridondanti) per rilevare near-duplicate."""
    def _norm(v: Any) -> Any:
        if isinstance(v, str):
            return re.sub(r"\s+", " ", v).strip()
        if isinstance(v, dict):
            return {k: _norm(val) for k, val in sorted(v.items()) if val not in (None, "")}
        if isinstance(v, list):
            return [_norm(x) for x in v]
        return v

    return f"{name}:{json.dumps(_norm(args if isinstance(args, dict) else {}), sort_keys=True, ensure_ascii=False)}"


def _detect_alternating_cycle(recent_sigs: List[str]) -> bool:
    """Rileva cicli alternati A -> B -> A -> B sugli ultimi 4 tool call."""
    if len(recent_sigs) < 4:
        return False
    a1, b1, a2, b2 = recent_sigs[-4:]
    return a1 == a2 and b1 == b2 and a1 != b1


def _drain_completed_bg_tasks() -> List[Dict[str, Any]]:
    """Restituisce i background task terminati non ancora notificati al loop agente."""
    completed: List[Dict[str, Any]] = []
    for tid, entry in list(_BACKGROUND_TASKS.items()):
        if entry.get("delivered"):
            continue
        info = _refresh_task_entry(entry)
        if not info.get("running"):
            entry["delivered"] = True
            completed.append({
                "task_id": tid,
                "command": entry.get("command", ""),
                "exit_code": info.get("exit_code"),
                "tail": str(info.get("tail") or "")[-1200:],
            })
    return completed


def get_host_shell_info() -> Dict[str, str]:
    if IS_WINDOWS:
        pwsh = shutil.which("pwsh")
        ps = shutil.which("powershell.exe") or shutil.which("powershell")
        return {
            "os": HOST_OS,
            "release": platform.release(),
            "arch": platform.machine(),
            "shell": "PowerShell" if (pwsh or ps) else "cmd",
            "shell_bin": pwsh or ps or "cmd.exe",
        }
    shell_bin = shutil.which("bash") or os.environ.get("SHELL") or "/bin/sh"
    return {
        "os": HOST_OS,
        "release": platform.release(),
        "arch": platform.machine(),
        "shell": Path(shell_bin).name,
        "shell_bin": shell_bin,
    }


def _truncate(text: str, limit: int = MAX_OUTPUT_CHARS) -> str:
    if len(text) <= limit:
        return text
    head = text[: limit - 250]
    return f"{head}\n... [TRUNCATED: {len(text) - len(head)} chars omitted]"


def _resolve_path(raw_path: str, base_dir: Path = DEFAULT_CWD) -> Path:
    cleaned = os.path.expanduser((raw_path or ".").strip().strip('"').strip("'"))
    p = Path(cleaned)
    if not p.is_absolute():
        p = base_dir / p
    return p.resolve()


def _is_protected_system_path(path: Path, access_level: str = "standard") -> bool:
    if access_level == "full":
        return False
    norm = str(path).lower().replace("\\", "/")
    if IS_WINDOWS:
        return norm.startswith("c:/windows/") or norm == "c:/windows"
    protected_prefixes = ("/system/", "/bin/", "/sbin/", "/usr/bin/", "/usr/sbin/", "/boot/", "/dev/")
    return norm in ("/", "/system", "/bin", "/sbin", "/boot") or any(norm.startswith(p) for p in protected_prefixes)


def _is_dangerous_command(cmd: str, access_level: str = "standard") -> Optional[str]:
    lower = cmd.lower()
    # Blocklist hard-coded: sempre attiva, anche in modalita "full".
    for pat in HARD_BLOCKED_CMD_PATTERNS:
        if re.search(pat, lower):
            return f"Blocked command matching `{pat}` (hard blocklist: enforced in every access level)"
    if access_level == "full":
        return None
    for pat in DANGEROUS_CMD_PATTERNS:
        if re.search(pat, lower):
            return f"Blocked dangerous command matching `{pat}` in {access_level} mode (enable Full Access in Settings to override)"
    return None


def _is_scratch_path(path: Path) -> bool:
    norm = str(path).lower().replace("\\", "/")
    for root in SCRATCH_ROOTS:
        r = str(root).lower().replace("\\", "/")
        if norm == r or norm.startswith(r + "/"):
            return True
    return False


def _sandbox_allows_path(path: Path, access_level: str = "standard") -> bool:
    """In sandbox mode le scritture/cancellazioni restano dentro DEFAULT_CWD."""
    if access_level != "sandbox":
        return True
    norm = str(path).lower().replace("\\", "/")
    root = str(DEFAULT_CWD).lower().replace("\\", "/")
    return norm == root or norm.startswith(root + "/")


def _is_safe_dev_command(cmd: str) -> bool:
    s = (cmd or "").strip()
    if not s or len(s) > 1200:
        return False
    if _is_dangerous_command(s, access_level="standard"):
        return False
    if _DESTRUCTIVE_SHELL_RE.search(s):
        return False
    return bool(_SAFE_DEV_CMD_RE.match(s))


def _patch_targets_only_scratch(patch_text: str) -> bool:
    paths = re.findall(r"^\*\*\*\s+(?:Update|Add|Delete)\s+File:\s*(.+)$", patch_text or "", re.MULTILINE)
    if not paths:
        return False
    return all(_is_scratch_path(_resolve_path(p.strip())) for p in paths)


def _requires_human_approval(name: str, args: Dict[str, Any], skip_approval: bool = False, owner_id: str = "default") -> bool:
    if skip_approval:
        return False
    # Sicurezza hardware fisica: avviare una stampa 3D reale (riscaldamento ugello/piatto) richiede sempre conferma esplicita.
    if name == "cad_slice_or_print" and str((args or {}).get("action") or "").lower() == "upload_and_print":
        return True
    if name == "run_command":
        cmd = str((args or {}).get("command") or "")
        if _is_safe_dev_command(cmd):
            return False
        return True
    if name in ALWAYS_APPROVAL_TOOLS:
        return True
    if name in FILE_MUTATION_TOOLS:
        if name == "apply_patch" and not (args or {}).get("path"):
            return not _patch_targets_only_scratch(str((args or {}).get("patch") or ""))
        if name == "rename_file":
            src_raw = str((args or {}).get("src_path") or "").strip()
            dst_raw = str((args or {}).get("dst_path") or "").strip()
            src = _resolve_path(src_raw) if src_raw else _resolve_path(".")
            if dst_raw and os.sep not in dst_raw and "/" not in dst_raw and "\\" not in dst_raw:
                dst = src.parent / dst_raw
            else:
                dst = _resolve_path(dst_raw) if dst_raw else src
            src_ok = _is_scratch_path(src) or _is_trusted_folder_path(src)
            dst_ok = _is_scratch_path(dst) or _is_trusted_folder_path(dst)
            return not (src_ok and dst_ok)
        target = _resolve_path(str(args.get("path", ".")))
        if name != "delete_path" and _is_trusted_folder_path(target):
            return False
        return not _is_scratch_path(target)
    try:
        import mcp_client
        if name == "mcp_call_tool":
            # In modalita' lazy il tool MCP reale e' dentro gli argomenti del wrapper:
            # l'approvazione deve seguire il tool invocato, non il wrapper.
            inner = args.get("tool_name") if isinstance(args, dict) else ""
            if isinstance(inner, str) and inner.strip():
                return mcp_client.requires_approval_for_mcp_tool(inner.strip(), owner_id=owner_id)
            return False
        if mcp_client.is_mcp_tool_name(name):
            return mcp_client.requires_approval_for_mcp_tool(name, owner_id=owner_id)
    except Exception:
        pass
    return False


def _build_shell_argv(command: str) -> List[str]:
    shell_info = get_host_shell_info()
    shell_bin = shell_info["shell_bin"]
    if IS_WINDOWS and ("powershell" in shell_bin.lower() or shell_bin.lower().endswith("pwsh.exe")):
        wrapped = (
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; "
            "$OutputEncoding = [System.Text.Encoding]::UTF8; "
            f"{command}"
        )
        return [shell_bin, "-NoProfile", "-NonInteractive", "-Command", wrapped]
    if IS_WINDOWS:
        return ["cmd.exe", "/c", command]
    flag = "-lc" if shell_bin.endswith("bash") else "-c"
    return [shell_bin, flag, command]


def _run_shell_sync(
    command: str,
    cwd: Path,
    timeout_sec: int,
    stdout_limit: int = MAX_OUTPUT_CHARS // 2,
) -> Dict[str, Any]:
    timeout = max(1, min(int(timeout_sec or DEFAULT_CMD_TIMEOUT), MAX_CMD_TIMEOUT))
    work_dir = str(cwd if cwd.exists() else DEFAULT_CWD)
    cmd_argv = _build_shell_argv(command)

    _noca = pro_bridge.optional_import("pc_noca_layer")
    scrubbed_env = (
        _noca.scrub_subprocess_env()
        if _noca is not None
        else {
            k: v
            for k, v in os.environ.items()
            if not any(s in k.upper() for s in ("API_KEY", "SECRET", "TOKEN", "PASSWORD", "CREDENTIAL"))
        }
    )

    proc = subprocess.run(
        cmd_argv,
        cwd=work_dir,
        env=scrubbed_env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )
    return {
        "exit_code": proc.returncode,
        "stdout": _truncate((proc.stdout or "").strip(), stdout_limit),
        "stderr": _truncate((proc.stderr or "").strip(), MAX_OUTPUT_CHARS // 3),
    }


def _tail_text(path: Path, max_lines: int = 50) -> str:
    if not path.exists():
        return ""
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        return _truncate("\n".join(lines[-max_lines:]), 4000)
    except OSError:
        return ""


def _refresh_task_entry(entry: Dict[str, Any]) -> Dict[str, Any]:
    proc = entry["proc"]
    rc = proc.poll()
    return {
        "task_id": entry["task_id"],
        "pid": proc.pid,
        "command": entry["command"],
        "cwd": entry["cwd"],
        "started_at": entry["started_at"],
        "running": rc is None,
        "exit_code": rc,
        "log_path": str(entry["log_path"]),
        "tail": _tail_text(entry["log_path"], 40),
    }


def list_background_tasks() -> List[Dict[str, Any]]:
    tasks = [_refresh_task_entry(v) for v in _BACKGROUND_TASKS.values()]
    try:
        import pc_computer_agent

        info = pc_computer_agent.get_active_run_info()
        if info:
            tasks.append({
                "task_id": "computer_control",
                "pid": None,
                "command": f"computer_control: {info.get('goal', '')[:120]}",
                "cwd": str(pc_computer_agent.SCRATCH_DIR),
                "started_at": info.get("started_at") or "",
                "running": True,
                "exit_code": None,
                "log_path": info.get("run_dir") or "",
                "tail": str(info.get("progress") or ""),
            })
    except Exception:
        pass
    return tasks


def kill_background_task(task_id: str) -> Dict[str, Any]:
    if task_id == "computer_control":
        import pc_computer_agent

        info = pc_computer_agent.get_active_run_info()
        if not info:
            raise KeyError(f"Task '{task_id}' non trovato")
        pc_computer_agent.request_stop()
        return {
            "task_id": "computer_control",
            "pid": None,
            "command": f"computer_control: {info.get('goal', '')[:120]}",
            "cwd": str(pc_computer_agent.SCRATCH_DIR),
            "started_at": info.get("started_at") or "",
            "running": False,
            "exit_code": None,
            "log_path": info.get("run_dir") or "",
            "tail": "STOP richiesto dall'utente",
        }
    entry = _BACKGROUND_TASKS.get(task_id)
    if not entry:
        raise KeyError(f"Task '{task_id}' non trovato")
    proc = entry["proc"]
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
    try:
        entry["log_handle"].close()
    except Exception:
        pass
    return _refresh_task_entry(entry)


def _tool_list_dir(path: str = ".") -> str:
    target = _resolve_path(path)
    if not target.exists():
        return f"ERROR: Directory not found: {target}"
    if not target.is_dir():
        return f"ERROR: Not a directory: {target}"
    entries: List[str] = []
    try:
        items = sorted(target.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))
        for idx, item in enumerate(items):
            if idx >= 150:
                entries.append(f"... [{len(items) - 150} more entries]")
                break
            if item.is_dir():
                entries.append(f"[DIR]  {item.name}/")
            else:
                try:
                    size = item.stat().st_size
                except OSError:
                    size = 0
                entries.append(f"[FILE] {item.name} ({size} B)")
    except PermissionError:
        return f"ERROR: Permission denied reading {target}"
    return f"Directory: {target}\n" + ("\n".join(entries) if entries else "(empty)")


def _tool_read_file(path: str, start_line: int = 1, end_line: int = 400, conv_id: str = "") -> str:
    target = _resolve_path(path)
    if not target.exists():
        return f"ERROR: File not found: {target}"
    if not target.is_file():
        return f"ERROR: Not a regular file: {target}"
    _record_file_snapshot(conv_id, target)
    start = max(1, int(start_line or 1))
    end = max(start, min(int(end_line or (start + 399)), start + 549))
    try:
        with open(target, "r", encoding="utf-8", errors="replace") as f:
            lines = f.readlines()
    except Exception as exc:
        return f"ERROR: reading {target}: {exc}"

    total = len(lines)
    if total == 0:
        return f"File: {target} (0 lines, empty)"
    slice_lines = lines[start - 1 : end]
    formatted = [f"L{start + i}: {line.rstrip()}" for i, line in enumerate(slice_lines)]
    header = f"File: {target} (lines {start}-{min(end, total)} of {total})"
    footer = (
        f"\n[NOTA: restano {total - end} righe oltre L{end}. Per file grandi usa `grep_search` per saltare direttamente alla funzione cercata.]"
        if total > end
        else ""
    )
    return _truncate(header + "\n" + "\n".join(formatted) + footer)


def _tool_grep_search(pattern: str, path: str = ".", glob: str = "*", max_results: int = 40) -> str:
    root = _resolve_path(path)
    if not root.exists():
        return f"ERROR: Path not found: {root}"
    try:
        regex = re.compile(pattern, re.IGNORECASE)
    except re.error:
        regex = re.compile(re.escape(pattern), re.IGNORECASE)

    cap = max(1, min(int(max_results or 40), 100))
    matches: List[str] = []

    files_to_scan: List[Path] = []
    if root.is_file():
        files_to_scan.append(root)
    else:
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
            for fname in filenames:
                if glob and glob != "*" and not fnmatch.fnmatch(fname, glob):
                    continue
                fpath = Path(dirpath) / fname
                try:
                    if fpath.stat().st_size > 1_500_000:
                        continue
                except OSError:
                    continue
                files_to_scan.append(fpath)
                if len(files_to_scan) >= 2500:
                    break
            if len(files_to_scan) >= 2500:
                break

    for fpath in files_to_scan:
        try:
            with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                for lineno, line in enumerate(f, start=1):
                    if regex.search(line):
                        rel = os.path.relpath(fpath, root) if root.is_dir() else fpath.name
                        matches.append(f"{rel}:{lineno}: {line.strip()[:220]}")
                        if len(matches) >= cap:
                            return _truncate(
                                f"Matches ({len(matches)}, limit reached) in {root}:\n" + "\n".join(matches)
                            )
        except OSError:
            continue

    if not matches:
        return f"No matches found for `{pattern}` in {root}."
    return _truncate(f"Matches ({len(matches)}) in {root}:\n" + "\n".join(matches))


def _tool_write_file(
    path: str,
    content: str,
    access_level: str = "standard",
    conv_id: str = "",
    append: bool = False,
) -> str:
    target = _resolve_path(path)
    if not _sandbox_allows_path(target, access_level):
        return f"ERROR: Refusing write to `{target}` outside the sandbox root ({DEFAULT_CWD})."
    if _is_protected_system_path(target, access_level):
        return f"ERROR: Refusing write to protected OS path `{target}` in standard mode."
    if not append:
        stale_err = _check_file_staleness(conv_id, target)
        if stale_err:
            return stale_err
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        existed = target.exists()
        mode = "a" if (append and existed) else "w"
        with open(target, mode, encoding="utf-8", newline="\n") as f:
            f.write(content)
        _record_file_snapshot(conv_id, target)
        if append and existed:
            action = "Appended to"
        else:
            action = "Overwrote" if existed else "Created"
        return f"{action} {target} ({len(content)} chars, {content.count(chr(10)) + 1} lines)."
    except Exception as exc:
        return f"ERROR: writing {target}: {exc}"


def _tool_make_dir(path: str, access_level: str = "standard") -> str:
    target = _resolve_path(path)
    if not _sandbox_allows_path(target, access_level):
        return f"ERROR: Refusing mkdir `{target}` outside the sandbox root ({DEFAULT_CWD})."
    if _is_protected_system_path(target, access_level):
        return f"ERROR: Refusing mkdir on protected OS path `{target}` in standard mode."
    try:
        existed = target.exists()
        target.mkdir(parents=True, exist_ok=True)
        return f"{'Directory already exists' if existed else 'Created directory'}: {target}"
    except Exception as exc:
        return f"ERROR: creating directory {target}: {exc}"


def _tool_rename_file(src_path: str, dst_path: str, overwrite: bool = False, access_level: str = "standard") -> str:
    src = _resolve_path(src_path)
    dst_raw = (dst_path or "").strip()
    if not dst_raw:
        return "ERROR: Destination path/name is required."
    # If dst_path is just a filename (no separators), keep it in the same parent folder as src
    if os.sep not in dst_raw and "/" not in dst_raw and "\\" not in dst_raw:
        dst = src.parent / dst_raw
    else:
        dst = _resolve_path(dst_raw)
    if not _sandbox_allows_path(src, access_level) or not _sandbox_allows_path(dst, access_level):
        return f"ERROR: Refusing rename outside the sandbox root ({DEFAULT_CWD})."
    if _is_protected_system_path(src, access_level) or _is_protected_system_path(dst, access_level):
        return "ERROR: Refusing rename on protected OS path in standard mode."
    if not src.exists():
        return f"ERROR: Source not found: {src}"
    if dst.exists() and dst.resolve() != src.resolve() and not overwrite:
        return f"ERROR: Destination already exists: {dst} (pass overwrite=true only if intended)."
    try:
        dst.parent.mkdir(parents=True, exist_ok=True)
        src.rename(dst)
        return f"Renamed: {src.name} -> {dst}"
    except Exception as exc:
        return f"ERROR: renaming {src} -> {dst}: {exc}"


def _tool_read_pdf_text(path: str, start_page: int = 1, max_pages: int = 15) -> str:
    target = _resolve_path(path)
    if not target.exists():
        return f"ERROR: PDF not found: {target}"
    if not target.is_file():
        return f"ERROR: Not a file: {target}"
    if target.suffix.lower() != ".pdf":
        return f"ERROR: Not a .pdf file: {target}"
    try:
        from pypdf import PdfReader
    except Exception as exc:
        return f"ERROR: pypdf unavailable: {exc}"
    try:
        reader = PdfReader(str(target))
        total_pages = len(reader.pages)
        if total_pages == 0:
            return f"PDF: {target} (0 pages)"
        start_idx = max(0, int(start_page or 1) - 1)
        limit = max(1, min(int(max_pages or 15), 40))
        end_idx = min(total_pages, start_idx + limit)
        chunks: List[str] = []
        total_chars = 0
        for i in range(start_idx, end_idx):
            txt = (reader.pages[i].extract_text() or "").strip()
            if txt:
                chunks.append(f"--- Page {i + 1}/{total_pages} ---\n{txt}")
                total_chars += len(txt)
            if total_chars >= 24000:
                chunks.append(f"... [truncated at 24000 chars, stopped at page {i + 1}/{total_pages}]")
                break
        if not chunks:
            return (
                f"PDF: {target} ({total_pages} pages) — NO selectable text found "
                "(likely a scanned image PDF; render/convert pages to image or ask the user to provide photos for OCR/vision_describe)."
            )
        header = f"PDF: {target} ({total_pages} pages, read {start_idx + 1}-{end_idx})\n"
        return (header + "\n\n".join(chunks))[:26000]
    except Exception as exc:
        return f"ERROR: reading PDF {target}: {exc}"


def _tool_extract_documents(folder: str, out_json: str = "", lang: str = "it-IT") -> str:
    """Estrazione deterministica batch offline (pypdf + Windows OCR it-IT) tramite la skill pdf-scan-reader."""
    import sys as _sys
    target = _resolve_path(folder)
    if not target.exists() or not target.is_dir():
        return f"ERROR: Directory not found: {target}"
    script_path = PROJECT_ROOT / "backend" / "extensions" / "skills" / "pdf-scan-reader" / "scripts" / "extract_documents.py"
    if not script_path.is_file():
        return f"ERROR: pdf-scan-reader script not found: {script_path}"
    out_path = _resolve_path(out_json) if (out_json or "").strip() else (target.parent / "extracted_reports.json")
    try:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        res = subprocess.run(
            [_sys.executable, str(script_path), str(target), "--out", str(out_path), "--lang", str(lang or "it-IT")],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=240,
            cwd=str(script_path.parent),
        )
        if res.returncode != 0:
            return f"ERROR: extract_documents failed (exit={res.returncode}): {(res.stderr or res.stdout)[-1000:]}"
        data = json.loads(out_path.read_text(encoding="utf-8"))
        summary = data.get("summary") or {}
        lines = [
            f"EXTRACT_OK folder={target}",
            f"JSON={out_path}",
            f"SUMMARY: total={summary.get('total_files', 0)} pdf={summary.get('pdf_count', 0)} images={summary.get('image_count', 0)} ok={summary.get('ok_count', 0)} duplicates={summary.get('duplicate_count', 0)} errors={summary.get('error_count', 0)}",
            "",
            "RECORDS (compact verified digest):",
        ]
        for r in sorted(data.get("records") or [], key=lambda x: (x.get("date") or "9999", x.get("file") or "")):
            tag = f"[{r.get('kind')}] {r.get('date') or 'NO_DATE'} | {r.get('file')}"
            if r.get("duplicate_of"):
                tag += f" (DUP_OF={r['duplicate_of']})"
            if not r.get("ok"):
                tag += f" (ERR={r.get('error')})"
            lines.append(tag)
            for m in (r.get("abnormal_metrics") or [])[:12]:
                lines.append(f"  ABN {m['status']}: {m['name']} = {m['value_str']} {m['unit']} (rif: {m['range']})")
            for q in (r.get("qualitative_lines") or [])[:3]:
                lines.append(f"  TXT: {q[:140]}")
        return _truncate("\n".join(lines), 18000)
    except Exception as exc:
        return f"ERROR: extract_documents exception: {exc}"


def _tool_edit_file(path: str, target_text: str, replacement: str, access_level: str = "standard", conv_id: str = "") -> str:
    target = _resolve_path(path)
    if not _sandbox_allows_path(target, access_level):
        return f"ERROR: Refusing edit on `{target}` outside the sandbox root ({DEFAULT_CWD})."
    if _is_protected_system_path(target, access_level):
        return f"ERROR: Refusing edit on protected OS path `{target}` in standard mode."
    if not target.exists() or not target.is_file():
        return f"ERROR: File not found: {target}"
    stale_err = _check_file_staleness(conv_id, target)
    if stale_err:
        return stale_err
    try:
        original = target.read_text(encoding="utf-8", errors="replace")
    except Exception as exc:
        return f"ERROR: reading {target}: {exc}"

    count = original.count(target_text)
    if count == 0:
        return f"ERROR: Target text not found in {target}. Verify exact lines with read_file first."
    if count > 1:
        return f"ERROR: Target text matched {count} times in {target}. Provide more surrounding context so it matches once."

    updated = original.replace(target_text, replacement, 1)
    try:
        target.write_text(updated, encoding="utf-8", newline="\n")
        _record_file_snapshot(conv_id, target)
        return f"Updated {target} (1 replacement applied cleanly)."
    except Exception as exc:
        return f"ERROR saving {target}: {exc}"


def _tool_apply_patch(edits: List[Dict[str, Any]], access_level: str = "standard", conv_id: str = "") -> str:
    """Applica atomicamente più hunk multi-file: valida tutti in memoria prima di scrivere su disco."""
    if not isinstance(edits, list) or not edits:
        return "ERROR: `edits` deve essere una lista non vuota di {path, target, replacement}."
    staged_buffers: Dict[Path, str] = {}
    applied_counts: Dict[Path, int] = {}

    for idx, item in enumerate(edits, 1):
        if not isinstance(item, dict):
            return f"ERROR: Edit #{idx} non valido."
        raw_p = str(item.get("path") or "").strip()
        tgt = str(item.get("target") or "")
        rep = str(item.get("replacement") or "")
        if not raw_p or not tgt:
            return f"ERROR: Edit #{idx} richiede `path` e `target` non vuoti."
        target_path = _resolve_path(raw_p)
        if not _sandbox_allows_path(target_path, access_level):
            return f"ERROR: Refusing patch on `{target_path}` outside sandbox root ({DEFAULT_CWD})."
        if _is_protected_system_path(target_path, access_level):
            return f"ERROR: Refusing patch on protected OS path `{target_path}`."
        if not target_path.exists() or not target_path.is_file():
            return f"ERROR: File not found for edit #{idx}: {target_path}"
        if target_path not in staged_buffers:
            stale_err = _check_file_staleness(conv_id, target_path)
            if stale_err:
                return stale_err
            try:
                staged_buffers[target_path] = target_path.read_text(encoding="utf-8", errors="replace")
            except Exception as exc:
                return f"ERROR reading {target_path}: {exc}"

        buf = staged_buffers[target_path]
        cnt = buf.count(tgt)
        if cnt == 0:
            return f"ERROR: Patch annullata atomicamente — edit #{idx} target non trovato in {target_path}."
        if cnt > 1:
            return f"ERROR: Patch annullata atomicamente — edit #{idx} target trovato {cnt} volte in {target_path} (serve contesto univoco)."
        staged_buffers[target_path] = buf.replace(tgt, rep, 1)
        applied_counts[target_path] = applied_counts.get(target_path, 0) + 1

    # Commit fase: tutti gli hunk sono validi
    written: List[str] = []
    try:
        for fpath, content in staged_buffers.items():
            fpath.write_text(content, encoding="utf-8", newline="\n")
            _record_file_snapshot(conv_id, fpath)
            written.append(f"{fpath} ({applied_counts[fpath]} hunk)")
    except Exception as exc:
        return f"ERROR during atomic patch commit: {exc}"
    return "Atomic patch applied cleanly to: " + ", ".join(written)


def _tool_delete_path(path: str, access_level: str = "standard") -> str:
    target = _resolve_path(path)
    if not _sandbox_allows_path(target, access_level):
        return f"ERROR: Refusing delete on `{target}` outside the sandbox root ({DEFAULT_CWD})."
    if _is_protected_system_path(target, access_level):
        return f"ERROR: Refusing delete on protected OS path `{target}` in standard mode."
    if not target.exists():
        return f"ERROR: Path not found: {target}"
    try:
        if target.is_file() or target.is_symlink():
            target.unlink()
            return f"Deleted file: {target}"
        if target.is_dir():
            if access_level == "full":
                shutil.rmtree(target)
                return f"Recursively deleted directory: {target}"
            target.rmdir()
            return f"Deleted empty directory: {target} (non-empty dirs require Full Access or explicit shell)"
    except Exception as exc:
        return f"ERROR deleting {target}: {exc}"
    return f"ERROR: Unsupported path type: {target}"


def _tool_run_command(
    command: str,
    cwd: str = "",
    timeout_sec: int = DEFAULT_CMD_TIMEOUT,
    access_level: str = "standard",
    background: bool = False,
    persistent: bool = False,
    conv_id: str = "",
) -> str:
    global _TASK_SEQ
    if not (command or "").strip():
        return "ERROR: Empty command."
    danger = _is_dangerous_command(command, access_level)
    if danger:
        return f"ERROR: {danger}"
    shell_key = conv_id or "__default_shell__"
    pers_state = _PERSISTENT_SHELL_STATE.setdefault(shell_key, {"cwd": str(DEFAULT_CWD), "env": {}})
    if cwd:
        work_dir = _resolve_path(cwd)
    elif persistent and pers_state.get("cwd") and Path(str(pers_state["cwd"])).is_dir():
        work_dir = Path(str(pers_state["cwd"]))
    else:
        work_dir = DEFAULT_CWD
    if access_level == "sandbox":
        # Sandbox: la shell resta agganciata alla root del progetto, ignorare cwd esterni.
        work_dir = DEFAULT_CWD
    if background:
        _TASK_SEQ += 1
        task_id = f"bg_{_TASK_SEQ}"
        logs_dir = DEFAULT_CWD / "scratch" / "_task_logs"
        logs_dir.mkdir(parents=True, exist_ok=True)
        log_path = logs_dir / f"{task_id}.log"
        log_fh = open(log_path, "w", encoding="utf-8", errors="replace")
        try:
            proc = subprocess.Popen(
                _build_shell_argv(command),
                cwd=str(work_dir if work_dir.exists() else DEFAULT_CWD),
                stdout=log_fh,
                stderr=subprocess.STDOUT,
                text=True,
            )
            time.sleep(0.5)
            _BACKGROUND_TASKS[task_id] = {
                "task_id": task_id,
                "proc": proc,
                "command": command.strip(),
                "cwd": str(work_dir),
                "started_at": datetime.now().isoformat(timespec="seconds"),
                "log_path": log_path,
                "log_handle": log_fh,
                "delivered": False,
            }
            info = _refresh_task_entry(_BACKGROUND_TASKS[task_id])
            return json.dumps({
                "status": "running" if info["running"] else "exited",
                "task_id": task_id,
                "pid": info["pid"],
                "exit_code": info["exit_code"],
                "log_path": str(log_path),
                "initial_output": info["tail"],
            }, ensure_ascii=False, indent=2)
        except Exception as exc:
            try:
                log_fh.close()
            except Exception:
                pass
            return f"ERROR launching background task: {exc}"
    try:
        effective_cmd = command
        cwd_marker = "__OMNI_CWD_MARKER__="
        if persistent and access_level != "sandbox":
            if IS_WINDOWS:
                effective_cmd = f"{command}; Write-Output ('{cwd_marker}' + (Get-Location).Path)"
            else:
                effective_cmd = f"{command}; printf '\\n{cwd_marker}%s\\n' \"$PWD\""
        res = _run_shell_sync(effective_cmd, work_dir, timeout_sec, stdout_limit=4500)
        stdout_clean = res["stdout"]
        if persistent and cwd_marker in stdout_clean:
            out_lines = []
            for ln in stdout_clean.splitlines():
                if ln.startswith(cwd_marker):
                    new_cwd = ln[len(cwd_marker):].strip()
                    if new_cwd and Path(new_cwd).is_dir():
                        pers_state["cwd"] = new_cwd
                        work_dir = Path(new_cwd)
                else:
                    out_lines.append(ln)
            stdout_clean = "\n".join(out_lines).strip()
        parts = [f"OS: {HOST_OS}", f"CWD: {work_dir}", f"Exit Code: {res['exit_code']}"]
        if stdout_clean:
            parts.append(f"STDOUT:\n{stdout_clean}")
        if res["stderr"]:
            parts.append(f"STDERR:\n{res['stderr']}")
        return "\n".join(parts)
    except subprocess.TimeoutExpired:
        return f"ERROR: Command timed out after {timeout_sec}s (for long servers/watches set background=true)."
    except Exception as exc:
        return f"ERROR executing command: {exc}"


def _tool_manage_task(action: str, task_id: str = "") -> str:
    act = (action or "list").strip().lower()
    if act == "list":
        tasks = list_background_tasks()
        if not tasks:
            return "Nessun task in background avviato in questa sessione."
        return json.dumps([
            {k: v for k, v in t.items() if k != "tail"}
            for t in tasks
        ], ensure_ascii=False, indent=2)
    if not task_id:
        return "ERROR: `task_id` è obbligatorio per `status` o `kill`."
    entry = _BACKGROUND_TASKS.get(task_id.strip())
    if not entry:
        return f"ERROR: Task '{task_id}' non trovato."
    if act == "status":
        return json.dumps(_refresh_task_entry(entry), ensure_ascii=False, indent=2)
    if act == "kill":
        return json.dumps(kill_background_task(task_id.strip()), ensure_ascii=False, indent=2)
    return f"ERROR: Azione manage_task non valida '{action}' (usa list, status, kill)."


def _tool_get_system_info(access_level: str = "standard") -> str:
    """Restituisce stato hardware, OS, volumi/dischi, strumenti CLI e dispositivi mobili ADB collegati."""
    shell_info = get_host_shell_info()
    lines = [
        "=== HOST SYSTEM INFO ===",
        f"OS: {platform.platform()} ({shell_info['os']} {shell_info['arch']})",
        f"Shell: {shell_info['shell']} ({shell_info['shell_bin']})",
        f"Hostname: {platform.node()}",
        f"Home Dir: {Path.home()}",
        f"Project Workspace: {DEFAULT_CWD}",
        f"Agent Permission Tier: {access_level.upper()}",
        f"CPU Cores (logical): {os.cpu_count()}",
    ]

    # Disk volumes across Windows / macOS / Linux
    disks: List[str] = []
    if IS_WINDOWS:
        import string
        for letter in string.ascii_uppercase:
            drive = Path(f"{letter}:\\")
            if drive.exists():
                try:
                    u = shutil.disk_usage(drive)
                    disks.append(f"{letter}:\\ ({u.free // (1024**3)} GB free / {u.total // (1024**3)} GB total)")
                except OSError:
                    disks.append(f"{letter}:\\")
    else:
        for mount in ("/", str(Path.home()), "/Volumes"):
            mp = Path(mount)
            if mp.exists():
                try:
                    u = shutil.disk_usage(mp)
                    disks.append(f"{mount} ({u.free // (1024**3)} GB free / {u.total // (1024**3)} GB total)")
                except OSError:
                    pass
    if disks:
        lines.append("Storage / Drives: " + " | ".join(disks))

    # Available dev / ops CLIs & connected Android devices via ADB
    cli_names = ["git", "python", "python3", "node", "npm", "docker", "adb", "tailscale", "nvidia-smi"]
    found_clis = [c for c in cli_names if shutil.which(c)]
    lines.append("Detected CLIs: " + (", ".join(found_clis) if found_clis else "none"))

    if shutil.which("adb"):
        try:
            adb = subprocess.run(["adb", "devices", "-l"], capture_output=True, text=True, timeout=4)
            adb_out = (adb.stdout or "").strip()
            if adb_out:
                lines.append(f"=== CONNECTED ANDROID / ADB DEVICES ===\n{adb_out}")
        except Exception:
            pass

    return _truncate("\n".join(lines))


def _find_tailscale_bin() -> Optional[str]:
    candidates = [
        shutil.which("tailscale"),
        r"C:\Program Files\Tailscale\tailscale.exe",
        "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
        "/usr/bin/tailscale",
        "/usr/local/bin/tailscale",
    ]
    for c in candidates:
        if c and Path(c).exists():
            return c
    return None


def _tool_network_security_audit(access_level: str = "full") -> str:
    """Deep security audit multipiattaforma (Windows, Linux, macOS): TCP/UDP con processi ed eseguibili reali, connessioni esterne, firewall allow-rules, SMB/RDP, LAN ARP/Gateway/DNS, Tailscale & probe Funnel."""
    findings: List[str] = []
    report_sections: List[str] = []

    try:
        if IS_WINDOWS:
            script = r"""
$procs = @{}
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | ForEach-Object {
    $procs[[int]$_.ProcessId] = $_
}
function Resolve-Proc([object]$owningPid) {
    $k = [int]$owningPid
    if ($procs.ContainsKey($k)) {
        $p = $procs[$k]
        $path = if ($p.ExecutablePath) { $p.ExecutablePath } else { $p.Name }
        return "$($p.Name) (PID $k | $path)"
    }
    return "PID:$k"
}

"=== LISTENING TCP PORTS ==="
$tcpListen = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalPort -lt 49152 } |
    Sort-Object LocalPort, LocalAddress
($tcpListen | ForEach-Object {
    "$($_.LocalAddress):$($_.LocalPort) -> $(Resolve-Proc $_.OwningProcess)"
} | Select-Object -Unique | Select-Object -First 22) -join "`n"

"=== LISTENING UDP PORTS (TOP 10) ==="
$udpListen = Get-NetUDPEndpoint -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalPort -lt 49152 } |
    Sort-Object LocalPort | Select-Object -First 10
($udpListen | ForEach-Object {
    "$($_.LocalAddress):$($_.LocalPort) -> $(Resolve-Proc $_.OwningProcess)"
} | Select-Object -Unique) -join "`n"

"=== ACTIVE EXTERNAL CONNECTIONS (ESTABLISHED) ==="
$est = Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue |
    Where-Object { $_.RemoteAddress -ne '127.0.0.1' -and $_.RemoteAddress -ne '::1' } |
    Select-Object -First 12
($est | ForEach-Object {
    "$($_.LocalAddress):$($_.LocalPort) -> $($_.RemoteAddress):$($_.RemotePort) | $(Resolve-Proc $_.OwningProcess)"
}) -join "`n"

"=== INTERFACES, GATEWAY & DNS ==="
(Get-NetIPConfiguration -ErrorAction SilentlyContinue | ForEach-Object {
    $gw = ($_.IPv4DefaultGateway.NextHop -join ',')
    $dns = ($_.DNSServer | Where-Object { $_.AddressFamily -eq 2 } | ForEach-Object { $_.ServerAddresses }) -join ','
    $ips = ($_.IPv4Address | ForEach-Object { "$($_.IPAddress)/$($_.PrefixLength)" }) -join ','
    "$($_.InterfaceAlias) [Profile=$($_.NetProfile.NetworkCategory)] IPs=$ips GW=$gw DNS=$dns"
}) -join "`n"

"=== FIREWALL PROFILES ==="
(netsh advfirewall show allprofiles state) -join "`n"

"=== INBOUND FIREWALL ALLOW RULES (ENABLED NON-SYSTEM APPS) ==="
(Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayGroup -notmatch 'Core Networking|Cast to Device|mDNS' -and $_.DisplayName -notmatch 'Core Networking|Funzionalit|WSD|Wi-Fi Direct|Ottimizzazione recapito|Assistenza remota' } |
    Select-Object -First 12 |
    ForEach-Object { "$($_.DisplayName) [Profile=$($_.Profile)]" }) -join "`n"

"=== WINDOWS EXPOSURES (SMB SHARES & RDP) ==="
(net share 2>$null) -join "`n"
$rdp = Get-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server' -ErrorAction SilentlyContinue
$nla = Get-ItemProperty -Path 'HKLM:\System\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp' -ErrorAction SilentlyContinue
"RDP Disabled (fDenyTSConnections): $($rdp.fDenyTSConnections) | NLA UserAuthentication: $($nla.UserAuthentication)"

"=== LAN ARP NEIGHBORS (TOP 12) ==="
(arp -a | Select-String -Pattern "^\s+\d+\.\d+\.\d+\.\d+" | Select-Object -First 12 | ForEach-Object { $_.Line.Trim() }) -join "`n"
"""
        elif HOST_OS == "Darwin":
            script = r"""
echo "=== LISTENING TCP & UDP ==="
lsof -i -n -P 2>/dev/null | grep -E "LISTEN|UDP" | head -n 60
echo "=== ACTIVE EXTERNAL CONNECTIONS ==="
lsof -iTCP -sTCP:ESTABLISHED -n -P 2>/dev/null | grep -v "127.0.0.1" | head -n 25
echo "=== INTERFACES & DNS ==="
ifconfig | grep "inet " | grep -v "127.0.0.1"
scutil --dns 2>/dev/null | grep "nameserver" | head -n 6
echo "=== FIREWALL ==="
/usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate 2>/dev/null
/usr/libexec/ApplicationFirewall/socketfilterfw --listapps 2>/dev/null | head -n 25
echo "=== LAN NEIGHBORS ==="
arp -an | head -n 25
"""
        else:
            script = r"""
echo "=== LISTENING TCP & UDP ==="
ss -tulpen 2>/dev/null || netstat -tulpen 2>/dev/null || ss -tuln 2>/dev/null
echo "=== ACTIVE EXTERNAL CONNECTIONS ==="
ss -tpn state established 2>/dev/null | grep -v "127.0.0.1" | head -n 25
echo "=== INTERFACES, ROUTES & DNS ==="
ip -4 -brief addr 2>/dev/null || ifconfig 2>/dev/null | grep "inet "
ip route show default 2>/dev/null
grep "^nameserver" /etc/resolv.conf 2>/dev/null
echo "=== FIREWALL ==="
(ufw status verbose 2>/dev/null || firewall-cmd --list-all 2>/dev/null || iptables -L INPUT -n 2>/dev/null | head -n 25 || echo "Firewall rules unavailable without root")
echo "=== LAN NEIGHBORS ==="
ip neigh 2>/dev/null | head -n 25
"""
        shell_res = _run_shell_sync(script, DEFAULT_CWD, 20, stdout_limit=15000)
        raw_out = shell_res.get("stdout", "")
        report_sections.append(raw_out)

        exposed_ports = [
            line.strip()
            for line in raw_out.splitlines()
            if ("0.0.0.0:" in line or ":::" in line or "*:" in line)
        ]
        if exposed_ports:
            findings.append(
                f"WARN: {len(exposed_ports)} socket in ascolto su tutte le interfacce (0.0.0.0 / *): "
                + ", ".join(p.split()[0] for p in exposed_ports[:12])
            )
        if (
            "NON ATTIVO" in raw_out
            or "State                                 OFF" in raw_out
            or "Status: inactive" in raw_out
            or "disabled" in raw_out.lower()
        ):
            findings.append("CRITICAL: Firewall di sistema disattivato o inattivo!")
        else:
            findings.append("OK: Firewall host attivo su tutti i profili rilevati.")

        if "NetworkCategory=Public" in raw_out or "[Profile=Public]" in raw_out:
            findings.append("WARN: Interfaccia di rete configurata su profilo 'Public' o regole firewall esposte su Public.")
        if "fDenyTSConnections: 0" in raw_out:
            nla_off = "NLA UserAuthentication: 0" in raw_out
            findings.append(
                "CRITICAL: Desktop Remoto (RDP 3389) ABILITATO senza NLA!"
                if nla_off
                else "INFO: Desktop Remoto (RDP 3389) abilitato con NLA attiva."
            )
    except Exception as exc:
        report_sections.append(f"ERROR inspecting OS sockets/firewall on {HOST_OS}: {exc}")

    # Cross-platform Tailscale status, peers, Serve/Funnel exposure & live endpoint probe
    ts_lines: List[str] = ["=== TAILSCALE DEEP AUDIT ==="]
    ts_bin = _find_tailscale_bin()
    if ts_bin:
        try:
            ts_ip = subprocess.run([ts_bin, "ip", "-4"], capture_output=True, text=True, timeout=5)
            ts_lines.append(f"Tailscale IPv4: {(ts_ip.stdout or ts_ip.stderr).strip()}")
            ts_st = subprocess.run([ts_bin, "status"], capture_output=True, text=True, timeout=5)
            ts_lines.append("Tailnet Peers:\n" + _truncate((ts_st.stdout or ts_st.stderr or "").strip(), 1500))
            ts_serve = subprocess.run([ts_bin, "serve", "status"], capture_output=True, text=True, timeout=5)
            serve_out = (ts_serve.stdout or ts_serve.stderr or "").strip()
            ts_lines.append(f"Tailscale Serve:\n{serve_out}")
            ts_funnel = subprocess.run([ts_bin, "funnel", "status"], capture_output=True, text=True, timeout=5)
            funnel_out = (ts_funnel.stdout or ts_funnel.stderr or "").strip()
            ts_lines.append(f"Tailscale Funnel:\n{funnel_out}")

            url_match = re.search(r"(https://[^\s]+ts\.net[^\s]*)", funnel_out)
            if url_match and "Funnel on" in funnel_out:
                public_url = url_match.group(1).rstrip("/")
                findings.append(f"CRITICAL: Tailscale Funnel pubblico attivo su {public_url} -> servizio raggiungibile da tutto internet!")
                try:
                    import urllib.request
                    probe_req = urllib.request.Request(public_url, headers={"User-Agent": "OmniLocal-SecurityAudit/1.0"})
                    with urllib.request.urlopen(probe_req, timeout=4.0) as pr:
                        body_snippet = pr.read(600).decode("utf-8", errors="ignore")
                        title_m = re.search(r"<title[^>]*>(.*?)</title>", body_snippet, re.IGNORECASE | re.DOTALL)
                        title = title_m.group(1).strip() if title_m else "(no title)"
                        srv = pr.headers.get("Server", "-")
                        ts_lines.append(f"LIVE FUNNEL PROBE {public_url}: HTTP {pr.status} | Server={srv} | Title={title}")
                        findings.append(f"CRITICAL: Endpoint pubblico {public_url} risponde HTTP {pr.status} (Title: {title}) senza blocco firewall IP.")
                except Exception as p_exc:
                    ts_lines.append(f"LIVE FUNNEL PROBE {public_url}: {p_exc}")
            else:
                findings.append("OK: Tailscale Funnel pubblico disattivo (rete privata VPN).")
        except Exception as exc:
            ts_lines.append(f"Tailscale check error: {exc}")
    else:
        ts_lines.append("Tailscale CLI non rilevato su questo host.")
    report_sections.append("\n".join(ts_lines))

    api_token = os.environ.get("OMNILOCAL_API_TOKEN", "").strip()
    role = os.environ.get("OMNILOCAL_ROLE", "coordinator").strip().lower()
    omni_lines = [
        "=== OMNILOCAL POSTURE ===",
        f"Host OS: {HOST_OS} ({platform.machine()})",
        f"Role: {role}",
        f"Agent Permission Tier: {access_level}",
        f"OMNILOCAL_API_TOKEN: {'SET (len=' + str(len(api_token)) + ')' if api_token else 'NOT SET (API access open on LAN/Tailscale without bearer token)'}",
        f"PC Agent Mode: {'DISABLED on worker role' if role == 'worker' else 'ENABLED on local host'}",
    ]
    if not api_token:
        findings.append("WARN: OMNILOCAL_API_TOKEN non impostato: chiunque raggiunga la porta 8000 su LAN/VPN puo chiamare le API e usare PC Agent.")
    else:
        findings.append("OK: OMNILOCAL_API_TOKEN configurato per protezione API.")
    report_sections.append("\n".join(omni_lines))

    summary = "=== DEEP SECURITY AUDIT SUMMARY ===\n" + "\n".join(f"- {item}" for item in findings)
    return _truncate(summary + "\n\n" + "\n\n".join(report_sections))


async def _tool_web_search(query: str) -> str:
    clean_q = (query or "").strip()
    if not clean_q:
        return "ERROR: Empty search query."
    now = datetime.now()
    # Se la query chiede prezzi, crypto, notizie o stato attuale senza anno esplicito, ancora all'anno/mese corrente
    if not re.search(r"\b202[0-9]\b", clean_q) and re.search(
        r"\b(btc|bitcoin|eth|crypto|prezzo|price|quotazione|news|notizie|oggi|today|meteo|attuali?|mercato)\b",
        clean_q.lower(),
    ):
        clean_q = f"{clean_q} {now.strftime('%B %Y')}"
    formatted = await asyncio.to_thread(web_search_mod.search_web, clean_q, 6)
    if not formatted:
        return f"No web results found for: {clean_q}"
    return _truncate(formatted)


def _find_chromium_bin() -> Optional[str]:
    env_bin = os.environ.get("OMNILOCAL_BROWSER_BIN", "").strip()
    if env_bin and Path(env_bin).exists():
        return env_bin
    for name in ("chrome", "google-chrome", "chromium", "chromium-browser", "msedge"):
        found = shutil.which(name)
        if found:
            return found
    local_app = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        Path(local_app) / "ms-playwright" if local_app else None,
        Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
        Path(r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"),
        Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
        Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
        Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    ]
    pw_root = candidates[0]
    if pw_root and pw_root.exists():
        for exe in sorted(pw_root.glob("**/chrome-headless-shell*.exe"), reverse=True):
            return str(exe)
        for exe in sorted(pw_root.glob("**/chrome.exe"), reverse=True):
            return str(exe)
        for exe in sorted(pw_root.glob("**/chrome-headless-shell"), reverse=True):
            return str(exe)
    for c in candidates[1:]:
        if c and c.exists():
            return str(c)
    return None


def _tool_browser_inspect_sync(
    target: str,
    width: int = 1280,
    height: int = 760,
    wait_ms: int = 1200,
    save_screenshot: bool = True,
    actions: Optional[List[Dict[str, Any]]] = None,
) -> str:
    raw = (target or "").strip().strip('"').strip("'")
    if not raw:
        return "ERROR: target URL or workspace HTML path is required."
    if raw.startswith(("http://", "https://", "file://")):
        url = raw
        slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", raw)[:36].strip("_") or "page"
    else:
        resolved = _resolve_path(raw)
        if not resolved.exists() or not resolved.is_file():
            return f"ERROR: Local file not found: {resolved}"
        try:
            rel_workspace = resolved.resolve().relative_to(DEFAULT_CWD.resolve()).as_posix()
            url = resolved.resolve().as_uri()
            slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", rel_workspace)[:36].strip("_") or "local"
        except ValueError:
            url = resolved.resolve().as_uri()
            slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", resolved.name)[:36].strip("_") or "local"

    browser_bin = _find_chromium_bin()
    if not browser_bin:
        return "ERROR: No headless Chrome/Edge binary found on host."

    previews_dir = DEFAULT_CWD / "scratch" / "_previews"
    previews_dir.mkdir(parents=True, exist_ok=True)
    ts_tag = datetime.now().strftime("%Y%m%d_%H%M%S")
    shot_file = previews_dir / f"{ts_tag}_{slug}.png"
    rel_shot = shot_file.relative_to(DEFAULT_CWD).as_posix()

    w = max(360, min(int(width or 1280), 1920))
    h = max(360, min(int(height or 760), 1440))
    delay = max(250, min(int(wait_ms or 1200), 8000))
    actions_json = json.dumps(actions[:15] if isinstance(actions, list) else [], ensure_ascii=False)

    node_bin = shutil.which("node")
    cdp_result: Optional[Dict[str, Any]] = None
    if node_bin:
        node_script = (
            "const { spawn } = require('child_process');\n"
            "const fs = require('fs');\n"
            "const bin = process.argv[1], targetUrl = process.argv[2], outPng = process.argv[3];\n"
            "const w = Number(process.argv[4]), h = Number(process.argv[5]), delay = Number(process.argv[6]), wantShot = process.argv[7] === '1';\n"
            "let actions = []; try { actions = JSON.parse(process.argv[8] || '[]'); } catch {}\n"
            "const profileDir = fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'omni_cdp_'));\n"
            "const proc = spawn(bin, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=0', `--window-size=${w},${h}`, `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });\n"
            "let wsEndpoint = null, done = false;\n"
            "const cleanup = (obj) => { if (done) return; done = true; try { proc.kill('SIGKILL'); } catch {} try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {} console.log(JSON.stringify(obj)); process.exit(0); };\n"
            "const timer = setTimeout(() => cleanup({ ok: false, error: 'CDP timeout' }), Math.max(18000, delay + 14000));\n"
            "const onData = async (chunk) => {\n"
            "  const m = chunk.toString().match(/DevTools listening on (ws:\\/\\/[^\\s]+)/);\n"
            "  if (!m || wsEndpoint) return;\n"
            "  wsEndpoint = m[1];\n"
            "  try {\n"
            "    const portUrl = wsEndpoint.replace(/^ws:\\/\\/([^/]+).*$/, 'http://$1/json/list');\n"
            "    const targets = await (await fetch(portUrl)).json();\n"
            "    const pageTarget = targets.find(t => t.type === 'page') || targets[0];\n"
            "    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);\n"
            "    let seq = 1;\n"
            "    const pending = new Map();\n"
            "    const consoleErrors = [];\n"
            "    const exceptions = [];\n"
            "    const actionsLog = [];\n"
            "    const send = (method, params = {}) => new Promise((res, rej) => {\n"
            "      const id = seq++; pending.set(id, { res, rej });\n"
            "      ws.send(JSON.stringify({ id, method, params }));\n"
            "    });\n"
            "    ws.onmessage = (ev) => {\n"
            "      const msg = JSON.parse(ev.data);\n"
            "      if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(msg.error) : p.res(msg.result); }\n"
            "      if (msg.method === 'Runtime.exceptionThrown') { const d = msg.params?.exceptionDetails; exceptions.push((d?.exception?.description || d?.text || 'Uncaught exception').slice(0, 300)); }\n"
            "      if (msg.method === 'Runtime.consoleAPICalled' && (msg.params?.type === 'error' || msg.params?.type === 'assert')) {\n"
            "        consoleErrors.push((msg.params.args || []).map(a => a.value || a.description || '').join(' ').slice(0, 260));\n"
            "      }\n"
            "    };\n"
            "    ws.onopen = async () => {\n"
            "      await send('Page.enable'); await send('Runtime.enable');\n"
            "      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });\n"
            "      await send('Page.navigate', { url: targetUrl });\n"
            "      await new Promise(r => setTimeout(r, delay));\n"
            "      for (const act of actions) {\n"
            "        try {\n"
            "          const t = String(act.type || '').toLowerCase();\n"
            "          if (t === 'wait') {\n"
            "            const ms = Math.max(50, Math.min(Number(act.ms || 400), 5000));\n"
            "            await new Promise(r => setTimeout(r, ms));\n"
            "            actionsLog.push({ type: 'wait', ms, ok: true });\n"
            "          } else if (t === 'scroll') {\n"
            "            const y = Number(act.y || 400);\n"
            "            await send('Runtime.evaluate', { expression: `window.scrollBy(0, ${y}); true`, returnByValue: true });\n"
            "            actionsLog.push({ type: 'scroll', y, ok: true });\n"
            "          } else if (t === 'click') {\n"
            "            const sel = JSON.stringify(act.selector || ''); const txt = JSON.stringify(act.text || '');\n"
            "            const r = await send('Runtime.evaluate', { expression: `(() => { let el = ${sel} ? document.querySelector(${sel}) : null; if (!el && ${txt}) { const q = ${txt}.toLowerCase(); el = Array.from(document.querySelectorAll('button,a,[role=button],input,li,div,span')).find(n => (n.innerText || n.textContent || '').trim().toLowerCase().includes(q)); } if (!el) return { ok: false, error: 'not_found' }; el.scrollIntoView({block:'center'}); el.click(); return { ok: true, tag: el.tagName }; })()`, returnByValue: true });\n"
            "            actionsLog.push({ type: 'click', selector: act.selector || '', text: act.text || '', ...(r?.result?.value || { ok: false }) });\n"
            "            await new Promise(r2 => setTimeout(r2, 250));\n"
            "          } else if (t === 'fill') {\n"
            "            const sel = JSON.stringify(act.selector || ''); const val = JSON.stringify(act.text || '');\n"
            "            const r = await send('Runtime.evaluate', { expression: `(() => { const el = document.querySelector(${sel}); if (!el) return { ok: false, error: 'not_found' }; el.focus(); el.value = ${val}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return { ok: true }; })()`, returnByValue: true });\n"
            "            actionsLog.push({ type: 'fill', selector: act.selector || '', ...(r?.result?.value || { ok: false }) });\n"
            "          } else if (t === 'press') {\n"
            "            const key = String(act.key || 'Enter');\n"
            "            await send('Input.dispatchKeyEvent', { type: 'keyDown', key });\n"
            "            await send('Input.dispatchKeyEvent', { type: 'keyUp', key });\n"
            "            actionsLog.push({ type: 'press', key, ok: true });\n"
            "            await new Promise(r2 => setTimeout(r2, 200));\n"
            "          } else if (t === 'assert_text') {\n"
            "            const expected = JSON.stringify(act.text || '');\n"
            "            const r = await send('Runtime.evaluate', { expression: `(() => { const body = (document.body?.innerText || ''); const ok = body.toLowerCase().includes(${expected}.toLowerCase()); return { ok }; })()`, returnByValue: true });\n"
            "            actionsLog.push({ type: 'assert_text', text: act.text || '', ok: Boolean(r?.result?.value?.ok) });\n"
            "          }\n"
            "        } catch (ae) { actionsLog.push({ type: act.type, ok: false, error: String(ae) }); }\n"
            "      }\n"
            "      const evalRes = await send('Runtime.evaluate', { expression: '(() => ({ title: document.title || \"\", text: (document.body?.innerText || \"\").trim().slice(0, 1400), url: location.href }))()', returnByValue: true });\n"
            "      let shotSaved = false;\n"
            "      if (wantShot) {\n"
            "        const cap = await send('Page.captureScreenshot', { format: 'png' });\n"
            "        if (cap?.data) { fs.writeFileSync(outPng, Buffer.from(cap.data, 'base64')); shotSaved = true; }\n"
            "      }\n"
            "      clearTimeout(timer);\n"
            "      try { ws.close(); } catch {}\n"
            "      cleanup({ ok: true, title: evalRes?.result?.value?.title || '', final_url: evalRes?.result?.value?.url || targetUrl, text_excerpt: evalRes?.result?.value?.text || '', console_errors: consoleErrors.slice(0, 12), exceptions: exceptions.slice(0, 12), actions_log: actionsLog, screenshot_saved: shotSaved });\n"
            "    };\n"
            "    ws.onerror = () => { clearTimeout(timer); cleanup({ ok: false, error: 'WS error' }); };\n"
            "  } catch (err) { clearTimeout(timer); cleanup({ ok: false, error: String(err) }); }\n"
            "};\n"
            "proc.stderr.on('data', onData); proc.stdout.on('data', onData);\n"
        )
        try:
            proc_res = subprocess.run(
                [node_bin, "-e", node_script, browser_bin, url, str(shot_file), str(w), str(h), str(delay), "1" if save_screenshot else "0", actions_json],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=26,
            )
            last_line = (proc_res.stdout or "").strip().splitlines()[-1] if (proc_res.stdout or "").strip() else ""
            if last_line.startswith("{"):
                cdp_result = json.loads(last_line)
        except Exception:
            cdp_result = None

    if not cdp_result or not cdp_result.get("ok"):
        try:
            cmd = [browser_bin, "--headless", "--disable-gpu", f"--window-size={w},{h}"]
            if save_screenshot:
                cmd.append(f"--screenshot={shot_file}")
            cmd.append(url)
            subprocess.run(cmd, capture_output=True, text=True, timeout=18)
            cdp_result = {
                "ok": True,
                "title": slug,
                "final_url": url,
                "text_excerpt": "(Rendered via headless screenshot fallback)",
                "console_errors": [],
                "exceptions": [],
                "actions_log": [],
                "screenshot_saved": shot_file.exists(),
            }
        except Exception as exc:
            return f"ERROR running headless browser on {url}: {exc}"

    out: Dict[str, Any] = {
        "target": target,
        "url": cdp_result.get("final_url", url),
        "title": cdp_result.get("title", ""),
        "console_errors": cdp_result.get("console_errors", []),
        "exceptions": cdp_result.get("exceptions", []),
        "text_excerpt": _truncate(str(cdp_result.get("text_excerpt", "")), 1400),
    }
    if cdp_result.get("actions_log"):
        out["actions_log"] = cdp_result["actions_log"]
    if save_screenshot and shot_file.exists():
        out["screenshot_path"] = rel_shot
        out["screenshot_url"] = f"/api/workspace/raw/{rel_shot}"
    return json.dumps(out, ensure_ascii=False, indent=2)


def extract_image_ocr_sync(image_path: str) -> str:
    """Estrae testo da uno screenshot/immagine tramite Windows.Media.Ocr nativo (0 MB VRAM)."""
    raw_p = (image_path or "").strip().strip('"').strip("'")
    if not raw_p:
        return ""
    resolved = _resolve_path(raw_p)
    if not resolved.exists() or not resolved.is_file():
        return ""
    if not IS_WINDOWS:
        return ""
    ps_script = (
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n"
        "Add-Type -AssemblyName System.Runtime.WindowsRuntime\n"
        "$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]\n"
        "function Await($WinRtTask, $ResultType) { $m = $asTaskGeneric.MakeGenericMethod($ResultType); $t = $m.Invoke($null, @($WinRtTask)); $t.Wait(-1) | Out-Null; $t.Result }\n"
        "[Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime] | Out-Null\n"
        "[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null\n"
        "[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null\n"
        "$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:OMNI_OCR_IMG)) ([Windows.Storage.StorageFile])\n"
        "$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])\n"
        "$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])\n"
        "$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])\n"
        "$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()\n"
        "$ocr = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])\n"
        "($ocr.Lines | ForEach-Object { $_.Text }) -join \"`n\"\n"
    )
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=12,
            env={**os.environ, "OMNI_OCR_IMG": str(resolved)},
        )
        if res.returncode == 0:
            return _truncate((res.stdout or "").strip(), 4500)
    except Exception:
        pass
    return ""


def _tool_ocr_image(path: str) -> str:
    txt = extract_image_ocr_sync(path)
    if not txt:
        return f"Nessun testo leggibile trovato o OCR non disponibile per: {path}"
    return f"Testo estratto via OCR da `{path}`:\n{txt}"


def _tool_vision_describe(path: str, question: str = "") -> str:
    try:
        resolved = _resolve_path(path)
        if not resolved.is_file():
            return f"File immagine non trovato: {path}"
        import vision_sidecar
        desc = vision_sidecar.describe_image_sync(str(resolved), question=question)
        if not desc:
            return f"Vision Sidecar non disponibile o impossibile analizzare visivamente: {path}"
        return f"Analisi visiva (Qwen3-VL) di `{path}`:\n{desc}"
    except Exception as exc:
        return f"Errore analisi visiva di `{path}`: {exc}"


def _tool_fetch_url_sync(url: str) -> str:
    target = (url or "").strip()
    if not (target.startswith("http://") or target.startswith("https://")):
        return "ERROR: URL must start with http:// or https://"
    try:
        import urllib.request
        req = urllib.request.Request(
            target,
            headers={"User-Agent": "OmniLocal-Agent/1.0 (+https://github.com/todda98/omnilocal-ai)"},
        )
        with urllib.request.urlopen(req, timeout=10.0) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            raw = resp.read(120_000).decode("utf-8", errors="replace")
        if "json" in ctype or raw.lstrip().startswith("{") or raw.lstrip().startswith("["):
            return _truncate(f"URL: {target}\n{raw}", 6000)
        # Strip script/style & HTML tags cleanly
        cleaned = re.sub(r"<(script|style|noscript)[^>]*>.*?</\1>", " ", raw, flags=re.DOTALL | re.IGNORECASE)
        cleaned = re.sub(r"<[^>]+>", " ", cleaned)
        cleaned = html.unescape(re.sub(r"\s+", " ", cleaned)).strip()
        return _truncate(f"URL: {target}\n{cleaned}", 6000)
    except Exception as exc:
        return f"ERROR fetching {target}: {exc}"










async def execute_tool(
    name: str,
    args: Dict[str, Any],
    access_level: str = "standard",
    agent_id: Optional[str] = None,
    owner_id: str = "default",
    domain: str = "global",
    allowed_domains: Optional[List[str]] = None,
    on_progress: Optional[Callable[[Dict[str, Any]], None]] = None,
    confirm_action: Optional[Callable[[Dict[str, Any], str], bool]] = None,
    conv_id: str = "",
    sandbox_mode: str = "workspace-write",
    deliverables_out: Optional[List[Dict[str, Any]]] = None,
) -> str:
    """Esegue in modo asincrono uno degli strumenti PC Agent e restituisce il risultato testuale."""
    # Phase 2.3: Session sandbox policy (`read-only`, `workspace-write`, `full-access`)
    sb_mode = (sandbox_mode or "workspace-write").strip().lower()
    if sb_mode == "read-only" and name in FILE_MUTATION_TOOLS:
        return (
            f"ERROR: Modalità sandbox `read-only` attiva: `{name}` bloccato. "
            "Passa a `workspace-write` o `full-access` nelle Impostazioni per modificare file."
        )
    effective_access = "full" if sb_mode == "full-access" else access_level

    # Lifecycle hook pre_tool (Plugin / Global hooks.json)
    hook_warnings: List[str] = []
    try:
        import extensions_engine
        pre = extensions_engine.run_hooks("pre_tool", tool_name=name, tool_args=args)
        if pre.get("blocked"):
            return f"ERROR: {pre.get('reason') or f'Tool `{name}` bloccato da un hook pre_tool.'}"
        hook_warnings = list(pre.get("warnings") or [])
    except Exception:
        hook_warnings = []

    res = await _execute_tool_inner(
        name=name,
        args=args,
        access_level=effective_access,
        agent_id=agent_id,
        owner_id=owner_id,
        domain=domain,
        allowed_domains=allowed_domains,
        on_progress=on_progress,
        confirm_action=confirm_action,
        conv_id=conv_id,
        deliverables_out=deliverables_out,
    )

    try:
        import extensions_engine
        extensions_engine.run_hooks("post_tool", tool_name=name, tool_args=args, tool_result=res[:1000])
    except Exception:
        pass

    if hook_warnings:
        res = "\n".join(f"[Hook warning]: {w}" for w in hook_warnings) + "\n" + res
    return res


async def _execute_tool_inner(
    name: str,
    args: Dict[str, Any],
    access_level: str = "standard",
    agent_id: Optional[str] = None,
    owner_id: str = "default",
    domain: str = "global",
    allowed_domains: Optional[List[str]] = None,
    on_progress: Optional[Callable[[Dict[str, Any]], None]] = None,
    confirm_action: Optional[Callable[[Dict[str, Any], str], bool]] = None,
    conv_id: str = "",
    deliverables_out: Optional[List[Dict[str, Any]]] = None,
) -> str:
    if name == "get_omnilocal_guide":
        from services import capabilities_guide
        section = str(args.get("section") or "").strip().lower()
        return capabilities_guide.load_omnilocal_guide(topic=section, max_chars=12000)
    if name == "read_skill":
        import extensions_engine
        sk_name = str(args.get("name", "")).strip()
        sk = extensions_engine.read_skill_content(sk_name, workspace_dir=str(DEFAULT_CWD))
        if not sk:
            return f"ERROR: Skill '{sk_name}' non trovata."
        return f"# Skill: {sk['name']} ({sk['source']})\n\n{sk['body']}"
    if name == "mcp_get_tool_schema":
        import mcp_client
        return mcp_client.get_mcp_tool_schema_json(str(args.get("tool_name", "")), owner_id=owner_id)
    if name == "mcp_call_tool":
        import mcp_client
        tname = str(args.get("tool_name", "")).strip()
        targs = args.get("arguments") if isinstance(args.get("arguments"), dict) else {}
        return await mcp_client.execute_mcp_tool(tname, targs, domain=domain, owner_id=owner_id)
    if name == "get_system_info":
        return await asyncio.to_thread(_tool_get_system_info, access_level)
    if name == "list_dir":
        return await asyncio.to_thread(_tool_list_dir, str(args.get("path", ".")))
    if name == "read_file":
        return await asyncio.to_thread(
            _tool_read_file,
            str(args.get("path", "")),
            args.get("start_line", 1),
            args.get("end_line", 400),
            conv_id,
        )
    if name == "grep_search":
        return await asyncio.to_thread(
            _tool_grep_search,
            str(args.get("pattern", "")),
            str(args.get("path", ".")),
            str(args.get("glob", "*")),
            args.get("max_results", 40),
        )
    if name == "write_file":
        return await asyncio.to_thread(
            _tool_write_file,
            str(args.get("path", "")),
            str(args.get("content", "")),
            access_level,
            conv_id,
            bool(args.get("append", False)),
        )
    if name == "make_dir":
        return await asyncio.to_thread(
            _tool_make_dir,
            str(args.get("path", "")),
            access_level,
        )
    if name == "rename_file":
        return await asyncio.to_thread(
            _tool_rename_file,
            str(args.get("src_path", "")),
            str(args.get("dst_path", "")),
            bool(args.get("overwrite", False)),
            access_level,
        )
    if name == "read_pdf_text":
        return await asyncio.to_thread(
            _tool_read_pdf_text,
            str(args.get("path", "")),
            args.get("start_page", 1),
            args.get("max_pages", 15),
        )
    if name == "extract_documents":
        return await asyncio.to_thread(
            _tool_extract_documents,
            str(args.get("folder", "")),
            str(args.get("out_json", "")),
            str(args.get("lang", "it-IT")),
        )
    if name == "edit_file":
        return await asyncio.to_thread(
            _tool_edit_file,
            str(args.get("path", "")),
            str(args.get("target", "")),
            str(args.get("replacement", "")),
            access_level,
            conv_id,
        )
    if name == "apply_patch":
        return await asyncio.to_thread(
            _tool_apply_patch,
            args.get("edits") if isinstance(args.get("edits"), list) else [],
            access_level,
            conv_id,
        )
    if name == "delete_path":
        return await asyncio.to_thread(
            _tool_delete_path,
            str(args.get("path", "")),
            access_level,
        )
    if name == "run_command":
        return await asyncio.to_thread(
            _tool_run_command,
            str(args.get("command", "")),
            str(args.get("cwd", "")),
            args.get("timeout_sec", DEFAULT_CMD_TIMEOUT),
            access_level,
            bool(args.get("background", False)),
            bool(args.get("persistent", False)),
            conv_id,
        )
    if name == "get_goal":
        if not conv_id:
            return "Nessun obiettivo di sessione impostato (conv_id non attivo)."
        g = await asyncio.to_thread(database.get_session_goal, conv_id)
        return json.dumps(g, ensure_ascii=False, indent=2) if g else "Nessun obiettivo persistente impostato per questa chat. Usa `set_goal` o `/goal <obiettivo>`."
    if name == "set_goal":
        if not conv_id:
            return "ERROR: Nessuna conversazione attiva per salvare l'obiettivo."
        title = str(args.get("title") or "").strip()
        if not title:
            return "ERROR: `title` obbligatorio per set_goal."
        g = await asyncio.to_thread(
            database.upsert_session_goal,
            conv_id,
            title=title,
            criteria=str(args.get("criteria") or ""),
            status="active",
        )
        return json.dumps({"ok": True, "goal": g}, ensure_ascii=False, indent=2)
    if name == "update_goal":
        if not conv_id:
            return "ERROR: Nessuna conversazione attiva per aggiornare l'obiettivo."
        cur = await asyncio.to_thread(database.get_session_goal, conv_id)
        if not cur:
            return "ERROR: Nessun obiettivo attivo da aggiornare. Usa prima `set_goal`."
        g = await asyncio.to_thread(
            database.upsert_session_goal,
            conv_id,
            title=cur["title"],
            criteria=cur.get("criteria") or "",
            status=str(args.get("status") or cur.get("status") or "active"),
            progress_note=str(args.get("progress_note") or cur.get("progress_note") or ""),
        )
        return json.dumps({"ok": True, "goal": g}, ensure_ascii=False, indent=2)
    if name == "present_deliverable":
        item = {
            "path": str(args.get("path") or "").strip(),
            "label": str(args.get("label") or Path(str(args.get("path") or "artifact")).name).strip(),
            "kind": str(args.get("kind") or "file").strip(),
            "summary": str(args.get("summary") or "").strip()[:240],
        }
        if deliverables_out is not None and item["path"]:
            deliverables_out.append(item)
        return f"Deliverable registrato: {item['label']} (`{item['path']}`)"
    if name == "search_conversations":
        rows = await asyncio.to_thread(
            database.search_conversations_text,
            str(args.get("query") or ""),
            limit=int(args.get("limit") or 10),
            exclude_conv_id=conv_id or None,
        )
        return json.dumps({"count": len(rows), "matches": rows}, ensure_ascii=False, indent=2)
    if name == "read_conversation_excerpt":
        ex = await asyncio.to_thread(
            database.read_conversation_excerpt,
            str(args.get("conversation_id") or ""),
            offset=int(args.get("offset") or 0),
            limit=int(args.get("limit") or 12),
        )
        if not ex:
            return "ERROR: Conversazione non trovata."
        return json.dumps(ex, ensure_ascii=False, indent=2)
    if name == "lsp":
        lsp_mod = pro_bridge.get_capability("lsp", "lsp_bridge")
        if lsp_mod is None:
            return "ERROR: Il tool `lsp` richiede OmniLocal Pro."
        res = await asyncio.to_thread(
            lsp_mod.handle_lsp_action,
            str(args.get("action") or "diagnostics"),
            str(args.get("path") or ""),
            line=int(args.get("line") or 1),
            symbol=str(args.get("symbol") or ""),
            workspace_root=str(DEFAULT_CWD),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    if name == "run_code":
        ptc_mod = pro_bridge.get_capability("ptc", "ptc_runtime")
        if ptc_mod is None:
            return "ERROR: Il tool `run_code` (PTC sandbox) richiede OmniLocal Pro."
        res = await asyncio.to_thread(
            ptc_mod.run_sandboxed_python,
            str(args.get("code") or ""),
            timeout_sec=int(args.get("timeout_sec") or 8),
            workspace_root=str(DEFAULT_CWD),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    if name in ("schedule_create", "schedule_list", "schedule_toggle", "schedule_delete", "schedule_run_now"):
        sched_mod = pro_bridge.get_capability("scheduler", "agent_scheduler")
        if sched_mod is None:
            return f"ERROR: Il tool `{name}` richiede OmniLocal Pro."
        if name == "schedule_create" and conv_id and not args.get("target_conv_id"):
            args = {**args, "target_conv_id": conv_id}
        res = await sched_mod.handle_schedule_tool(name, args, owner_id=owner_id)
        return res or f"ERROR: Azione scheduler non gestita: {name}"
    if name == "uia_inspect_window":
        pc_comp = pro_bridge.optional_import("pc_computer_agent")
        if pc_comp is None or not hasattr(pc_comp, "uia_inspect_window"):
            return "ERROR: `uia_inspect_window` richiede OmniLocal Pro su Windows."
        res = await asyncio.to_thread(
            pc_comp.uia_inspect_window,
            window_title=str(args.get("window_title") or ""),
            max_elements=int(args.get("max_elements") or 40),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    if name in ("cad_build_3d", "cad_check_step", "pcb_generate_kicad", "spice_run_sim", "cad_list_projects", "cad_fetch_datasheet", "cad_slice_or_print", "cad_render_preview", "cad_run_fea", "cad_blender_render"):
        cad_mod = pro_bridge.get_capability("cad", "features.cad.service")
        if cad_mod is None or not hasattr(cad_mod, "handle_cad_agent_tool"):
            return f"ERROR: Tool `{name}` (3D CAD & Electronics) is available only in OmniLocal Pro."
        out = await asyncio.to_thread(cad_mod.handle_cad_agent_tool, name, args)
        return out or f"ERROR: Unhandled CAD action: {name}"
    if name in ("research_search_papers", "research_fetch_paper_pdf"):
        res_mod = pro_bridge.get_capability("cad", "features.research_tools")
        if res_mod is None or not hasattr(res_mod, "handle_research_agent_tool"):
            return f"ERROR: Tool `{name}` (Scientific Research Pack) is available only in OmniLocal Pro."
        out = await asyncio.to_thread(res_mod.handle_research_agent_tool, name, args)
        return out or f"ERROR: Unhandled research action: {name}"
    if name == "manage_task":
        return await asyncio.to_thread(
            _tool_manage_task,
            str(args.get("action", "list")),
            str(args.get("task_id", "")),
        )
    if name == "update_steps":
        steps = args.get("steps") or []
        return f"Checklist aggiornata ({len(steps)} step)."
    if name == "network_security_audit":
        return await asyncio.to_thread(_tool_network_security_audit, access_level)
    if name == "web_search":
        return await _tool_web_search(str(args.get("query", "")))
    if name == "fetch_url":
        return await asyncio.to_thread(_tool_fetch_url_sync, str(args.get("url", "")))
    if name == "browser_inspect":
        return await asyncio.to_thread(
            _tool_browser_inspect_sync,
            str(args.get("target", "")),
            args.get("width", 1280),
            args.get("height", 760),
            args.get("wait_ms", 1200),
            bool(args.get("save_screenshot", True)),
            args.get("actions") if isinstance(args.get("actions"), list) else None,
        )
    if name == "ocr_image":
        return await asyncio.to_thread(_tool_ocr_image, str(args.get("path", "")))
    if name == "vision_describe":
        return await asyncio.to_thread(_tool_vision_describe, str(args.get("path", "")), str(args.get("question", "")))
    if name == "computer_control":
        pc_computer_agent = pro_bridge.optional_import("pc_computer_agent")
        if pc_computer_agent is None:
            return "ERROR: computer_control richiede il modulo OmniLocal Pro."
        return await asyncio.to_thread(
            pc_computer_agent.handle_computer_control, args, on_progress, confirm_action
        )
    if name == "save_memory":
        if memory_manager is None:
            return "ERROR: save_memory richiede il modulo OmniLocal Pro (Memoria)."
        def _do_save():
            target_domain = str(args.get("domain") or domain or "global").strip().lower() or "global"
            res = memory_manager.store_memory(
                content=str(args.get("content", "")),
                category=str(args.get("category", "fact")),
                scope=str(args.get("scope", "global")),
                keywords=str(args.get("keywords", "")),
                importance=int(args.get("importance", 4) or 4),
                owner_id=owner_id,
                domain=target_domain,
            )
            return f"Memoria salvata [{target_domain}] ({'aggiornata' if res.get('updated') else 'nuova'}): {res['content']}"
        return await asyncio.to_thread(_do_save)
    if name == "search_memory":
        if memory_manager is None:
            return "ERROR: search_memory richiede il modulo OmniLocal Pro (Memoria)."
        def _do_search():
            q = str(args.get("query", "")).strip()
            if allowed_domains:
                import memory_v2
                with database.get_connection() as conn:
                    items = memory_v2.search_memory_v2(
                        conn,
                        q,
                        mode="agent",
                        owner_id=owner_id,
                        domains=allowed_domains,
                        include_all_projects=False,
                        limit=20,
                    )
                if not items:
                    return f"Nessun ricordo trovato nei domini {', '.join(allowed_domains)}."
                lines = [f"Ricordi trovati ({', '.join(allowed_domains)}):"]
                for m in items[:20]:
                    lines.append(f"- [{m.get('domain', 'global')}/{m.get('category', 'fact')}] {m['content']}")
                return "\n".join(lines)
            mems = memory_manager.search_memories_semantic(q, limit=20)
            sums = database.list_recent_conversation_summaries(limit=6)
            out = []
            if mems:
                out.append("Ricordi trovati (ranking semantico cross-chat e cross-progetto):")
                for m in mems[:20]:
                    p = f" [Progetto: {m['project_name']}]" if m.get("project_name") else ""
                    out.append(f"- ({m['category']}{p}) {m['content']}")
            if sums:
                out.append("\nSessioni recenti cross-chat:")
                for s in sums:
                    lbl = s.get("project_name") or s.get("title") or "Chat"
                    out.append(f"- [{lbl}] {s['summary']}")
            return "\n".join(out) if out else "Nessun ricordo trovato in memoria persistente."
        return await asyncio.to_thread(_do_search)
    if name == "forget_memory":
        n_del = await asyncio.to_thread(database.delete_memories_matching, str(args.get("query", "")))
        return f"Rimossi {n_del} ricordi corrispondenti dalla memoria globale."
    if name == "ask_agent":
        # Import differito: agent_runner importa pc_agent a livello di modulo.
        import agent_runner

        return await agent_runner.consult_agent(
            from_agent_id=agent_id,
            target=str(args.get("agent", "")),
            message=str(args.get("message", "")),
        )
    if name == "email_list_messages":
        import email_connector
        res = await asyncio.to_thread(
            email_connector.list_email_messages,
            account_id=str(args.get("account_id", "")),
            owner_id=owner_id,
            folder=str(args.get("folder", "INBOX") or "INBOX"),
            query=str(args.get("query", "")),
            unread_only=bool(args.get("unread_only", False)),
            limit=int(args.get("limit", 15) or 15),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)
    if name == "email_read_message":
        import email_connector
        res = await asyncio.to_thread(
            email_connector.read_email_message,
            str(args.get("uid", "")),
            account_id=str(args.get("account_id", "")),
            owner_id=owner_id,
            folder=str(args.get("folder", "INBOX") or "INBOX"),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)
    if name == "email_send_message":
        import email_connector
        res = await asyncio.to_thread(
            email_connector.send_email_message,
            to=str(args.get("to", "")),
            subject=str(args.get("subject", "")),
            body=str(args.get("body", "")),
            cc=str(args.get("cc", "")),
            account_id=str(args.get("account_id", "")),
            owner_id=owner_id,
        )
        return json.dumps(res, ensure_ascii=False, indent=2)
    if name == "health_get_summary":
        import health_connector
        res = await asyncio.to_thread(
            health_connector.get_health_summary,
            owner_id=owner_id,
            days=int(args.get("days", 30) or 30),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)
    if name == "health_query_metrics":
        import health_connector
        res = await asyncio.to_thread(
            health_connector.query_health_metrics_for_agent,
            owner_id=owner_id,
            metric_type=str(args.get("metric_type", "")),
            days=int(args.get("days", 14) or 14),
            limit=int(args.get("limit", 40) or 40),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)
    if name == "health_log_metric":
        import health_connector
        raw_val = args.get("value_num")
        num_val = float(raw_val) if raw_val is not None and raw_val != "" else None
        res = await asyncio.to_thread(
            health_connector.log_manual_health_metric,
            owner_id=owner_id,
            metric_type=str(args.get("metric_type", "other")),
            value_num=num_val,
            value_text=str(args.get("value_text", "")),
            unit=str(args.get("unit", "")),
            notes=str(args.get("notes", "")),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)
    if name == "worldfin_overview":
        import worldfin_connector
        res = await worldfin_connector.get_worldfin_overview()
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    if name == "worldfin_analyze_ticker":
        import worldfin_connector
        secs = args.get("sections") if isinstance(args.get("sections"), list) else None
        res = await worldfin_connector.analyze_worldfin_ticker(str(args.get("symbol", "")), sections=secs)
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    if name == "calendar_delete_event":
        from features.calendar import service as cal_service
        deleted = await asyncio.to_thread(cal_service.delete_event, owner_id, str(args.get("event_id", "")).strip())
        return json.dumps({"ok": bool(deleted)}, ensure_ascii=False)
    if name == "journal_add_note":
        from features.journal import service as jrn_service
        raw_tags = args.get("tags") if isinstance(args.get("tags"), list) else []
        note = await asyncio.to_thread(
            jrn_service.create_note,
            owner_id,
            {
                "kind": str(args.get("kind", "idea") or "idea"),
                "title": str(args.get("title", "") or ""),
                "content": str(args.get("content", "") or ""),
                "tags": [str(t) for t in raw_tags],
            },
        )
        return json.dumps({"ok": True, "note": note}, ensure_ascii=False, indent=2)
    if name == "google_calendar_list_events":
        import google_connector
        res = await asyncio.to_thread(
            google_connector.list_calendar_events,
            owner_id=owner_id,
            days_ahead=int(args.get("days_ahead", 7) or 7),
            max_results=int(args.get("max_results", 20) or 20),
            query=str(args.get("query", "")),
            account_id=str(args.get("account_id", "")),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)
    if name == "google_calendar_create_event":
        import google_connector
        res = await asyncio.to_thread(
            google_connector.create_calendar_event,
            summary=str(args.get("summary", "")),
            start_iso=str(args.get("start_iso", "")),
            end_iso=str(args.get("end_iso", "")),
            description=str(args.get("description", "")),
            location=str(args.get("location", "")),
            owner_id=owner_id,
            account_id=str(args.get("account_id", "")),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)
    if name == "calendar_list":
        from features.calendar import service as calendar_service
        res = await asyncio.to_thread(
            calendar_service.get_overview,
            owner_id,
            start=args.get("start"),
            end=args.get("end"),
            occasion_days=int(args.get("days") or 30),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    if name == "calendar_create_event":
        from features.calendar import service as calendar_service
        try:
            ev = await asyncio.to_thread(
                calendar_service.create_event,
                owner_id,
                {
                    "title": str(args.get("title") or ""),
                    "start_at": str(args.get("start_at") or ""),
                    "end_at": str(args.get("end_at") or ""),
                    "all_day": bool(args.get("all_day", False)),
                    "category": str(args.get("category") or "general"),
                    "location": str(args.get("location") or ""),
                    "description": str(args.get("description") or ""),
                    "dress_code": str(args.get("dress_code") or ""),
                    "energy_cost": int(args.get("energy_cost") or 2),
                },
            )
            return json.dumps({"ok": True, "event": ev}, ensure_ascii=False, indent=2)
        except ValueError as exc:
            return json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False)
    if name == "wardrobe_list":
        from features.wardrobe import service as wardrobe_service
        items = await asyncio.to_thread(wardrobe_service.list_items, owner_id)
        compact = [{k: v for k, v in it.items() if k != "image_data_url"} for it in items]
        return json.dumps({"count": len(compact), "items": compact}, ensure_ascii=False, indent=2)[:12000]
    if name == "wardrobe_suggest_outfit":
        from features.wardrobe import service as wardrobe_service
        res = await asyncio.to_thread(
            wardrobe_service.suggest_outfit,
            owner_id,
            date_str=args.get("date"),
            occasion=str(args.get("occasion") or ""),
            city=args.get("city"),
            lang=str(args.get("lang") or "en"),
            limit=3,
        )
        for o in res.get("outfits") or []:
            o["items"] = [{k: v for k, v in it.items() if k != "image_data_url"} for it in (o.get("items") or [])]
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    if name == "journal_summary":
        from features.journal import service as journal_service
        res = await asyncio.to_thread(
            journal_service.get_overview,
            owner_id,
            days=max(1, min(int(args.get("days") or 7), 60)),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    if name == "briefing_today":
        from features.briefing import service as briefing_service
        res = await briefing_service.get_today_briefing(
            owner_id,
            lang=str(args.get("lang") or "en"),
            city=args.get("city"),
        )
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    if name == "profile_get":
        from features.profile import service as profile_service
        res = await asyncio.to_thread(profile_service.get_adaptive_profile, owner_id)
        return json.dumps(res, ensure_ascii=False, indent=2)[:12000]
    try:
        from features.pantry import tools as pantry_tools
        pantry_res = await asyncio.to_thread(pantry_tools.handle_tool, name, args, owner_id)
        if pantry_res is not None:
            return pantry_res
    except ModuleNotFoundError:
        pass
    except Exception as exc:
        return f"ERROR: Errore esecuzione tool Dispensa `{name}`: {exc}"
    try:
        from features.apps import tools as apps_tools
        apps_res = await asyncio.to_thread(apps_tools.handle_tool, name, args, owner_id)
        if apps_res is not None:
            return apps_res
    except ModuleNotFoundError:
        pass
    except Exception as exc:
        return f"ERROR: Errore esecuzione tool Spese/Expense Tracker `{name}`: {exc}"
    try:
        import mcp_client
        if mcp_client.is_mcp_tool_name(name):
            return await mcp_client.execute_mcp_tool(name, args, domain=domain, owner_id=owner_id)
    except ModuleNotFoundError:
        pass
    except Exception as exc:
        return f"ERROR: Errore esecuzione tool MCP `{name}`: {exc}"
    return f"ERROR: Unknown tool `{name}`."


_FAKE_TOOL_CLAIM_RE = re.compile(
    r"(?:"
    r"\bsave_memory\s*\("
    r"|salvataggio\s+in\s+memoria\s*:"
    r"|ho\s+gi[àa]\s+salvato\s+(?:in\s+memoria|nel\s+report|il\s+file)"
    r"|ho\s+(?:aggiornato|scritto|salvato|rinominato|creato)\s+(?:il\s+file|il\s+report|la\s+cartella|tutti\s+i\s+file)"
    r"|ho\s+completato\s+l'analisi\s+di\s+tutti"
    r"|analisi\s+in\s+corso\.\.\."
    r")",
    re.IGNORECASE,
)


def _looks_like_fake_tool_claim(text: str) -> bool:
    """Rileva quando un modello racconta in testo azioni su file/memoria senza emettere veri tool call."""
    if not text or len(text.strip()) < 25:
        return False
    return bool(_FAKE_TOOL_CLAIM_RE.search(text))


def _save_agent_checkpoint(
    conv_id: str,
    max_steps: int,
    tool_trace: List[Dict[str, Any]],
    deliverables_list: List[Dict[str, Any]],
) -> Optional[Path]:
    """Salva un checkpoint compatto quando un task raggiunge max_steps."""
    try:
        ckpt_dir = PROJECT_ROOT / "scratch" / "_checkpoints"
        ckpt_dir.mkdir(parents=True, exist_ok=True)
        safe_id = re.sub(r"[^a-zA-Z0-9_-]+", "_", (conv_id or "default")).strip("_") or "default"
        ckpt_path = ckpt_dir / f"{safe_id}.json"
        payload = {
            "conv_id": conv_id,
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S"),
            "max_steps": max_steps,
            "tool_calls_count": len(tool_trace),
            "last_tools": [
                {"name": t.get("name"), "ok": t.get("ok"), "step": t.get("step")}
                for t in tool_trace[-12:]
            ],
            "deliverables": deliverables_list[-10:],
        }
        ckpt_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return ckpt_path
    except Exception:
        return None


def _parse_xml_tool_calls(text: str) -> Tuple[List[Dict[str, Any]], str]:
    """Estrae eventuali <tool_call>...</tool_call> XML emessi nel testo da modelli locali GGUF."""
    calls: List[Dict[str, Any]] = []
    pattern = re.compile(r"<tool_call>(.*?)</tool_call>", re.DOTALL)
    for idx, match in enumerate(pattern.finditer(text)):
        block = match.group(1).strip()
        fn_match = re.search(r"<function=([^>\s]+)\s*>(.*?)(?:</function>|$)", block, re.DOTALL)
        if fn_match:
            fn_name = fn_match.group(1).strip()
            body = fn_match.group(2)
            params: Dict[str, Any] = {}
            for pm in re.finditer(r"<parameter=([^>\s]+)\s*>(.*?)</parameter>", body, re.DOTALL):
                params[pm.group(1).strip()] = pm.group(2).strip()
            calls.append({
                "id": f"xml_call_{idx}",
                "name": fn_name,
                "arguments_raw": json.dumps(params, ensure_ascii=False),
                "arguments": params,
            })
            continue
        try:
            parsed = json.loads(block)
            if isinstance(parsed, dict) and parsed.get("name"):
                args = parsed.get("arguments", {})
                if isinstance(args, str):
                    try:
                        args = json.loads(args)
                    except json.JSONDecodeError:
                        args = {}
                calls.append({
                    "id": f"xml_call_{idx}",
                    "name": str(parsed["name"]),
                    "arguments_raw": json.dumps(args, ensure_ascii=False),
                    "arguments": args if isinstance(args, dict) else {},
                })
        except json.JSONDecodeError:
            continue

    cleaned = pattern.sub("", text).strip()
    return calls, cleaned


def build_agent_system_addition(
    allow_web_search: bool,
    access_level: str = "sandbox",
    web_focus: bool = False,
    allow_computer_control: bool = True,
) -> str:
    now = datetime.now()
    date_str = now.strftime("%Y-%m-%d %H:%M")
    year_str = str(now.year)

    if web_focus:
        return (
            "\n\n[MODALITA RICERCA WEB & NEWS IN TEMPO REALE]\n"
            f"Data e ora reale corrente: {date_str} (Anno corrente: {year_str}).\n"
            "Regole obbligatorie:\n"
            f"1. Rispondi ESCLUSIVAMENTE alla domanda web/crypto/news dell'utente usando `web_search` / `fetch_url` e i dati web del {year_str} già forniti.\n"
            f"2. Non riportare MAI notizie o prezzi del 2024/2025 come se fossero di oggi ({year_str}). Se ti servono dettagli aggiuntivi da un articolo o API, chiama `web_search` o `fetch_url`.\n"
            "3. Ignora completamente eventuali turni precedenti riguardanti codice, workspace o altri progetti locali. Rispondi in italiano in modo chiaro e aggiornato."
        )

    shell_info = get_host_shell_info()
    if access_level == "full":
        perm_desc = "PIENO POTERE OPERATIVO (Accesso Completo Totale su file, configurazioni, processi, rete e shell — agisci come un Senior Engineer autonomo al 100%)"
    elif access_level == "standard":
        perm_desc = "Accesso completo a file utente, progetti, rete e shell (protetti solo file core OS)"
    else:
        perm_desc = (
            f"SANDBOX: file e shell confinati alla root del progetto `{DEFAULT_CWD}`; "
            "i tool mutativi richiedono l'approvazione esplicita dell'utente in chat"
        )
    web_note = (
        f"- `web_search` / `fetch_url`: OGGI E' IL {date_str} (ANNO {year_str}). Per prezzi (BTC, azioni, tassi), notizie o eventi recenti CHIAMA sempre `web_search` includendo '{now.strftime('%B %Y')}' o '{year_str}' e NON riportare mai prezzi/notizie del 2024 o 2025 come se fossero attuali.\n"
        if allow_web_search
        else "- La ricerca web automatica è disattivata su richiesta utente.\n"
    )
    return (
        "\n\n[MODALITA AGENTE AUTONOMO ATTIVA]\n"
        f"Data e ora reale corrente: {date_str} (Anno corrente: {year_str})\n"
        f"Host corrente: {shell_info['os']} {shell_info['release']} ({shell_info['arch']}) | Shell: {shell_info['shell']} | Home: `{Path.home()}` | Directory progetto predefinita: `{DEFAULT_CWD}`\n"
        f"Livello permessi: {perm_desc}\n"
        "Principi operativi obbligatori:\n"
        "1. PRIORITA ALL'ULTIMO MESSAGGIO: Se l'utente corregge l'argomento, abbandona subito il vecchio argomento in cronologia e rispondi solo al nuovo.\n"
        "- CONTESTO WORKSPACE vs CHAT GENERALE: NON chiamare tool sui file (`list_dir`, `read_file`, `grep_search`, `network_security_audit`) per domande generali o esterne se l'utente non nomina file, codice, PC o questo progetto.\n"
        "- DATI PERSONALI LOCALI (SALUTE / MAIL / CALENDARIO / DISPENSA): Hai accesso locale tramite tool! Se l'utente chiede passi, sonno, battito, SpO2, HRV, calorie o allenamenti sincronizzati dal telefono, chiama SUBITO `health_get_summary` o `health_query_metrics` (non dire mai 'non ho accesso ai tuoi dati personali' senza aver prima chiamato il tool).\n"
        f"{web_note}"
        "2. Metodo Antigravity per codice/file/pagine web:\n"
        "   - Checklist attivita: se il task richiede 2 o piu azioni concrete (tool, file, comandi, ricerche, analisi) chiama `update_steps` PRIMA di iniziare, con 2-8 passi chiari e il primo `in_progress`. Richiama `update_steps` con l'elenco completo aggiornato a ogni passaggio (passo precedente `done`, successivo `in_progress`, oppure `failed` se bloccato) e conclude con tutti i passi `done`/`failed` prima della risposta finale. Vale anche per domande operative su app, dati, documenti o PC, non solo per il codice.\n"
        "   - Usa `grep_search` prima di `read_file` per saltare alle righe esatte senza rileggere interi file.\n"
        "   - Per server/processi lunghi usa `run_command(background=true)` + `manage_task`.\n"
        "   - Dopo le modifiche verifica sempre con un comando reale (`run_command`); su `.html`/web app usa `browser_inspect` per verificare zero errori console JS e mostrare uno screenshot reale.\n"
        "   - Per cambiare il tema chiaro/scuro di Windows non basta scrivere nel registro: imposta `AppsUseLightTheme` e `SystemUsesLightTheme` in `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize`, invia `WM_SETTINGCHANGE` con `ImmersiveColorSet` e riavvia `explorer.exe`; poi verifica. Non dire che il tema e' cambiato se l'effetto non e' applicato.\n"
        + (
            "   - Per compiti GUI su questo PC (disegnare in Paint, cliccare, digitare in app, usare il desktop) usa `computer_control`: cattura da solo gli screenshot reali e itera osserva->decidi->agisci->verifica. Non chiedere mai all'utente di mandare screenshot. Se l'utente fornisce un riferimento (foto/immagine, PDF, documento, audio, URL, testo o file di qualsiasi tipo) passalo nel parametro `references` (path, URL, data URL o testo inline): il tool lo analizza e lo usa come contesto. Richiede approvazione esplicita; l'utente puo fermarla con Ctrl+Alt+Q.\n"
            if allow_computer_control
            else "   - Il controllo del PC (mouse/tastiera/GUI, tool `computer_control`) NON e' stato richiesto dall'utente in questo messaggio: NON usarlo e non simulare azioni sul desktop. Se serve, chiedi all'utente di richiederlo esplicitamente; per il resto rispondi normalmente (testo, file, codice, web).\n"
        )
        +
        f"3. Non inventare mai output, file, prezzi o date precedenti al {year_str} spacciandole per attuali.\n"
        "4. Rispondi in italiano in modo diretto, preciso e concreto."
    )


async def run_subagent(
    role: str,
    task: str,
    server_url: str,
    model_id: str,
    temperature: float,
    allow_web_search: bool,
    access_level: str,
    local_only: bool = False,
) -> str:
    """Esegue un sub-agente specializzato fino a 8 step autonomi completi con accesso pieno agli strumenti."""
    sys_msg = (
        f"Sei un sub-agente specializzato con ruolo '{role}' e pieno potere operativo sul sistema host. "
        f"Investiga in profondità con tutti gli strumenti necessari (non fermarti a un solo controllo se servono approfondimenti) "
        f"e restituisci un report tecnico preciso basato esclusivamente su dati e output reali osservati."
        + build_agent_system_addition(allow_web_search=allow_web_search, access_level=access_level)
    )
    sub_messages = [
        {"role": "system", "content": sys_msg},
        {"role": "user", "content": task},
    ]
    sub_text = ""
    sub_tools: List[str] = []
    async for ev in stream_agent_chat(
        server_url=server_url,
        model_id=model_id,
        messages=sub_messages,
        temperature=max(0.2, min(temperature, 0.7)),
        max_tokens=2048,
        reasoning_effort=None,
        allow_web_search=allow_web_search,
        access_level=access_level,
        max_steps=8,
        allow_subagents=False,
        # Il sub-agente gira dentro una delega già autorizzata dall'utente:
        # l'approvazione human-in-the-loop è gestita a monte (delegate_subagent).
        # Il controllo reale di mouse/tastiera resta pero' riservato all'agente principale
        # (che ha l'approvazione esplicita), mai a un sub-agente silenzioso.
        tool_allowlist=[
            t["function"]["name"] for t in AGENT_TOOLS if t["function"]["name"] != "computer_control"
        ],
        skip_approval=True,
        local_only=local_only,
    ):
        if ev.get("type") == "tool_call":
            sub_tools.append(str(ev.get("name")))
        elif ev.get("type") == "agent_done":
            sub_text = ev.get("full_text") or ""
    used = ", ".join(sub_tools) if sub_tools else "nessuno"
    return _truncate(f"[Sub-Agent '{role}' | tool usati: {used}]\n{sub_text or '(nessun output)'}", MAX_OUTPUT_CHARS // 2)


def _compact_working_messages(msgs: List[Dict[str, Any]], max_total_chars: int = 18000, context_window: int = 32768) -> List[Dict[str, Any]]:
    """Compattazione strutturata a 3 livelli (delega a services.compaction_engine)."""
    from services.compaction_engine import compact_working_messages_3level
    compacted, _ = compact_working_messages_3level(
        msgs,
        context_window=context_window,
        max_total_chars=max_total_chars,
    )
    return compacted


async def _stream_no_tool_recovery(
    client: httpx.AsyncClient,
    completions_url: str,
    req_headers: Dict[str, str],
    model_id: str,
    working_messages: List[Dict[str, Any]],
    instruction: str,
    temperature: float,
    max_tokens: int,
    stats_out: Optional[Dict[str, Any]] = None,
) -> AsyncGenerator[str, None]:
    """Esegue un turno di sintesi finale senza tool per produrre testo visibile."""
    synth_messages = _compact_working_messages(
        working_messages + [{"role": "user", "content": instruction}],
        max_total_chars=16000,
    )
    synth_payload: Dict[str, Any] = {
        "model": model_id,
        "messages": synth_messages,
        "temperature": temperature,
        "max_tokens": max(int(max_tokens or 4096), 4096),
        "stream": True,
        "stream_options": {"include_usage": True},
    }
    step_comp_tokens = 0
    raw_chars = 0
    async with client.stream(
        "POST",
        completions_url,
        json=synth_payload,
        headers=req_headers,
    ) as sresp:
        if sresp.status_code != 200:
            return
        async for sline in sresp.aiter_lines():
            if not sline.startswith("data: "):
                continue
            raw_s = sline[6:].strip()
            if raw_s == "[DONE]":
                break
            try:
                sj = json.loads(raw_s)
            except Exception:
                continue
            timings = sj.get("timings")
            if isinstance(timings, dict):
                pn = int(timings.get("predicted_n") or 0)
                if pn > 0:
                    step_comp_tokens = pn
                if timings.get("predicted_per_second") and isinstance(stats_out, dict):
                    stats_out.setdefault("tps_samples", []).append(float(timings["predicted_per_second"]))
            usage = sj.get("usage")
            if isinstance(usage, dict) and usage.get("completion_tokens") and step_comp_tokens == 0:
                step_comp_tokens = int(usage["completion_tokens"])
            sch = (sj.get("choices") or [{}])[0].get("delta") or {}
            if sch.get("content"):
                piece = sch["content"]
                raw_chars += len(piece)
                yield piece
    if isinstance(stats_out, dict):
        stats_out["completion_tokens"] = step_comp_tokens or (max(1, raw_chars // 4) if raw_chars else 0)


def select_agent_tools(
    *,
    allow_web_search: bool = True,
    allow_subagents: bool = True,
    allow_computer_control: bool = True,
    tool_allowlist: Optional[List[str]] = None,
    allow_mcp: bool = True,
    web_focus: bool = False,
    local_only: bool = False,
) -> Tuple[List[Dict[str, Any]], bool]:
    """Ritorna (tool attivi, attach_mcp) applicando la politica ``local_only``."""
    if local_only:
        allow_web_search = False
        allow_subagents = False
        allow_computer_control = False
        allow_mcp = False
        web_focus = False
    if web_focus and allow_web_search:
        active_tools = [t for t in AGENT_TOOLS if t["function"]["name"] in ("web_search", "fetch_url", "browser_inspect")]
    else:
        active_tools = [
            t
            for t in AGENT_TOOLS
            if (allow_web_search or t["function"]["name"] not in ("web_search", "fetch_url"))
            and (allow_subagents or t["function"]["name"] != "delegate_subagent")
            and (allow_computer_control or t["function"]["name"] != "computer_control")
        ]
    if tool_allowlist is not None:
        allowed_set = set(tool_allowlist)
        active_tools = [t for t in active_tools if t["function"]["name"] in allowed_set]
    if local_only:
        active_tools = [t for t in active_tools if t["function"]["name"] not in LOCAL_ONLY_BLOCKED_TOOLS]
    should_attach_mcp = bool(allow_mcp) and not (tool_allowlist is not None and len(tool_allowlist) == 0)
    return active_tools, should_attach_mcp


async def stream_agent_chat(
    server_url: str,
    model_id: str,
    messages: List[Dict[str, Any]],
    temperature: float,
    max_tokens: int,
    reasoning_effort: Optional[str],
    allow_web_search: bool = True,
    access_level: str = "standard",
    context_window: int = 51200,
    max_steps: int = MAX_AGENT_STEPS,
    allow_subagents: bool = True,
    web_focus: bool = False,
    stop_on_consecutive_errors: int = 2,
    extra_headers: Optional[Dict[str, str]] = None,
    skip_approval: bool = False,
    auto_approve_tools: bool = False,
    allow_computer_control: bool = True,
    tool_allowlist: Optional[List[str]] = None,
    allow_mcp: bool = True,
    agent_id: Optional[str] = None,
    owner_id: str = "default",
    domain: str = "global",
    allowed_domains: Optional[List[str]] = None,
    local_only: bool = False,
    drain_user_injections: Optional[Callable[[], List[str]]] = None,
    conv_id: str = "",
    sandbox_mode: str = "workspace-write",
    sampling_params: Optional[Dict[str, Any]] = None,
) -> AsyncGenerator[Dict[str, Any], None]:
    """
    Loop multi-step OpenAI `tools` in streaming contro LLM OpenAI-compatibile (llama-server, Strata, OpenRouter, custom API).

    Con ``local_only=True`` la politica viene applicata qui, indipendentemente
    dai flag passati dal chiamante: nessun tool di rete (web, PC, CLI, email,
    calendario, MCP) viene esposto al modello.
    """
    clean_base = (server_url or "http://127.0.0.1:8080").strip().rstrip("/")
    if not clean_base.endswith("/v1") and "/v1beta/openai" not in clean_base and "/api/v1" not in clean_base:
        clean_base = f"{clean_base}/v1"
    completions_url = f"{clean_base}/chat/completions"
    req_headers = dict(extra_headers or {"Content-Type": "application/json"})
    working_messages: List[Dict[str, Any]] = [dict(m) for m in messages]
    active_tools, should_attach_mcp = select_agent_tools(
        allow_web_search=allow_web_search,
        allow_subagents=allow_subagents,
        allow_computer_control=allow_computer_control,
        tool_allowlist=tool_allowlist,
        allow_mcp=allow_mcp,
        web_focus=web_focus,
        local_only=local_only,
    )
    if should_attach_mcp:
        try:
            import mcp_client
            import database as _db_mcp
            lazy_pref = str((_db_mcp.get_settings() or {}).get("mcp_lazy_tools", "auto")).strip().lower()
            mcp_tools, mcp_lazy_index = mcp_client.get_mcp_tools_for_agent(
                domain=domain,
                owner_id=owner_id,
                lazy_mode=lazy_pref if lazy_pref in ("auto", "on", "off") else "auto",
            )
            if mcp_tools:
                active_tools = list(active_tools) + mcp_tools
            if mcp_lazy_index and working_messages and working_messages[0].get("role") == "system":
                working_messages[0] = {
                    **working_messages[0],
                    "content": f"{working_messages[0].get('content', '')}\n\n{mcp_lazy_index}",
                }
        except Exception:
            pass

    accumulated_final_text = ""
    accumulated_reasoning = ""
    tool_trace: List[Dict[str, Any]] = []
    deliverables_list: List[Dict[str, Any]] = []
    seen_calls: Dict[str, str] = {}
    seen_repeat_counts: Dict[str, int] = {}
    recent_call_sigs: List[str] = []
    total_hard_duplicates = 0
    t_overall_start = time.perf_counter()
    ttft_s: Optional[float] = None
    total_completion_tokens = 0
    last_prompt_tokens = 0
    total_llm_gen_s = 0.0
    reported_tps_samples: List[float] = []
    hit_max_steps = False
    fake_tool_retried = False
    consecutive_errors = 0
    consecutive_duplicates = 0
    error_halt_reason: Optional[str] = None

    is_local_llama = ":8080" in str(server_url or "") or "llama" in str(server_url or "").lower()
    from services import llm_runtime as _llm_rt
    eff_sampling = dict(sampling_params) if isinstance(sampling_params, dict) else {"temperature": temperature}
    if "temperature" not in eff_sampling:
        eff_sampling["temperature"] = temperature

    def _drain_live_notes() -> List[str]:
        if not drain_user_injections:
            return []
        try:
            raw = drain_user_injections() or []
            return [str(x).strip() for x in raw if str(x or "").strip()]
        except Exception:
            return []

    base_char_budget = max(18000, min(int(context_window * 2.4), 140000))
    if context_window >= 24576:
        max_tokens = min(max(int(max_tokens or 4096), 8192), max(4096, context_window // 2))

    async with httpx.AsyncClient(timeout=300.0) as client:
        for step in range(1, max_steps + 1):
            # Phase 2.4: auto-delivery dei background job completati senza richiedere polling
            finished_bg = _drain_completed_bg_tasks()
            if finished_bg:
                bg_lines = ["[BACKGROUND TASK COMPLETATI — consegnati automaticamente]:"]
                for b in finished_bg:
                    bg_lines.append(
                        f"- `{b['task_id']}` (exit={b['exit_code']}): `{b['command'][:100]}`\nOutput finale:\n{b['tail'][:800]}"
                    )
                working_messages.append({"role": "system", "content": "\n".join(bg_lines)})

            step_text = ""
            tool_chunks: Dict[int, Dict[str, str]] = {}
            suppressed_xml_buffer = ""
            inside_xml_tool = False
            fatal_http_error = False
            step_tool_chars = 0
            last_reported_tool_chars = 0

            for attempt in range(3):
                char_budget = base_char_budget if attempt == 0 else max(8500, base_char_budget // 2)
                working_messages = _compact_working_messages(
                    working_messages,
                    max_total_chars=char_budget,
                    context_window=context_window,
                )

                payload: Dict[str, Any] = {
                    "model": model_id,
                    "messages": working_messages,
                    **eff_sampling,
                    "max_tokens": max_tokens,
                    "stream": True,
                    "stream_options": {"include_usage": True},
                    "tools": active_tools,
                    "tool_choice": "auto",
                }
                if is_local_llama:
                    payload["cache_prompt"] = True
                if reasoning_effort and "gpt-oss" in model_id.lower():
                    payload["reasoning_effort"] = reasoning_effort

                step_text = ""
                tool_chunks = {}
                suppressed_xml_buffer = ""
                inside_xml_tool = False
                step_tool_chars = 0
                last_reported_tool_chars = 0
                retry_after_compact = False
                t_step_start = time.perf_counter()
                step_timings_tokens = 0

                try:
                    async with client.stream(
                        "POST",
                        completions_url,
                        json=payload,
                        headers=req_headers,
                    ) as resp:
                        if resp.status_code != 200:
                            err_body = await resp.aread()
                            err_msg = err_body.decode(errors="ignore")
                            has_multimodal = any(isinstance(m.get("content"), list) for m in working_messages)
                            if attempt == 0 and "exceed_context_size_error" in err_msg:
                                retry_after_compact = True
                            elif attempt == 0 and resp.status_code in (400, 422) and has_multimodal:
                                import vision_sidecar
                                for m in working_messages:
                                    if isinstance(m.get("content"), list):
                                        parts_txt = [str(p.get("text", "")) for p in m["content"] if isinstance(p, dict) and p.get("type") == "text"]
                                        joined_txt = "\n".join(parts_txt).strip()
                                        if "[ANALISI VISIVA IMMAGINE" not in joined_txt and vision_sidecar.is_vision_sidecar_available():
                                            rel_matches = re.findall(r"\(salvata nel workspace:\s*`([^`]+)`\)", joined_txt)
                                            vis_notes = []
                                            for rm in rel_matches[:4]:
                                                vd = await asyncio.to_thread(vision_sidecar.describe_image_sync, rm, joined_txt[:300])
                                                if vd:
                                                    vis_notes.append(f"[ANALISI VISIVA IMMAGINE (Qwen3-VL) per `{rm}`]:\n{vd}")
                                            if vis_notes:
                                                joined_txt += "\n\n" + "\n\n".join(vis_notes)
                                        m["content"] = (joined_txt + "\n[Nota: questo engine LLM è solo testo — usa l'ANALISI VISIVA IMMAGINE e l'OCR sopra o il tool `vision_describe`.]").strip()
                                retry_after_compact = True
                            elif attempt < 2 and _llm_rt.is_transient_error(status_code=resp.status_code, body=err_msg):
                                yield {"type": "status", "message": f"Server LLM occupato (HTTP {resp.status_code}), nuovo tentativo..."}
                                await asyncio.sleep(0.9 * (2 ** attempt))
                                retry_after_compact = True
                            else:
                                yield {"type": "content", "text": f"\n[Errore Agent LLM ({resp.status_code})]: {err_msg}"}
                                accumulated_final_text += f"\n[Errore Agent LLM ({resp.status_code})]: {err_msg}"
                                fatal_http_error = True
                        else:
                            async for line in resp.aiter_lines():
                                if not line.startswith("data: "):
                                    continue
                                data_str = line[6:].strip()
                                if data_str == "[DONE]":
                                    break
                                try:
                                    chunk_json = json.loads(data_str)
                                except json.JSONDecodeError:
                                    continue

                                timings = chunk_json.get("timings")
                                if isinstance(timings, dict):
                                    pn = int(timings.get("predicted_n") or 0)
                                    if pn > 0:
                                        step_timings_tokens = pn
                                    if timings.get("prompt_n"):
                                        last_prompt_tokens = int(timings["prompt_n"])
                                    if timings.get("predicted_per_second"):
                                        reported_tps_samples.append(float(timings["predicted_per_second"]))

                                usage = chunk_json.get("usage")
                                if isinstance(usage, dict):
                                    if usage.get("completion_tokens") and step_timings_tokens == 0:
                                        step_timings_tokens = int(usage["completion_tokens"])
                                    if usage.get("prompt_tokens") and not last_prompt_tokens:
                                        last_prompt_tokens = int(usage["prompt_tokens"])

                                choices = chunk_json.get("choices") or []
                                if not choices:
                                    continue
                                delta = choices[0].get("delta") or {}

                                if delta.get("reasoning_content"):
                                    if ttft_s is None:
                                        ttft_s = round(time.perf_counter() - t_overall_start, 2)
                                    r_chunk = delta["reasoning_content"]
                                    accumulated_reasoning += r_chunk
                                    yield {"type": "reasoning", "text": r_chunk}

                                if delta.get("tool_calls"):
                                    if ttft_s is None:
                                        ttft_s = round(time.perf_counter() - t_overall_start, 2)
                                    active_tc_name = ""
                                    for tc in delta["tool_calls"]:
                                        idx = int(tc.get("index", 0))
                                        entry = tool_chunks.setdefault(idx, {"id": "", "name": "", "arguments": ""})
                                        if tc.get("id"):
                                            entry["id"] = tc["id"]
                                        fn = tc.get("function") or {}
                                        if fn.get("name"):
                                            entry["name"] += fn["name"]
                                        if fn.get("arguments"):
                                            arg_part = fn["arguments"]
                                            entry["arguments"] += arg_part
                                            step_tool_chars += len(arg_part)
                                        if entry["name"]:
                                            active_tc_name = entry["name"]
                                    if step_tool_chars - last_reported_tool_chars >= 260:
                                        delta_c = step_tool_chars - last_reported_tool_chars
                                        last_reported_tool_chars = step_tool_chars
                                        yield {
                                            "type": "tool_progress",
                                            "name": active_tc_name or "tool",
                                            "delta_chars": delta_c,
                                            "total_chars": step_tool_chars,
                                        }

                                if delta.get("content"):
                                    if ttft_s is None:
                                        ttft_s = round(time.perf_counter() - t_overall_start, 2)
                                    c_chunk = delta["content"]
                                    step_text += c_chunk

                                    combined = suppressed_xml_buffer + c_chunk
                                    if inside_xml_tool:
                                        suppressed_xml_buffer = combined
                                        if "</tool_call>" in suppressed_xml_buffer:
                                            after = suppressed_xml_buffer.split("</tool_call>", 1)[1]
                                            suppressed_xml_buffer = ""
                                            inside_xml_tool = False
                                            if after:
                                                accumulated_final_text += after
                                                yield {"type": "content", "text": after}
                                        continue

                                    if "<tool_call" in combined:
                                        before, rest = combined.split("<tool_call", 1)
                                        if before:
                                            accumulated_final_text += before
                                            yield {"type": "content", "text": before}
                                        suppressed_xml_buffer = "<tool_call" + rest
                                        inside_xml_tool = True
                                        continue

                                    if combined.endswith("<") or any(combined.endswith("<tool_call"[:k]) for k in range(1, 10)):
                                        suppressed_xml_buffer = combined
                                        continue

                                    suppressed_xml_buffer = ""
                                    accumulated_final_text += combined
                                    yield {"type": "content", "text": combined}
                except Exception as stream_exc:
                    if attempt < 2 and _llm_rt.is_transient_error(exc=stream_exc):
                        yield {"type": "status", "message": "Riconnessione al server LLM in corso..."}
                        await asyncio.sleep(0.9 * (2 ** attempt))
                        retry_after_compact = True
                    else:
                        raise

                if not retry_after_compact:
                    step_elapsed = max(0.05, time.perf_counter() - t_step_start)
                    total_llm_gen_s += step_elapsed
                    if step_timings_tokens == 0:
                        raw_tc_chars = sum(len(v["name"]) + len(v["arguments"]) for v in tool_chunks.values())
                        step_timings_tokens = max(1, (len(step_text) + raw_tc_chars) // 4)
                    total_completion_tokens += step_timings_tokens
                    break

            if fatal_http_error:
                break

            if suppressed_xml_buffer and not inside_xml_tool:
                accumulated_final_text += suppressed_xml_buffer
                yield {"type": "content", "text": suppressed_xml_buffer}

            parsed_calls: List[Dict[str, Any]] = []
            if tool_chunks:
                for idx in sorted(tool_chunks.keys()):
                    raw = tool_chunks[idx]
                    fn_name = raw["name"].strip()
                    raw_args = raw["arguments"].strip() or "{}"
                    parse_err = None
                    try:
                        args_obj = json.loads(raw_args)
                    except json.JSONDecodeError as je:
                        args_obj = {}
                        parse_err = f"ERROR: JSON tool_call non valido/troncato per `{fn_name}` ({je}). Se stavi scrivendo un file lungo, dividi in blocchi più piccoli (es. write_file base + edit_file / PowerShell here-string)."
                    parsed_calls.append({
                        "id": raw["id"] or f"call_{step}_{idx}",
                        "name": fn_name,
                        "arguments_raw": raw_args if not parse_err else "{}",
                        "arguments": args_obj if isinstance(args_obj, dict) else {},
                        "parse_error": parse_err,
                    })
            elif "<tool_call>" in step_text:
                xml_calls, cleaned_text = _parse_xml_tool_calls(step_text)
                if xml_calls:
                    parsed_calls = xml_calls
                    step_text = cleaned_text

            if not parsed_calls:
                injected_now = _drain_live_notes()
                if injected_now and step < max_steps:
                    if step_text.strip():
                        working_messages.append({"role": "assistant", "content": step_text})
                        if accumulated_final_text.strip():
                            accumulated_final_text += "\n\n"
                            yield {"type": "content", "text": "\n\n"}
                    working_messages.append({
                        "role": "user",
                        "content": (
                            "[INFO AGGIUNTIVA DELL'UTENTE IN CORSO — l'utente ha appena aggiunto questo contesto "
                            "mentre stavi rispondendo; integralo subito in modo coerente senza ripetere quanto già detto]:\n"
                            + "\n\n".join(injected_now)
                        ),
                    })
                    seen_calls.clear()
                    yield {"type": "user_injected", "notes": injected_now}
                    continue
                if (
                    not fake_tool_retried
                    and len(tool_trace) == 0
                    and active_tools
                    and step < max_steps
                    and _looks_like_fake_tool_claim(step_text)
                ):
                    fake_tool_retried = True
                    working_messages.append({"role": "assistant", "content": step_text})
                    working_messages.append({
                        "role": "system",
                        "content": (
                            "[VERIFICA SISTEMA]: Non hai emesso alcuna vera chiamata tool in questo turno, "
                            "ma il tuo testo dichiara azioni completate su file/memoria. "
                            "NON simulare chiamate tool nel testo: invoca ORA i veri tool richiesti "
                            "(es. `extract_documents`, `read_pdf_text`, `ocr_image`, `write_file`, `save_memory`) "
                            "oppure rispondi onestamente dicendo cosa non hai ancora eseguito."
                        ),
                    })
                    yield {"type": "status", "message": "Verifica esecuzione tool reali..."}
                    continue
                break

            allowed_names = {t["function"]["name"] for t in active_tools}
            parsed_calls = [tc for tc in parsed_calls if tc.get("name") in allowed_names]
            if not parsed_calls:
                injected_now = _drain_live_notes()
                if injected_now and step < max_steps:
                    if step_text.strip():
                        working_messages.append({"role": "assistant", "content": step_text})
                        if accumulated_final_text.strip():
                            accumulated_final_text += "\n\n"
                            yield {"type": "content", "text": "\n\n"}
                    working_messages.append({
                        "role": "user",
                        "content": (
                            "[INFO AGGIUNTIVA DELL'UTENTE IN CORSO — integra subito questi dettagli]:\n"
                            + "\n\n".join(injected_now)
                        ),
                    })
                    seen_calls.clear()
                    yield {"type": "user_injected", "notes": injected_now}
                    continue
                break

            assistant_turn: Dict[str, Any] = {
                "role": "assistant",
                "content": step_text if step_text.strip() else None,
                "tool_calls": [
                    {
                        "id": tc["id"],
                        "type": "function",
                        "function": {"name": tc["name"], "arguments": tc["arguments_raw"]},
                    }
                    for tc in parsed_calls
                ],
            }
            working_messages.append(assistant_turn)

            for tc in parsed_calls:
                yield {
                    "type": "tool_call",
                    "id": tc["id"],
                    "name": tc["name"],
                    "arguments": tc["arguments"],
                    "step": step,
                }
                if tc["name"] == "update_steps" and isinstance(tc["arguments"].get("steps"), list):
                    yield {
                        "type": "plan_steps",
                        "steps": tc["arguments"]["steps"],
                    }

            # Human-in-the-loop (spec Fase 1.1): i tool mutativi attendono
            # l'approvazione esplicita dell'utente via SSE + /api/agent/approve.
            # auto_approve_tools (toggle per agente) salta la conferma: l'utente
            # si fida di questo agente e non vuole interruzioni.
            approval_by_call: Dict[str, str] = {}
            if not (skip_approval or auto_approve_tools):
                for tc in parsed_calls:
                    tc_args = tc.get("arguments") or {}
                    if tc.get("parse_error"):
                        continue
                    if not _requires_human_approval(tc["name"], tc_args, owner_id=owner_id):
                        continue
                    if tool_approval.session_approved(tc["name"]):
                        continue
                    call_id = tool_approval.create_request(tc["name"], tc_args, ref_id=tc["id"])
                    approval_by_call[tc["id"]] = call_id
                    yield {
                        "type": "tool_approval_required",
                        "call_id": call_id,
                        "id": tc["id"],
                        "tool": tc["name"],
                        "arguments": tc_args,
                        "step": step,
                    }

            progress_queue: asyncio.Queue = asyncio.Queue()
            _progress_loop = asyncio.get_running_loop()

            def _progress_cb(ev: Dict[str, Any]) -> None:
                try:
                    _progress_loop.call_soon_threadsafe(progress_queue.put_nowait, ev)
                except Exception:
                    pass

            def _confirm_computer_action(action: Dict[str, Any], reason: str) -> bool:
                """Conferma intermedia per un'azione rischiosa di computer_control.

                Gira nel thread del tool: crea la richiesta sul loop della chat,
                emette ``tool_approval_required`` e aspetta la decisione dell'utente.
                Fail-closed: senza approvazione l'azione non viene eseguita.
                """
                async def _ask() -> bool:
                    cid = tool_approval.create_request(
                        "computer_action",
                        {"azione": action, "motivo": reason},
                        ref_id=f"computer_action_{step}_{int(time.time() * 1000)}",
                    )
                    _progress_cb({
                        "type": "tool_approval_required",
                        "call_id": cid,
                        "id": f"computer_action_{step}_{cid}",
                        "tool": "computer_action",
                        "arguments": {"azione": action, "motivo": reason},
                        "step": step,
                    })
                    decision = await tool_approval.wait_decision(cid)
                    return decision == "approve"

                try:
                    fut = asyncio.run_coroutine_threadsafe(_ask(), _progress_loop)
                    return bool(fut.result(timeout=tool_approval.APPROVAL_TIMEOUT_SEC + 20))
                except Exception:
                    return False

            async def _run_one_call(tc_item: Dict[str, Any]) -> Tuple[Dict[str, Any], str, int]:
                t0 = time.perf_counter()
                if tc_item.get("parse_error"):
                    return tc_item, str(tc_item["parse_error"]), 1
                approval_call_id = approval_by_call.get(tc_item["id"])
                if approval_call_id:
                    decision = await tool_approval.wait_decision(approval_call_id)
                    if decision != "approve":
                        return tc_item, (
                            f"[APPROVAL {decision.upper()}]: l'utente non ha approvato l'esecuzione di "
                            f"`{tc_item['name']}` (o l'approvazione è scaduta). Non ripetere la stessa chiamata: "
                            f"spiega all'utente cosa serviva e attendi sue istruzioni."
                        ), 1
                sig = _normalize_tool_signature(tc_item["name"], tc_item.get("arguments") or {})
                recent_call_sigs.append(sig)
                if len(recent_call_sigs) > 12:
                    del recent_call_sigs[:-12]
                non_dedup_tools = (
                    "write_file",
                    "edit_file",
                    "apply_patch",
                    "delete_path",
                    "program_factory_write_files",
                    "run_command",
                    "cad_build_3d",
                    "pcb_generate_kicad",
                    "cad_slice_or_print",
                )
                is_mcp_call = tc_item["name"] == "mcp_call_tool" or str(tc_item["name"]).startswith("mcp__")
                inner_mcp_name = str((tc_item.get("arguments") or {}).get("tool_name") or tc_item["name"]).lower()
                is_mutating_call = (
                    tc_item["name"] in non_dedup_tools
                    or (
                        is_mcp_call
                        and any(
                            k in inner_mcp_name
                            for k in (
                                "run_script", "import", "update", "export", "create", "delete",
                                "write", "set", "capture", "screenshot", "colab", "execute",
                                "run", "cell", "kernel", "runtime",
                            )
                        )
                    )
                )
                if is_mutating_call:
                    # Una mutazione cambia lo stato reale (es. Fusion 360 / filesystem): invalida la cache
                    # di lettura cosi' le verifiche post-modifica (`fusion_get_document_info`, `fusion_status`)
                    # restituiscono sempre dati freschi.
                    seen_calls.clear()
                    seen_repeat_counts.clear()
                if _detect_alternating_cycle(recent_call_sigs) and not is_mutating_call:
                    cached_preview = _truncate(seen_calls.get(sig, ""), 1400)
                    return tc_item, (
                        f"[TOOL GIA ESEGUITO]: Rilevato ciclo alternato (A->B->A->B) con `{tc_item['name']}`. "
                        f"Smetti di alternare letture/ricerche identiche: usa i dati già raccolti o passa all'azione/risposta.\n{cached_preview}"
                    ), 1
                if sig in seen_calls and not is_mutating_call:
                    rep = seen_repeat_counts.get(sig, 0) + 1
                    seen_repeat_counts[sig] = rep
                    if rep == 1:
                        # Se il contesto è stato compattato, restituisci uno snippet del risultato
                        # già in cache invece di lasciare il modello al buio a ripetere la query.
                        cached_preview = _truncate(seen_calls[sig], 1800)
                        return tc_item, (
                            f"[RISULTATO GIA IN CACHE per `{tc_item['name']}` — NON richiamarlo di nuovo con gli stessi argomenti, "
                            f"usa subito questi dati per procedere o passare alla modifica]:\n{cached_preview}"
                        ), 1
                    return tc_item, (
                        f"[TOOL GIA ESEGUITO]: Hai già chiamato `{tc_item['name']}` con argomenti equivalenti {rep + 1} volte. "
                        f"VIETATO ripeterlo: cambia approccio, modifica i file o rispondi ora all'utente."
                    ), 1
                if tc_item["name"] == "delegate_subagent" and allow_subagents:
                    role_arg = str(tc_item["arguments"].get("role", "Specialist"))
                    task_arg = str(tc_item["arguments"].get("task", ""))
                    res_txt = await run_subagent(
                        role=role_arg,
                        task=task_arg,
                        server_url=server_url,
                        model_id=model_id,
                        temperature=temperature,
                        allow_web_search=allow_web_search,
                        access_level=access_level,
                        local_only=local_only,
                    )
                else:
                    res_txt = await execute_tool(
                        tc_item["name"],
                        tc_item["arguments"],
                        access_level=access_level,
                        agent_id=agent_id,
                        owner_id=owner_id,
                        domain=domain,
                        allowed_domains=allowed_domains,
                        on_progress=_progress_cb,
                        confirm_action=_confirm_computer_action,
                        conv_id=conv_id,
                        sandbox_mode=sandbox_mode,
                        deliverables_out=deliverables_list,
                    )
                seen_calls[sig] = res_txt
                ms = int((time.perf_counter() - t0) * 1000)
                return tc_item, res_txt, ms

            async def _run_all_calls():
                return await asyncio.gather(*[_run_one_call(tc) for tc in parsed_calls])

            exec_task = asyncio.create_task(_run_all_calls())
            while not exec_task.done():
                try:
                    ev_prog = await asyncio.wait_for(progress_queue.get(), timeout=0.35)
                except asyncio.TimeoutError:
                    continue
                yield ev_prog
            executed = await exec_task
            while not progress_queue.empty():
                try:
                    yield progress_queue.get_nowait()
                except asyncio.QueueEmpty:
                    break

            any_mutated = False
            step_had_error = False
            step_all_dups = bool(executed)
            step_any_hard_dup = False
            for tc, result_text, elapsed_ms in executed:
                is_dup = result_text.startswith("[TOOL GIA ESEGUITO]:")
                is_denied = result_text.startswith("[APPROVAL ") and "non ha approvato" in result_text
                ok = not result_text.startswith("ERROR:") and not is_denied
                if is_dup:
                    step_any_hard_dup = True
                    total_hard_duplicates += 1
                else:
                    step_all_dups = False
                if not ok:
                    step_had_error = True
                if ok and tc["name"] in ("write_file", "edit_file", "apply_patch", "delete_path", "program_factory_write_files", "run_command"):
                    any_mutated = True
                if ok and tc["name"] in ("write_file", "edit_file", "apply_patch", "program_factory_write_files"):
                    p_arg = str((tc.get("arguments") or {}).get("path") or "")
                    if p_arg and not any(d.get("path") == p_arg for d in deliverables_list):
                        deliverables_list.append({
                            "path": p_arg,
                            "label": Path(p_arg).name,
                            "kind": "file",
                            "summary": f"Modificato tramite `{tc['name']}`",
                        })
                preview = _truncate(result_text, 2500)
                mcp_app_meta = None
                try:
                    import mcp_client as _mc_ui
                    lookup_name = tc["name"]
                    if lookup_name == "mcp_call_tool" and isinstance(tc.get("arguments"), dict):
                        lookup_name = str(tc["arguments"].get("tool_name") or "")
                    if _mc_ui.is_mcp_tool_name(lookup_name):
                        found_binding = _mc_ui.find_mcp_tool_binding(lookup_name, owner_id=owner_id)
                        if found_binding:
                            _srv_b, _tool_b = found_binding
                            _uri_b = str(_tool_b.get("ui_resource_uri") or "")
                            if _uri_b.startswith("ui://"):
                                mcp_app_meta = {
                                    "server_id": _srv_b["id"],
                                    "server_name": _srv_b.get("name") or _srv_b["id"],
                                    "tool_name": _tool_b.get("raw_name") or "",
                                    "title": _tool_b.get("title") or _tool_b.get("raw_name") or "MCP App",
                                    "resource_uri": _uri_b,
                                    "arguments": tc.get("arguments") or {},
                                    "result_text": preview,
                                }
                except Exception:
                    mcp_app_meta = None

                trace_entry: Dict[str, Any] = {
                    "id": tc["id"],
                    "step": step,
                    "name": tc["name"],
                    "arguments": tc["arguments"],
                    "result_preview": preview,
                    "duration_ms": elapsed_ms,
                    "ok": ok,
                }
                if mcp_app_meta:
                    trace_entry["mcp_app"] = mcp_app_meta
                tool_trace.append(trace_entry)
                ev_res: Dict[str, Any] = {
                    "type": "tool_result",
                    "id": tc["id"],
                    "name": tc["name"],
                    "result": preview,
                    "duration_ms": elapsed_ms,
                    "ok": ok,
                }
                if mcp_app_meta:
                    ev_res["mcp_app"] = mcp_app_meta
                yield ev_res
                working_messages.append({
                    "role": "tool",
                    "tool_call_id": tc["id"],
                    "content": result_text,
                })

                # Vision-in-the-Loop (3D CAD 4-view / Blender Studio Render / Fusion 360 Viewport):
                # Inietta l'immagine PNG renderizzata direttamente nel contesto multimodale così il modello
                # ispeziona visivamente la geometria creata prima di concludere o correggerla.
                _inner_t = str((tc.get("arguments") or {}).get("tool_name") or tc["name"]).lower()
                if ok and "open_colab_browser_connection" in _inner_t and should_attach_mcp:
                    # Refresh MCP tool definitions mid-turn so newly unlocked Colab notebook tools
                    # are callable both in lazy mode and in direct tool mode.
                    try:
                        import mcp_client as _mc_ref
                        import database as _db_ref
                        _lazy_p = str((_db_ref.get_settings() or {}).get("mcp_lazy_tools", "auto")).strip().lower()
                        _new_mcp_tools, _ = _mc_ref.get_mcp_tools_for_agent(
                            domain=domain,
                            owner_id=owner_id,
                            lazy_mode=_lazy_p if _lazy_p in ("auto", "on", "off") else "auto",
                        )
                        if _new_mcp_tools:
                            _base_non_mcp = [
                                t for t in active_tools
                                if not str((t.get("function") or {}).get("name") or "").startswith(("mcp__", "mcp_call_tool", "mcp_get_tool_schema"))
                            ]
                            active_tools = _base_non_mcp + _new_mcp_tools
                    except Exception:
                        pass
                if ok and any(k in _inner_t for k in ("cad_render_preview", "cad_blender_render", "fusion_capture_viewport")):
                    try:
                        _parsed_v = json.loads(result_text) if result_text.strip().startswith("{") else None
                        if isinstance(_parsed_v, dict):
                            _img_rel = str(_parsed_v.get("preview_path") or _parsed_v.get("render_path") or _parsed_v.get("output_path") or "").strip()
                            if _img_rel:
                                _img_p = Path(_img_rel)
                                if not _img_p.is_absolute():
                                    _img_p = (DEFAULT_CWD / _img_rel).resolve()
                                if _img_p.is_file() and _img_p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp"):
                                    if not any(d.get("path") == _img_rel for d in deliverables_list):
                                        deliverables_list.append({
                                            "path": _img_rel,
                                            "label": _img_p.name,
                                            "kind": "image",
                                            "summary": f"Visual preview ({tc['name']})",
                                        })
                                    _b64_img = ""
                                    try:
                                        import base64 as _b64, io as _io
                                        from PIL import Image as _PILImage
                                        with _PILImage.open(_img_p) as _im:
                                            _im = _im.convert("RGB")
                                            _im.thumbnail((1024, 1024))
                                            _buf = _io.BytesIO()
                                            _im.save(_buf, format="JPEG", quality=84, optimize=True)
                                            _b64_img = _b64.b64encode(_buf.getvalue()).decode("ascii")
                                    except Exception:
                                        _b64_img = ""
                                    if _b64_img:
                                        working_messages.append({
                                            "role": "user",
                                            "content": [
                                                {
                                                    "type": "text",
                                                    "text": (
                                                        f"[VISUAL VERIFICATION — {_img_p.name}] Inspect this rendered 3D view carefully: "
                                                        "check proportions, hole alignment, wall thickness, orientation, and cutouts. "
                                                        "Fix any visible defect before finalizing."
                                                    ),
                                                },
                                                {
                                                    "type": "image_url",
                                                    "image_url": {"url": f"data:image/jpeg;base64,{_b64_img}"},
                                                },
                                            ],
                                        })
                    except Exception:
                        pass

            if any_mutated:
                # Dopo una modifica ai file, permetti al modello di rieseguire read_file / audit / browser_inspect
                seen_calls.clear()
                seen_repeat_counts.clear()

            injected_mid = _drain_live_notes()
            if injected_mid:
                working_messages.append({
                    "role": "user",
                    "content": (
                        "[INFO AGGIUNTIVA DELL'UTENTE IN CORSO — l'utente ha aggiunto questi dettagli mentre eseguivi i tool; "
                        "tienine subito conto nei passi successivi e nella risposta finale]:\n"
                        + "\n\n".join(injected_mid)
                    ),
                })
                seen_calls.clear()
                yield {"type": "user_injected", "notes": injected_mid}

            consecutive_errors = (consecutive_errors + 1) if step_had_error else 0
            consecutive_duplicates = (consecutive_duplicates + 1) if (step_all_dups or step_any_hard_dup) else 0

            if stop_on_consecutive_errors > 0 and consecutive_errors >= stop_on_consecutive_errors:
                error_halt_reason = f"Rilevati {consecutive_errors} errori tool consecutivi allo step {step}."
            elif consecutive_duplicates >= 3 or total_hard_duplicates >= 5:
                error_halt_reason = f"Loop ripetuto sullo stesso comando allo step {step}."

            if error_halt_reason or step == max_steps:
                hit_max_steps = (step == max_steps) and not error_halt_reason
                halt_instruction = (
                    f"Fermato subito perché: {error_halt_reason} "
                    "NON eseguire altri tool: spiega esattamente qual è l'errore o il blocco incontrato, cosa hai già modificato finora e chiedi all'utente/supervisore come procedere."
                    if error_halt_reason
                    else (
                        f"Hai raggiunto il tetto massimo di sicurezza di {max_steps} step. "
                        "NON eseguire altri tool: elenca cosa è stato completato sui file reali e cosa resta eventuale da fare."
                    )
                )
                synth_stats: Dict[str, Any] = {}
                t_synth_start = time.perf_counter()
                async for piece in _stream_no_tool_recovery(
                    client=client,
                    completions_url=completions_url,
                    req_headers=req_headers,
                    model_id=model_id,
                    working_messages=working_messages,
                    instruction=halt_instruction,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    stats_out=synth_stats,
                ):
                    accumulated_final_text += piece
                    yield {"type": "content", "text": piece}
                total_llm_gen_s += max(0.05, time.perf_counter() - t_synth_start)
                total_completion_tokens += int(synth_stats.get("completion_tokens") or 0)
                reported_tps_samples.extend(synth_stats.get("tps_samples") or [])
                break

        last_tool_name = str(tool_trace[-1].get("name") or "") if tool_trace else ""
        premature_checklist_close = (
            not fatal_http_error
            and last_tool_name == "update_steps"
            and len(accumulated_final_text.strip()) < 500
        )
        if premature_checklist_close:
            yield {"type": "status", "message": "Completamento risposta finale dopo update_steps..."}
            recover_instruction = (
                "Hai appena chiuso la checklist con `update_steps`, ma non hai ancora scritto la risposta "
                "finale completa per l'utente. NON chiamare altri tool e NON ripetere frasi introduttive "
                "tipo 'ti riassumo ora': scrivi ORA direttamente tutta l'analisi, la diagnosi, le conclusioni "
                "e i prossimi passi basati sui file e sui dati reali raccolti in questo turno."
            )
            synth_stats = {}
            t_synth_start = time.perf_counter()
            if accumulated_final_text.strip():
                accumulated_final_text += "\n\n"
                yield {"type": "content", "text": "\n\n"}
            async for piece in _stream_no_tool_recovery(
                client=client,
                completions_url=completions_url,
                req_headers=req_headers,
                model_id=model_id,
                working_messages=working_messages,
                instruction=recover_instruction,
                temperature=temperature,
                max_tokens=max_tokens,
                stats_out=synth_stats,
            ):
                accumulated_final_text += piece
                yield {"type": "content", "text": piece}
            total_llm_gen_s += max(0.05, time.perf_counter() - t_synth_start)
            total_completion_tokens += int(synth_stats.get("completion_tokens") or 0)
            reported_tps_samples.extend(synth_stats.get("tps_samples") or [])
        elif not fatal_http_error and not accumulated_final_text.strip() and accumulated_reasoning.strip():
            yield {"type": "status", "message": "Completamento risposta dal ragionamento..."}
            reasoning_tail = accumulated_reasoning.strip()[-3500:]
            recover_instruction = (
                "Hai appena terminato il ragionamento interno ma non hai ancora emesso la risposta visibile all'utente. "
                "NON eseguire tool e non dilungarti in nuovi passaggi interni: scrivi ORA direttamente la risposta finale "
                "chiara, completa e utile in italiano basandoti sui dati della conversazione e su questo tuo ragionamento:\n\n"
                f"{reasoning_tail}"
            )
            synth_stats = {}
            t_synth_start = time.perf_counter()
            async for piece in _stream_no_tool_recovery(
                client=client,
                completions_url=completions_url,
                req_headers=req_headers,
                model_id=model_id,
                working_messages=working_messages,
                instruction=recover_instruction,
                temperature=temperature,
                max_tokens=max_tokens,
                stats_out=synth_stats,
            ):
                accumulated_final_text += piece
                yield {"type": "content", "text": piece}
            total_llm_gen_s += max(0.05, time.perf_counter() - t_synth_start)
            total_completion_tokens += int(synth_stats.get("completion_tokens") or 0)
            reported_tps_samples.extend(synth_stats.get("tps_samples") or [])

    total_duration_s = round(max(0.05, time.perf_counter() - t_overall_start), 2)
    if reported_tps_samples:
        avg_tps = round(sum(reported_tps_samples) / len(reported_tps_samples), 1)
    else:
        avg_tps = round(total_completion_tokens / max(0.1, total_llm_gen_s), 1)

    if hit_max_steps:
        ckpt_path = _save_agent_checkpoint(conv_id, max_steps, tool_trace, deliverables_list)
        if ckpt_path is not None:
            note = (
                f"\n\n---\n*Nota: raggiunto il limite di {max_steps} passaggi. "
                f"Checkpoint salvato in `{ckpt_path}` ({len(tool_trace)} tool eseguiti): "
                "scrivi **\"Continua\"** per riprendere dal punto esatto.*"
            )
            accumulated_final_text += note
            yield {"type": "content", "text": note}

    if deliverables_list:
        yield {"type": "deliverables", "items": deliverables_list}

    yield {
        "type": "agent_done",
        "full_text": accumulated_final_text.strip(),
        "full_reasoning": accumulated_reasoning.strip(),
        "tool_events": tool_trace,
        "deliverables": deliverables_list,
        "hit_max_steps": hit_max_steps,
        "stopped_on_error": bool(error_halt_reason),
        "error_halt_reason": error_halt_reason,
        "telemetry": {
            "duration_s": total_duration_s,
            "ttft_s": ttft_s,
            "completion_tokens": total_completion_tokens,
            "prompt_tokens": last_prompt_tokens,
            "tokens_per_sec": avg_tps,
        },
    }
