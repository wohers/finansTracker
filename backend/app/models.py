from decimal import Decimal

from django.contrib.auth.models import AbstractUser
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone


class Currency(models.Model):
    """Валюта и её текущий курс по отношению к USD."""

    code = models.CharField(max_length=3, unique=True, verbose_name="Код валюты")
    name = models.CharField(max_length=50, verbose_name="Название валюты")
    symbol = models.CharField(max_length=5, verbose_name="Символ валюты")
    rate_to_usd = models.DecimalField(
        max_digits=20,
        decimal_places=6,
        default=1.0,
        verbose_name="Курс к USD",
    )
    is_base = models.BooleanField(default=False, verbose_name="Базовая валюта (USD)")
    is_active = models.BooleanField(default=True, verbose_name="Активна")
    last_updated = models.DateTimeField(auto_now=True, verbose_name="Дата обновления курса")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Дата создания")

    class Meta:
        verbose_name = "Валюта"
        verbose_name_plural = "Валюты"
        ordering = ["code"]

    def __str__(self) -> str:
        return f"{self.code} ({self.symbol})"

    def save(self, *args, **kwargs):
        # Если эта валюта устанавливается как базовая (USD), снимаем флаг со всех остальных
        if self.is_base:
            Currency.objects.filter(is_base=True).update(is_base=False)
        super().save(*args, **kwargs)


class CurrencyRate(models.Model):
    """История курсов валют для отчётов и переоценки."""

    currency = models.ForeignKey(
        Currency,
        on_delete=models.CASCADE,
        related_name="rates",
        verbose_name="Валюта",
    )
    date = models.DateField(verbose_name="Дата")
    rate_to_usd = models.DecimalField(
        max_digits=20,
        decimal_places=6,
        verbose_name="Курс к USD",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Дата создания")

    class Meta:
        verbose_name = "Курс валюты"
        verbose_name_plural = "История курсов"
        ordering = ["-date"]
        unique_together = ("currency", "date")
        indexes = [
            models.Index(fields=["currency", "date"]),
        ]

    def __str__(self) -> str:
        return f"{self.currency.code} {self.date}: {self.rate_to_usd}"


class CustomUser(AbstractUser):
    email = models.EmailField(unique=True, verbose_name="Email")
    first_name = models.CharField(max_length=100, verbose_name="Имя")
    second_name = models.CharField(max_length=100, verbose_name="Фамилия")
    username = models.CharField(max_length=100, blank=True, verbose_name="Логин")
    preferred_currency = models.ForeignKey(
        Currency,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="users",
        verbose_name="Предпочитаемая валюта",
    )
    payday = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(1), MaxValueValidator(28)],
        verbose_name="День следующего дохода",
    )
    buffer_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("10.00"),
        validators=[MinValueValidator(Decimal("0")), MaxValueValidator(Decimal("100"))],
        verbose_name="Резерв, %",
    )

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["first_name", "second_name"]

    def __str__(self) -> str:
        return self.email


