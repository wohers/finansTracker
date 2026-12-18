"""Экспорт и импорт операций в CSV."""

import csv
import io
import json
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

from django.db import transaction as db_transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import Account, Category, Currency, Transaction
from .services import create_transaction, get_base_currency, quantize_money

MAX_IMPORT_FILE_SIZE = 5 * 1024 * 1024
MAX_IMPORT_ROWS = 20_000
PREVIEW_ROWS_LIMIT = 100
ERRORS_LIMIT = 100

EXPORT_HEADERS = [
    "Дата",
    "Тип",
    "Категория",
    "Счёт",
    "Сумма",
    "Валюта",
    "Получатель",
    "Комментарий",
]

KIND_LABELS = {
    Transaction.Kind.INCOME: "Доход",
    Transaction.Kind.EXPENSE: "Расход",
    Transaction.Kind.TRANSFER_IN: "Перевод (получение)",
    Transaction.Kind.TRANSFER_OUT: "Перевод (списание)",
}

HEADER_ALIASES: dict[str, set[str]] = {
    "date": {
        "дата",
        "дата операции",
        "дата проведения",
        "дата транзакции",
        "дата платежа",
        "date",
        "transaction date",
        "operation date",
        "posted at",
        "created at",
    },
    "kind": {
        "тип",
        "тип операции",
        "вид",
        "вид операции",
        "kind",
        "type",
        "transaction type",
    },
    "category": {
        "категория",
        "категория операции",
        "категория расхода",
        "category",
    },
    "account": {
        "счет",
        "account",
        "счет/карта",
        "карта",
        "кошелек",
        "wallet",
    },
    "amount": {
        "сумма",
        "сумма операции",
        "сумма платежа",
        "сумма в валюте счета",
        "amount",
        "sum",
    },
    "income_amount": {
        "доход",
        "приход",
        "поступление",
        "зачисление",
        "income",
        "credit",
    },
    "expense_amount": {
        "расход",
        "списание",
        "дебет",
        "expense",
        "debit",
    },
    "currency": {
        "валюта",
        "валюта операции",
        "валюта счета",
        "currency",
    },
    "payee": {
        "получатель",
        "получатель платежа",
        "контрагент",
        "продавец",
        "место",
        "payee",
        "merchant",
        "counterparty",
    },
    "note": {
        "комментарий",
        "примечание",
        "описание",
        "описание операции",
        "назначение платежа",
        "note",
        "comment",
        "description",
        "details",
    },
}

FIELD_LABELS = {
    "date": "Дата",
    "kind": "Тип",
    "category": "Категория",
    "account": "Счёт",
    "amount": "Сумма",
    "income_amount": "Доход",
    "expense_amount": "Расход",
    "currency": "Валюта",
    "payee": "Получатель",
    "note": "Комментарий",
}

INCOME_KINDS = {
    "доход",
    "income",
    "поступление",
    "приход",
    "зачисление",
    "in",
    "credit",
}
EXPENSE_KINDS = {
    "расход",
    "expense",
    "списание",
    "оплата",
    "платеж",
    "покупка",
    "дебет",
    "debit",
    "out",
    "payment",
}
TRANSFER_KINDS = {
    "перевод",
    "перевод (получение)",
    "перевод (списание)",
    "перевод входящий",
    "перевод исходящий",
    "внутренний перевод",
    "между счетами",
    "transfer",
    "transfer_in",
    "transfer_out",
}

CURRENCY_SYMBOLS = {
    "₽": "RUB",
    "₸": "KZT",
    "$": "USD",
    "€": "EUR",
    "£": "GBP",
    "₴": "UAH",
    "¥": "JPY",
    "₺": "TRY",
}

DATE_FORMATS = (
    "%d.%m.%Y",
    "%d/%m/%Y",
    "%d-%m-%Y",
    "%Y/%m/%d",
    "%Y.%m.%d",
    "%d.%m.%y",
    "%d/%m/%y",
)


def export_transactions_csv(transactions) -> str:
    """Формирует CSV с BOM (для Excel). Суммы со знаком: расходы отрицательные."""
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(EXPORT_HEADERS)

    for transaction in transactions:
        if transaction.kind in (Transaction.Kind.INCOME, Transaction.Kind.TRANSFER_IN):
            signed_amount = transaction.amount
        else:
            signed_amount = -transaction.amount

        operation_date = transaction.date
        if timezone.is_aware(operation_date):
            operation_date = timezone.localtime(operation_date)

        writer.writerow(
            [
                operation_date.date().isoformat(),
                KIND_LABELS.get(transaction.kind, transaction.kind),
                transaction.category.name if transaction.category_id else "",
                transaction.account.name,
                format(quantize_money(signed_amount), "f"),
                transaction.currency.code,
                transaction.payee,
                transaction.note,
            ]
        )

    return "\ufeff" + buffer.getvalue()


