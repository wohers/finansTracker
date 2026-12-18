"""Доменные сервисы: операции, переводы и Safe-to-Spend."""

import logging
from calendar import monthrange
from datetime import date, datetime, time, timedelta
from decimal import ROUND_DOWN, Decimal
from uuid import uuid4

from django.db import IntegrityError, transaction as db_transaction
from django.db.models import Case, DecimalField, F, Sum, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import (
    Account,
    Category,
    Currency,
    CurrencyRate,
    RegularPayment,
    RegularPaymentOccurrence,
    Transaction,
)

logger = logging.getLogger(__name__)

MONEY_QUANT = Decimal("0.01")
BUDGET_WARNING_PERCENT = Decimal("80")


def month_bounds(value: str | None = None) -> tuple[datetime, datetime, str]:
    """Границы месяца по метке YYYY-MM (по умолчанию — текущий месяц)."""
    now = timezone.localtime()
    year, month = now.year, now.month
    if value:
        try:
            parts = value.split("-")
            if len(parts) != 2:
                raise ValueError
            year, month = (int(part) for part in parts)
            if not 1 <= month <= 12:
                raise ValueError
        except (TypeError, ValueError):
            raise ValidationError("Месяц должен быть в формате YYYY-MM")

    start = timezone.make_aware(datetime(year, month, 1))
    if month == 12:
        end = timezone.make_aware(datetime(year + 1, 1, 1))
    else:
        end = timezone.make_aware(datetime(year, month + 1, 1))
    return start, end, f"{year:04d}-{month:02d}"


def budget_progress(amount, spent) -> dict:
    """Остаток, процент использования и статус бюджета."""
    amount = quantize_money(amount)
    spent = quantize_money(spent or 0)
    remaining = quantize_money(amount - spent)
    percent = (
        float((spent / amount * Decimal("100")).quantize(Decimal("0.1")))
        if amount > 0
        else 0.0
    )
    if spent > amount:
        status = "exceeded"
    elif percent >= BUDGET_WARNING_PERCENT:
        status = "warning"
    else:
        status = "ok"
    return {"remaining": remaining, "percent": percent, "status": status}


def get_base_currency(user) -> Currency | None:
    """Базовая валюта пользователя (или USD как запасной вариант)."""
    if user.preferred_currency_id:
        return user.preferred_currency
    return Currency.objects.filter(code="USD").first() or Currency.objects.first()


def get_rate_to_usd(currency: Currency, on_date: date | None = None) -> Decimal:
    """Курс валюты на дату: сначала исторический, затем текущий."""
    if on_date:
        historical = CurrencyRate.objects.filter(currency=currency, date=on_date).first()
        if historical:
            return historical.rate_to_usd
    return currency.rate_to_usd


def convert_amount(amount, source: Currency, target: Currency) -> Decimal:
    """Конвертация между валютами через их курсы к USD."""
    amount = Decimal(amount)
    if source.pk == target.pk:
        return amount

    source_rate = source.rate_to_usd or Decimal("0")
    target_rate = target.rate_to_usd or Decimal("0")
    if source_rate <= 0 or target_rate <= 0:
        raise ValidationError("Некорректный курс валюты")

    return amount * target_rate / source_rate


def quantize_money(value) -> Decimal:
    return Decimal(value).quantize(MONEY_QUANT)


BALANCE_FIELD = DecimalField(max_digits=20, decimal_places=2)


def annotate_account_balances(queryset):
    """Добавляет annotated_balance одним агрегирующим запросом (без N+1)."""
    delta = Coalesce(
        Sum(
            Case(
                When(
                    transactions__kind__in=[
                        Transaction.Kind.INCOME,
                        Transaction.Kind.TRANSFER_IN,
                    ],
                    then=F("transactions__amount"),
                ),
                When(
                    transactions__kind__in=[
                        Transaction.Kind.EXPENSE,
                        Transaction.Kind.TRANSFER_OUT,
                    ],
                    then=-F("transactions__amount"),
                ),
                default=Value(Decimal("0")),
                output_field=BALANCE_FIELD,
            )
        ),
        Value(Decimal("0")),
        output_field=BALANCE_FIELD,
    )
    return queryset.annotate(annotated_balance=F("initial_balance") + delta)


def normalize_datetime(value: date | datetime | None) -> datetime:
    if value is None:
        return timezone.now()
    if isinstance(value, datetime):
        if timezone.is_naive(value):
            return timezone.make_aware(value)
        return value
    return timezone.make_aware(datetime.combine(value, time.min))