class Account(models.Model):
    """Счёт пользователя: карта, наличные, накопления и т.д."""

    class Type(models.TextChoices):
        CASH = "cash", "Наличные"
        CARD = "card", "Карта"
        BANK = "bank", "Банк"
        SAVINGS = "savings", "Накопления"
        CREDIT = "credit", "Кредитная карта"
        CRYPTO = "crypto", "Криптовалюта"

    # Счета, деньги с которых реально доступны на ежедневные траты.
    LIQUID_TYPES = (Type.CASH, Type.CARD, Type.BANK)

    user = models.ForeignKey(
        "CustomUser",
        on_delete=models.CASCADE,
        related_name="accounts",
        verbose_name="Пользователь",
    )
    name = models.CharField(max_length=100, verbose_name="Название")
    type = models.CharField(
        max_length=20,
        choices=Type.choices,
        default=Type.CARD,
        verbose_name="Тип счёта",
    )
    currency = models.ForeignKey(
        Currency,
        on_delete=models.PROTECT,
        related_name="accounts",
        verbose_name="Валюта",
    )
    initial_balance = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        verbose_name="Начальный баланс",
    )
    is_archived = models.BooleanField(default=False, verbose_name="В архиве")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Дата создания")

    class Meta:
        verbose_name = "Счёт"
        verbose_name_plural = "Счета"
        ordering = ["created_at", "id"]

    def __str__(self) -> str:
        return f"{self.name} ({self.currency.code})"

    @property
    def current_balance(self) -> Decimal:
        """Текущий баланс одним агрегирующим запросом (без N+1)."""
        delta = self.transactions.aggregate(
            total=models.Sum(
                models.Case(
                    models.When(
                        kind__in=[
                            Transaction.Kind.INCOME,
                            Transaction.Kind.TRANSFER_IN,
                        ],
                        then=models.F("amount"),
                    ),
                    models.When(
                        kind__in=[
                            Transaction.Kind.EXPENSE,
                            Transaction.Kind.TRANSFER_OUT,
                        ],
                        then=-models.F("amount"),
                    ),
                    default=models.Value(Decimal("0.00")),
                    output_field=models.DecimalField(max_digits=20, decimal_places=2),
                )
            )
        )["total"] or Decimal("0")
        return self.initial_balance + delta


class Category(models.Model):
    """Категория дохода или расхода."""

    class Kind(models.TextChoices):
        INCOME = "income", "Доход"
        EXPENSE = "expense", "Расход"

    user = models.ForeignKey(
        "CustomUser",
        on_delete=models.CASCADE,
        related_name="categories",
        verbose_name="Пользователь",
    )
    name = models.CharField(max_length=100, verbose_name="Название")
    kind = models.CharField(max_length=10, choices=Kind.choices, verbose_name="Тип")
    icon = models.CharField(max_length=8, default="📁", verbose_name="Иконка")
    color = models.CharField(max_length=9, default="#64748b", verbose_name="Цвет")
    parent = models.ForeignKey(
        "self",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="children",
        verbose_name="Родительская категория",
    )
    is_archived = models.BooleanField(default=False, verbose_name="В архиве")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Дата создания")

    class Meta:
        verbose_name = "Категория"
        verbose_name_plural = "Категории"
        ordering = ["kind", "name"]
        indexes = [
            models.Index(fields=["user", "kind"]),
        ]

    def __str__(self) -> str:
        return f"{self.icon} {self.name}"


class Transaction(models.Model):
    """Операция по счёту. Перевод — две связанные операции."""

    class Kind(models.TextChoices):
        INCOME = "income", "Доход"
        EXPENSE = "expense", "Расход"
        TRANSFER_IN = "transfer_in", "Перевод (получение)"
        TRANSFER_OUT = "transfer_out", "Перевод (списание)"

    user = models.ForeignKey(
        "CustomUser",
        on_delete=models.CASCADE,
        related_name="transactions",
        verbose_name="Пользователь",
    )
    account = models.ForeignKey(
        Account,
        on_delete=models.CASCADE,
        related_name="transactions",
        verbose_name="Счёт",
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="transactions",
        verbose_name="Категория",
    )
    kind = models.CharField(max_length=20, choices=Kind.choices, verbose_name="Тип")
    amount = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
        verbose_name="Сумма",
    )
    currency = models.ForeignKey(
        Currency,
        on_delete=models.PROTECT,
        related_name="transactions",
        verbose_name="Валюта операции",
    )
    exchange_rate = models.DecimalField(
        max_digits=20,
        decimal_places=8,
        default=Decimal("1"),
        verbose_name="Курс валюты операции к USD",
    )
    base_amount = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=Decimal("0.00"),
        verbose_name="Сумма в базовой валюте",
    )
    date = models.DateTimeField(default=timezone.now, verbose_name="Дата операции")
    note = models.TextField(blank=True, default="", verbose_name="Комментарий")
    payee = models.CharField(max_length=200, blank=True, default="", verbose_name="Получатель")
    transfer_id = models.UUIDField(
        null=True,
        blank=True,
        db_index=True,
        verbose_name="Идентификатор перевода",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Дата создания")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Дата изменения")

    class Meta:
        verbose_name = "Операция"
        verbose_name_plural = "Операции"
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["user", "-date"]),
            models.Index(fields=["account", "-date"]),
            models.Index(fields=["user", "kind"]),
        ]

    def __str__(self) -> str:
        return f"{self.get_kind_display()} {self.amount} {self.currency.code}"