def _norm_text(value: str) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip().lower().replace("ё", "е"))


def _norm_name(value: str) -> str:
    return _norm_text(value)


def decode_csv_bytes(data: bytes) -> tuple[str, str]:
    if data.startswith(b"\xef\xbb\xbf"):
        try:
            return data.decode("utf-8-sig"), "utf-8-sig"
        except UnicodeDecodeError:
            pass
    try:
        return data.decode("utf-8"), "utf-8"
    except UnicodeDecodeError:
        pass
    try:
        return data.decode("cp1251"), "windows-1251"
    except UnicodeDecodeError:
        return data.decode("utf-8", errors="replace"), "utf-8"


def detect_delimiter(text: str) -> str:
    lines: list[str] = []
    for line in io.StringIO(text):
        if line.strip():
            lines.append(line)
            if len(lines) >= 30:
                break
    if not lines:
        return ","
    best = ","
    best_score = (0, 0)
    for delimiter in (",", ";", "\t"):
        counts = [line.count(delimiter) for line in lines]
        score = (max(counts), sum(1 for count in counts if count))
        if score > best_score:
            best, best_score = delimiter, score
    return best if best_score[0] > 0 else ","


def parse_decimal_value(raw: str) -> Decimal | None:
    """Разбирает сумму в форматах «-1 234,56», «(1 234.56)», «1234.56 ₽»."""
    if raw is None:
        return None
    original = str(raw).strip()
    if not original:
        return None

    negative = ("(" in original and ")" in original)
    value = (
        original.replace("\u00a0", "")
        .replace("\u202f", "")
        .replace(" ", "")
        .replace("'", "")
    )
    value = re.sub(r"[^\d.,+\-]", "", value)
    if not value:
        return None

    if value.startswith("-") or value.endswith("-"):
        negative = True
    value = value.replace("-", "").replace("+", "")
    if not value or not re.search(r"\d", value):
        return None

    if "," in value and "." in value:
        if value.rfind(",") > value.rfind("."):
            value = value.replace(".", "").replace(",", ".")
        else:
            value = value.replace(",", "")
    elif "," in value:
        parts = value.split(",")
        if len(parts) == 2 and len(parts[1]) == 3 and 1 <= len(parts[0]) <= 3:
            value = value.replace(",", "")
        else:
            value = value.replace(",", ".")
    elif value.count(".") > 1:
        value = value.replace(".", "")

    try:
        amount = Decimal(value)
    except InvalidOperation:
        return None
    if negative:
        amount = -amount
    return amount.quantize(Decimal("0.01"))


def parse_date_value(raw: str) -> date | None:
    value = str(raw or "").strip()
    if not value:
        return None

    if re.fullmatch(r"\d{5}(\.\d+)?", value):
        try:
            return date(1899, 12, 30) + timedelta(days=int(float(value)))
        except (ValueError, OverflowError):
            return None

    candidate = value.replace("T", " ").split(" ")[0].strip(",")
    if not candidate:
        return None
    try:
        return date.fromisoformat(candidate)
    except ValueError:
        pass
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(candidate, fmt).date()
        except ValueError:
            continue
    return None


def _classify_kind(raw: str) -> str | None:
    value = _norm_text(raw).rstrip(":")
    if not value:
        return None
    if value in TRANSFER_KINDS or "перевод" in value or "transfer" in value:
        return "transfer"
    if value in INCOME_KINDS or value == "+":
        return "income"
    if value in EXPENSE_KINDS or value == "-":
        return "expense"
    return "unknown"


def _normalize_currency(raw: str) -> str:
    value = str(raw or "").strip()
    if not value:
        return ""
    if value in CURRENCY_SYMBOLS:
        return CURRENCY_SYMBOLS[value]
    if value.upper() in CURRENCY_SYMBOLS:
        return CURRENCY_SYMBOLS[value.upper()]
    return value.upper()[:10]


def _resolve_columns(header_row: list[str]) -> dict[str, tuple[int, str]]:
    resolved: dict[str, tuple[int, str]] = {}
    for index, cell in enumerate(header_row):
        key = _norm_text(cell).rstrip(":.")
        if not key:
            continue
        for field_name, aliases in HEADER_ALIASES.items():
            if field_name in resolved:
                continue
            if key in aliases:
                resolved[field_name] = (index, str(cell).strip())
                break
    return resolved