def create_transaction(
    *,
    user,
    account: Account,
    kind: str,
    amount,
    category: Category | None = None,
    date=None,
    note: str = "",
    payee: str = "",
    transfer_id=None,
) -> Transaction:
    """Создаёт операцию и фиксирует курс/сумму в базовой валюте."""
    if account.user_id != user.id:
        raise ValidationError("Счёт не принадлежит пользователю")

    amount = quantize_money(amount)
    if amount <= 0:
        raise ValidationError("Сумма должна быть больше нуля")

    if kind in (Transaction.Kind.INCOME, Transaction.Kind.EXPENSE):
        if category is None:
            raise ValidationError("Для дохода или расхода нужна категория")
        if category.user_id != user.id:
            raise ValidationError("Категория не принадлежит пользователю")
        if category.kind != kind:
            raise ValidationError("Тип категории не совпадает с типом операции")
    elif kind in (Transaction.Kind.TRANSFER_IN, Transaction.Kind.TRANSFER_OUT):
        if transfer_id is None:
            raise ValidationError("Перевод должен быть связан с парной операцией")
        category = None
    else:
        raise ValidationError("Некорректный тип операции")

    base_currency = get_base_currency(user)
    if base_currency is None:
        raise ValidationError("Не настроена базовая валюта")

    operation_date = normalize_datetime(date)
    rate = get_rate_to_usd(account.currency, operation_date.date())
    if rate <= 0:
        raise ValidationError("Некорректный курс валюты счёта")

    base_rate = get_rate_to_usd(base_currency, operation_date.date())
    base_amount = quantize_money(amount * base_rate / rate)

    return Transaction.objects.create(
        user=user,
        account=account,
        category=category,
        kind=kind,
        amount=amount,
        currency=account.currency,
        exchange_rate=rate,
        base_amount=base_amount,
        date=operation_date,
        note=note or "",
        payee=payee or "",
        transfer_id=transfer_id,
    )


def recalculate_transaction(transaction: Transaction) -> Transaction:
    """Пересчитывает курс и сумму в базовой валюте после редактирования."""
    base_currency = get_base_currency(transaction.user)
    if base_currency is None:
        raise ValidationError("Не настроена базовая валюта")

    transaction.currency = transaction.account.currency
    rate = get_rate_to_usd(transaction.currency, transaction.date.date())
    if rate <= 0:
        raise ValidationError("Некорректный курс валюты счёта")
    base_rate = get_rate_to_usd(base_currency, transaction.date.date())

    transaction.exchange_rate = rate
    transaction.base_amount = quantize_money(transaction.amount * base_rate / rate)
    transaction.save()
    return transaction


def create_transfer(
    *,
    user,
    from_account: Account,
    to_account: Account,
    amount,
    amount_to=None,
    date=None,
    note: str = "",
) -> tuple[Transaction, Transaction]:
    """Перевод между счетами: пара связанных операций."""
    if from_account.id == to_account.id:
        raise ValidationError("Нельзя перевести деньги на тот же счёт")
    if from_account.user_id != user.id or to_account.user_id != user.id:
        raise ValidationError("Счёт не принадлежит пользователю")

    amount = quantize_money(amount)
    if amount <= 0:
        raise ValidationError("Сумма должна быть больше нуля")

    if amount_to is None:
        amount_to = quantize_money(
            convert_amount(amount, from_account.currency, to_account.currency)
        )
    else:
        amount_to = quantize_money(amount_to)
        if amount_to <= 0:
            raise ValidationError("Сумма зачисления должна быть больше нуля")

    transfer_id = uuid4()
    with db_transaction.atomic():
        outgoing = create_transaction(
            user=user,
            account=from_account,
            kind=Transaction.Kind.TRANSFER_OUT,
            amount=amount,
            date=date,
            note=note,
            transfer_id=transfer_id,
        )
        incoming = create_transaction(
            user=user,
            account=to_account,
            kind=Transaction.Kind.TRANSFER_IN,
            amount=amount_to,
            date=date,
            note=note,
            transfer_id=transfer_id,
        )
    return outgoing, incoming


def delete_transaction(transaction: Transaction) -> None:
    """Удаляет операцию; для перевода — обе связанные операции."""
    if transaction.transfer_id:
        Transaction.objects.filter(
            user=transaction.user,
            transfer_id=transaction.transfer_id,
        ).delete()
        return
    transaction.delete()


def regular_payment_due_date(day_of_month: int, today: date) -> date:
    """Дата платежа в текущем месяце (день 1–28 есть в любом месяце)."""
    last_day = monthrange(today.year, today.month)[1]
    return today.replace(day=min(day_of_month, last_day))


