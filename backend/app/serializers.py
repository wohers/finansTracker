from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.utils import timezone
from decimal import Decimal
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from .defaults import ensure_default_categories
from .models import (
    Account,
    Budget,
    Category,
    Currency,
    CustomUser,
    RegularPayment,
    Transaction,
)
from .services import (
    annotate_account_balances,
    budget_progress,
    create_transaction,
    create_transfer,
    get_base_currency,
    quantize_money,
    recalculate_transaction,
)


class CurrencySerializer(serializers.ModelSerializer):
    """Сериализатор для валют."""

    class Meta:
        model = Currency
        fields = ["id", "code", "name", "symbol", "rate_to_usd", "is_base", "is_active"]
        read_only_fields = ["id", "rate_to_usd", "is_base", "last_updated", "created_at"]


class UserRegisterSerializer(serializers.ModelSerializer):
    preferred_currency = serializers.PrimaryKeyRelatedField(
        queryset=Currency.objects.filter(is_active=True),
        required=True,
        help_text="ID выбранной валюты",
    )
    password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = CustomUser
        fields = ["id", "email", "first_name", "second_name", "password", "preferred_currency"]

    def validate_password(self, value: str) -> str:
        validate_password(value)
        return value

    def create(self, validated_data):
        email = validated_data["email"].strip().lower()
        user = CustomUser.objects.create_user(
            username=email.split("@")[0][:100],
            email=email,
            password=validated_data["password"],
            first_name=validated_data["first_name"],
            second_name=validated_data["second_name"],
            preferred_currency=validated_data["preferred_currency"],
        )
        ensure_default_categories(user)
        return user


class UserLoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        user = authenticate(email=attrs["email"].strip().lower(), password=attrs["password"])
        if not user:
            return False
        return user


class GetUserSerializer(serializers.ModelSerializer):
    preferred_currency = CurrencySerializer(read_only=True)

    class Meta:
        model = CustomUser
        fields = [
            "id",
            "email",
            "first_name",
            "second_name",
            "is_staff",
            "preferred_currency",
            "payday",
            "buffer_percent",
        ]


class UpdateUserProfileSerializer(serializers.ModelSerializer):
    preferred_currency_id = serializers.PrimaryKeyRelatedField(
        source="preferred_currency",
        queryset=Currency.objects.filter(is_active=True),
        required=False,
        help_text="ID новой валюты",
    )

    class Meta:
        model = CustomUser
        fields = [
            "first_name",
            "second_name",
            "username",
            "preferred_currency_id",
            "payday",
            "buffer_percent",
        ]

    def update(self, instance, validated_data):
        preferred_currency = validated_data.pop("preferred_currency", None)
        if preferred_currency:
            instance.preferred_currency = preferred_currency

        for attr, value in validated_data.items():
            setattr(instance, attr, value)

        instance.save()
        return instance


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)

    def validate_current_password(self, value: str) -> str:
        if not self.context["request"].user.check_password(value):
            raise ValidationError("Текущий пароль указан неверно")
        return value

    def validate_new_password(self, value: str) -> str:
        validate_password(value, self.context["request"].user)
        return value

    def validate(self, attrs):
        if attrs["current_password"] == attrs["new_password"]:
            raise ValidationError("Новый пароль должен отличаться от текущего")
        return attrs


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True, min_length=8)

    def validate(self, attrs):
        from django.contrib.auth.tokens import default_token_generator
        from django.utils.encoding import force_str
        from django.utils.http import urlsafe_base64_decode

        try:
            user = CustomUser.objects.get(
                pk=force_str(urlsafe_base64_decode(attrs["uid"])), is_active=True
            )
        except (TypeError, ValueError, OverflowError, CustomUser.DoesNotExist):
            user = None

        if not user or not default_token_generator.check_token(user, attrs["token"]):
            raise ValidationError(
                "Ссылка для сброса пароля недействительна или уже устарела"
            )

        validate_password(attrs["new_password"], user)
        attrs["user"] = user
        return attrs


class DeleteAccountSerializer(serializers.Serializer):
    password = serializers.CharField(write_only=True)
    confirm = serializers.CharField(write_only=True)

    def validate(self, attrs):
        if not self.context["request"].user.check_password(attrs["password"]):
            raise ValidationError("Неверный пароль")
        if attrs["confirm"].strip().upper() != "УДАЛИТЬ":
            raise ValidationError("Введите слово УДАЛИТЬ для подтверждения")
        return attrs