@dataclass
class ParsedRow:
    row: int
    date: date
    kind: str
    amount: Decimal
    currency: str
    account: str
    category: str
    payee: str
    note: str


@dataclass
class ParsedStatement:
    encoding: str
    delimiter: str
    columns: dict[str, str]
    rows: list[ParsedRow] = field(default_factory=list)
    errors: list[dict] = field(default_factory=list)
    total_rows: int = 0


def parse_statement(data: bytes) -> ParsedStatement:
    """Разбирает CSV-выписку: находит заголовки, даты, суммы и типы строк.

    Читает файл потоково (без списка всех строк в памяти) и ограничивает число строк.
    """
    text, encoding = decode_csv_bytes(data)
    delimiter = detect_delimiter(text)
    row_stream = enumerate(csv.reader(io.StringIO(text), delimiter=delimiter))

    header_index: int | None = None
    resolved: dict[str, tuple[int, str]] | None = None
    for index, row in row_stream:
        if index >= 30:
            break
        if not any(cell.strip() for cell in row):
            continue
        candidate = _resolve_columns(row)
        has_amount = any(
            field_name in candidate
            for field_name in ("amount", "income_amount", "expense_amount")
        )
        if "date" in candidate and has_amount:
            header_index = index
            resolved = candidate
            break

    if header_index is None or resolved is None:
        raise ValidationError(
            "Не удалось распознать файл. Нужны колонки с датой и суммой "
            "(например: «Дата», «Сумма», «Категория», «Счёт»)."
        )

    columns = {
        field_name: header for field_name, (_, header) in resolved.items()
    }
    statement = ParsedStatement(
        encoding=encoding,
        delimiter=delimiter,
        columns=columns,
    )

    for index, row in row_stream:
        offset = index + 1
        if not any(cell.strip() for cell in row):
            continue
        statement.total_rows += 1
        if statement.total_rows > MAX_IMPORT_ROWS:
            raise ValidationError(
                f"Слишком много строк в файле: максимум {MAX_IMPORT_ROWS}"
            )

        def cell(field_name: str) -> str:
            item = resolved.get(field_name)
            if not item:
                return ""
            index = item[0]
            return row[index].strip() if index < len(row) else ""

        issues: list[str] = []

        raw_date = cell("date")
        row_date = parse_date_value(raw_date)
        if row_date is None:
            issues.append(
                f"некорректная дата «{raw_date}»"
                if raw_date
                else "не указана дата"
            )

        raw_kind = cell("kind")
        classified = _classify_kind(raw_kind) if raw_kind else None

        row_kind: str | None = None
        amount: Decimal | None = None

        if "amount" in resolved:
            raw_amount = cell("amount")
            parsed_amount = parse_decimal_value(raw_amount)
            if not raw_amount:
                issues.append("не указана сумма")
            elif parsed_amount is None:
                issues.append(f"некорректная сумма «{raw_amount}»")
            elif parsed_amount == 0:
                issues.append("сумма равна нулю")
            elif classified == "transfer":
                issues.append("переводы не импортируются")
            elif classified == "income":
                row_kind = Transaction.Kind.INCOME
                amount = abs(parsed_amount)
            elif classified == "expense":
                row_kind = Transaction.Kind.EXPENSE
                amount = -abs(parsed_amount)
            elif classified == "unknown":
                issues.append(f"неизвестный тип операции «{raw_kind}»")
            else:
                if parsed_amount < 0:
                    row_kind = Transaction.Kind.EXPENSE
                    amount = parsed_amount
                else:
                    row_kind = Transaction.Kind.INCOME
                    amount = parsed_amount
        else:
            raw_income = cell("income_amount")
            raw_expense = cell("expense_amount")
            parsed_income = parse_decimal_value(raw_income) if raw_income else None
            parsed_expense = parse_decimal_value(raw_expense) if raw_expense else None

            if raw_income and parsed_income is None:
                issues.append(f"некорректная сумма дохода «{raw_income}»")
            if raw_expense and parsed_expense is None:
                issues.append(f"некорректная сумма расхода «{raw_expense}»")

            has_income = bool(parsed_income and parsed_income != 0)
            has_expense = bool(parsed_expense and parsed_expense != 0)

            if classified == "transfer":
                issues.append("переводы не импортируются")
            elif has_income and has_expense:
                issues.append(
                    "не удалось определить сумму: заполнены и «Доход», и «Расход»"
                )
            elif has_expense:
                row_kind = Transaction.Kind.EXPENSE
                amount = -abs(parsed_expense)
            elif has_income:
                row_kind = Transaction.Kind.INCOME
                amount = abs(parsed_income)
            elif not issues:
                issues.append("не указана сумма")

        if issues:
            message = "; ".join(issues)
            statement.errors.append(
                {"row": offset, "message": message[0].upper() + message[1:]}
            )
            continue

        statement.rows.append(
            ParsedRow(
                row=offset,
                date=row_date,
                kind=row_kind,
                amount=amount,
                currency=_normalize_currency(cell("currency")),
                account=cell("account"),
                category=cell("category"),
                payee=cell("payee"),
                note=cell("note"),
            )
        )

    return statement