def generate_due_regular_payments(
    user, today: date | None = None
) -> list[RegularPaymentOccurrence]:
    """Создаёт расходы по активным регулярным платежам, срок которых наступил.

    За каждый месяц создаётся не более одной операции (RegularPaymentOccurrence).
    Платёж без счёта или категории, а также с архивным счётом/категорией, пропускается.
    """
    today = today or timezone.localdate()
    period = today.replace(day=1)
    payments = (
        RegularPayment.objects.filter(
            user=user,
            is_active=True,
            active_from__lte=today,
            day_of_month__lte=today.day,
            account__isnull=False,
            category__isnull=False,
            account__is_archived=False,
            category__is_archived=False,
            category__kind=Category.Kind.EXPENSE,
        )
        .exclude(occurrences__period=period)
        .select_related("currency", "account", "account__currency", "category")
    )

    created: list[RegularPaymentOccurrence] = []
    for payment in payments:
        due_date = regular_payment_due_date(payment.day_of_month, today)
        # Если платёж добавлен или возобновлён после даты списания — начинаем со следующего месяца.
        if payment.active_from > due_date:
            continue

        account = payment.account
        if account.user_id != user.id or payment.category.user_id != user.id:
            continue

        amount = payment.amount
        if account.currency_id != payment.currency_id:
            try:
                amount = quantize_money(
                    convert_amount(payment.amount, payment.currency, account.currency)
                )
            except ValidationError:
                logger.warning(
                    "Не удалось пересчитать регулярный платёж %s в валюту счёта",
                    payment.id,
                )
                continue
        if amount <= 0:
            continue

        try:
            with db_transaction.atomic():
                occurrence = RegularPaymentOccurrence.objects.create(
                    payment=payment,
                    period=period,
                    due_date=due_date,
                )
                transaction_obj = create_transaction(
                    user=user,
                    account=account,
                    category=payment.category,
                    kind=Transaction.Kind.EXPENSE,
                    amount=amount,
                    date=due_date,
                    note=f"Регулярный платёж «{payment.name}»",
                )
                occurrence.transaction = transaction_obj
                occurrence.save(update_fields=["transaction"])
        except IntegrityError:
            # Операция за этот месяц уже создана параллельным запросом.
            continue
        except ValidationError as exc:
            logger.warning(
                "Не удалось создать операцию по регулярному платежу %s: %s",
                payment.id,
                exc,
            )
            continue

        created.append(occurrence)

    return created


def _next_day_of_month(day: int, today: date) -> date:
    """Ближайшее число месяца не раньше сегодняшнего дня."""
    last_day = monthrange(today.year, today.month)[1]
    candidate = today.replace(day=min(day, last_day))
    if candidate >= today:
        return candidate

    year = today.year + (1 if today.month == 12 else 0)
    month = 1 if today.month == 12 else today.month + 1
    last_day = monthrange(year, month)[1]
    return date(year, month, min(day, last_day))


def next_income_date(user, today: date | None = None) -> date:
    """Дата следующего дохода. Если день не задан — начало следующего месяца."""
    today = today or timezone.localdate()

    if not user.payday:
        year = today.year + (1 if today.month == 12 else 0)
        month = 1 if today.month == 12 else today.month + 1
        return date(year, month, 1)

    # Если зарплата пришла сегодня, следующие деньги — в следующем месяце.
    candidate = _next_day_of_month(user.payday, today)
    if candidate == today:
        next_month = today.replace(day=1) + timedelta(days=32)
        last_day = monthrange(next_month.year, next_month.month)[1]
        return date(next_month.year, next_month.month, min(user.payday, last_day))
    return candidate


def safe_to_spend(user, today: date | None = None) -> dict:
    """Сколько можно тратить в день до следующего дохода."""
    today = today or timezone.localdate()
    base_currency = get_base_currency(user)
    income_date = next_income_date(user, today)
    days_left = max((income_date - today).days, 1)

    if base_currency is None:
        return {
            "available": Decimal("0"),
            "daily_limit": Decimal("0"),
            "liquid": Decimal("0"),
            "fixed_upcoming": Decimal("0"),
            "buffer_amount": Decimal("0"),
            "days_left": days_left,
            "next_income_date": income_date.isoformat(),
            "payday": user.payday,
            "currency_code": None,
            "currency_symbol": None,
        }

    liquid = Decimal("0")
    accounts = annotate_account_balances(
        Account.objects.filter(
            user=user,
            is_archived=False,
            type__in=Account.LIQUID_TYPES,
        ).select_related("currency")
    )
    for account in accounts:
        liquid += convert_amount(
            account.annotated_balance, account.currency, base_currency
        )

    fixed = Decimal("0")
    payments = RegularPayment.objects.filter(
        user=user,
        is_active=True,
    ).select_related("currency")
    for payment in payments:
        due = _next_day_of_month(payment.day_of_month, today)
        if due <= income_date:
            fixed += convert_amount(payment.amount, payment.currency, base_currency)

    liquid = quantize_money(liquid)
    fixed = quantize_money(fixed)

    buffer_percent = user.buffer_percent or Decimal("0")
    buffer_amount = quantize_money(max(liquid, Decimal("0")) * buffer_percent / 100)
    available = max(liquid - fixed - buffer_amount, Decimal("0"))
    daily_limit = (available / days_left).quantize(Decimal("1"), rounding=ROUND_DOWN)

    return {
        "available": available,
        "daily_limit": daily_limit,
        "liquid": liquid,
        "fixed_upcoming": fixed,
        "buffer_amount": buffer_amount,
        "buffer_percent": buffer_percent,
        "days_left": days_left,
        "next_income_date": income_date.isoformat(),
        "payday": user.payday,
        "currency_code": base_currency.code,
        "currency_symbol": base_currency.symbol,
    }