class RateLimitBucket(models.Model):
    """Окно попыток для серверного rate limiting (общее для всех worker'ов)."""

    key = models.CharField(max_length=64, unique=True, verbose_name="Ключ лимита")
    window_start = models.DateTimeField(verbose_name="Начало окна")
    expires_at = models.DateTimeField(db_index=True, verbose_name="Окончание окна")
    attempts = models.PositiveIntegerField(default=0, verbose_name="Попыток")

    class Meta:
        verbose_name = "Лимит попыток"
        verbose_name_plural = "Лимиты попыток"

    def __str__(self) -> str:
        return f"{self.key[:12]}…: {self.attempts}"


class Budget(models.Model):
    """Ежемесячный лимит расходов по категории в базовой валюте."""

    user = models.ForeignKey(
        "CustomUser",
        on_delete=models.CASCADE,
        related_name="budgets",
        verbose_name="Пользователь",
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.CASCADE,
        related_name="budgets",
        verbose_name="Категория",
    )
    amount = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
        verbose_name="Лимит на месяц",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Дата создания")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Дата изменения")

    class Meta:
        verbose_name = "Бюджет"
        verbose_name_plural = "Бюджеты"
        ordering = ["category__name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "category"],
                name="unique_budget_per_user_category",
            ),
        ]
        indexes = [
            models.Index(fields=["user"]),
        ]

    def __str__(self) -> str:
        return f"{self.category} — {self.amount}"


class RegularPayment(models.Model):
    """Обязательный регулярный платёж: учитывается в Safe-to-Spend и может создавать расход."""

    user = models.ForeignKey(
        "CustomUser",
        on_delete=models.CASCADE,
        related_name="regular_payments",
        verbose_name="Пользователь",
    )
    name = models.CharField(max_length=100, verbose_name="Название")
    amount = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
        verbose_name="Сумма",
    )
    currency = models.ForeignKey(
        Currency,
        on_delete=models.PROTECT,
        related_name="regular_payments",
        verbose_name="Валюта",
    )
    day_of_month = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(28)],
        verbose_name="День месяца",
    )
    account = models.ForeignKey(
        Account,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="regular_payments",
        verbose_name="Счёт списания",
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="regular_payments",
        verbose_name="Категория расхода",
    )
    is_active = models.BooleanField(default=True, verbose_name="Активен")
    active_from = models.DateField(
        default=timezone.localdate,
        verbose_name="Активен с",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Дата создания")

    class Meta:
        verbose_name = "Регулярный платёж"
        verbose_name_plural = "Регулярные платежи"
        ordering = ["day_of_month", "name"]

    def __str__(self) -> str:
        return f"{self.name} — {self.amount} {self.currency.code}"


class RegularPaymentOccurrence(models.Model):
    """Созданная автоматически операция по регулярному платежу за месяц."""

    payment = models.ForeignKey(
        RegularPayment,
        on_delete=models.CASCADE,
        related_name="occurrences",
        verbose_name="Регулярный платёж",
    )
    period = models.DateField(verbose_name="Месяц списания")
    due_date = models.DateField(verbose_name="Дата платежа")
    transaction = models.OneToOneField(
        Transaction,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="regular_payment_occurrence",
        verbose_name="Операция",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Дата создания")

    class Meta:
        verbose_name = "Списание регулярного платежа"
        verbose_name_plural = "Списания регулярных платежей"
        ordering = ["-period", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["payment", "period"],
                name="unique_regular_payment_period",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.payment.name} — {self.period:%Y-%m}"
