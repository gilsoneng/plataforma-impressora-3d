"""HMAC compatível com supabase/functions/_shared/hmac.ts: hex(HMAC-SHA256(segredo, f"{ts}.{corpo}"))."""
from __future__ import annotations

import hashlib
import hmac
import time


def sign(secret: str, ts: str, body: str) -> str:
    return hmac.new(secret.encode(), f"{ts}.{body}".encode(), hashlib.sha256).hexdigest()


def verify(secret: str, ts: str | None, signature: str | None, body: str, max_skew_s: int = 300) -> bool:
    if not secret or not ts or not signature:
        return False
    try:
        t = int(ts)
    except ValueError:
        return False
    if abs(time.time() - t) > max_skew_s:
        return False
    return hmac.compare_digest(sign(secret, ts, body), signature)