def build_import_preview(user, statement: ParsedStatement, filename: str) -> dict:
    """Сводка по файлу: счета, категории, сопоставления и первые строки."""
    accounts = list(
        Account.objects.filter(user=user)
        .select_related("currency")
        .order_by("is_archived", "created_at", "id")
    )
    accounts_by_name: dict[str, Account] = {}
    for account in accounts:
        accounts_by_name.setdefault(_norm_name(account.name), account)

    account_stats: dict[str, dict] = {}
    for row in statement.rows:
        entry = account_stats.setdefault(
            row.account, {"rows": 0, "currencies": Counter()}
        )
        entry["rows"] += 1
        if row.currency:
            entry["currencies"][row.currency] += 1

    active_currencies = {
        currency.code.upper(): currency
        for currency in Currency.objects.filter(is_active=True)
    }
    base_currency = get_base_currency(user)

    accounts_payload = []
    for name, stats in sorted(
        account_stats.items(), key=lambda item: (-item[1]["rows"], item[0])
    ):
        matched = accounts_by_name.get(_norm_name(name)) if name else None
        if matched:
            currency_code = matched.currency.code
        else:
            currencies: Counter = stats["currencies"]
            top_currency = currencies.most_common(1)[0][0] if currencies else ""
            if top_currency in active_currencies:
                currency_code = top_currency
            elif base_currency is not None:
                currency_code = base_currency.code
            else:
                currency_code = top_currency
        accounts_payload.append(
            {
                "name": name,
                "rows": stats["rows"],
                "currency": currency_code or "",
                "matched_account_id": matched.id if matched else None,
            }
        )

    categories = list(
        Category.objects.filter(user=user).order_by("is_archived", "name", "id")
    )
    categories_by_name: dict[tuple[str, str], Category] = {}
    for category in categories:
        categories_by_name.setdefault(
            (category.kind, _norm_name(category.name)), category
        )

    category_stats: dict[str, dict] = {}
    for row in statement.rows:
        key = f"{row.kind}:{row.category}"
        entry = category_stats.setdefault(
            key,
            {"kind": row.kind, "name": row.category, "rows": 0},
        )
        entry["rows"] += 1

    categories_payload = []
    for key, stats in sorted(
        category_stats.items(),
        key=lambda item: (-item[1]["rows"], item[1]["kind"], item[1]["name"]),
    ):
        lookup_name = (
            _norm_name(stats["name"]) if stats["name"] else _norm_name("Прочее")
        )
        matched = categories_by_name.get((stats["kind"], lookup_name))
        categories_payload.append(
            {
                "key": key,
                "name": stats["name"],
                "kind": stats["kind"],
                "rows": stats["rows"],
                "matched_category_id": matched.id if matched else None,
            }
        )

    dates = [row.date for row in statement.rows]
    return {
        "filename": filename,
        "encoding": statement.encoding,
        "delimiter": statement.delimiter,
        "columns": statement.columns,
        "total_rows": statement.total_rows,
        "valid_rows": len(statement.rows),
        "invalid_rows": len(statement.errors),
        "date_from": min(dates).isoformat() if dates else None,
        "date_to": max(dates).isoformat() if dates else None,
        "accounts": accounts_payload,
        "categories": categories_payload,
        "rows": [
            {
                "row": row.row,
                "date": row.date.isoformat(),
                "kind": row.kind,
                "amount": format(quantize_money(row.amount), "f"),
                "currency": row.currency,
                "account": row.account,
                "category": row.category,
                "payee": row.payee[:200],
                "note": row.note,
            }
            for row in statement.rows[:PREVIEW_ROWS_LIMIT]
        ],
        "errors": statement.errors[:ERRORS_LIMIT],
        "errors_total": len(statement.errors),
    }


