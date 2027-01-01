"""1-click Cloudflare Quick Tunnel manager (zero VPN, HTTPS).

Spawns ``cloudflared tunnel --url http://127.0.0.1:<port> --no-autoupdate`` in
a background process so mobile users outside the home LAN can reach Omniko
over HTTPS without installing Tailscale or opening router ports.
"""

from __future__ import annotations

import atexit
import os
import re
import shutil
import subprocess
import threading
import time
from typing import Any, Dict, Optional

_TRY_CF_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com", re.IGNORECASE)
_INSTALL_URL = "https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"

_lock = threading.Lock()
_proc: Optional[subprocess.Popen[str]] = None
_tunnel_url: str = ""
_tunnel_port: int = 8000
_last_error: str = ""
_url_event = threading.Event()


def _find_cloudflared() -> str:
    found = shutil.which("cloudflared")
    if found:
        return found
    if os.name == "nt":
        for candidate in (
            r"C:\Program Files (x86)\cloudflared\cloudflared.exe",
            r"C:\Program Files\cloudflared\cloudflared.exe",
        ):
            if os.path.isfile(candidate):
                return candidate
    return ""


def _has_api_token() -> bool:
    if os.environ.get("OMNILOCAL_API_TOKEN", "").strip():
        return True
    try:
        from server_core import get_configured_api_token

        return bool(get_configured_api_token())
    except Exception:
        return False


def _is_running_unlocked() -> bool:
    return _proc is not None and _proc.poll() is None


def get_status() -> Dict[str, Any]:
    binary = _find_cloudflared()
    with _lock:
        running = _is_running_unlocked()
        if not running and _proc is not None:
            url = ""
        else:
            url = _tunnel_url if running else ""
        return {
            "installed": bool(binary),
            "binary_path": binary,
            "running": running,
            "url": url,
            "port": _tunnel_port,
            "error": _last_error,
            "token_configured": _has_api_token(),
            "install_url": _INSTALL_URL,
        }


def _reader_loop(proc: subprocess.Popen[str]) -> None:
    global _tunnel_url, _last_error
    stream = proc.stdout
    if stream is None:
        return
    try:
        for line in stream:
            if not line:
                continue
            m = _TRY_CF_RE.search(line)
            if m:
                with _lock:
                    _tunnel_url = m.group(0)
                    _last_error = ""
                _url_event.set()
            elif "ERR " in line or "failed to" in line.lower():
                with _lock:
                    if not _tunnel_url:
                        _last_error = line.strip()[:240]
    except Exception:
        pass


def start_tunnel(port: int = 8000, wait_seconds: float = 12.0) -> Dict[str, Any]:
    global _proc, _tunnel_url, _tunnel_port, _last_error
    binary = _find_cloudflared()
    if not binary:
        with _lock:
            _last_error = "cloudflared non trovato sul PC. Installalo e riprova."
        return get_status()

    try:
        port_int = int(port)
        if not (1 <= port_int <= 65535):
            raise ValueError("Porta non valida")
    except Exception:
        port_int = 8000

    with _lock:
        if _is_running_unlocked() and _tunnel_url and _tunnel_port == port_int:
            return get_status()
        if _is_running_unlocked():
            stop_tunnel_unlocked()
        _tunnel_url = ""
        _tunnel_port = port_int
        _last_error = ""
        _url_event.clear()

        creationflags = 0
        if os.name == "nt":
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)

        try:
            proc = subprocess.Popen(
                [binary, "tunnel", "--url", f"http://127.0.0.1:{port_int}", "--no-autoupdate"],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                creationflags=creationflags,
            )
            _proc = proc
        except Exception as exc:
            _last_error = f"Impossibile avviare cloudflared: {exc}"
            return get_status()

    t = threading.Thread(target=_reader_loop, args=(proc,), daemon=True)
    t.start()

    deadline = time.monotonic() + max(1.0, float(wait_seconds))
    while time.monotonic() < deadline:
        if _url_event.wait(timeout=0.25):
            break
        if proc.poll() is not None:
            with _lock:
                if not _last_error:
                    _last_error = f"cloudflared terminato (codice {proc.returncode})."
            break

    return get_status()


def stop_tunnel_unlocked() -> None:
    global _proc, _tunnel_url
    proc = _proc
    _proc = None
    _tunnel_url = ""
    _url_event.clear()
    if proc is not None and proc.poll() is None:
        try:
            proc.terminate()
            proc.wait(timeout=3.0)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass


def stop_tunnel() -> Dict[str, Any]:
    global _last_error
    with _lock:
        _last_error = ""
        stop_tunnel_unlocked()
    return get_status()


atexit.register(stop_tunnel)
