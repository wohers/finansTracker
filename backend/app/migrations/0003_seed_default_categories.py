from django.db import migrations

DEFAULT_CATEGORIES = [
    {"name": "Продукты", "kind": "expense", "icon": "🛒", "color": "#22c55e"},
    {"name": "Кафе и рестораны", "kind": "expense", "icon": "🍔", "color": "#f97316"},
    {"name": "Транспорт", "kind": "expense", "icon": "🚗", "color": "#3b82f6"},
    {"name": "Жильё", "kind": "expense", "icon": "🏠", "color": "#8b5cf6"},
    {"name": "Здоровье", "kind": "expense", "icon": "💊", "color": "#ef4444"},
    {"name": "Одежда", "kind": "expense", "icon": "👕", "color": "#ec4899"},
    {"name": "Развлечения", "kind": "expense", "icon": "🎬", "color": "#eab308"},
    {"name": "Подписки", "kind": "expense", "icon": "📱", "color": "#06b6d4"},
    {"name": "Прочее", "kind": "expense", "icon": "📦", "color": "#64748b"},
    {"name": "Зарплата", "kind": "income", "icon": "💼", "color": "#22c55e"},
    {"name": "Фриланс", "kind": "income", "icon": "🧑‍💻", "color": "#3b82f6"},
    {"name": "Подарки", "kind": "income", "icon": "🎁", "color": "#ec4899"},
    {"name": "Прочее", "kind": "income", "icon": "📦", "color": "#64748b"},
]


def seed_categories(apps, schema_editor):
    User = apps.get_model("app", "CustomUser")
    Category = apps.get_model("app", "Category")

    for user in User.objects.iterator():
        if Category.objects.filter(user_id=user.id).exists():
            continue

        Category.objects.bulk_create(
            [
                Category(
                    user_id=user.id,
                    name=item["name"],
                    kind=item["kind"],
                    icon=item["icon"],
                    color=item["color"],
                )
                for item in DEFAULT_CATEGORIES
            ]
        )


class Migration(migrations.Migration):
    dependencies = [
        ("app", "0002_customuser_buffer_percent_customuser_payday_and_more"),
    ]

    operations = [
        migrations.RunPython(seed_categories, migrations.RunPython.noop),
    ]
