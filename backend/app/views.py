import logging
from calendar import monthrange
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.db import transaction as db_transaction
from django.db.models import Count, DecimalField, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce, TruncDate
from django.http import HttpResponse
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .auth import clear_session_cookie, set_session_cookies
from .csv_io import (
    build_import_preview,
    export_transactions_csv,
    import_transactions,
    parse_import_mapping,
    parse_statement,
    read_import_file,
)
from .models import (
    Account,
    Budget,
    Category,
    Currency,
    CustomUser,
    RegularPayment,
    Transaction,
)
from .serializers import (
    AccountSerializer,
    BudgetSerializer,
    CategorySerializer,
    ChangePasswordSerializer,
    CurrencySerializer,
    DeleteAccountSerializer,
    GetUserSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    RegularPaymentSerializer,
    TransactionSerializer,
    TransferCreateSerializer,
    UpdateUserProfileSerializer,
    UserLoginSerializer,
    UserRegisterSerializer,
    serialize_base_currency,
)
from .services import (
    annotate_account_balances,
    budget_progress,
    convert_amount,
    delete_transaction,
    get_base_currency,
    month_bounds,
    safe_to_spend,
)
from .throttling import (
    check_rate_limit,
    consume_rate_limit,
    get_client_ip,
    reset_rate_limit,
)


# ---------------------------------------------------------------------------
# Аутентификация и профиль
# ---------------------------------------------------------------------------


def _raw_email(request) -> str:
    data = request.data
    raw = data.get("email", "") if hasattr(data, "get") else ""
    return raw.strip().lower() if isinstance(raw, str) else ""


@api_view(["POST"])
@permission_classes([AllowAny])
def create_user(request):
    check_rate_limit("register_ip", get_client_ip(request))
    email = _raw_email(request)
    if email:
        check_rate_limit("register_email", email)

    serializer = UserRegisterSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)

    with db_transaction.atomic():
        user = serializer.save()
        token, _ = Token.objects.get_or_create(user=user)

    response = Response(
        {"data": {"user": GetUserSerializer(user).data}},
        status=status.HTTP_201_CREATED,
    )
    set_session_cookies(response, request, token)
    return response


@api_view(["POST"])
@permission_classes([AllowAny])
def login_user(request):
    check_rate_limit("login_ip", get_client_ip(request))
    email = _raw_email(request)
    if email:
        check_rate_limit("login_account", email)

    serializer = UserLoginSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)

    user = serializer.validated_data
    if not user:
        raise AuthenticationFailed("Неверный email или пароль")

    if email:
        reset_rate_limit("login_account", email)
    token, _ = Token.objects.get_or_create(user=user)
    response = Response(
        {"data": {"user": GetUserSerializer(user).data}},
        status=status.HTTP_200_OK,
    )
    set_session_cookies(response, request, token)
    return response


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_me(request):
    return Response({"data": {"user": GetUserSerializer(request.user).data}})


@api_view(["PUT", "PATCH"])
@permission_classes([IsAuthenticated])
def update_profile(request):
    serializer = UpdateUserProfileSerializer(
        request.user,
        data=request.data,
        partial=True,
        context={"request": request},
    )
    serializer.is_valid(raise_exception=True)
    updated_user = serializer.save()

    return Response(
        {
            "data": {
                "user": GetUserSerializer(updated_user).data,
                "message": "Профиль успешно обновлён",
            }
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout(request):
    Token.objects.filter(user=request.user).delete()
    response = Response({"message": "success"})
    clear_session_cookie(response)
    return response


# ---------------------------------------------------------------------------
# Безопасность аккаунта
# ---------------------------------------------------------------------------

logger = logging.getLogger(__name__)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password(request):
    serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
    serializer.is_valid(raise_exception=True)

    with db_transaction.atomic():
        user = request.user
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])
        # Меняем пароль — завершаем все остальные сессии и выдаём новый токен.
        Token.objects.filter(user=user).delete()
        token = Token.objects.create(user=user)

    response = Response(
        {"data": {"message": "Пароль изменён. Остальные сессии завершены."}}
    )
    set_session_cookies(response, request, token)
    return response


