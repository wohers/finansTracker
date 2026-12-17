from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    AccountViewSet,
    BudgetViewSet,
    CategoryViewSet,
    RegularPaymentViewSet,
    TransactionViewSet,
    analytics,
    change_password,
    confirm_password_reset,
    create_user,
    dashboard,
    delete_account,
    export_transactions,
    get_currencies,
    get_me,
    get_user_currency,
    import_transactions_csv,
    login_user,
    logout,
    monthly_report,
    period_report,
    preview_transactions_import,
    request_password_reset,
    safe_to_spend_view,
    update_profile,
)

router = DefaultRouter()
router.register("accounts", AccountViewSet, basename="account")
router.register("categories", CategoryViewSet, basename="category")
router.register("transactions", TransactionViewSet, basename="transaction")
router.register("regular-payments", RegularPaymentViewSet, basename="regular-payment")
router.register("budgets", BudgetViewSet, basename="budget")

urlpatterns = [
    path("register/", create_user, name="register"),
    path("login/", login_user, name="login"),
    path("me/", get_me, name="get_me"),
    path("profile/", update_profile, name="update_profile"),
    path("logout/", logout, name="logout"),
    path("account/password/", change_password, name="change_password"),
    path("account/delete/", delete_account, name="delete_account"),
    path("password-reset/", request_password_reset, name="password_reset"),
    path("password-reset/confirm/", confirm_password_reset, name="password_reset_confirm"),
    path("currencies/", get_currencies, name="get_currencies"),
    path("my-currency/", get_user_currency, name="get_user_currency"),
    path("dashboard/", dashboard, name="dashboard"),
    path("safe-to-spend/", safe_to_spend_view, name="safe_to_spend"),
    path("reports/monthly/", monthly_report, name="monthly_report"),
    path("reports/analytics/", analytics, name="analytics"),
    path("reports/period/", period_report, name="period_report"),
    path("transactions/export/", export_transactions, name="transactions_export"),
    path(
        "transactions/import/preview/",
        preview_transactions_import,
        name="transactions_import_preview",
    ),
    path(
        "transactions/import/",
        import_transactions_csv,
        name="transactions_import",
    ),
] + router.urls