def read_import_file(request) -> tuple[str, bytes]:
    upload = request.FILES.get("file")
    if upload is None:
        raise ValidationError("Прикрепите CSV-файл")
    if upload.size > MAX_IMPORT_FILE_SIZE:
        raise ValidationError("Файл слишком большой: максимум 5 МБ")
    filename = upload.name or "import.csv"
    if not filename.lower().endswith((".csv", ".txt")):
        raise ValidationError("Поддерживаются только файлы .csv и .txt")
    data = upload.read(MAX_IMPORT_FILE_SIZE + 1)
    if len(data) > MAX_IMPORT_FILE_SIZE:
        raise ValidationError("Файл слишком большой: максимум 5 МБ")
    if not data or not data.strip():
        raise ValidationError("Файл пустой")
    return filename, data


def parse_import_mapping(request) -> dict:
    raw_mapping = request.data.get("mapping")
    if raw_mapping in (None, ""):
        return {}
    if isinstance(raw_mapping, str):
        try:
            mapping = json.loads(raw_mapping)
        except json.JSONDecodeError:
            raise ValidationError("Некорректные параметры сопоставления")
    else:
        mapping = raw_mapping
    if not isinstance(mapping, dict):
        raise ValidationError("Некорректные параметры сопоставления")
    return mapping


