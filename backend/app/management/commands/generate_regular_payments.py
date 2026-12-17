from datetime import date

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from app.models import CustomUser
from app.services import generate_due_regular_payments


class Command(BaseCommand):
    help = "Создаёт операции по активным регулярным платежам, срок которых наступил"

    def add_arguments(self, parser):
        parser.add_argument(
            "--date",
            help="Дата расчёта в формате YYYY-MM-DD (по умолчанию — сегодня)",
        )

    def handle(self, *args, **options):
        today = timezone.localdate()
        if options["date"]:
            try:
                today = date.fromisoformat(options["date"])
            except ValueError:
                raise CommandError("Дата должна быть в формате YYYY-MM-DD")

        created_total = 0
        users = CustomUser.objects.filter(regular_payments__is_active=True).distinct()
        for user in users:
            created_total += len(generate_due_regular_payments(user, today=today))

        self.stdout.write(
            self.style.SUCCESS(
                f"Регулярные платежи за {today.isoformat()}: создано операций — {created_total}"
            )
        )
