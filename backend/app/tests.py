import csv
import io
import json
from datetime import date, datetime, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.conf import settings
from django.core import mail
from django.core.exceptions import ImproperlyConfigured
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connection
from django.test import RequestFactory, SimpleTestCase, TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from .csv_io import MAX_IMPORT_ROWS, parse_statement
from .models import (
    Account,
    Budget,
    Category,
    Currency,
    CustomUser,
    RegularPayment,
    RegularPaymentOccurrence,
    Transaction,
)
from .services import (
    create_transaction,
    create_transfer,
    delete_transaction,
    generate_due_regular_payments,
    safe_to_spend,
)
from .throttling import get_client_ip


class FinanceTestBase(TestCase):
    def setUp(self):
        self.usd = Currency.objects.create(
            code="USD", name="US Dollar", symbol="$", rate_to_usd=Decimal("1"), is_base=True
        )
        self.kzt = Currency.objects.create(
            code="KZT", name="Kazakhstani Tenge", symbol="₸", rate_to_usd=Decimal("450")
        )
        self.user = CustomUser.objects.create_user(
            username="tester",
            email="tester@example.com",
            password="strong-pass-123",
            first_name="Test",
            second_name="User",
            preferred_currency=self.kzt,
        )
        self.account = Account.objects.create(
            user=self.user,
            name="Карта",
            type=Account.Type.CARD,
            currency=self.kzt,
            initial_balance=Decimal("100000.00"),
        )
        self.expense_category = Category.objects.create(
            user=self.user, name="Кафе", kind=Category.Kind.EXPENSE
        )
        self.income_category = Category.objects.create(
            user=self.user, name="Зарплата", kind=Category.Kind.INCOME
        )


class TransactionServiceTests(FinanceTestBase):
    def test_income_and_expense_change_balance(self):
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.income_category,
            kind=Transaction.Kind.INCOME,
            amount=Decimal("50000"),
        )
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("20000"),
        )

        self.account.refresh_from_db()
        self.assertEqual(self.account.current_balance, Decimal("130000.00"))

    def test_usd_expense_is_converted_to_base_currency(self):
        usd_account = Account.objects.create(
            user=self.user,
            name="USD",
            type=Account.Type.BANK,
            currency=self.usd,
            initial_balance=Decimal("100.00"),
        )
        transaction = create_transaction(
            user=self.user,
            account=usd_account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("10"),
        )

        self.assertEqual(transaction.base_amount, Decimal("4500.00"))
        self.assertEqual(transaction.exchange_rate, Decimal("1.00000000"))

    def test_transfer_between_currencies(self):
        usd_account = Account.objects.create(
            user=self.user,
            name="USD",
            type=Account.Type.BANK,
            currency=self.usd,
            initial_balance=Decimal("0"),
        )

        outgoing, incoming = create_transfer(
            user=self.user,
            from_account=self.account,
            to_account=usd_account,
            amount=Decimal("45000"),
        )

        self.account.refresh_from_db()
        usd_account.refresh_from_db()
        self.assertEqual(self.account.current_balance, Decimal("55000.00"))
        self.assertEqual(usd_account.current_balance, Decimal("100.00"))
        self.assertEqual(outgoing.transfer_id, incoming.transfer_id)
        self.assertEqual(outgoing.base_amount, Decimal("45000.00"))

    def test_transfer_to_same_account_is_rejected(self):
        with self.assertRaises(ValidationError):
            create_transfer(
                user=self.user,
                from_account=self.account,
                to_account=self.account,
                amount=Decimal("1000"),
            )

    def test_category_kind_must_match_transaction_kind(self):
        with self.assertRaises(ValidationError):
            create_transaction(
                user=self.user,
                account=self.account,
                category=self.income_category,
                kind=Transaction.Kind.EXPENSE,
                amount=Decimal("1000"),
            )

    def test_delete_transfer_removes_both_legs(self):
        usd_account = Account.objects.create(
            user=self.user,
            name="USD",
            type=Account.Type.BANK,
            currency=self.usd,
        )
        outgoing, _ = create_transfer(
            user=self.user,
            from_account=self.account,
            to_account=usd_account,
            amount=Decimal("4500"),
        )

        delete_transaction(outgoing)

        self.assertEqual(
            Transaction.objects.filter(user=self.user, transfer_id=outgoing.transfer_id).count(),
            0,
        )

    def test_transfer_is_atomic_when_second_leg_fails(self):
        usd_account = Account.objects.create(
            user=self.user,
            name="USD",
            type=Account.Type.BANK,
            currency=self.usd,
        )
        real_create = create_transaction
        calls = {"count": 0}

        def flaky_create(**kwargs):
            calls["count"] += 1
            if calls["count"] == 2:
                raise RuntimeError("сбой второй операции")
            return real_create(**kwargs)

        with patch("app.services.create_transaction", side_effect=flaky_create):
            with self.assertRaises(RuntimeError):
                create_transfer(
                    user=self.user,
                    from_account=self.account,
                    to_account=usd_account,
                    amount=Decimal("45000"),
                )

        self.assertEqual(calls["count"], 2)
        self.assertFalse(Transaction.objects.filter(user=self.user).exists())
        self.assertEqual(self.account.current_balance, Decimal("100000.00"))
        self.assertEqual(usd_account.current_balance, Decimal("0.00"))


class SafeToSpendTests(FinanceTestBase):
    def test_daily_limit_formula(self):
        self.user.payday = 20
        self.user.buffer_percent = Decimal("10")
        self.user.save(update_fields=["payday", "buffer_percent"])

        RegularPayment.objects.create(
            user=self.user,
            name="Аренда",
            amount=Decimal("10000"),
            currency=self.kzt,
            day_of_month=15,
        )

        result = safe_to_spend(self.user, today=date(2026, 6, 10))

        self.assertEqual(result["liquid"], Decimal("100000.00"))
        self.assertEqual(result["fixed_upcoming"], Decimal("10000.00"))
        self.assertEqual(result["buffer_amount"], Decimal("10000.00"))
        self.assertEqual(result["available"], Decimal("80000.00"))
        self.assertEqual(result["days_left"], 10)
        self.assertEqual(result["daily_limit"], Decimal("8000"))
        self.assertEqual(result["next_income_date"], "2026-06-20")

    def test_without_payday_uses_next_month(self):
        self.user.payday = None
        self.user.save(update_fields=["payday"])

        result = safe_to_spend(self.user, today=date(2026, 6, 10))

        self.assertIsNone(result["payday"])
        self.assertEqual(result["next_income_date"], "2026-07-01")
        self.assertEqual(result["days_left"], 21)

    def test_negative_balance_keeps_daily_limit_zero(self):
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("150000"),
        )

        result = safe_to_spend(self.user, today=date(2026, 6, 10))

        self.assertEqual(result["liquid"], Decimal("-50000.00"))
        self.assertEqual(result["buffer_amount"], Decimal("0.00"))
        self.assertEqual(result["available"], Decimal("0.00"))
        self.assertEqual(result["daily_limit"], Decimal("0"))