@api_view(["POST"])
@permission_classes([AllowAny])
def request_password_reset(request):
    check_rate_limit("password_reset_ip", get_client_ip(request))
    serializer = PasswordResetRequestSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)

    email = serializer.validated_data["email"].strip().lower()
    check_rate_limit("password_reset_email", email)
    cooldown_passed = consume_rate_limit("password_reset_cooldown", email)

    user = CustomUser.objects.filter(email=email, is_active=True).first()
    if user and cooldown_passed:
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        # Токен — во фрагменте (#token=...): браузер не отправляет его на сервер,
        # поэтому он не попадает в access-логи прокси и заголовок Referer.
        reset_url = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password/{uid}#token={token}"
        try:
            send_mail(
                "Сброс пароля в Финтрекере",
                (
                    "Здравствуйте!\n\n"
                    "Вы запросили сброс пароля в Финтрекере. "
                    "Перейдите по ссылке, чтобы задать новый пароль:\n"
                    f"{reset_url}\n\n"
                    "Ссылка действует ограниченное время. "
                    "Если вы не запрашивали сброс, просто проигнорируйте это письмо."
                ),
                settings.DEFAULT_FROM_EMAIL,
                [user.email],
                fail_silently=False,
            )
        except Exception:
            logger.exception("Не удалось отправить письмо для сброса пароля")

    return Response(
        {
            "data": {
                "message": (
                    "Если аккаунт с таким email существует, мы отправили письмо "
                    "со ссылкой для сброса пароля."
                )
            }
        }
    )


@api_view(["POST"])
@permission_classes([AllowAny])
def confirm_password_reset(request):
    check_rate_limit("password_reset_confirm_ip", get_client_ip(request))
    serializer = PasswordResetConfirmSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)

    user = serializer.validated_data["user"]
    with db_transaction.atomic():
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])
        Token.objects.filter(user=user).delete()

    response = Response(
        {"data": {"message": "Пароль изменён. Войдите с новым паролем."}}
    )
    clear_session_cookie(response)
    return response


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def delete_account(request):
    serializer = DeleteAccountSerializer(data=request.data, context={"request": request})
    serializer.is_valid(raise_exception=True)
    request.user.delete()
    response = Response({"data": {"message": "Аккаунт и все его данные удалены"}})
    clear_session_cookie(response)
    return response


# ---------------------------------------------------------------------------
# Справочники
# ---------------------------------------------------------------------------


@api_view(["GET"])
@permission_classes([AllowAny])
def get_currencies(request):
    currencies = Currency.objects.filter(is_active=True)
    return Response({"data": {"currencies": CurrencySerializer(currencies, many=True).data}})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_user_currency(request):
    currency = request.user.preferred_currency
    if not currency:
        return Response({"data": {"currency": None, "message": "Валюта не выбрана"}})
    return Response({"data": {"currency": CurrencySerializer(currency).data}})


# ---------------------------------------------------------------------------
# CRUD: счета, категории, операции, регулярные платежи
# ---------------------------------------------------------------------------


class AccountViewSet(viewsets.ModelViewSet):
    serializer_class = AccountSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return annotate_account_balances(
            Account.objects.filter(user=self.request.user)
            .select_related("currency")
            .annotate(transactions_count=Count("transactions"))
            .order_by("created_at", "id")
        )

    def destroy(self, request, *args, **kwargs):
        account = self.get_object()
        if account.transactions.exists():
            raise ValidationError("Нельзя удалить счёт с операциями. Архивируйте его.")
        return super().destroy(request, *args, **kwargs)


class CategoryViewSet(viewsets.ModelViewSet):
    serializer_class = CategorySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        queryset = (
            Category.objects.filter(user=self.request.user)
            .select_related("parent")
            .annotate(transactions_count=Count("transactions"))
            .order_by("kind", "name", "id")
        )
        kind = self.request.query_params.get("kind")
        if kind in (Category.Kind.INCOME, Category.Kind.EXPENSE):
            queryset = queryset.filter(kind=kind)
        return queryset

    def destroy(self, request, *args, **kwargs):
        category = self.get_object()
        if category.transactions.exists():
            raise ValidationError("Нельзя удалить категорию с операциями. Архивируйте её.")
        return super().destroy(request, *args, **kwargs)


