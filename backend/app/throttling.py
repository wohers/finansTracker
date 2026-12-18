"""Серверные лимиты попыток для публичных форм аутентификации."""

from __future__ import annotations

import hashlib
import ipaddress
from datetime import timedelta

from django.conf import settings
from django.db import transaction as db_transaction
from django.utils import timezone
from rest_framework.exceptions import Throttled

from .models import RateLimitBucket


def get_client_ip(request) -> str:
    """IP клиента с учётом доверенного reverse proxy (Caddy/nginx)."""
    remote = (request.META.get("REMOTE_ADDR") or "").strip()
    if remote in set(settings.TRUSTED_PROXY_IPS):
        forwarded = (request.META.get("HTTP_X_FORWARDED_FOR") or "").strip()
        if forwarded:
            candidate = forwarded.split(",")[-1].strip()
            try:
                ipaddress.ip_address(candidate)
            except ValueError:
                pass
            else:
                return candidate
    return remote or "unknown"


def _bucket_key(scope: str, identity: str) -> str:
    normalized = (identity or "unknown").strip().lower()
    return hashlib.sha256(f"{scope}:{normalized}".encode("utf-8")).hexdigest()


def check_rate_limit(scope: str, identity: str, *, now=None) -> None:
    """Учитывает попытку и выбрасывает 429, если лимит окна исчерпан."""
    config = settings.AUTH_RATE_LIMITS.get(scope)
    if not config:
        return

    limit, window_seconds = config
    key = _bucket_key(scope, identity)
    now = now or timezone.now()
    expires_at = now + timedelta(seconds=window_seconds)

    with db_transaction.atomic():
        bucket, created = RateLimitBucket.objects.get_or_create(
            key=key,
            defaults={
                "window_start": now,
                "expires_at": expires_at,
                "attempts": 1,
            },
        )
        if created:
            return

        bucket = RateLimitBucket.objects.select_for_update().get(pk=bucket.pk)
        if bucket.expires_at <= now:
            bucket.window_start = now
            bucket.expires_at = expires_at
            bucket.attempts = 1
            bucket.save(update_fields=["window_start", "expires_at", "attempts"])
            return

        if bucket.attempts >= limit:
            retry_after = max(1, int((bucket.expires_at - now).total_seconds()))
            raise Throttled(
                wait=retry_after,
                detail="Слишком много попыток. Повторите позже.",
            )

        bucket.attempts += 1
        bucket.save(update_fields=["attempts"])


def consume_rate_limit(scope: str, identity: str, *, now=None) -> bool:
    """Учитывает попытку и возвращает False, если лимит исчерпан (без исключения)."""
    try:
        check_rate_limit(scope, identity, now=now)
    except Throttled:
        return False
    return True


def reset_rate_limit(scope: str, identity: str) -> None:
    """Сбрасывает счётчик (например, после успешного входа)."""
    RateLimitBucket.objects.filter(key=_bucket_key(scope, identity)).delete()
