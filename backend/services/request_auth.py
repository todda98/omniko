"""Server-side identity resolution for Core & Personal OS endpoints.

Matches `backend/routers/chat.py::_resolve_active_user_id` semantics while
enforcing `requested_owner_id` anti-spoofing when multi-user session auth is active
and operating cleanly in single-user mode or when `OMNILOCAL_DISABLE_PRO=1`.
"""
from __future__ import annotations

from typing import Optional

from fastapi import HTTPException, Request

import pro_bridge


def resolve_active_owner_id(
    request: Optional[Request],
    requested_owner_id: Optional[str] = None,
) -> str:
    """Resolve authoritative `owner_id` for the incoming HTTP request.

    Rules (SPEC §3.0):
    - When `teams_manager is None` (Open-Core `OMNILOCAL_DISABLE_PRO=1`):
      returns `(requested_owner_id or "default").strip() or "default"`.
    - When `teams_manager` is active:
      * Reads `X-Omniko-Session` header and calls `teams_manager.resolve_request_user(tok)`.
      * Missing/invalid session when auth is required -> HTTP 401.
      * Unauthenticated (`not tok`, single-user default without PIN):
        if `teams_manager` has > 1 user or `requested_owner_id` targets another account
        (`!= "default"`), rejects cross-account access with HTTP 401 / 403.
      * Authenticated session (`tok` present):
        if `requested_owner_id` is explicitly supplied and differs from `uid`,
        raises HTTP 403 (`"Access denied: owner_id mismatch."`); otherwise returns `uid`.
    """
    req_clean = (requested_owner_id or "").strip()
    teams_manager = pro_bridge.optional_import("teams_manager")
    if teams_manager is None:
        return req_clean or "default"

    tok = request.headers.get("X-Omniko-Session", "").strip() if request is not None else ""
    uid, auth_err = teams_manager.resolve_request_user(tok)
    if auth_err or not uid:
        raise HTTPException(status_code=401, detail="Login required for this local account.")

    if not tok and req_clean and req_clean != uid:
        get_auth_status = getattr(teams_manager, "get_auth_status", None)
        multi_user = False
        if callable(get_auth_status):
            try:
                status = get_auth_status() or {}
                multi_user = int(status.get("user_count") or 1) > 1 or bool(status.get("requires_login"))
            except Exception:
                multi_user = False
        if multi_user:
            raise HTTPException(status_code=401, detail="Login required for this local account.")
        raise HTTPException(status_code=403, detail="Access denied: owner_id mismatch.")

    if req_clean and req_clean != uid:
        raise HTTPException(status_code=403, detail="Access denied: owner_id mismatch.")

    return uid