class RegularPaymentViewSet(viewsets.ModelViewSet):
    serializer_class = RegularPaymentSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            RegularPayment.objects.filter(user=self.request.user)
            .select_related("currency", "account", "account__currency", "category")
            .order_by("day_of_month", "name", "id")
        )


class BudgetViewSet(viewsets.ModelViewSet):
    serializer_class = BudgetSerializer
    permission_classes = [IsAuthenticated]

    def _month_spent_subquery(self, start: datetime, end: datetime):
        spent = (
            Transaction.objects.filter(
                user=OuterRef("user"),
                category=OuterRef("category"),
                kind=Transaction.Kind.EXPENSE,
                date__gte=start,
                date__lt=end,
            )
            .values("category")
            .annotate(total=Sum("base_amount"))
            .values("total")[:1]
        )
        return Coalesce(
            Subquery(spent, output_field=DecimalField(max_digits=14, decimal_places=2)),
            Value(Decimal("0")),
            output_field=DecimalField(max_digits=14, decimal_places=2),
        )

    def get_queryset(self):
        start, end, _ = month_bounds(self.request.query_params.get("month"))
        queryset = (
            Budget.objects.filter(user=self.request.user)
            .select_related("category")
            .annotate(spent=self._month_spent_subquery(start, end))
            .order_by("category__name", "id")
        )
        return queryset

    @action(detail=False, methods=["get"], url_path="summary")
    def summary(self, request):
        start, end, month_label = month_bounds(request.query_params.get("month"))
        budgets = list(self.get_queryset())
        total_budget = sum((budget.amount for budget in budgets), Decimal("0"))
        total_spent = sum(
            (budget.spent for budget in budgets), Decimal("0")
        )
        progress = budget_progress(total_budget, total_spent)

        budgeted_category_ids = [budget.category_id for budget in budgets]
        unbudgeted_rows = (
            Transaction.objects.filter(
                user=request.user,
                kind=Transaction.Kind.EXPENSE,
                category__isnull=False,
                date__gte=start,
                date__lt=end,
            )
            .exclude(category_id__in=budgeted_category_ids)
            .values(
                "category_id",
                "category__name",
                "category__icon",
                "category__color",
                "category__is_archived",
            )
            .annotate(total=Sum("base_amount"))
            .order_by("-total")
        )

        return Response(
            {
                "data": {
                    "month": month_label,
                    "base_currency": serialize_base_currency(request.user),
                    "total_budget": total_budget,
                    "total_spent": total_spent,
                    "remaining": progress["remaining"],
                    "percent": progress["percent"],
                    "status": progress["status"],
                    "budgets_count": len(budgets),
                    "warning_count": sum(
                        1
                        for budget in budgets
                        if budget_progress(budget.amount, budget.spent)["status"] == "warning"
                    ),
                    "exceeded_count": sum(
                        1
                        for budget in budgets
                        if budget_progress(budget.amount, budget.spent)["status"] == "exceeded"
                    ),
                    "unbudgeted": [
                        {
                            "id": row["category_id"],
                            "name": row["category__name"],
                            "icon": row["category__icon"],
                            "color": row["category__color"],
                            "is_archived": row["category__is_archived"],
                            "total": row["total"],
                        }
                        for row in unbudgeted_rows
                    ],
                }
            }
        )


class TransactionViewSet(viewsets.ModelViewSet):
    serializer_class = TransactionSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        queryset = (
            Transaction.objects.filter(user=self.request.user)
            .select_related("account", "account__currency", "category", "currency")
        )
        params = self.request.query_params
        queryset = _apply_transaction_filters(queryset, params)

        ordering = params.get("ordering", "-date")
        allowed_ordering = {
            "date",
            "-date",
            "amount",
            "-amount",
            "created_at",
            "-created_at",
        }
        if ordering not in allowed_ordering:
            ordering = "-date"

        return queryset.order_by(ordering, "-id")

    def perform_destroy(self, instance):
        delete_transaction(instance)

    @action(detail=False, methods=["post"], url_path="transfer")
    def transfer(self, request):
        serializer = TransferCreateSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        outgoing, incoming = serializer.save()

        payload = TransactionSerializer(
            [outgoing, incoming],
            many=True,
            context={"request": request},
        )
        return Response({"data": payload.data}, status=status.HTTP_201_CREATED)


