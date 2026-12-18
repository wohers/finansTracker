from django.http import Http404
from rest_framework.exceptions import (
    AuthenticationFailed,
    NotAuthenticated,
    PermissionDenied,
    Throttled,
    ValidationError,
)
from rest_framework.views import exception_handler


def _error_response(result, status_code: int, details: str, errors=None):
    payload = {
        "message": "error",
        "error": {
            "code": status_code,
            "details": details,
        },
        "data": None,
    }
    if errors is not None:
        payload["error"]["errors"] = errors

    result.status_code = status_code
    result.data = payload
    return result


def my_exception_handler(exc, context):
    result = exception_handler(exc, context)
    if result is None:
        # Не-DRF исключение: пусть Django обработает его стандартно.
        return None

    if isinstance(exc, Throttled):
        result = _error_response(result, 429, str(exc.detail))
        if getattr(exc, "wait", None) is not None:
            result["Retry-After"] = str(int(exc.wait))
        return result

    if isinstance(exc, ValidationError):
        return _error_response(result, 422, "Validation error", exc.detail)

    if isinstance(exc, AuthenticationFailed):
        return _error_response(result, 401, str(exc.detail))

    if isinstance(exc, NotAuthenticated):
        return _error_response(result, 401, "Authentication failed")

    if isinstance(exc, PermissionDenied):
        return _error_response(result, 403, "Access denied")

    if isinstance(exc, Http404):
        return _error_response(result, 404, "Not found")

    return result