def import_transactions(user, statement: ParsedStatement, mapping: dict) -> dict:
    """Создаёт операции из разобранного CSV с учётом сопоставления счетов и категорий."""
    errors: list[dict] = list(statement.errors)
    accounts_mapping = (
        mapping.get("accounts") if isinstance(mapping.get("accounts"), dict) else {}
    )
    categories_mapping = (
        mapping.get("categories")
        if isinstance(mapping.get("categories"), dict)
        else {}
    )

    accounts_by_id: dict[int, Account] = {
        account.id: account
        for account in Account.objects.filter(user=user).select_related("currency")
    }
    accounts_by_name: dict[str, Account] = {}
    for account in sorted(
        accounts_by_id.values(), key=lambda item: (item.is_archived, item.created_at, item.id)
    ):
        accounts_by_name.setdefault(_norm_name(account.name), account)

    categories_by_id: dict[int, Category] = {
        category.id: category for category in Category.objects.filter(user=user)
    }
    categories_by_name: dict[tuple[str, str], Category] = {}
    for category in sorted(
        categories_by_id.values(), key=lambda item: (item.is_archived, item.name, item.id)
    ):
        categories_by_name.setdefault(
            (category.kind, _norm_name(category.name)), category
        )

    currencies_by_code: dict[str, Currency] = {
        currency.code.upper(): currency
        for currency in Currency.objects.filter(is_active=True)
    }
    base_currency = get_base_currency(user)

    row_currencies: dict[str, Counter] = {}
    for row in statement.rows:
        if row.currency:
            row_currencies.setdefault(row.account, Counter())[row.currency] += 1

    default_account: Account | None = None
    raw_default_account = mapping.get("default_account_id")
    if raw_default_account not in (None, ""):
        try:
            default_account_id = int(raw_default_account)
        except (TypeError, ValueError):
            raise ValidationError("Счёт по умолчанию указан неверно")
        default_account = accounts_by_id.get(default_account_id)
        if default_account is None:
            raise ValidationError("Счёт по умолчанию не найден")

    def coerce_int(value) -> int | None:
        try:
            return int(value)
        except (TypeError, ValueError):
            return None

    created_accounts = 0
    created_categories = 0
    resolved_accounts: dict[str, Account | None] = {}
    resolved_categories: dict[str, Category | None] = {}

    def resolve_account(name: str) -> Account | None:
        nonlocal created_accounts
        if name in resolved_accounts:
            return resolved_accounts[name]

        entry = accounts_mapping.get(name)
        action = entry.get("action") if isinstance(entry, dict) else None
        account: Account | None = None

        if action == "skip":
            account = None
        elif action == "existing":
            account_id = coerce_int(entry.get("account_id"))
            account = accounts_by_id.get(account_id) if account_id else None
            if account is None:
                errors.append(
                    {
                        "row": None,
                        "message": f"Счёт «{name or 'по умолчанию'}» не найден",
                    }
                )
        elif action == "create":
            clean_name = name.strip()[:100]
            if not clean_name:
                account = default_account
                if account is None:
                    errors.append(
                        {
                            "row": None,
                            "message": "В файле не указан счёт — выберите счёт по умолчанию",
                        }
                    )
            else:
                account_type = entry.get("type")
                if account_type not in Account.Type.values:
                    account_type = Account.Type.CARD
                currency_code = str(entry.get("currency_code") or "").strip().upper()
                currency = currencies_by_code.get(currency_code)
                if currency is None:
                    currencies_counter = row_currencies.get(name)
                    if currencies_counter:
                        top_currency = currencies_counter.most_common(1)[0][0]
                        currency = currencies_by_code.get(top_currency)
                if currency is None:
                    currency = base_currency
                if currency is None:
                    errors.append(
                        {
                            "row": None,
                            "message": f"Не удалось определить валюту счёта «{clean_name}»",
                        }
                    )
                else:
                    account = Account.objects.create(
                        user=user,
                        name=clean_name,
                        type=account_type,
                        currency=currency,
                        initial_balance=Decimal("0.00"),
                    )
                    created_accounts += 1
                    accounts_by_id[account.id] = account
                    accounts_by_name.setdefault(_norm_name(account.name), account)
        else:
            if name:
                account = accounts_by_name.get(_norm_name(name))
            if account is None and default_account is not None:
                account = default_account
            if account is None:
                errors.append(
                    {
                        "row": None,
                        "message": (
                            f"Не найден счёт «{name}» — сопоставьте его перед импортом"
                            if name
                            else "В файле не указан счёт — выберите счёт по умолчанию"
                        ),
                    }
                )

        resolved_accounts[name] = account
        return account

    def resolve_category(kind: str, raw_name: str) -> Category | None:
        nonlocal created_categories
        key = f"{kind}:{raw_name}"
        if key in resolved_categories:
            return resolved_categories[key]

        entry = categories_mapping.get(key)
        action = entry.get("action") if isinstance(entry, dict) else None
        category: Category | None = None

        if action == "skip":
            category = None
        elif action == "existing":
            category_id = coerce_int(entry.get("category_id"))
            category = categories_by_id.get(category_id) if category_id else None
            if category is None or category.kind != kind:
                errors.append(
                    {
                        "row": None,
                        "message": (
                            f"Категория для «{raw_name or 'без категории'}» "
                            "не найдена или не подходит по типу"
                        ),
                    }
                )
                category = None
        elif action == "create":
            clean_name = (raw_name.strip() or "Прочее")[:100]
            category = Category.objects.create(
                user=user,
                name=clean_name,
                kind=kind,
                icon=str(entry.get("icon") or "📁")[:8],
                color=str(entry.get("color") or "#64748b")[:9],
            )
            created_categories += 1
            categories_by_id[category.id] = category
            categories_by_name.setdefault((kind, _norm_name(category.name)), category)
        else:
            lookup_name = _norm_name(raw_name) if raw_name.strip() else _norm_name("Прочее")
            category = categories_by_name.get((kind, lookup_name))
            if category is None:
                category = Category.objects.create(
                    user=user,
                    name=(raw_name.strip() or "Прочее")[:100],
                    kind=kind,
                    icon="📁",
                    color="#64748b",
                )
                created_categories += 1
                categories_by_id[category.id] = category
                categories_by_name.setdefault((kind, _norm_name(category.name)), category)

        resolved_categories[key] = category
        return category

    created = 0
    created_dates: list[date] = []

    with db_transaction.atomic():
        for row in statement.rows:
            account = resolve_account(row.account)
            if account is None:
                continue
            category = resolve_category(row.kind, row.category)
            if category is None:
                continue
            try:
                create_transaction(
                    user=user,
                    account=account,
                    category=category,
                    kind=row.kind,
                    amount=abs(row.amount),
                    date=row.date,
                    note=row.note,
                    payee=row.payee[:200],
                )
            except ValidationError as exc:
                detail = exc.detail
                if isinstance(detail, (list, tuple)):
                    message = "; ".join(str(item) for item in detail)
                else:
                    message = str(detail)
                errors.append({"row": row.row, "message": message})
                continue
            created += 1
            created_dates.append(row.date)

    return {
        "created": created,
        "skipped": max(statement.total_rows - created, 0),
        "total_rows": statement.total_rows,
        "accounts_created": created_accounts,
        "categories_created": created_categories,
        "date_from": min(created_dates).isoformat() if created_dates else None,
        "date_to": max(created_dates).isoformat() if created_dates else None,
        "errors": errors[:ERRORS_LIMIT],
        "errors_total": len(errors),
    }