class AccountSerializer(serializers.ModelSerializer):
    currency = CurrencySerializer(read_only=True)
    currency_id = serializers.PrimaryKeyRelatedField(
        source="currency",
        queryset=Currency.objects.filter(is_active=True),
        write_only=True,
    )
    balance = serializers.SerializerMethodField()
    transactions_count = serializers.SerializerMethodField()
    type_display = serializers.CharField(source="get_type_display", read_only=True)

    class Meta:
        model = Account
        fields = [
            "id",
            "name",
            "type",
            "type_display",
            "currency",
            "currency_id",
            "initial_balance",
            "balance",
            "transactions_count",
            "is_archived",
            "created_at",
        ]
        read_only_fields = ["id", "balance", "created_at"]

    def get_balance(self, obj: Account):
        annotated = getattr(obj, "annotated_balance", None)
        if annotated is not None:
            return annotated
        request = self.context.get("request")
        if request is None or not obj.user_id:
            return obj.current_balance
        # Для вложенных счетов в списках операций/платежей считаем все балансы
        # пользователя одним агрегирующим запросом на сериализацию.
        balances = self.context.get("_account_balances")
        if balances is None:
            balances = dict(
                annotate_account_balances(
                    Account.objects.filter(user_id=obj.user_id)
                ).values_list("id", "annotated_balance")
            )
            self.context["_account_balances"] = balances
        if obj.pk in balances:
            return balances[obj.pk]
        return obj.current_balance

    def get_transactions_count(self, obj: Account):
        return getattr(obj, "transactions_count", None)

    def create(self, validated_data):
        validated_data["user"] = self.context["request"].user
        return super().create(validated_data)


