from django.contrib import admin

from .models import (
    Account,
    Budget,
    Category,
    Currency,
    CurrencyRate,
    CustomUser,
    RegularPayment,
    RegularPaymentOccurrence,
    Transaction,
)


@admin.register(CustomUser)
class CustomUserAdmin(admin.ModelAdmin):
    list_display = ("email", "first_name", "second_name", "preferred_currency", "is_staff")
    search_fields = ("email", "first_name", "second_name")


@admin.register(Currency)
class CurrencyAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "symbol", "rate_to_usd", "is_active")
    search_fields = ("code", "name")


@admin.register(CurrencyRate)
class CurrencyRateAdmin(admin.ModelAdmin):
    list_display = ("currency", "date", "rate_to_usd")
    list_filter = ("currency",)
    date_hierarchy = "date"


@admin.register(Account)
class AccountAdmin(admin.ModelAdmin):
    list_display = ("name", "user", "type", "currency", "initial_balance", "is_archived")
    list_filter = ("type", "currency", "is_archived")
    search_fields = ("name", "user__email")


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "user", "kind", "icon", "is_archived")
    list_filter = ("kind", "is_archived")
    search_fields = ("name", "user__email")


@admin.register(Budget)
class BudgetAdmin(admin.ModelAdmin):
    list_display = ("category", "user", "amount", "updated_at")
    search_fields = ("category__name", "user__email")
    raw_id_fields = ("user", "category")


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = ("date", "user", "kind", "amount", "currency", "account", "category")
    list_filter = ("kind", "currency")
    search_fields = ("note", "payee", "user__email")
    date_hierarchy = "date"
    raw_id_fields = ("user", "account", "category")


@admin.register(RegularPayment)
class RegularPaymentAdmin(admin.ModelAdmin):
    list_display = (
        "name",
        "user",
        "amount",
        "currency",
        "day_of_month",
        "account",
        "category",
        "is_active",
        "active_from",
    )
    list_filter = ("is_active", "currency")
    search_fields = ("name", "user__email")
    raw_id_fields = ("user", "account", "category")


@admin.register(RegularPaymentOccurrence)
class RegularPaymentOccurrenceAdmin(admin.ModelAdmin):
    list_display = ("payment", "period", "due_date", "transaction")
    list_filter = ("period",)
    search_fields = ("payment__name", "payment__user__email")
    raw_id_fields = ("payment", "transaction")
