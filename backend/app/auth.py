import logging

from django.conf import settings
from django.middleware.csrf import get_token, rotate_token
from rest_framework.authentication import SessionAuthentication, TokenAuthentication
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import SAFE_METHODS

from .services import generate_due_regular_payments

logger = logging.getLogger(__name__)


def set_session_cookies(response, request, token) -> None:
    """Ставит HttpOnly-cookie сессии и обновляет CSRF-cookie (double-submit)."""
    rotate_token(request)
    csrf_token = get_token(request)
    # Cookie выставляем явно, поэтому middleware не должен дублировать Set-Cookie.
    request.META["CSRF_COOKIE_NEEDS_UPDATE"] = False
    response.set_cookie(
        settings.CSRF_COOKIE_NAME,
        csrf_token,
        max_age=settings.CSRF_COOKIE_AGE,
        secure=settings.CSRF_COOKIE_SECURE,
        httponly=settings.CSRF_COOKIE_HTTPONLY,
        samesite=settings.CSRF_COOKIE_SAMESITE,
        path=settings.CSRF_COOKIE_PATH or "/",
        domain=settings.CSRF_COOKIE_DOMAIN,
    )
    response.set_cookie(
        settings.AUTH_COOKIE_NAME,
        token.key,
        max_age=settings.AUTH_COOKIE_MAX_AGE,
        secure=settings.AUTH_COOKIE_SECURE,
        httponly=True,
        samesite=settings.AUTH_COOKIE_SAMESITE,
        path=settings.AUTH_COOKIE_PATH,
    )


def clear_session_cookie(response) -> None:
    response.delete_cookie(
        settings.AUTH_COOKIE_NAME,
        path=settings.AUTH_COOKIE_PATH,
        samesite=settings.AUTH_COOKIE_SAMESITE,
    )


class BearerAuthentication(TokenAuthentication):
    """Аутентификация по HttpOnly-cookie (основной веб-путь) или Bearer-заголовку.

    Для cookie-запросов, изменяющих данные, обязательна CSRF-проверка.
    Bearer-заголовок CSRF-проверки не требует: браузер не добавляет его автоматически.
    """

    keyword = "Bearer"

    def authenticate(self, request):
        result = None
        cookie_token = request.COOKIES.get(settings.AUTH_COOKIE_NAME)
        if cookie_token:
            try:
                result = self.authenticate_credentials(cookie_token)
            except AuthenticationFailed:
                result = None
            if result is not None and request.method not in SAFE_METHODS:
                SessionAuthentication().enforce_csrf(request)

        if result is None:
            result = super().authenticate(request)

        if result is None:
            return None

        user, _token = result
        try:
            # Ленивый триггер: даже без cron операции по платежам создаются при первом
            # авторизованном запросе в день платежа.
            generate_due_regular_payments(user)
        except Exception:
            logger.exception("Не удалось обработать регулярные платежи пользователя")
        return result
