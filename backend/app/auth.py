import logging

from rest_framework.authentication import TokenAuthentication

from .services import generate_due_regular_payments

logger = logging.getLogger(__name__)


class BearerAuthentication(TokenAuthentication):
    keyword = "Bearer"

    def authenticate(self, request):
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