class ApiTests(FinanceTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()

    def auth(self):
        token, _ = Token.objects.get_or_create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.key}")

    def test_register_creates_user_and_categories(self):
        response = self.client.post(
            "/api/register/",
            {
                "email": "new@example.com",
                "first_name": "New",
                "second_name": "User",
                "password": "strong-pass-456",
                "preferred_currency": self.kzt.id,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertNotIn("token", response.data["data"])
        self.assertIn("user", response.data["data"])
        auth_cookie = response.cookies[settings.AUTH_COOKIE_NAME]
        self.assertTrue(auth_cookie["httponly"])
        self.assertEqual(auth_cookie["samesite"], "Lax")
        self.assertEqual(auth_cookie["path"], "/api/")
        self.assertIn(settings.CSRF_COOKIE_NAME, response.cookies)
        user = CustomUser.objects.get(email="new@example.com")
        self.assertEqual(user.categories.count(), 13)

        self.assertEqual(self.client.get("/api/me/").status_code, 200)

    def test_dashboard_requires_authentication(self):
        response = self.client.get("/api/dashboard/")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data["error"]["code"], 401)

    def test_create_transaction_via_api(self):
        self.auth()
        response = self.client.post(
            "/api/transactions/",
            {
                "kind": "expense",
                "amount": "1500.00",
                "account_id": self.account.id,
                "category_id": self.expense_category.id,
                "note": "Обед",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.account.refresh_from_db()
        self.assertEqual(self.account.current_balance, Decimal("98500.00"))

    def test_transfer_via_api(self):
        usd_account = Account.objects.create(
            user=self.user,
            name="USD",
            type=Account.Type.BANK,
            currency=self.usd,
        )
        self.auth()

        response = self.client.post(
            "/api/transactions/transfer/",
            {
                "from_account_id": self.account.id,
                "to_account_id": usd_account.id,
                "amount": "45000.00",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(response.data["data"]), 2)
        usd_account.refresh_from_db()
        self.assertEqual(usd_account.current_balance, Decimal("100.00"))

    def test_dashboard_returns_safe_to_spend(self):
        self.auth()
        response = self.client.get("/api/dashboard/")

        self.assertEqual(response.status_code, 200)
        self.assertIn("safe_to_spend", response.data["data"])
        self.assertIn("daily_limit", response.data["data"]["safe_to_spend"])
        account_row = next(
            row
            for row in response.data["data"]["accounts"]
            if row["id"] == self.account.id
        )
        self.assertEqual(Decimal(account_row["balance"]), Decimal("100000.00"))

    def test_period_report_date_filters_respect_local_timezone_boundaries(self):
        self.auth()
        tz = timezone.get_current_timezone()
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("100"),
            date=timezone.make_aware(datetime(2026, 3, 9, 23, 30), tz),
        )
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("200"),
            date=timezone.make_aware(datetime(2026, 3, 10, 0, 30), tz),
        )

        response = self.client.get(
            "/api/reports/period/?date_from=2026-03-10&date_to=2026-03-10"
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Decimal(response.data["data"]["expense"]), Decimal("200.00"))
        self.assertEqual(response.data["data"]["transactions_count"], 1)

        response = self.client.get("/api/reports/period/?date_to=2026-03-09")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Decimal(response.data["data"]["expense"]), Decimal("100.00"))

    def test_monthly_report_filters_by_account_and_category(self):
        self.auth()
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("1500"),
        )

        other_account = Account.objects.create(
            user=self.user,
            name="Наличные",
            type=Account.Type.CASH,
            currency=self.kzt,
        )
        other_category = Category.objects.create(
            user=self.user, name="Транспорт", kind=Category.Kind.EXPENSE
        )
        create_transaction(
            user=self.user,
            account=other_account,
            category=other_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("2500"),
        )

        by_account = self.client.get(
            "/api/reports/monthly/", {"account": other_account.id}
        )
        self.assertEqual(by_account.status_code, 200)
        self.assertEqual(
            Decimal(by_account.data["data"]["expense"]), Decimal("2500.00")
        )
        self.assertEqual(
            len(by_account.data["data"]["by_category"]), 1
        )

        by_category = self.client.get(
            "/api/reports/monthly/", {"category": self.expense_category.id}
        )
        self.assertEqual(by_category.status_code, 200)
        self.assertEqual(
            Decimal(by_category.data["data"]["expense"]), Decimal("1500.00")
        )
        self.assertEqual(
            by_category.data["data"]["by_category"][0]["name"], "Кафе"
        )

    def test_rename_account_via_api(self):
        self.auth()
        response = self.client.patch(
            f"/api/accounts/{self.account.id}/",
            {"name": "Основная карта"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.account.refresh_from_db()
        self.assertEqual(self.account.name, "Основная карта")

    def test_account_list_has_transactions_count(self):
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("1500"),
        )
        self.auth()
        response = self.client.get("/api/accounts/")

        self.assertEqual(response.status_code, 200)
        row = next(
            item for item in response.data["results"] if item["id"] == self.account.id
        )
        self.assertEqual(row["transactions_count"], 1)
        self.assertEqual(Decimal(row["balance"]), Decimal("98500.00"))

    def test_archived_account_is_hidden_from_dashboard(self):
        self.auth()
        response = self.client.patch(
            f"/api/accounts/{self.account.id}/",
            {"is_archived": True},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.account.refresh_from_db()
        self.assertTrue(self.account.is_archived)

        dashboard = self.client.get("/api/dashboard/")
        self.assertEqual(dashboard.status_code, 200)
        self.assertEqual(dashboard.data["data"]["accounts"], [])

    def test_account_with_operations_cannot_be_deleted(self):
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("1500"),
        )
        self.auth()

        response = self.client.delete(f"/api/accounts/{self.account.id}/")

        self.assertEqual(response.status_code, 422)
        self.assertTrue(Account.objects.filter(id=self.account.id).exists())

    def test_empty_account_can_be_deleted(self):
        self.auth()

        response = self.client.delete(f"/api/accounts/{self.account.id}/")

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Account.objects.filter(id=self.account.id).exists())

    def test_category_list_has_transactions_count(self):
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("1500"),
        )
        self.auth()
        response = self.client.get("/api/categories/")

        self.assertEqual(response.status_code, 200)
        row = next(
            item
            for item in response.data["results"]
            if item["id"] == self.expense_category.id
        )
        self.assertEqual(row["transactions_count"], 1)

    def test_category_rename_and_archive_via_api(self):
        self.auth()
        response = self.client.patch(
            f"/api/categories/{self.expense_category.id}/",
            {
                "name": "Кафе и кофе",
                "icon": "☕",
                "color": "#f97316",
                "is_archived": True,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.expense_category.refresh_from_db()
        self.assertEqual(self.expense_category.name, "Кафе и кофе")
        self.assertEqual(self.expense_category.icon, "☕")
        self.assertEqual(self.expense_category.color, "#f97316")
        self.assertTrue(self.expense_category.is_archived)

    def test_category_with_operations_cannot_be_deleted(self):
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("1500"),
        )
        self.auth()

        response = self.client.delete(f"/api/categories/{self.expense_category.id}/")

        self.assertEqual(response.status_code, 422)
        self.assertTrue(Category.objects.filter(id=self.expense_category.id).exists())

    def test_empty_category_can_be_deleted(self):
        self.auth()

        response = self.client.delete(f"/api/categories/{self.expense_category.id}/")

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Category.objects.filter(id=self.expense_category.id).exists())

    def test_category_kind_change_with_operations_is_rejected(self):
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("1500"),
        )
        self.auth()

        response = self.client.patch(
            f"/api/categories/{self.expense_category.id}/",
            {"kind": "income"},
            format="json",
        )

        self.assertEqual(response.status_code, 422)
        self.expense_category.refresh_from_db()
        self.assertEqual(self.expense_category.kind, Category.Kind.EXPENSE)

    def test_analytics_returns_trend_comparison_and_breakdowns(self):
        today = timezone.localdate()
        previous_month_day = today.replace(day=1) - timedelta(days=1)

        create_transaction(
            user=self.user,
            account=self.account,
            category=self.income_category,
            kind=Transaction.Kind.INCOME,
            amount=Decimal("50000"),
            date=today,
        )
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("1500"),
            date=today,
        )
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("3000"),
            date=previous_month_day,
        )

        self.auth()
        month = f"{today.year:04d}-{today.month:02d}"
        response = self.client.get(f"/api/reports/analytics/?month={month}&months=6")

        self.assertEqual(response.status_code, 200)
        data = response.data["data"]
        self.assertEqual(data["month"], month)
        self.assertEqual(Decimal(data["current"]["income"]), Decimal("50000.00"))
        self.assertEqual(Decimal(data["current"]["expense"]), Decimal("1500.00"))
        self.assertEqual(Decimal(data["previous"]["expense"]), Decimal("3000.00"))
        self.assertEqual(data["change"]["expense_percent"], -50.0)
        self.assertEqual(len(data["trend"]), 6)
        self.assertEqual(data["trend"][-1]["month"], month)
        self.assertEqual(len(data["daily_expense"]), data["current"]["days_in_month"])
        expense_row = next(
            row for row in data["by_category"] if row["kind"] == "expense"
        )
        self.assertEqual(expense_row["name"], "Кафе")
        self.assertEqual(data["by_account"][0]["name"], self.account.name)

    def test_period_report_respects_date_and_kind_filters(self):
        today_date = timezone.localdate()
        today = today_date.isoformat()
        yesterday = (today_date - timedelta(days=1)).isoformat()
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.income_category,
            kind=Transaction.Kind.INCOME,
            amount=Decimal("50000"),
            date=date.fromisoformat(today),
            note="Зарплата",
        )
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("1500"),
            date=date.fromisoformat(today),
            note="Обед",
        )
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("3000"),
            date=date.fromisoformat(yesterday),
            note="Ужин",
        )

        self.auth()
        response = self.client.get(
            f"/api/reports/period/?date_from={today}&date_to={today}"
        )
        self.assertEqual(response.status_code, 200)
        data = response.data["data"]
        self.assertEqual(Decimal(data["income"]), Decimal("50000.00"))
        self.assertEqual(Decimal(data["expense"]), Decimal("1500.00"))
        self.assertEqual(Decimal(data["net"]), Decimal("48500.00"))
        self.assertEqual(data["transactions_count"], 2)
        self.assertEqual(data["previous"]["date_from"], yesterday)
        self.assertEqual(data["previous"]["date_to"], yesterday)
        self.assertEqual(Decimal(data["previous"]["expense"]), Decimal("3000.00"))
        self.assertEqual(data["change"]["expense_percent"], -50.0)
        self.assertIsNone(data["change"]["income_percent"])

        expenses_only = self.client.get(
            f"/api/reports/period/?date_from={today}&date_to={today}&kind=expense"
        )
        self.assertEqual(expenses_only.status_code, 200)
        self.assertEqual(Decimal(expenses_only.data["data"]["income"]), Decimal("0"))
        self.assertEqual(Decimal(expenses_only.data["data"]["expense"]), Decimal("1500.00"))
        self.assertEqual(expenses_only.data["data"]["transactions_count"], 1)

        search = self.client.get(
            f"/api/reports/period/?date_from={today}&date_to={today}&search=Обед"
        )
        self.assertEqual(search.status_code, 200)
        self.assertEqual(Decimal(search.data["data"]["income"]), Decimal("0"))
        self.assertEqual(Decimal(search.data["data"]["expense"]), Decimal("1500.00"))

        without_dates = self.client.get("/api/reports/period/")
        self.assertEqual(without_dates.status_code, 200)
        self.assertIsNone(without_dates.data["data"]["previous"])
        self.assertEqual(Decimal(without_dates.data["data"]["expense"]), Decimal("4500.00"))

    def test_analytics_without_transactions_returns_zeros(self):
        self.auth()
        response = self.client.get("/api/reports/analytics/?month=2026-01&months=3")

        self.assertEqual(response.status_code, 200)
        data = response.data["data"]
        self.assertEqual(len(data["trend"]), 3)
        self.assertEqual(Decimal(data["current"]["expense"]), Decimal("0"))
        self.assertIsNone(data["change"]["expense_percent"])
        self.assertEqual(data["by_account"], [])

    def test_archived_category_is_hidden_from_new_transactions(self):
        self.auth()
        response = self.client.patch(
            f"/api/categories/{self.expense_category.id}/",
            {"is_archived": True},
            format="json",
        )
        self.assertEqual(response.status_code, 200)

        response = self.client.post(
            "/api/transactions/",
            {
                "kind": "expense",
                "amount": "1500.00",
                "account_id": self.account.id,
                "category_id": self.expense_category.id,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 422)
        self.assertFalse(
            Transaction.objects.filter(category=self.expense_category).exists()
        )


class BudgetTests(FinanceTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()

    def auth(self):
        token, _ = Token.objects.get_or_create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.key}")

    def expense(self, category, amount, when):
        return create_transaction(
            user=self.user,
            account=self.account,
            category=category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal(amount),
            date=when,
        )

    def test_budget_crud_and_immutable_category(self):
        self.auth()
        response = self.client.post(
            "/api/budgets/",
            {"category_id": self.expense_category.id, "amount": "10000"},
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        created = response.data
        self.assertEqual(Decimal(created["amount"]), Decimal("10000.00"))
        self.assertEqual(Decimal(created["spent"]), Decimal("0"))
        self.assertEqual(created["status"], "ok")
        self.assertEqual(created["category"]["name"], "Кафе")

        response = self.client.get("/api/budgets/?month=2026-03")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 1)

        budget_id = created["id"]
        response = self.client.patch(
            f"/api/budgets/{budget_id}/",
            {"amount": "12000"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Decimal(response.data["amount"]), Decimal("12000.00"))

        other = Category.objects.create(
            user=self.user, name="Транспорт", kind=Category.Kind.EXPENSE
        )
        response = self.client.patch(
            f"/api/budgets/{budget_id}/",
            {"category_id": other.id},
            format="json",
        )
        self.assertEqual(response.status_code, 422)

        response = self.client.delete(f"/api/budgets/{budget_id}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Budget.objects.filter(pk=budget_id).exists())

    def test_budget_validation(self):
        self.auth()
        url = "/api/budgets/"

        response = self.client.post(
            url,
            {"category_id": self.income_category.id, "amount": "5000"},
            format="json",
        )
        self.assertEqual(response.status_code, 422)

        response = self.client.post(
            url,
            {"category_id": self.expense_category.id, "amount": "0"},
            format="json",
        )
        self.assertEqual(response.status_code, 422)

        archived = Category.objects.create(
            user=self.user,
            name="Старая",
            kind=Category.Kind.EXPENSE,
            is_archived=True,
        )
        response = self.client.post(
            url,
            {"category_id": archived.id, "amount": "5000"},
            format="json",
        )
        self.assertEqual(response.status_code, 422)

        other_user = CustomUser.objects.create_user(
            username="other",
            email="other@example.com",
            password="strong-pass-123",
            first_name="Other",
            second_name="User",
            preferred_currency=self.kzt,
        )
        foreign = Category.objects.create(
            user=other_user, name="Чужая", kind=Category.Kind.EXPENSE
        )
        response = self.client.post(
            url,
            {"category_id": foreign.id, "amount": "5000"},
            format="json",
        )
        self.assertEqual(response.status_code, 422)

        response = self.client.post(
            url,
            {"category_id": self.expense_category.id, "amount": "5000"},
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        response = self.client.post(
            url,
            {"category_id": self.expense_category.id, "amount": "7000"},
            format="json",
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(Budget.objects.filter(user=self.user).count(), 1)

    def test_budget_progress_warning_and_exceeded(self):
        self.auth()
        budget = Budget.objects.create(
            user=self.user, category=self.expense_category, amount=Decimal("10000")
        )
        march = timezone.make_aware(datetime(2026, 3, 10, 12))
        april = timezone.make_aware(datetime(2026, 4, 5, 12))

        self.expense(self.expense_category, "8500", march)
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.income_category,
            kind=Transaction.Kind.INCOME,
            amount=Decimal("5000"),
            date=march,
        )
        self.expense(self.expense_category, "2000", april)

        response = self.client.get("/api/budgets/?month=2026-03")
        row = response.data["results"][0]
        self.assertEqual(Decimal(row["spent"]), Decimal("8500.00"))
        self.assertEqual(Decimal(row["remaining"]), Decimal("1500.00"))
        self.assertEqual(row["percent"], 85.0)
        self.assertEqual(row["status"], "warning")

        response = self.client.get("/api/budgets/?month=2026-04")
        row = response.data["results"][0]
        self.assertEqual(Decimal(row["spent"]), Decimal("2000.00"))
        self.assertEqual(row["status"], "ok")

        self.expense(self.expense_category, "2000", march)
        response = self.client.get(f"/api/budgets/{budget.id}/?month=2026-03")
        self.assertEqual(Decimal(response.data["spent"]), Decimal("10500.00"))
        self.assertEqual(Decimal(response.data["remaining"]), Decimal("-500.00"))
        self.assertEqual(response.data["status"], "exceeded")

    def test_budget_summary_and_unbudgeted_categories(self):
        self.auth()
        Budget.objects.create(
            user=self.user, category=self.expense_category, amount=Decimal("10000")
        )
        transport = Category.objects.create(
            user=self.user, name="Транспорт", kind=Category.Kind.EXPENSE
        )
        Budget.objects.create(
            user=self.user, category=transport, amount=Decimal("5000")
        )
        groceries = Category.objects.create(
            user=self.user, name="Продукты", kind=Category.Kind.EXPENSE
        )
        march = timezone.make_aware(datetime(2026, 3, 15, 12))
        self.expense(self.expense_category, "10500", march)
        self.expense(transport, "1000", march)
        self.expense(groceries, "2200", march)

        response = self.client.get("/api/budgets/summary/?month=2026-03")
        self.assertEqual(response.status_code, 200)
        data = response.data["data"]
        self.assertEqual(Decimal(data["total_budget"]), Decimal("15000.00"))
        self.assertEqual(Decimal(data["total_spent"]), Decimal("11500.00"))
        self.assertEqual(Decimal(data["remaining"]), Decimal("3500.00"))
        self.assertEqual(data["percent"], 76.7)
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["budgets_count"], 2)
        self.assertEqual(data["exceeded_count"], 1)
        self.assertEqual(data["warning_count"], 0)
        self.assertEqual(len(data["unbudgeted"]), 1)
        self.assertEqual(data["unbudgeted"][0]["name"], "Продукты")
        self.assertEqual(Decimal(data["unbudgeted"][0]["total"]), Decimal("2200.00"))
        self.assertEqual(data["base_currency"]["code"], "KZT")

        response = self.client.get("/api/budgets/summary/?month=2026-13")
        self.assertEqual(response.status_code, 422)

    def test_budgets_are_isolated_between_users(self):
        other = CustomUser.objects.create_user(
            username="other",
            email="other@example.com",
            password="strong-pass-123",
            first_name="Other",
            second_name="User",
            preferred_currency=self.kzt,
        )
        foreign = Category.objects.create(
            user=other, name="Чужая", kind=Category.Kind.EXPENSE
        )
        Budget.objects.create(user=other, category=foreign, amount=Decimal("3000"))
        self.auth()

        response = self.client.get("/api/budgets/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["count"], 0)

        response = self.client.get("/api/budgets/summary/")
        self.assertEqual(response.data["data"]["total_budget"], Decimal("0"))


class CsvTests(FinanceTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()

    def auth(self):
        token, _ = Token.objects.get_or_create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.key}")

    def tx(self, kind, amount, when, category=None, note="", payee="", account=None):
        return create_transaction(
            user=self.user,
            account=account or self.account,
            category=category
            or (
                self.income_category
                if kind == Transaction.Kind.INCOME
                else self.expense_category
            ),
            kind=kind,
            amount=Decimal(amount),
            date=when,
            note=note,
            payee=payee,
        )

    def upload(self, name, data, content_type="text/csv"):
        return SimpleUploadedFile(name, data, content_type=content_type)

    def test_export_requires_authentication(self):
        response = self.client.get("/api/transactions/export/")
        self.assertEqual(response.status_code, 401)

    def test_export_uses_filters_and_signed_amounts(self):
        self.auth()
        march = timezone.make_aware(datetime(2026, 3, 10, 12))
        april = timezone.make_aware(datetime(2026, 4, 5, 12))
        self.tx(
            Transaction.Kind.EXPENSE,
            "1500.50",
            march,
            note="Обед",
            payee="Кафе",
        )
        self.tx(Transaction.Kind.INCOME, "50000", march, note="Аванс")
        self.tx(Transaction.Kind.EXPENSE, "2000", april, note="Ужин")
        usd_account = Account.objects.create(
            user=self.user,
            name="USD карта",
            type=Account.Type.CARD,
            currency=self.usd,
            initial_balance=Decimal("0"),
        )
        self.tx(
            Transaction.Kind.EXPENSE,
            "10",
            march,
            account=usd_account,
            note="Netflix",
        )

        response = self.client.get("/api/transactions/export/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/csv", response["Content-Type"])
        self.assertIn("attachment;", response["Content-Disposition"])
        self.assertIn("operations-", response["Content-Disposition"])
        raw = response.content.decode("utf-8-sig")
        self.assertTrue(response.content.startswith(b"\xef\xbb\xbf"))

        rows = list(csv.reader(io.StringIO(raw)))
        self.assertEqual(
            rows[0],
            [
                "Дата",
                "Тип",
                "Категория",
                "Счёт",
                "Сумма",
                "Валюта",
                "Получатель",
                "Комментарий",
            ],
        )
        self.assertEqual(len(rows), 5)
        # Хронологический порядок, расходы отрицательные.
        self.assertEqual(rows[1][0], "2026-03-10")
        self.assertEqual(rows[1][1], "Расход")
        self.assertEqual(rows[1][2], "Кафе")
        self.assertEqual(rows[1][3], "Карта")
        self.assertEqual(rows[1][4], "-1500.50")
        self.assertEqual(rows[1][5], "KZT")
        self.assertEqual(rows[1][6], "Кафе")
        self.assertEqual(rows[1][7], "Обед")
        incomes = [row for row in rows if row[1] == "Доход"]
        self.assertEqual(len(incomes), 1)
        self.assertEqual(incomes[0][4], "50000.00")
        self.assertEqual(incomes[0][2], "Зарплата")
        usd_row = [row for row in rows if row[5] == "USD"][0]
        self.assertEqual(usd_row[4], "-10.00")

        filtered = self.client.get("/api/transactions/export/?kind=expense&search=Обед")
        filtered_rows = list(
            csv.reader(io.StringIO(filtered.content.decode("utf-8-sig")))
        )
        self.assertEqual(len(filtered_rows), 2)
        self.assertEqual(filtered_rows[1][4], "-1500.50")

        ranged = self.client.get(
            f"/api/transactions/export/?date_from=2026-04-01&date_to=2026-04-30&account={usd_account.id}"
        )
        ranged_rows = list(csv.reader(io.StringIO(ranged.content.decode("utf-8-sig"))))
        self.assertEqual(len(ranged_rows), 1)  # только заголовок

        ranged = self.client.get(
            "/api/transactions/export/?date_from=2026-04-01&date_to=2026-04-30"
        )
        ranged_rows = list(csv.reader(io.StringIO(ranged.content.decode("utf-8-sig"))))
        self.assertEqual(len(ranged_rows), 2)
        self.assertEqual(ranged_rows[1][4], "-2000.00")

    def test_csv_string_exported(self):
        self.auth()
        march = timezone.make_aware(datetime(2026, 3, 10, 12))
        self.tx(Transaction.Kind.EXPENSE, "100", march, note='Обед, "бизнес"')
        response = self.client.get("/api/transactions/export/")
        rows = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig"))))
        self.assertEqual(rows[1][7], 'Обед, "бизнес"')

    def test_import_preview_parses_cp1251_statement(self):
        self.auth()
        text = "\r\n".join(
            [
                "Дата;Тип;Категория;Счет;Сумма;Валюта;Получатель;Комментарий",
                "15.03.2026;Расход;Кафе;Карта;-1 234,50;KZT;Кофейня;Обед",
                "16.03.2026;Доход;Зарплата;Карта;50000,00;KZT;;Аванс",
                "17.03.2026;Расход;Продукты;Новая карта;-2500;KZT;Магазин;",
                "18.03.2026;Расход;Кафе;Карта;0;KZT;;",
                "19.03.2026;Перевод;Кафе;Карта;-100;KZT;;",
                "не дата;Расход;Кафе;Карта;-100;KZT;;",
            ]
        )
        data = text.encode("cp1251")
        response = self.client.post(
            "/api/transactions/import/preview/",
            {"file": self.upload("statement.csv", data)},
            format="multipart",
        )
        self.assertEqual(response.status_code, 200)
        preview = response.data["data"]
        self.assertEqual(preview["encoding"], "windows-1251")
        self.assertEqual(preview["delimiter"], ";")
        self.assertEqual(preview["total_rows"], 6)
        self.assertEqual(preview["valid_rows"], 3)
        self.assertEqual(preview["invalid_rows"], 3)
        self.assertEqual(preview["date_from"], "2026-03-15")
        self.assertEqual(preview["date_to"], "2026-03-17")
        self.assertEqual(preview["columns"]["category"], "Категория")
        self.assertEqual(len(preview["rows"]), 3)
        self.assertEqual(preview["rows"][0]["amount"], "-1234.50")
        self.assertEqual(preview["rows"][1]["kind"], "income")
        self.assertEqual(preview["rows"][1]["amount"], "50000.00")

        accounts = {item["name"]: item for item in preview["accounts"]}
        self.assertEqual(accounts["Карта"]["matched_account_id"], self.account.id)
        self.assertEqual(accounts["Карта"]["rows"], 2)
        self.assertIsNone(accounts["Новая карта"]["matched_account_id"])
        self.assertEqual(accounts["Новая карта"]["currency"], "KZT")

        categories = {item["key"]: item for item in preview["categories"]}
        self.assertEqual(
            categories["expense:Кафе"]["matched_category_id"],
            self.expense_category.id,
        )
        self.assertEqual(
            categories["income:Зарплата"]["matched_category_id"],
            self.income_category.id,
        )
        self.assertIsNone(categories["expense:Продукты"]["matched_category_id"])

        messages = " ".join(item["message"] for item in preview["errors"])
        self.assertIn("нулю", messages)
        self.assertIn("переводы", messages.lower())
        self.assertIn("дата", messages.lower())

    def test_import_creates_and_matches_transactions(self):
        self.auth()
        text = "\n".join(
            [
                "Дата;Тип;Категория;Счет;Сумма;Валюта;Получатель;Комментарий",
                "15.03.2026;Расход;Кафе;Карта;-1234,50;KZT;Кофейня;Обед",
                "16.03.2026;Доход;Зарплата;Карта;50000,00;KZT;;Аванс",
                "17.03.2026;Расход;Продукты;Новая карта;-2500;KZT;Магазин;",
                "18.03.2026;Расход;Кафе;Карта;0;KZT;;",
            ]
        )
        data = text.encode("utf-8-sig")
        mapping = {
            "accounts": {
                "Новая карта": {
                    "action": "create",
                    "type": "card",
                    "currency_code": "KZT",
                }
            },
            "categories": {"expense:Продукты": {"action": "create"}},
        }
        response = self.client.post(
            "/api/transactions/import/",
            {
                "file": self.upload("statement.csv", data),
                "mapping": json.dumps(mapping),
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 201)
        result = response.data["data"]
        self.assertEqual(result["created"], 3)
        self.assertEqual(result["skipped"], 1)
        self.assertEqual(result["total_rows"], 4)
        self.assertEqual(result["accounts_created"], 1)
        self.assertEqual(result["categories_created"], 1)
        self.assertEqual(result["date_from"], "2026-03-15")
        self.assertEqual(result["date_to"], "2026-03-17")
        self.assertEqual(result["errors_total"], 1)

        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 3)
        new_account = Account.objects.get(user=self.user, name="Новая карта")
        self.assertEqual(new_account.currency_id, self.kzt.id)
        self.assertEqual(new_account.type, Account.Type.CARD)
        new_category = Category.objects.get(user=self.user, name="Продукты")
        self.assertEqual(new_category.kind, Category.Kind.EXPENSE)

        expense = Transaction.objects.get(
            user=self.user, account=self.account, kind=Transaction.Kind.EXPENSE
        )
        self.assertEqual(expense.category_id, self.expense_category.id)
        self.assertEqual(expense.amount, Decimal("1234.50"))
        self.assertEqual(expense.base_amount, Decimal("1234.50"))
        self.assertEqual(expense.payee, "Кофейня")
        self.assertEqual(expense.note, "Обед")

        income = Transaction.objects.get(
            user=self.user, kind=Transaction.Kind.INCOME
        )
        self.assertEqual(income.category_id, self.income_category.id)
        self.assertEqual(income.amount, Decimal("50000.00"))

        groceries = Transaction.objects.get(user=self.user, category=new_category)
        self.assertEqual(groceries.account_id, new_account.id)
        self.assertEqual(groceries.amount, Decimal("2500.00"))

    def test_import_skips_by_mapping_and_validates_type_mismatch(self):
        self.auth()
        text = "\n".join(
            [
                "Дата,Категория,Счет,Сумма",
                "15.03.2026,Кафе,Карта,-100",
                "16.03.2026,Кафе,Новая карта,-200",
                "17.03.2026,Продукты,Карта,-300",
            ]
        )
        mapping = {
            "accounts": {"Новая карта": {"action": "skip"}},
            "categories": {
                "expense:Продукты": {
                    "action": "existing",
                    "category_id": self.income_category.id,
                }
            },
        }
        response = self.client.post(
            "/api/transactions/import/",
            {
                "file": self.upload("statement.csv", text.encode("utf-8")),
                "mapping": json.dumps(mapping),
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 201)
        result = response.data["data"]
        self.assertEqual(result["created"], 1)
        self.assertEqual(result["skipped"], 2)
        self.assertEqual(result["errors_total"], 1)
        self.assertIn("не подходит по типу", result["errors"][0]["message"])
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 1)

    def test_import_income_expense_columns_and_auto_matching(self):
        self.auth()
        text = "\n".join(
            [
                "Дата операции;Категория;Счёт;Доход;Расход",
                "15.03.2026;Кафе;Карта;;450,50",
                "16.03.2026;Зарплата;Карта;100000;",
            ]
        )
        response = self.client.post(
            "/api/transactions/import/preview/",
            {"file": self.upload("bank.csv", text.encode("utf-8"))},
            format="multipart",
        )
        self.assertEqual(response.status_code, 200)
        preview = response.data["data"]
        self.assertEqual(preview["valid_rows"], 2)
        self.assertEqual(preview["invalid_rows"], 0)
        self.assertEqual(preview["rows"][0]["kind"], "expense")
        self.assertEqual(preview["rows"][0]["amount"], "-450.50")
        self.assertEqual(preview["rows"][1]["kind"], "income")
        self.assertEqual(preview["rows"][1]["amount"], "100000.00")

        response = self.client.post(
            "/api/transactions/import/",
            {"file": self.upload("bank.csv", text.encode("utf-8"))},
            format="multipart",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["data"]["created"], 2)
        self.assertEqual(response.data["data"]["accounts_created"], 0)
        self.assertEqual(response.data["data"]["categories_created"], 0)
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 2)

    def test_import_rejects_invalid_files_and_mapping(self):
        self.auth()
        url = "/api/transactions/import/preview/"

        response = self.client.post(url, {}, format="multipart")
        self.assertEqual(response.status_code, 422)

        response = self.client.post(
            url,
            {"file": self.upload("empty.csv", b"  \n")},
            format="multipart",
        )
        self.assertEqual(response.status_code, 422)

        response = self.client.post(
            url,
            {"file": self.upload("notes.pdf", b"a,b\n1,2")},
            format="multipart",
        )
        self.assertEqual(response.status_code, 422)

        response = self.client.post(
            url,
            {"file": self.upload("unknown.csv", "Колонка A,Колонка B\n1,2".encode())},
            format="multipart",
        )
        self.assertEqual(response.status_code, 422)

        text = "Дата,Категория,Счет,Сумма\n15.03.2026,Кафе,Карта,-100"
        response = self.client.post(
            "/api/transactions/import/",
            {
                "file": self.upload("statement.csv", text.encode()),
                "mapping": "{not-json",
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 422)

        response = self.client.post(
            "/api/transactions/import/",
            {
                "file": self.upload("statement.csv", text.encode()),
                "mapping": json.dumps({"default_account_id": 999999}),
            },
            format="multipart",
        )
        self.assertEqual(response.status_code, 422)
        self.assertFalse(Transaction.objects.filter(user=self.user).exists())

    def test_import_requires_authentication(self):
        response = self.client.post(
            "/api/transactions/import/preview/",
            {"file": self.upload("a.csv", b"a,b\n1,2")},
            format="multipart",
        )
        self.assertEqual(response.status_code, 401)
        response = self.client.post("/api/transactions/import/", {}, format="multipart")
        self.assertEqual(response.status_code, 401)

    def test_import_limits_file_size_and_row_count(self):
        self.auth()
        big = SimpleUploadedFile(
            "big.csv",
            b"a" * (5 * 1024 * 1024 + 1),
            content_type="text/csv",
        )
        response = self.client.post(
            "/api/transactions/import/preview/",
            {"file": big},
            format="multipart",
        )
        self.assertEqual(response.status_code, 422)

        text = "Дата,Сумма\n" + "15.03.2026,-100\n" * (MAX_IMPORT_ROWS + 1)
        with self.assertRaises(ValidationError):
            parse_statement(text.encode("utf-8"))


class AccountSecurityTests(FinanceTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()

    def auth(self):
        token, _ = Token.objects.get_or_create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.key}")
        return token

    def test_change_password_rotates_token_and_validates_input(self):
        old_token = self.auth()
        url = "/api/account/password/"

        response = self.client.post(
            url,
            {"current_password": "wrong-pass", "new_password": "new-strong-pass-1"},
            format="json",
        )
        self.assertEqual(response.status_code, 422)

        response = self.client.post(
            url,
            {"current_password": "strong-pass-123", "new_password": "123"},
            format="json",
        )
        self.assertEqual(response.status_code, 422)

        response = self.client.post(
            url,
            {"current_password": "strong-pass-123", "new_password": "strong-pass-123"},
            format="json",
        )
        self.assertEqual(response.status_code, 422)

        response = self.client.post(
            url,
            {"current_password": "strong-pass-123", "new_password": "new-strong-pass-1"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("token", response.data["data"])
        new_token = response.cookies[settings.AUTH_COOKIE_NAME].value
        self.assertNotEqual(new_token, old_token.key)

        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("new-strong-pass-1"))
        self.assertFalse(Token.objects.filter(key=old_token.key).exists())
        self.assertTrue(Token.objects.filter(key=new_token).exists())

        # Куки от ответа не должны маскировать проверку старого Bearer-токена.
        self.client.cookies.clear()
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {old_token.key}")
        self.assertEqual(self.client.get("/api/me/").status_code, 401)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {new_token}")
        self.assertEqual(self.client.get("/api/me/").status_code, 200)

        old_login = self.client.post(
            "/api/login/",
            {"email": self.user.email, "password": "strong-pass-123"},
            format="json",
        )
        self.assertEqual(old_login.status_code, 401)
        self.assertEqual(old_login.data["error"]["details"], "Неверный email или пароль")
        new_login = self.client.post(
            "/api/login/",
            {"email": self.user.email, "password": "new-strong-pass-1"},
            format="json",
        )
        self.assertEqual(new_login.status_code, 200)
        self.assertNotIn("token", new_login.data["data"])
        self.assertIn(settings.AUTH_COOKIE_NAME, new_login.cookies)

    def test_password_reset_by_email_flow(self):
        self.auth()
        self.client.credentials()
        url = "/api/password-reset/"
        with self.settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"):
            unknown = self.client.post(url, {"email": "nobody@example.com"}, format="json")
            self.assertEqual(unknown.status_code, 200)
            self.assertEqual(len(mail.outbox), 0)

            response = self.client.post(
                url, {"email": self.user.email}, format="json"
            )
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(mail.outbox), 1)
            body = mail.outbox[0].body
            self.assertIn("/reset-password/", body)

        reset_part = body.split("/reset-password/", 1)[1].split()[0].strip()
        self.assertIn("#token=", reset_part)
        uid, token = reset_part.split("#token=", 1)
        self.assertNotIn(f"/reset-password/{uid}/{token}", body)
        confirm_url = "/api/password-reset/confirm/"

        invalid = self.client.post(
            confirm_url,
            {"uid": uid, "token": "bad-token", "new_password": "reset-strong-pass-1"},
            format="json",
        )
        self.assertEqual(invalid.status_code, 422)

        weak = self.client.post(
            confirm_url,
            {"uid": uid, "token": token, "new_password": "123"},
            format="json",
        )
        self.assertEqual(weak.status_code, 422)

        response = self.client.post(
            confirm_url,
            {"uid": uid, "token": token, "new_password": "reset-strong-pass-1"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("reset-strong-pass-1"))
        self.assertFalse(Token.objects.filter(user=self.user).exists())

        repeated = self.client.post(
            confirm_url,
            {"uid": uid, "token": token, "new_password": "another-strong-pass-2"},
            format="json",
        )
        self.assertEqual(repeated.status_code, 422)

    def test_delete_account_requires_password_and_confirmation(self):
        self.auth()
        url = "/api/account/delete/"
        Budget.objects.create(
            user=self.user, category=self.expense_category, amount=Decimal("5000")
        )
        create_transaction(
            user=self.user,
            account=self.account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal("1000"),
        )

        self.assertEqual(
            self.client.post(
                url,
                {"password": "wrong-pass", "confirm": "УДАЛИТЬ"},
                format="json",
            ).status_code,
            422,
        )
        self.assertEqual(
            self.client.post(
                url,
                {"password": "strong-pass-123", "confirm": "удалить всё"},
                format="json",
            ).status_code,
            422,
        )
        self.assertTrue(CustomUser.objects.filter(pk=self.user.pk).exists())

        response = self.client.post(
            url,
            {"password": "strong-pass-123", "confirm": "удалить"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(CustomUser.objects.filter(pk=self.user.pk).exists())
        self.assertFalse(Account.objects.filter(user_id=self.user.pk).exists())
        self.assertFalse(Transaction.objects.filter(user_id=self.user.pk).exists())
        self.assertFalse(Budget.objects.filter(user_id=self.user.pk).exists())
        self.assertFalse(Token.objects.filter(user_id=self.user.pk).exists())

    def test_security_endpoints_require_authentication(self):
        self.assertEqual(
            self.client.post(
                "/api/account/password/",
                {"current_password": "a", "new_password": "strong-pass-123"},
                format="json",
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.post(
                "/api/account/delete/",
                {"password": "strong-pass-123", "confirm": "УДАЛИТЬ"},
                format="json",
            ).status_code,
            401,
        )


class RegularPaymentV2Tests(FinanceTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.today = date(2026, 3, 10)

    def auth(self):
        token, _ = Token.objects.get_or_create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.key}")

    def make_payment(self, **overrides):
        data = {
            "user": self.user,
            "name": "Аренда",
            "amount": Decimal("50000.00"),
            "currency": self.kzt,
            "day_of_month": 10,
            "account": self.account,
            "category": self.expense_category,
            "is_active": True,
            "active_from": date(2026, 3, 1),
        }
        data.update(overrides)
        return RegularPayment.objects.create(**data)

    def test_api_create_update_pause_and_validation(self):
        self.auth()
        url = "/api/regular-payments/"
        base_payload = {
            "name": "  Аренда  ",
            "amount": "50000.00",
            "currency_id": self.kzt.id,
            "day_of_month": 10,
        }

        missing_account = self.client.post(
            url,
            {**base_payload, "category_id": self.expense_category.id},
            format="json",
        )
        self.assertEqual(missing_account.status_code, 422)

        income_category = self.client.post(
            url,
            {
                **base_payload,
                "account_id": self.account.id,
                "category_id": self.income_category.id,
            },
            format="json",
        )
        self.assertEqual(income_category.status_code, 422)

        bad_day = self.client.post(
            url,
            {
                **base_payload,
                "day_of_month": 31,
                "account_id": self.account.id,
                "category_id": self.expense_category.id,
            },
            format="json",
        )
        self.assertEqual(bad_day.status_code, 422)

        response = self.client.post(
            url,
            {
                **base_payload,
                "account_id": self.account.id,
                "category_id": self.expense_category.id,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        payment_id = response.data["id"]
        self.assertEqual(response.data["name"], "Аренда")
        self.assertTrue(response.data["is_active"])
        self.assertEqual(response.data["account"]["id"], self.account.id)
        self.assertEqual(response.data["category"]["id"], self.expense_category.id)
        self.assertIn("active_from", response.data)

        updated = self.client.patch(
            f"{url}{payment_id}/",
            {"name": "Аренда квартиры", "amount": "55000.00", "day_of_month": 15},
            format="json",
        )
        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(updated.data["name"], "Аренда квартиры")
        self.assertEqual(updated.data["amount"], "55000.00")
        self.assertEqual(updated.data["day_of_month"], 15)

        paused = self.client.patch(
            f"{url}{payment_id}/", {"is_active": False}, format="json"
        )
        self.assertEqual(paused.status_code, 200)
        self.assertFalse(paused.data["is_active"])
        self.assertEqual(
            safe_to_spend(self.user, today=self.today)["fixed_upcoming"],
            Decimal("0.00"),
        )

        with patch("app.serializers.timezone.localdate", return_value=self.today):
            resumed = self.client.patch(
                f"{url}{payment_id}/", {"is_active": True}, format="json"
            )
        self.assertEqual(resumed.status_code, 200)
        self.assertTrue(resumed.data["is_active"])
        self.assertEqual(resumed.data["active_from"], "2026-03-10")

        # Архивную категорию/счёт нельзя выбрать заново, но можно оставить текущие.
        self.expense_category.is_archived = True
        self.expense_category.save(update_fields=["is_archived"])
        kept = self.client.patch(
            f"{url}{payment_id}/", {"name": "Аренда"}, format="json"
        )
        self.assertEqual(kept.status_code, 200, kept.data)
        other_category = Category.objects.create(
            user=self.user, name="Архивная", kind=Category.Kind.EXPENSE, is_archived=True
        )
        rejected = self.client.patch(
            f"{url}{payment_id}/",
            {"category_id": other_category.id},
            format="json",
        )
        self.assertEqual(rejected.status_code, 422)

    def test_generate_creates_expense_once_and_converts_currency(self):
        usd_payment = self.make_payment(
            name="Подписка", amount=Decimal("10.00"), currency=self.usd
        )

        created = generate_due_regular_payments(self.user, today=self.today)
        self.assertEqual(len(created), 1)
        occurrence = created[0]
        self.assertEqual(occurrence.payment_id, usd_payment.id)
        self.assertEqual(occurrence.period, date(2026, 3, 1))
        self.assertEqual(occurrence.due_date, date(2026, 3, 10))

        transaction_obj = occurrence.transaction
        self.assertIsNotNone(transaction_obj)
        self.assertEqual(transaction_obj.kind, Transaction.Kind.EXPENSE)
        self.assertEqual(transaction_obj.amount, Decimal("4500.00"))
        self.assertEqual(transaction_obj.currency_id, self.kzt.id)
        self.assertEqual(transaction_obj.base_amount, Decimal("4500.00"))
        self.assertEqual(timezone.localtime(transaction_obj.date).date(), self.today)
        self.assertIn("Подписка", transaction_obj.note)
        self.account.refresh_from_db()
        self.assertEqual(self.account.current_balance, Decimal("95500.00"))

        self.assertEqual(generate_due_regular_payments(self.user, today=self.today), [])
        self.assertEqual(
            RegularPaymentOccurrence.objects.filter(payment=usd_payment).count(), 1
        )
        self.assertEqual(
            Transaction.objects.filter(
                user=self.user, category=self.expense_category
            ).count(),
            1,
        )

        # Удаление созданной операции не приводит к повторному списанию в том же месяце.
        transaction_obj.delete()
        occurrence.refresh_from_db()
        self.assertIsNone(occurrence.transaction_id)
        self.assertEqual(generate_due_regular_payments(self.user, today=self.today), [])
        self.assertEqual(Transaction.objects.filter(user=self.user).count(), 0)

    def test_generation_skips_inactive_early_future_and_archived(self):
        archived_account = Account.objects.create(
            user=self.user,
            name="Старая карта",
            type=Account.Type.CARD,
            currency=self.kzt,
            is_archived=True,
        )
        archived_category = Category.objects.create(
            user=self.user,
            name="Старая категория",
            kind=Category.Kind.EXPENSE,
            is_archived=True,
        )
        second_account = Account.objects.create(
            user=self.user,
            name="Вторая карта",
            type=Account.Type.CARD,
            currency=self.kzt,
        )

        self.make_payment(name="Пауза", is_active=False)
        self.make_payment(name="Ещё не активен", active_from=date(2026, 3, 11))
        self.make_payment(name="Будущий день", day_of_month=15)
        self.make_payment(name="До активен с", active_from=date(2026, 3, 5), day_of_month=1)
        self.make_payment(name="Архивный счёт", account=archived_account)
        self.make_payment(name="Архивная категория", category=archived_category)
        self.make_payment(name="Без счёта", account=None, category=None)
        income_payment = self.make_payment(name="Доход", account=second_account)
        RegularPayment.objects.filter(pk=income_payment.pk).update(
            category=self.income_category
        )

        created = generate_due_regular_payments(self.user, today=self.today)
        self.assertEqual(created, [])
        self.assertFalse(RegularPaymentOccurrence.objects.exists())
        self.assertFalse(Transaction.objects.filter(user=self.user).exists())

    def test_generation_later_in_month_uses_due_date(self):
        self.make_payment(day_of_month=5, active_from=date(2026, 3, 1))
        created = generate_due_regular_payments(self.user, today=date(2026, 3, 20))
        self.assertEqual(len(created), 1)
        self.assertEqual(created[0].due_date, date(2026, 3, 5))
        transaction_obj = created[0].transaction
        self.assertEqual(
            timezone.localtime(transaction_obj.date).date(), date(2026, 3, 5)
        )

    def test_management_command_generates_for_active_payments(self):
        self.make_payment()
        self.make_payment(name="На паузе", is_active=False)

        call_command("generate_regular_payments", date="2026-03-10")

        self.assertEqual(RegularPaymentOccurrence.objects.count(), 1)
        self.assertEqual(
            Transaction.objects.filter(
                user=self.user,
                kind=Transaction.Kind.EXPENSE,
                category=self.expense_category,
            ).count(),
            1,
        )
        self.assertEqual(
            RegularPaymentOccurrence.objects.get().payment.name, "Аренда"
        )

    def test_authenticated_request_triggers_generation(self):
        self.make_payment()
        self.auth()
        with patch("app.services.timezone.localdate", return_value=self.today):
            response = self.client.get("/api/accounts/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(RegularPaymentOccurrence.objects.count(), 1)
        self.assertEqual(
            Transaction.objects.filter(
                user=self.user, kind=Transaction.Kind.EXPENSE
            ).count(),
            1,
        )


class CookieAuthAndCsrfTests(FinanceTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient(enforce_csrf_checks=True)

    def test_login_uses_httponly_cookie_and_enforces_csrf(self):
        login = self.client.post(
            "/api/login/",
            {"email": self.user.email, "password": "strong-pass-123"},
            format="json",
        )
        self.assertEqual(login.status_code, 200)
        self.assertNotIn("token", login.data["data"])

        auth_cookie = login.cookies[settings.AUTH_COOKIE_NAME]
        auth_output = auth_cookie.output()
        self.assertIn("HttpOnly", auth_output)
        self.assertIn("SameSite=Lax", auth_output)
        self.assertIn("Path=/api/", auth_output)

        csrf_cookie = login.cookies[settings.CSRF_COOKIE_NAME]
        csrf_output = csrf_cookie.output()
        self.assertNotIn("HttpOnly", csrf_output)
        self.assertIn("SameSite=Lax", csrf_output)
        csrf_token = csrf_cookie.value

        self.assertEqual(self.client.get("/api/me/").status_code, 200)

        payload = {
            "kind": "expense",
            "amount": "1500.00",
            "account_id": self.account.id,
            "category_id": self.expense_category.id,
            "note": "Без CSRF",
        }
        without_csrf = self.client.post("/api/transactions/", payload, format="json")
        self.assertEqual(without_csrf.status_code, 403)
        self.assertFalse(Transaction.objects.filter(user=self.user).exists())

        with_csrf = self.client.post(
            "/api/transactions/",
            payload,
            HTTP_X_CSRFTOKEN=csrf_token,
            format="json",
        )
        self.assertEqual(with_csrf.status_code, 201)
        self.account.refresh_from_db()
        self.assertEqual(self.account.current_balance, Decimal("98500.00"))

        logout_without_csrf = self.client.post("/api/logout/")
        self.assertEqual(logout_without_csrf.status_code, 403)
        self.assertTrue(Token.objects.filter(user=self.user).exists())

        logout = self.client.post("/api/logout/", HTTP_X_CSRFTOKEN=csrf_token)
        self.assertEqual(logout.status_code, 200)
        self.assertFalse(Token.objects.filter(user=self.user).exists())
        cleared = logout.cookies[settings.AUTH_COOKIE_NAME]
        self.assertEqual(cleared.value, "")
        self.assertEqual(cleared["max-age"], 0)
        self.assertEqual(self.client.get("/api/me/").status_code, 401)


class AuthRateLimitTests(FinanceTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()

    @override_settings(
        AUTH_RATE_LIMITS={
            "login_ip": (100, 60),
            "login_account": (2, 120),
        }
    )
    def test_login_is_rate_limited_by_account(self):
        url = "/api/login/"
        for _ in range(2):
            response = self.client.post(
                url,
                {"email": self.user.email, "password": "wrong-password"},
                format="json",
            )
            self.assertEqual(response.status_code, 401)

        blocked = self.client.post(
            url,
            {"email": self.user.email, "password": "strong-pass-123"},
            format="json",
        )
        self.assertEqual(blocked.status_code, 429)
        self.assertEqual(blocked.data["error"]["code"], 429)
        self.assertIn("Retry-After", blocked)

    @override_settings(
        AUTH_RATE_LIMITS={
            "register_ip": (100, 60),
            "register_email": (1, 3600),
        }
    )
    def test_register_is_rate_limited_by_email(self):
        payload = {
            "email": "limited@example.com",
            "first_name": "New",
            "second_name": "User",
            "password": "strong-pass-456",
            "preferred_currency": self.kzt.id,
        }
        first = self.client.post("/api/register/", payload, format="json")
        self.assertEqual(first.status_code, 201)
        second = self.client.post("/api/register/", payload, format="json")
        self.assertEqual(second.status_code, 429)

    @override_settings(
        AUTH_RATE_LIMITS={
            "login_ip": (2, 60),
            "login_account": (100, 120),
        }
    )
    def test_login_is_rate_limited_by_ip_and_returns_retry_after(self):
        for index in range(2):
            response = self.client.post(
                "/api/login/",
                {"email": f"user{index}@example.com", "password": "wrong-password"},
                format="json",
            )
            self.assertEqual(response.status_code, 401)

        blocked = self.client.post(
            "/api/login/",
            {"email": "another@example.com", "password": "wrong-password"},
            format="json",
        )
        self.assertEqual(blocked.status_code, 429)
        retry_after = blocked["Retry-After"]
        self.assertTrue(retry_after.isdigit())
        self.assertGreater(int(retry_after), 0)

    @override_settings(
        AUTH_RATE_LIMITS={
            "password_reset_ip": (2, 60),
            "password_reset_email": (100, 3600),
            "password_reset_cooldown": (100, 60),
        }
    )
    def test_password_reset_is_rate_limited_by_ip(self):
        url = "/api/password-reset/"
        with self.settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"):
            first = self.client.post(url, {"email": "a@example.com"}, format="json")
            second = self.client.post(url, {"email": "b@example.com"}, format="json")
            self.assertEqual(first.status_code, 200)
            self.assertEqual(second.status_code, 200)
            blocked = self.client.post(url, {"email": "c@example.com"}, format="json")
            self.assertEqual(blocked.status_code, 429)
            self.assertIn("Retry-After", blocked)

    def test_client_ip_trusts_forwarded_for_only_from_trusted_proxy(self):
        factory = RequestFactory()
        direct = factory.get("/", REMOTE_ADDR="203.0.113.7", HTTP_X_FORWARDED_FOR="8.8.8.8")
        self.assertEqual(get_client_ip(direct), "203.0.113.7")

        proxied = factory.get(
            "/",
            REMOTE_ADDR="127.0.0.1",
            HTTP_X_FORWARDED_FOR="8.8.8.8, 203.0.113.7",
        )
        self.assertEqual(get_client_ip(proxied), "203.0.113.7")

        invalid = factory.get(
            "/",
            REMOTE_ADDR="127.0.0.1",
            HTTP_X_FORWARDED_FOR="not-an-ip",
        )
        self.assertEqual(get_client_ip(invalid), "127.0.0.1")

    @override_settings(
        AUTH_RATE_LIMITS={
            "password_reset_ip": (100, 60),
            "password_reset_email": (3, 3600),
            "password_reset_cooldown": (1, 60),
        }
    )
    def test_password_reset_is_uniform_and_cooldown_blocks_repeat_email(self):
        url = "/api/password-reset/"
        with self.settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"):
            first = self.client.post(url, {"email": self.user.email}, format="json")
            self.assertEqual(first.status_code, 200)
            self.assertEqual(len(mail.outbox), 1)
            message = first.data["data"]["message"]

            second = self.client.post(url, {"email": self.user.email}, format="json")
            self.assertEqual(second.status_code, 200)
            self.assertEqual(second.data["data"]["message"], message)
            self.assertEqual(len(mail.outbox), 1)

            unknown = self.client.post(
                url, {"email": "nobody@example.com"}, format="json"
            )
            self.assertEqual(unknown.status_code, 200)
            self.assertEqual(unknown.data["data"]["message"], message)
            self.assertEqual(len(mail.outbox), 1)

    @override_settings(
        AUTH_RATE_LIMITS={
            "password_reset_ip": (100, 60),
            "password_reset_email": (1, 3600),
            "password_reset_cooldown": (1, 60),
        }
    )
    def test_password_reset_email_limit_returns_429(self):
        url = "/api/password-reset/"
        with self.settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"):
            first = self.client.post(url, {"email": self.user.email}, format="json")
            self.assertEqual(first.status_code, 200)
            second = self.client.post(url, {"email": self.user.email}, format="json")
            self.assertEqual(second.status_code, 429)
            self.assertEqual(len(mail.outbox), 1)


class ProductionSettingsValidationTests(SimpleTestCase):
    def valid_options(self) -> dict:
        return {
            "debug": False,
            "secret_key": "prod-secret-key-0123456789abcdefghijklmnopqrstuvwxyz-ABCDEFG",
            "allowed_hosts": ["fintracker.example.com"],
            "frontend_url": "https://fintracker.example.com",
            "email_backend": "django.core.mail.backends.smtp.EmailBackend",
            "use_x_forwarded_proto": True,
            "auth_cookie_secure": True,
        }

    def test_valid_production_config_passes(self):
        from backend.settings import validate_production_settings

        validate_production_settings(**self.valid_options())

    def test_debug_mode_skips_production_checks(self):
        from backend.settings import validate_production_settings

        validate_production_settings(
            debug=True,
            secret_key="dev",
            allowed_hosts=["localhost"],
            frontend_url="http://localhost:5173",
            email_backend="django.core.mail.backends.console.EmailBackend",
            use_x_forwarded_proto=False,
            auth_cookie_secure=False,
        )

    def test_short_secret_key_is_rejected(self):
        from backend.settings import validate_production_settings

        options = self.valid_options()
        options["secret_key"] = "short-random-secret-0123456789"
        with self.assertRaises(ImproperlyConfigured) as ctx:
            validate_production_settings(**options)
        self.assertIn("DJANGO_SECRET_KEY", str(ctx.exception))

    def test_insecure_production_defaults_are_rejected(self):
        from backend.settings import validate_production_settings

        with self.assertRaises(ImproperlyConfigured) as ctx:
            validate_production_settings(
                debug=False,
                secret_key="django-insecure-dev-only-key",
                allowed_hosts=["localhost"],
                frontend_url="http://localhost:4173",
                email_backend="django.core.mail.backends.console.EmailBackend",
                use_x_forwarded_proto=False,
                auth_cookie_secure=False,
            )
        message = str(ctx.exception)
        self.assertIn("DJANGO_SECRET_KEY", message)
        self.assertIn("DJANGO_ALLOWED_HOSTS", message)
        self.assertIn("FRONTEND_URL", message)
        self.assertIn("SMTP", message)
        self.assertIn("DJANGO_USE_X_FORWARDED_PROTO", message)
        self.assertIn("AUTH_COOKIE_SECURE", message)


class QueryOptimizationTests(FinanceTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        token, _ = Token.objects.get_or_create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.key}")

    def count_queries(self, path: str) -> int:
        with CaptureQueriesContext(connection) as ctx:
            response = self.client.get(path)
        self.assertEqual(response.status_code, 200)
        return len(ctx.captured_queries)

    def add_expense(self, account: Account, amount: str):
        create_transaction(
            user=self.user,
            account=account,
            category=self.expense_category,
            kind=Transaction.Kind.EXPENSE,
            amount=Decimal(amount),
        )

    def test_dashboard_query_count_does_not_grow_with_accounts(self):
        self.add_expense(self.account, "100")
        baseline = self.count_queries("/api/dashboard/")

        for index in range(4):
            account = Account.objects.create(
                user=self.user,
                name=f"Счёт {index}",
                type=Account.Type.BANK,
                currency=self.kzt,
                initial_balance=Decimal("1000.00"),
            )
            self.add_expense(account, "50")

        self.assertEqual(self.count_queries("/api/dashboard/"), baseline)

    def test_accounts_list_query_count_does_not_grow(self):
        self.add_expense(self.account, "100")
        baseline = self.count_queries("/api/accounts/")
        for index in range(4):
            account = Account.objects.create(
                user=self.user,
                name=f"Счёт {index}",
                type=Account.Type.BANK,
                currency=self.usd,
                initial_balance=Decimal("1000.00"),
            )
            self.add_expense(account, "10")
        self.assertEqual(self.count_queries("/api/accounts/"), baseline)

    def test_transactions_list_does_not_query_balance_per_row(self):
        self.add_expense(self.account, "100")
        baseline = self.count_queries("/api/transactions/")

        for index in range(5):
            account = Account.objects.create(
                user=self.user,
                name=f"Второй {index}",
                type=Account.Type.CARD,
                currency=self.kzt,
                initial_balance=Decimal("500.00"),
            )
            self.add_expense(account, "10")

        self.assertEqual(self.count_queries("/api/transactions/"), baseline)
