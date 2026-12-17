import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import {
  useAccounts,
  useCategories,
  useCreateTransaction,
  useCreateTransfer,
} from '@/shared/api/queries'
import { useAuthStore } from '@/entities/session/authStore'
import { cn } from '@/shared/lib/cn'
import {
  convertMoney,
  formatMoney,
  moneyValue,
  toApiDate,
  toLocalDateInput,
} from '@/shared/lib/format'
import { Button } from '@/shared/ui/Button'
import { Input } from '@/shared/ui/Input'
import { Modal } from '@/shared/ui/Modal'
import { Select } from '@/shared/ui/Select'
import { toast } from '@/shared/ui/toastStore'

type Mode = 'expense' | 'income' | 'transfer'
export type TransactionMode = Mode

interface TransactionModalProps {
  open: boolean
  onClose: () => void
  initialMode?: TransactionMode
}

const modes: Array<{ value: Mode; label: string }> = [
  { value: 'expense', label: 'Расход' },
  { value: 'income', label: 'Доход' },
  { value: 'transfer', label: 'Перевод' },
]

export function TransactionModal({
  open,
  onClose,
  initialMode = 'expense',
}: TransactionModalProps) {
  if (!open) {
    return null
  }

  return <TransactionForm onClose={onClose} initialMode={initialMode} />
}

