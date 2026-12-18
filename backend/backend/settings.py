"""
Django settings for the financial tracker backend.

Secrets and environment-specific values are read from ``backend/.env``.
See ``.env.example`` for the supported variables.
"""

import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
DEV_SECRET_KEY = "django-insecure-dev-only-key"


def _load_env(path: Path) -> None:
    """Minimal .env loader so the project has no extra dependencies."""
    if not path.exists():
        return

    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


def _env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


_load_env(BASE_DIR / ".env")

SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", DEV_SECRET_KEY)
DEBUG = _env_bool("DJANGO_DEBUG", True)
ALLOWED_HOSTS = _env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")
USE_X_FORWARDED_PROTO = _env_bool("DJANGO_USE_X_FORWARDED_PROTO", False)


INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "app.apps.AppConfig",
    "corsheaders",
    "rest_framework",
    "rest_framework.authtoken",
    "django_currency_updater",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "backend.urls"

# Настройки валют
CURRENCY_API_URL = "https://api.exchangerate-api.com/v4/latest/USD"

CURRENCIES = [
    ("USD", "US Dollar"),
    ("RUB", "Russian Ruble"),
    ("CNY", "Chinese Yuan"),
    ("KZT", "Kazakhstani Tenge"),
    ("EUR", "Euro"),
    ("GBP", "British Pound"),
]

CURRENCY_UPDATE_SCHEDULE = {
    "frequency": "daily",
    "hour_of_day": 3,
}

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "backend.wsgi.application"


DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": Path(os.getenv("DJANGO_DB_NAME", str(BASE_DIR / "db.sqlite3"))),
    }
}

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "app.auth.BearerAuthentication",
    ],
    "EXCEPTION_HANDLER": "app.exception.my_exception_handler",
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 30,
}

# Серверные лимиты попыток: (число попыток, окно в секундах).
# Состояние хранится в БД (RateLimitBucket), поэтому общее для всех worker'ов gunicorn.
AUTH_RATE_LIMITS = {
    "login_ip": (30, 15 * 60),
    "login_account": (10, 15 * 60),
    "register_ip": (20, 60 * 60),
    "register_email": (5, 60 * 60),
    "password_reset_ip": (10, 60 * 60),
    "password_reset_email": (3, 60 * 60),
    "password_reset_cooldown": (1, 60),
    "password_reset_confirm_ip": (30, 60 * 60),
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

AUTH_USER_MODEL = "app.CustomUser"

# CORS: фронтенд Vite в разработке. Cookie-сессия передаётся только с credentials.
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOWED_ORIGINS = _env_list(
    "CORS_ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
)
CSRF_TRUSTED_ORIGINS = _env_list(
    "CSRF_TRUSTED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
)

# Почта: по умолчанию письма печатаются в консоль сервера.
# Для реальной отправки задайте SMTP-переменные в backend/.env.
EMAIL_BACKEND = os.getenv(
    "DJANGO_EMAIL_BACKEND", "django.core.mail.backends.console.EmailBackend"
)
EMAIL_HOST = os.getenv("EMAIL_HOST", "localhost")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "25"))
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = os.getenv("EMAIL_USE_TLS", "False").lower() in {"1", "true", "yes", "on"}
EMAIL_USE_SSL = os.getenv("EMAIL_USE_SSL", "False").lower() in {"1", "true", "yes", "on"}
DEFAULT_FROM_EMAIL = os.getenv("DEFAULT_FROM_EMAIL", "Финтрекер <no-reply@fintracker.local>")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:4173")

LANGUAGE_CODE = "ru"
TIME_ZONE = os.getenv("DJANGO_TIME_ZONE", "Asia/Almaty")
USE_I18N = True
USE_TZ = True
USE_THOUSAND_SEPARATOR = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Сессионный токен хранится только в HttpOnly-cookie и не доступен JavaScript.
# Cookie по возможности Secure (в production обязательно), SameSite=Lax + CSRF-заголовок.
AUTH_COOKIE_NAME = os.getenv("AUTH_COOKIE_NAME", "fintracker_session")
AUTH_COOKIE_PATH = "/api/"
AUTH_COOKIE_MAX_AGE = int(os.getenv("AUTH_COOKIE_MAX_AGE", str(60 * 60 * 24 * 30)))
AUTH_COOKIE_SAMESITE = "Lax"
AUTH_COOKIE_SECURE = _env_bool("AUTH_COOKIE_SECURE", not DEBUG)
# Доверенные адреса reverse proxy, от которых принимается X-Forwarded-For.
TRUSTED_PROXY_IPS = _env_list("TRUSTED_PROXY_IPS", "127.0.0.1,::1")

# HTTPS-деплой за reverse proxy (Caddy/nginx): доверяем X-Forwarded-Proto.
if USE_X_FORWARDED_PROTO:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# В production (DEBUG=False) cookie администратора, CSRF и сессии передаются только по HTTPS.
if not DEBUG:
    AUTH_COOKIE_SECURE = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_SSL_REDIRECT = True
    SECURE_HSTS_SECONDS = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
    X_FRAME_OPTIONS = "DENY"


def validate_production_settings(
    *,
    debug: bool,
    secret_key: str,
    allowed_hosts: list[str],
    frontend_url: str,
    email_backend: str,
    use_x_forwarded_proto: bool,
    auth_cookie_secure: bool,
) -> None:
    """Не даёт запустить production с небезопасными значениями по умолчанию."""
    if debug:
        return

    problems: list[str] = []
    if (
        not secret_key
        or secret_key == DEV_SECRET_KEY
        or secret_key.startswith("django-insecure")
        or len(secret_key) < 50
    ):
        problems.append(
            "DJANGO_SECRET_KEY должен быть задан длинным случайным значением (минимум 50 символов)"
        )

    hosts = [host.strip() for host in allowed_hosts if host.strip()]
    if not hosts or any(
        host in {"localhost", "127.0.0.1", "[::1]", "::1"} for host in hosts
    ) or "*" in hosts:
        problems.append(
            "DJANGO_ALLOWED_HOSTS должен явно перечислять production-домены без localhost и *"
        )

    if not frontend_url.startswith("https://"):
        problems.append("FRONTEND_URL должен начинаться с https://")

    if "smtp" not in email_backend.lower():
        problems.append(
            "DJANGO_EMAIL_BACKEND должен использовать SMTP, чтобы письма сброса пароля не попадали в логи"
        )

    if not use_x_forwarded_proto:
        problems.append(
            "DJANGO_USE_X_FORWARDED_PROTO=True обязателен при работе за HTTPS reverse proxy"
        )

    if not auth_cookie_secure:
        problems.append("AUTH_COOKIE_SECURE должен быть True в production")

    if problems:
        raise ImproperlyConfigured(
            "Небезопасная production-конфигурация: " + "; ".join(problems)
        )


validate_production_settings(
    debug=DEBUG,
    secret_key=SECRET_KEY,
    allowed_hosts=ALLOWED_HOSTS,
    frontend_url=FRONTEND_URL,
    email_backend=EMAIL_BACKEND,
    use_x_forwarded_proto=USE_X_FORWARDED_PROTO,
    auth_cookie_secure=AUTH_COOKIE_SECURE,
)