class CategorySerializer(serializers.ModelSerializer):
    transactions_count = serializers.SerializerMethodField()

    class Meta:
        model = Category
        fields = [
            "id",
            "name",
            "kind",
            "icon",
            "color",
            "parent",
            "is_archived",
            "transactions_count",
            "created_at",
        ]
        read_only_fields = ["id", "transactions_count", "created_at"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            self.fields["parent"].queryset = Category.objects.filter(user=request.user)

    def get_transactions_count(self, obj: Category):
        return getattr(obj, "transactions_count", None)

    def validate(self, attrs):
        request = self.context["request"]
        parent = attrs.get("parent")
        if parent and parent.user_id != request.user.id:
            raise ValidationError("Родительская категория не принадлежит пользователю")

        kind = attrs.get("kind", getattr(self.instance, "kind", None))
        if parent and kind and parent.kind != kind:
            raise ValidationError("Тип родительской категории не совпадает")

        if (
            self.instance
            and "kind" in attrs
            and attrs["kind"] != self.instance.kind
            and self.instance.transactions.exists()
        ):
            raise ValidationError(
                "Нельзя изменить тип категории, по которой уже есть операции"
            )

        return attrs

    def create(self, validated_data):
        validated_data["user"] = self.context["request"].user
        return super().create(validated_data)


class BudgetSerializer(serializers.ModelSerializer):
    category = CategorySerializer(read_only=True)
    category_id = serializers.PrimaryKeyRelatedField(
        source="category",
        queryset=Category.objects.none(),
        write_only=True,
    )
    spent = serializers.SerializerMethodField()
    remaining = serializers.SerializerMethodField()
    percent = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()

    class Meta:
        model = Budget
        fields = [
            "id",
            "category",
            "category_id",
            "amount",
            "spent",
            "remaining",
            "percent",
            "status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "spent",
            "remaining",
            "percent",
            "status",
            "created_at",
            "updated_at",
        ]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            self.fields["category_id"].queryset = Category.objects.filter(
                user=request.user
            ).order_by("name", "id")

    def _progress(self, obj: Budget) -> dict:
        cached = getattr(obj, "_budget_progress", None)
        if cached is None:
            cached = budget_progress(obj.amount, getattr(obj, "spent", Decimal("0")))
            obj._budget_progress = cached
        return cached

    def get_spent(self, obj: Budget):
        return getattr(obj, "spent", Decimal("0"))

    def get_remaining(self, obj: Budget):
        return self._progress(obj)["remaining"]

    def get_percent(self, obj: Budget):
        return self._progress(obj)["percent"]

    def get_status(self, obj: Budget):
        return self._progress(obj)["status"]

    def validate_amount(self, value):
        if value <= 0:
            raise ValidationError("Лимит должен быть больше нуля")
        return quantize_money(value)

    def validate_category_id(self, category: Category):
        request = self.context["request"]
        if category.user_id != request.user.id:
            raise ValidationError("Категория не принадлежит пользователю")
        if category.kind != Category.Kind.EXPENSE:
            raise ValidationError("Бюджет можно задать только для категории расходов")
        if category.is_archived and (
            self.instance is None or self.instance.category_id != category.id
        ):
            raise ValidationError("Нельзя создать бюджет для архивной категории")
        return category

    def validate(self, attrs):
        request = self.context["request"]
        instance = self.instance
        category = attrs.get("category") or (instance.category if instance else None)

        if instance is not None and "category" in attrs and attrs["category"] != instance.category:
            raise ValidationError("Категорию бюджета изменить нельзя")
        if "amount" not in attrs and instance is None:
            raise ValidationError("Укажите лимит на месяц")
        if category is not None:
            duplicate = Budget.objects.filter(
                user=request.user,
                category=category,
            )
            if instance is not None:
                duplicate = duplicate.exclude(pk=instance.pk)
            if duplicate.exists():
                raise ValidationError("Для этой категории бюджет уже задан")
        return attrs

    def create(self, validated_data):
        validated_data["user"] = self.context["request"].user
        return super().create(validated_data)


class TransactionSerializer(serializers.ModelSerializer):
    account = AccountSerializer(read_only=True)
    category = CategorySerializer(read_only=True)
    currency = CurrencySerializer(read_only=True)
    account_id = serializers.PrimaryKeyRelatedField(
        source="account",
        queryset=Account.objects.none(),
        write_only=True,
    )
    category_id = serializers.PrimaryKeyRelatedField(
        source="category",
        queryset=Category.objects.none(),
        write_only=True,
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Transaction
        fields = [
            "id",
            "kind",
            "amount",
            "account",
            "account_id",
            "category",
            "category_id",
            "currency",
            "exchange_rate",
            "base_amount",
            "date",
            "note",
            "payee",
            "transfer_id",
            "created_at",
        ]
        read_only_fields = [
            "id",
            "currency",
            "exchange_rate",
            "base_amount",
            "transfer_id",
            "created_at",
        ]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            self.fields["account_id"].queryset = Account.objects.filter(
                user=request.user,
                is_archived=False,
            )
            self.fields["category_id"].queryset = Category.objects.filter(
                user=request.user,
                is_archived=False,
            )

    def validate_amount(self, value):
        if value <= 0:
            raise ValidationError("Сумма должна быть больше нуля")
        return quantize_money(value)

    def validate(self, attrs):
        request = self.context["request"]
        kind = attrs.get("kind", getattr(self.instance, "kind", None))
        account = attrs.get("account", getattr(self.instance, "account", None))
        category = attrs.get("category", getattr(self.instance, "category", None))

        if kind not in (Transaction.Kind.INCOME, Transaction.Kind.EXPENSE):
            raise ValidationError("Через этот эндпоинт создаются только доходы и расходы")
        if account and account.user_id != request.user.id:
            raise ValidationError("Счёт не принадлежит пользователю")
        if category:
            if category.user_id != request.user.id:
                raise ValidationError("Категория не принадлежит пользователю")
            if category.kind != kind:
                raise ValidationError("Тип категории не совпадает с типом операции")
        else:
            raise ValidationError("Выберите категорию")
        return attrs

    def create(self, validated_data):
        request = self.context["request"]
        return create_transaction(
            user=request.user,
            account=validated_data["account"],
            category=validated_data["category"],
            kind=validated_data["kind"],
            amount=validated_data["amount"],
            date=validated_data.get("date"),
            note=validated_data.get("note", ""),
            payee=validated_data.get("payee", ""),
        )

    def update(self, instance: Transaction, validated_data):
        if instance.transfer_id:
            raise ValidationError("Перевод нельзя редактировать: удалите и создайте заново")

        for attr in ("account", "category", "kind", "amount", "date", "note", "payee"):
            if attr in validated_data:
                setattr(instance, attr, validated_data[attr])

        instance.amount = quantize_money(instance.amount)
        if instance.amount <= 0:
            raise ValidationError("Сумма должна быть больше нуля")
        return recalculate_transaction(instance)


class TransferCreateSerializer(serializers.Serializer):
    from_account_id = serializers.PrimaryKeyRelatedField(
        source="from_account",
        queryset=Account.objects.none(),
    )
    to_account_id = serializers.PrimaryKeyRelatedField(
        source="to_account",
        queryset=Account.objects.none(),
    )
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    amount_to = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.01"),
        required=False,
        allow_null=True,
    )
    date = serializers.DateTimeField(required=False)
    note = serializers.CharField(required=False, allow_blank=True, default="")

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            accounts = Account.objects.filter(user=request.user, is_archived=False)
            self.fields["from_account_id"].queryset = accounts
            self.fields["to_account_id"].queryset = accounts

    def validate(self, attrs):
        if attrs["from_account"].id == attrs["to_account"].id:
            raise ValidationError("Нельзя перевести деньги на тот же счёт")
        return attrs

    def create(self, validated_data):
        request = self.context["request"]
        return create_transfer(
            user=request.user,
            from_account=validated_data["from_account"],
            to_account=validated_data["to_account"],
            amount=validated_data["amount"],
            amount_to=validated_data.get("amount_to"),
            date=validated_data.get("date"),
            note=validated_data.get("note", ""),
        )


class RegularPaymentSerializer(serializers.ModelSerializer):
    currency = CurrencySerializer(read_only=True)
    currency_id = serializers.PrimaryKeyRelatedField(
        source="currency",
        queryset=Currency.objects.filter(is_active=True),
        write_only=True,
    )
    account = AccountSerializer(read_only=True)
    account_id = serializers.PrimaryKeyRelatedField(
        source="account",
        queryset=Account.objects.none(),
        write_only=True,
        required=False,
        allow_null=True,
    )
    category = CategorySerializer(read_only=True)
    category_id = serializers.PrimaryKeyRelatedField(
        source="category",
        queryset=Category.objects.none(),
        write_only=True,
        required=False,
        allow_null=True,
    )

    class Meta:
        model = RegularPayment
        fields = [
            "id",
            "name",
            "amount",
            "currency",
            "currency_id",
            "day_of_month",
            "account",
            "account_id",
            "category",
            "category_id",
            "is_active",
            "active_from",
            "created_at",
        ]
        read_only_fields = ["id", "active_from", "created_at"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            self.fields["account_id"].queryset = Account.objects.filter(
                user=request.user
            ).select_related("currency")
            self.fields["category_id"].queryset = Category.objects.filter(
                user=request.user,
                kind=Category.Kind.EXPENSE,
            )

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise ValidationError("Укажите название платежа")
        return value

    def validate_amount(self, value):
        if value <= 0:
            raise ValidationError("Сумма должна быть больше нуля")
        return quantize_money(value)

    def validate_day_of_month(self, value):
        if not 1 <= value <= 28:
            raise ValidationError("День месяца должен быть от 1 до 28")
        return value

    def validate(self, attrs):
        request = self.context["request"]
        instance = self.instance
        account = attrs.get("account", getattr(instance, "account", None))
        category = attrs.get("category", getattr(instance, "category", None))

        if (account is None) != (category is None):
            raise ValidationError("Выберите и счёт, и категорию расхода для автосписания")
        if instance is None and (account is None or category is None):
            raise ValidationError("Выберите счёт и категорию расхода для автосписания")

        if account is not None:
            if account.user_id != request.user.id:
                raise ValidationError("Счёт не принадлежит пользователю")
            if account.is_archived and account.id != getattr(instance, "account_id", None):
                raise ValidationError("Нельзя выбрать архивный счёт")

        if category is not None:
            if category.user_id != request.user.id:
                raise ValidationError("Категория не принадлежит пользователю")
            if category.kind != Category.Kind.EXPENSE:
                raise ValidationError("Категория должна быть расходной")
            if category.is_archived and category.id != getattr(
                instance, "category_id", None
            ):
                raise ValidationError("Нельзя выбрать архивную категорию")

        return attrs

    def create(self, validated_data):
        validated_data["user"] = self.context["request"].user
        return super().create(validated_data)

    def update(self, instance, validated_data):
        was_active = instance.is_active
        new_active = validated_data.get("is_active", was_active)
        if new_active and not was_active:
            # Возобновляем с сегодняшнего дня, чтобы не списать платёж задним числом.
            validated_data["active_from"] = timezone.localdate()
        return super().update(instance, validated_data)


class SafeToSpendSerializer(serializers.Serializer):
    """Схема ответа Safe-to-Spend для документации и типизации."""

    available = serializers.DecimalField(max_digits=14, decimal_places=2)
    daily_limit = serializers.DecimalField(max_digits=14, decimal_places=2)
    liquid = serializers.DecimalField(max_digits=14, decimal_places=2)
    fixed_upcoming = serializers.DecimalField(max_digits=14, decimal_places=2)
    buffer_amount = serializers.DecimalField(max_digits=14, decimal_places=2)
    buffer_percent = serializers.DecimalField(max_digits=5, decimal_places=2)
    days_left = serializers.IntegerField()
    next_income_date = serializers.DateField()
    payday = serializers.IntegerField(allow_null=True)
    currency_code = serializers.CharField(allow_null=True)
    currency_symbol = serializers.CharField(allow_null=True)


def serialize_base_currency(user) -> dict | None:
    currency = get_base_currency(user)
    return CurrencySerializer(currency).data if currency else None