function TransactionForm({
  onClose,
  initialMode = 'expense',
}: {
  onClose: () => void
  initialMode?: TransactionMode
}) {
  const { data: accounts } = useAccounts()
  const { data: categories } = useCategories()
  const createTransaction = useCreateTransaction()
  const createTransfer = useCreateTransfer()

  const [mode, setMode] = useState<Mode>(initialMode)
  const [amount, setAmount] = useState('')
  const [accountId, setAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [date, setDate] = useState(toLocalDateInput())
  const [note, setNote] = useState('')

  const filteredCategories = useMemo(
    () =>
      (categories ?? []).filter(
        (category) => category.kind === mode && !category.is_archived,
      ),
    [categories, mode],
  )

  const activeAccounts = useMemo(
    () => (accounts ?? []).filter((account) => !account.is_archived),
    [accounts],
  )

  const accountIds = useMemo(
    () => activeAccounts.map((account) => String(account.id)),
    [activeAccounts],
  )
  const effectiveAccountId = accountIds.includes(accountId) ? accountId : (accountIds[0] ?? '')
  const fallbackToAccountId =
    accountIds.find((id) => id !== effectiveAccountId) ?? effectiveAccountId
  const effectiveToAccountId = accountIds.includes(toAccountId) && toAccountId !== effectiveAccountId
    ? toAccountId
    : fallbackToAccountId

  const categoryIds = filteredCategories.map((category) => String(category.id))
  const effectiveCategoryId = categoryIds.includes(categoryId)
    ? categoryId
    : (categoryIds[0] ?? '')

  const baseCurrency = useAuthStore((state) => state.user?.preferred_currency ?? null)
  const selectedAccount = activeAccounts.find(
    (account) => String(account.id) === effectiveAccountId,
  )
  const accountCurrency = selectedAccount?.currency ?? null
  const amountValue = Number(amount)
  const parsedAmount = Number.isFinite(amountValue) ? amountValue : 0

  const baseEquivalent =
    accountCurrency &&
    baseCurrency &&
    accountCurrency.id !== baseCurrency.id &&
    parsedAmount > 0
      ? convertMoney(parsedAmount, accountCurrency, baseCurrency)
      : null

  const amountHint = baseEquivalent !== null
    ? `≈ ${formatMoney(baseEquivalent, baseCurrency)} по текущему курсу`
    : accountCurrency && baseCurrency && accountCurrency.id !== baseCurrency.id
      ? `Счёт в ${accountCurrency.code}: в отчётах сумма пересчитается в ${baseCurrency.code}`
      : undefined

  const amountLabel = accountCurrency?.symbol ? `Сумма, ${accountCurrency.symbol}` : 'Сумма'
  const submitLabel =
    mode === 'expense' ? 'Добавить расход' : mode === 'income' ? 'Добавить доход' : 'Перевести'
  const submitAmount =
    parsedAmount > 0 && accountCurrency ? ` · ${formatMoney(parsedAmount, accountCurrency)}` : ''

  const accountBalance = moneyValue(selectedAccount?.balance)
  const goesNegative =
    parsedAmount > 0 &&
    selectedAccount !== undefined &&
    (mode === 'expense' || mode === 'transfer') &&
    parsedAmount > accountBalance
  const balanceAfter = accountBalance - parsedAmount

  const isPending = createTransaction.isPending || createTransfer.isPending
  const error = createTransaction.error ?? createTransfer.error

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()

    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      toast('Введите сумму больше нуля', 'error')
      return
    }

    if (mode === 'transfer') {
      if (!effectiveAccountId || !effectiveToAccountId) {
        toast('Сначала создайте два счёта', 'error')
        return
      }
      if (effectiveAccountId === effectiveToAccountId) {
        toast('Счета должны отличаться', 'error')
        return
      }
      createTransfer.mutate(
        {
          from_account_id: Number(effectiveAccountId),
          to_account_id: Number(effectiveToAccountId),
          amount: value,
          date: toApiDate(date),
          note,
        },
        {
          onSuccess: () => {
            toast('Перевод сохранён')
            onClose()
          },
        },
      )
      return
    }

    if (!effectiveAccountId || !effectiveCategoryId) {
      toast('Выберите счёт и категорию', 'error')
      return
    }
    createTransaction.mutate(
      {
        kind: mode,
        amount: value,
        account_id: Number(effectiveAccountId),
        category_id: Number(effectiveCategoryId),
        date: toApiDate(date),
        note,
      },
      {
        onSuccess: () => {
          toast(mode === 'expense' ? 'Расход добавлен' : 'Доход добавлен')
          onClose()
        },
      },
    )
  }

  if (accounts && activeAccounts.length === 0) {
    const allArchived = accounts.some((account) => account.is_archived)
    return (
      <Modal open onClose={onClose} title="Сначала создайте счёт">
        <p className="text-[13px] leading-relaxed text-muted">
          {allArchived
            ? 'Все счета в архиве. Верните счёт из архива, чтобы добавлять операции.'
            : 'Для операций нужен хотя бы один счёт: карта, наличные или накопления.'}
        </p>
        <Link to="/accounts" onClick={onClose} className="mt-4 inline-block">
          <Button>{allArchived ? 'К счетам' : 'Создать счёт'}</Button>
        </Link>
      </Modal>
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'transfer' ? 'Перевод между счетами' : 'Новая операция'}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-0.5 rounded-[8px] border border-line bg-canvas p-0.5">
          {modes.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setMode(item.value)}
              className={cn(
                'h-8 rounded-[6px] text-[13px] font-medium transition-colors duration-200',
                mode === item.value
                  ? 'bg-white/[0.07] text-fg'
                  : 'text-muted hover:text-fg',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <Input
          label={amountLabel}
          name="amount"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          required
          autoFocus
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0"
          hint={amountHint}
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label={mode === 'transfer' ? 'Со счёта' : 'Счёт'}
            id="transaction_account"
            name="account"
            value={effectiveAccountId}
            onChange={(event) => setAccountId(event.target.value)}
          >
            {activeAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} · {account.currency.code}
              </option>
            ))}
          </Select>

          {mode === 'transfer' ? (
            <Select
              label="На счёт"
              id="transaction_to_account"
              name="to_account"
              value={effectiveToAccountId}
              onChange={(event) => setToAccountId(event.target.value)}
            >
              {activeAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {account.currency.code}
                </option>
              ))}
            </Select>
          ) : (
            <Select
              label="Категория"
              id="transaction_category"
              name="category"
              value={effectiveCategoryId}
              onChange={(event) => setCategoryId(event.target.value)}
            >
              {filteredCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.icon} {category.name}
                </option>
              ))}
            </Select>
          )}
        </div>

        {goesNegative && (
          <p className="rounded-[8px] border border-warning/25 bg-warning/[0.06] px-3 py-2.5 text-xs leading-relaxed text-warning">
            Недостаточно средств: после операции баланс счёта станет{' '}
            <span className="font-medium tabular-nums">{formatMoney(balanceAfter, accountCurrency)}</span>.
            Сохранить можно — баланс уйдёт в минус.
          </p>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Дата"
            name="date"
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <Input
            label="Комментарий"
            name="note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Например, обед"
          />
        </div>

        {error && (
          <p className="rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
            {error.message}
          </p>
        )}

        <div className="mt-1 flex gap-2">
          <Button type="submit" loading={isPending} className="flex-1">
            {submitLabel}
            {submitAmount}
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            Отмена
          </Button>
        </div>
      </form>
    </Modal>
  )
}