# ---------------------------------------------------------------------------
# Аналитика
# ---------------------------------------------------------------------------


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def export_transactions(request):
    """Выгрузка операций в CSV с учётом фильтров списка операций."""
    queryset = (
        Transaction.objects.filter(user=request.user)
        .select_related("account", "category", "currency")
    )
    queryset = _apply_transaction_filters(queryset, request.query_params).order_by(
        "date", "id"
    )
    content = export_transactions_csv(queryset)
    filename = f"operations-{timezone.localdate().isoformat()}.csv"
    response = HttpResponse(content, content_type="text/csv; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    response["Access-Control-Expose-Headers"] = "Content-Disposition"
    return response


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def preview_transactions_import(request):
    """Предпросмотр CSV: найденные колонки, счета, категории и ошибки строк."""
    filename, data = read_import_file(request)
    statement = parse_statement(data)
    return Response(
        {"data": build_import_preview(request.user, statement, filename)}
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def import_transactions_csv(request):
    """Импорт операций из CSV с сопоставлением счетов и категорий."""
    _, data = read_import_file(request)
    mapping = parse_import_mapping(request)
    statement = parse_statement(data)
    result = import_transactions(request.user, statement, mapping)
    return Response({"data": result}, status=status.HTTP_201_CREATED)


def _start_of_day(value: date) -> datetime:
    """Начало локальных суток в текущей таймзоне Django."""
    return timezone.make_aware(
        datetime.combine(value, time.min),
        timezone.get_current_timezone(),
    )


def _parse_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ValidationError("Дата должна быть в формате YYYY-MM-DD")


def _month_bounds(value: str | None) -> tuple[datetime, datetime, str]:
    now = timezone.localtime()
    year, month = now.year, now.month
    if value:
        try:
            year, month = (int(part) for part in value.split("-"))
        except (TypeError, ValueError):
            raise ValidationError("Месяц должен быть в формате YYYY-MM")

    start = timezone.make_aware(datetime(year, month, 1))
    if month == 12:
        end = timezone.make_aware(datetime(year + 1, 1, 1))
    else:
        end = timezone.make_aware(datetime(year, month + 1, 1))
    return start, end, f"{year:04d}-{month:02d}"


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def dashboard(request):
    user = request.user
    base_currency = get_base_currency(user)

    accounts = annotate_account_balances(
        Account.objects.filter(user=user, is_archived=False).select_related("currency")
    )
    accounts_payload = []
    total_balance = Decimal("0")

    for account in accounts:
        balance = account.annotated_balance
        balance_in_base = balance
        if base_currency:
            balance_in_base = convert_amount(balance, account.currency, base_currency)
            total_balance += balance_in_base

        accounts_payload.append(
            {
                "id": account.id,
                "name": account.name,
                "type": account.type,
                "type_display": account.get_type_display(),
                "currency": CurrencySerializer(account.currency).data,
                "balance": balance,
                "balance_in_base": balance_in_base,
            }
        )

    start, end, month_label = _month_bounds(request.query_params.get("month"))
    month_transactions = Transaction.objects.filter(
        user=user,
        date__gte=start,
        date__lt=end,
    )

    income = month_transactions.filter(kind=Transaction.Kind.INCOME).aggregate(
        total=Sum("base_amount")
    )["total"] or Decimal("0")
    expense = month_transactions.filter(kind=Transaction.Kind.EXPENSE).aggregate(
        total=Sum("base_amount")
    )["total"] or Decimal("0")

    top_categories = list(
        month_transactions.filter(kind=Transaction.Kind.EXPENSE, category__isnull=False)
        .values("category_id", "category__name", "category__icon", "category__color")
        .annotate(total=Sum("base_amount"))
        .order_by("-total")[:6]
    )

    recent = (
        Transaction.objects.filter(user=user)
        .select_related("account", "account__currency", "category", "currency")[:10]
    )

    return Response(
        {
            "data": {
                "base_currency": serialize_base_currency(user),
                "total_balance": total_balance,
                "accounts": accounts_payload,
                "month": {
                    "label": month_label,
                    "income": income,
                    "expense": expense,
                    "net": income - expense,
                },
                "top_categories": [
                    {
                        "id": row["category_id"],
                        "name": row["category__name"],
                        "icon": row["category__icon"],
                        "color": row["category__color"],
                        "total": row["total"],
                    }
                    for row in top_categories
                ],
                "recent_transactions": TransactionSerializer(
                    recent,
                    many=True,
                    context={"request": request},
                ).data,
                "safe_to_spend": safe_to_spend(user),
            }
        }
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def safe_to_spend_view(request):
    return Response({"data": safe_to_spend(request.user)})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def monthly_report(request):
    """Простой отчёт по категориям за выбранный месяц."""
    start, end, month_label = _month_bounds(request.query_params.get("month"))
    transactions = Transaction.objects.filter(
        user=request.user,
        date__gte=start,
        date__lt=end,
    )

    account_id = request.query_params.get("account")
    if account_id:
        transactions = transactions.filter(account_id=account_id)

    category_id = request.query_params.get("category")
    if category_id:
        transactions = transactions.filter(category_id=category_id)

    income = transactions.filter(kind=Transaction.Kind.INCOME).aggregate(
        total=Sum("base_amount")
    )["total"] or Decimal("0")
    expense = transactions.filter(kind=Transaction.Kind.EXPENSE).aggregate(
        total=Sum("base_amount")
    )["total"] or Decimal("0")

    by_category = list(
        transactions.filter(category__isnull=False)
        .values("category_id", "category__name", "category__icon", "category__color", "kind")
        .annotate(total=Sum("base_amount"))
        .order_by("kind", "-total")
    )

    return Response(
        {
            "data": {
                "month": month_label,
                "income": income,
                "expense": expense,
                "net": income - expense,
                "by_category": [
                    {
                        "id": row["category_id"],
                        "name": row["category__name"],
                        "icon": row["category__icon"],
                        "color": row["category__color"],
                        "kind": row["kind"],
                        "total": row["total"],
                    }
                    for row in by_category
                ],
            }
        }
    )


def _apply_transaction_filters(queryset, params):
    """Общие фильтры списка операций и отчёта за период."""
    account_id = params.get("account")
    if account_id:
        queryset = queryset.filter(account_id=account_id)

    category_id = params.get("category")
    if category_id:
        queryset = queryset.filter(category_id=category_id)

    kind = params.get("kind")
    if kind in (Transaction.Kind.INCOME, Transaction.Kind.EXPENSE):
        queryset = queryset.filter(kind=kind)
    elif kind == "transfer":
        queryset = queryset.filter(
            kind__in=[Transaction.Kind.TRANSFER_IN, Transaction.Kind.TRANSFER_OUT]
        )

    date_from = _parse_date(params.get("date_from"))
    if date_from:
        # Сравниваем по индексированному полю date с учётом локальной таймзоны,
        # без дорогого CAST(date AS date).
        queryset = queryset.filter(date__gte=_start_of_day(date_from))

    date_to = _parse_date(params.get("date_to"))
    if date_to:
        queryset = queryset.filter(
            date__lt=_start_of_day(date_to + timedelta(days=1))
        )

    month = params.get("month")
    if month:
        start, end, _ = _month_bounds(month)
        queryset = queryset.filter(date__gte=start, date__lt=end)

    search = params.get("search")
    if search:
        queryset = queryset.filter(
            Q(note__icontains=search)
            | Q(payee__icontains=search)
            | Q(category__name__icontains=search)
        )

    return queryset


def _shift_year_month(year: int, month: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def _change_percent(current: Decimal, previous: Decimal) -> float | None:
    if previous == 0:
        return None
    return float(((current - previous) / abs(previous) * Decimal("100")).quantize(Decimal("0.1")))


def _kind_totals(queryset) -> tuple[Decimal, Decimal]:
    rows = (
        queryset.filter(kind__in=[Transaction.Kind.INCOME, Transaction.Kind.EXPENSE])
        .values("kind")
        .annotate(total=Sum("base_amount"))
    )
    totals = {row["kind"]: row["total"] for row in rows}
    return (
        totals.get(Transaction.Kind.INCOME, Decimal("0")),
        totals.get(Transaction.Kind.EXPENSE, Decimal("0")),
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def analytics(request):
    """Аналитика за месяц: сравнение с прошлым, тренд, дни и разрезы."""
    user = request.user
    start, end, month_label = _month_bounds(request.query_params.get("month"))

    try:
        months = int(request.query_params.get("months", 6))
    except (TypeError, ValueError):
        raise ValidationError("months должен быть числом")
    months = max(3, min(months, 12))

    year, month = start.year, start.month
    current_qs = Transaction.objects.filter(
        user=user,
        date__gte=start,
        date__lt=end,
        kind__in=[Transaction.Kind.INCOME, Transaction.Kind.EXPENSE],
    )

    income, expense = _kind_totals(current_qs)
    transactions_count = current_qs.count()
    days_in_month = monthrange(year, month)[1]

    today = timezone.localdate()
    if (year, month) == (today.year, today.month):
        days_counted = today.day
    else:
        days_counted = days_in_month

    avg_daily_expense = (
        (expense / days_counted).quantize(Decimal("0.01")) if days_counted else Decimal("0")
    )
    forecast_expense = (avg_daily_expense * days_in_month).quantize(Decimal("0.01"))

    prev_year, prev_month = _shift_year_month(year, month, -1)
    prev_start, prev_end, prev_label = _month_bounds(
        f"{prev_year:04d}-{prev_month:02d}"
    )
    prev_income, prev_expense = _kind_totals(
        Transaction.objects.filter(
            user=user,
            date__gte=prev_start,
            date__lt=prev_end,
            kind__in=[Transaction.Kind.INCOME, Transaction.Kind.EXPENSE],
        )
    )
    prev_days = monthrange(prev_year, prev_month)[1]
    prev_avg_daily_expense = (
        (prev_expense / prev_days).quantize(Decimal("0.01")) if prev_days else Decimal("0")
    )

    trend = []
    for offset in range(-(months - 1), 1):
        point_year, point_month = _shift_year_month(year, month, offset)
        point_label = f"{point_year:04d}-{point_month:02d}"
        point_start, point_end, _ = _month_bounds(point_label)
        point_income, point_expense = _kind_totals(
            Transaction.objects.filter(
                user=user,
                date__gte=point_start,
                date__lt=point_end,
                kind__in=[Transaction.Kind.INCOME, Transaction.Kind.EXPENSE],
            )
        )
        trend.append(
            {
                "month": point_label,
                "income": point_income,
                "expense": point_expense,
                "net": point_income - point_expense,
            }
        )

    daily_rows = (
        current_qs.filter(kind=Transaction.Kind.EXPENSE)
        .annotate(day=TruncDate("date"))
        .values("day")
        .annotate(total=Sum("base_amount"))
    )
    daily_map = {row["day"]: row["total"] for row in daily_rows}
    daily_expense = [
        {
            "date": date(year, month, day).isoformat(),
            "total": daily_map.get(date(year, month, day), Decimal("0")),
        }
        for day in range(1, days_in_month + 1)
    ]

    category_rows = (
        current_qs.filter(category__isnull=False)
        .values(
            "category_id",
            "category__name",
            "category__icon",
            "category__color",
            "kind",
        )
        .annotate(total=Sum("base_amount"))
        .order_by("-total")
    )

    type_display = dict(Account.Type.choices)
    account_rows = current_qs.values("account_id", "account__name", "account__type", "kind").annotate(
        total=Sum("base_amount")
    )
    accounts_map: dict[int, dict] = {}
    for row in account_rows:
        entry = accounts_map.setdefault(
            row["account_id"],
            {
                "id": row["account_id"],
                "name": row["account__name"],
                "type": row["account__type"],
                "type_display": type_display.get(row["account__type"], row["account__type"]),
                "income": Decimal("0"),
                "expense": Decimal("0"),
            },
        )
        entry[row["kind"]] += row["total"]
    by_account = sorted(
        accounts_map.values(),
        key=lambda item: (-item["expense"], -item["income"], item["name"]),
    )

    return Response(
        {
            "data": {
                "month": month_label,
                "base_currency": serialize_base_currency(user),
                "current": {
                    "income": income,
                    "expense": expense,
                    "net": income - expense,
                    "transactions_count": transactions_count,
                    "days_counted": days_counted,
                    "days_in_month": days_in_month,
                    "avg_daily_expense": avg_daily_expense,
                    "forecast_expense": forecast_expense,
                },
                "previous": {
                    "month": prev_label,
                    "income": prev_income,
                    "expense": prev_expense,
                    "net": prev_income - prev_expense,
                    "avg_daily_expense": prev_avg_daily_expense,
                },
                "change": {
                    "income_percent": _change_percent(income, prev_income),
                    "expense_percent": _change_percent(expense, prev_expense),
                    "net_percent": _change_percent(income - expense, prev_income - prev_expense),
                },
                "trend": trend,
                "daily_expense": daily_expense,
                "by_category": [
                    {
                        "id": row["category_id"],
                        "name": row["category__name"],
                        "icon": row["category__icon"],
                        "color": row["category__color"],
                        "kind": row["kind"],
                        "total": row["total"],
                    }
                    for row in category_rows
                ],
                "by_account": by_account,
            }
        }
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def period_report(request):
    """Итоги по произвольному периоду с теми же фильтрами, что и список операций."""
    params = request.query_params
    queryset = _apply_transaction_filters(
        Transaction.objects.filter(user=request.user),
        params,
    )
    income, expense = _kind_totals(queryset)
    transactions_count = queryset.filter(
        kind__in=[Transaction.Kind.INCOME, Transaction.Kind.EXPENSE]
    ).count()
    by_category = list(
        queryset.filter(
            kind__in=[Transaction.Kind.INCOME, Transaction.Kind.EXPENSE],
            category__isnull=False,
        )
        .values("category_id", "category__name", "category__icon", "category__color", "kind")
        .annotate(total=Sum("base_amount"))
        .order_by("kind", "-total")
    )

    date_from = _parse_date(params.get("date_from"))
    date_to = _parse_date(params.get("date_to"))
    previous_payload = None
    change = {"income_percent": None, "expense_percent": None, "net_percent": None}

    if date_from and date_to and date_from <= date_to:
        span_days = (date_to - date_from).days + 1
        prev_to = date_from - timedelta(days=1)
        prev_from = prev_to - timedelta(days=span_days - 1)
        prev_params = {key: value for key, value in params.items()}
        prev_params.pop("month", None)
        prev_params["date_from"] = prev_from.isoformat()
        prev_params["date_to"] = prev_to.isoformat()
        prev_qs = _apply_transaction_filters(
            Transaction.objects.filter(user=request.user),
            prev_params,
        )
        prev_income, prev_expense = _kind_totals(prev_qs)
        prev_count = prev_qs.filter(
            kind__in=[Transaction.Kind.INCOME, Transaction.Kind.EXPENSE]
        ).count()
        previous_payload = {
            "date_from": prev_from.isoformat(),
            "date_to": prev_to.isoformat(),
            "income": prev_income,
            "expense": prev_expense,
            "net": prev_income - prev_expense,
            "transactions_count": prev_count,
        }
        change = {
            "income_percent": _change_percent(income, prev_income),
            "expense_percent": _change_percent(expense, prev_expense),
            "net_percent": _change_percent(
                income - expense, prev_income - prev_expense
            ),
        }

    return Response(
        {
            "data": {
                "date_from": date_from.isoformat() if date_from else None,
                "date_to": date_to.isoformat() if date_to else None,
                "income": income,
                "expense": expense,
                "net": income - expense,
                "transactions_count": transactions_count,
                "previous": previous_payload,
                "change": change,
                "by_category": [
                    {
                        "id": row["category_id"],
                        "name": row["category__name"],
                        "icon": row["category__icon"],
                        "color": row["category__color"],
                        "kind": row["kind"],
                        "total": row["total"],
                    }
                    for row in by_category
                ],
            }
        }
    )
