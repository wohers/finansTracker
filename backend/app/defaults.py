"""Стартовый набор категорий для новых пользователей."""

from .models import Category

DEFAULT_CATEGORIES = [
    # Расходы
    {"name": "Продукты", "kind": Category.Kind.EXPENSE, "icon": "🛒", "color": "#22c55e"},
    {"name": "Кафе и рестораны", "kind": Category.Kind.EXPENSE, "icon": "🍔", "color": "#f97316"},
    {"name": "Транспорт", "kind": Category.Kind.EXPENSE, "icon": "🚗", "color": "#3b82f6"},
    {"name": "Жильё", "kind": Category.Kind.EXPENSE, "icon": "🏠", "color": "#8b5cf6"},
    {"name": "Здоровье", "kind": Category.Kind.EXPENSE, "icon": "💊", "color": "#ef4444"},
    {"name": "Одежда", "kind": Category.Kind.EXPENSE, "icon": "👕", "color": "#ec4899"},
    {"name": "Развлечения", "kind": Category.Kind.EXPENSE, "icon": "🎬", "color": "#eab308"},
    {"name": "Подписки", "kind": Category.Kind.EXPENSE, "icon": "📱", "color": "#06b6d4"},
    {"name": "Прочее", "kind": Category.Kind.EXPENSE, "icon": "📦", "color": "#64748b"},
    # Доходы
    {"name": "Зарплата", "kind": Category.Kind.INCOME, "icon": "💼", "color": "#22c55e"},
    {"name": "Фриланс", "kind": Category.Kind.INCOME, "icon": "🧑‍💻", "color": "#3b82f6"},
    {"name": "Подарки", "kind": Category.Kind.INCOME, "icon": "🎁", "color": "#ec4899"},
    {"name": "Прочее", "kind": Category.Kind.INCOME, "icon": "📦", "color": "#64748b"},
]


def ensure_default_categories(user) -> None:
    """Создаёт стартовые категории, если у пользователя их ещё нет."""
    if Category.objects.filter(user=user).exists():
        return

    Category.objects.bulk_create(
        [
            Category(
                user=user,
                name=item["name"],
                kind=item["kind"],
                icon=item["icon"],
                color=item["color"],
            )
            for item in DEFAULT_CATEGORIES
        ]
    )
