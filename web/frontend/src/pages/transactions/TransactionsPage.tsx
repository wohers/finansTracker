import { useDeferredValue, useState } from 'react'

import { TransactionRow } from '@/entities/transaction/TransactionRow'
import { ImportCsvModal } from '@/features/transactions/ImportCsvModal'
import { TransactionModal, type TransactionMode } from '@/features/transactions/TransactionModal'
import {
  downloadTransactionsCsv,
  useAccounts,
  useCategories,
  useDeleteTransaction,
  useTransactions,
} from '@/shared/api/queries'
import type { Transaction, TransactionFilters } from '@/shared/api/types'
import { cn } from '@/shared/lib/cn'
import {
  daysAgo,
  monthRange,
  shiftMonth,
  toLocalDateInput,
  toMonthInput,
} from '@/shared/lib/format'
import { useOnlineStatus } from '@/shared/lib/useOnlineStatus'
import { Button } from '@/shared/ui/Button'
import { Card } from '@/shared/ui/Card'
import { EmptyState } from '@/shared/ui/EmptyState'
import { Icon } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'
import { PageHeader } from '@/shared/ui/PageHeader'
import { Select } from '@/shared/ui/Select'
import { PageLoader } from '@/shared/ui/Spinner'
import { toast } from '@/shared/ui/toastStore'
import { ExpenseChart } from '@/widgets/expenses-chart/ExpenseChart'

const kindTabs: Array<{ value: TransactionFilters['kind']; label: string }> = [
  { value: '', label: 'Все' },
  { value: 'expense', label: 'Расходы' },
  { value: 'income', label: 'Доходы' },
  { value: 'transfer', label: 'Переводы' },
]

type PeriodPreset = 'all' | 'this-month' | 'prev-month' | '7d' | '30d' | 'custom'

const periodPresets: Array<{ value: PeriodPreset; label: string }> = [
  { value: 'all', label: 'Всё время' },
  { value: 'this-month', label: 'Этот месяц' },
  { value: 'prev-month', label: 'Прошлый месяц' },
  { value: '7d', label: '7 дней' },
  { value: '30d', label: '30 дней' },
  { value: 'custom', label: 'Период' },
]

function presetRange(preset: PeriodPreset): { from: string; to: string } | null {
  const currentMonth = toMonthInput()

  switch (preset) {
    case 'this-month':
      return monthRange(currentMonth)
    case 'prev-month':
      return monthRange(shiftMonth(currentMonth, -1))
    case '7d':
      return { from: daysAgo(6), to: toLocalDateInput() }
    case '30d':
      return { from: daysAgo(29), to: toLocalDateInput() }
    default:
      return null
  }
}

export function TransactionsPage() {
  const [page, setPage] = useState(1)
  const [kind, setKind] = useState<TransactionFilters['kind']>('')
  const [accountId, setAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [search, setSearch] = useState('')
  const [period, setPeriod] = useState<PeriodPreset>('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [modalMode, setModalMode] = useState<TransactionMode | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const deferredSearch = useDeferredValue(search)
  const isOnline = useOnlineStatus()
  const { data: accounts } = useAccounts()
  const { data: allCategories } = useCategories()
  const { data, isLoading, error } = useTransactions({
    page,
    kind,
    account: accountId ? Number(accountId) : '',
    category: categoryId ? Number(categoryId) : '',
    search: deferredSearch,
    date_from: dateFrom,
    date_to: dateTo,
  })
  const deleteTransaction = useDeleteTransaction()

  const categoryKind = kind === 'income' || kind === 'expense' ? kind : null
  const categories = allCategories?.filter((category) => {
    if (kind === 'transfer') {
      return false
    }
    return !categoryKind || category.kind === categoryKind
  })

  const periodInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo)
  const hasActiveFilters = Boolean(
    kind || accountId || categoryId || search || dateFrom || dateTo,
  )

  const handleKindChange = (next: TransactionFilters['kind']) => {
    setKind(next)
    setCategoryId('')
    setPage(1)
  }

  const handlePresetChange = (next: PeriodPreset) => {
    setPeriod(next)
    setPage(1)

    if (next === 'custom') {
      return
    }

    const range = presetRange(next)
    setDateFrom(range?.from ?? '')
    setDateTo(range?.to ?? '')
  }

  const handleDateChange = (side: 'from' | 'to', value: string) => {
    setPeriod('custom')
    setPage(1)
    if (side === 'from') {
      setDateFrom(value)
    } else {
      setDateTo(value)
    }
  }

  const resetFilters = () => {
    setKind('')
    setAccountId('')
    setCategoryId('')
    setSearch('')
    setPeriod('all')
    setDateFrom('')
    setDateTo('')
    setPage(1)
  }

  const handleDelete = (transaction: Transaction) => {
    if (!isOnline) {
      toast('Нужен интернет, чтобы удалить операцию', 'error')
      return
    }

    const message = transaction.transfer_id
      ? 'Удалить перевод? Будут удалены обе части.'
      : 'Удалить операцию?'
    if (!window.confirm(message)) {
      return
    }

    deleteTransaction.mutate(transaction.id, {
      onSuccess: () => toast('Операция удалена'),
      onError: (error) => toast(error.message, 'error'),
    })
  }

  const handleExport = async () => {
    if (!isOnline) {
      toast('Нужен интернет, чтобы выгрузить операции', 'error')
      return
    }
    if (periodInvalid) {
      toast('Дата начала позже даты окончания — измените диапазон', 'error')
      return
    }

    setExporting(true)
    try {
      const { blob, filename } = await downloadTransactionsCsv({
        kind,
        account: accountId ? Number(accountId) : '',
        category: categoryId ? Number(categoryId) : '',
        search: deferredSearch,
        date_from: dateFrom,
        date_to: dateTo,
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename ?? `operations-${toLocalDateInput()}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast('Файл с операциями выгружен')
    } catch (exportError) {
      toast(
        exportError instanceof Error
          ? exportError.message
          : 'Не удалось выгрузить операции',
        'error',
      )
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Операции"
        description={data ? `Всего записей: ${data.count}` : 'История доходов и расходов'}
      >
        <Button
          variant="secondary"
          onClick={() => setImportOpen(true)}
          disabled={!isOnline}
          aria-label="Импорт операций из CSV"
          title={
            !isOnline
              ? 'Нужен интернет, чтобы импортировать операции'
              : 'Импорт операций из CSV'
          }
          className="px-3"
        >
          <Icon name="upload" size={14} />
          <span className="hidden sm:inline">Импорт</span>
        </Button>
        <Button
          variant="secondary"
          onClick={handleExport}
          loading={exporting}
          disabled={!isOnline || periodInvalid}
          aria-label="Экспорт операций в CSV"
          title={
            !isOnline
              ? 'Нужен интернет, чтобы выгрузить операции'
              : periodInvalid
                ? 'Исправьте период, чтобы выгрузить операции'
                : 'Экспорт операций в CSV с учётом фильтров'
          }
          className="px-3"
        >
          <Icon name="download" size={14} />
          <span className="hidden sm:inline">Экспорт</span>
        </Button>
        <Button
          variant="secondary"
          onClick={() => setModalMode('transfer')}
          disabled={!isOnline}
          aria-label="Перевод между счетами"
          title={
            !isOnline ? 'Нужен интернет, чтобы сделать перевод' : 'Перевод между счетами'
          }
          className="px-3"
        >
          <Icon name="transfer" size={14} />
          <span className="hidden sm:inline">Перевод</span>
        </Button>
        <Button
          onClick={() => setModalMode('expense')}
          disabled={!isOnline}
          title={!isOnline ? 'Нужен интернет, чтобы добавить операцию' : undefined}
        >
          <Icon name="plus" size={14} />
          Операция
        </Button>
      </PageHeader>

      <Card className="p-4">
        <div className="flex flex-col gap-4">
          <div className="flex w-full gap-0.5 rounded-[8px] border border-line bg-canvas p-0.5 sm:inline-flex sm:w-auto sm:self-start">
            {kindTabs.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => handleKindChange(tab.value)}
                className={cn(
                  'h-8 flex-1 rounded-[6px] px-1 text-[13px] transition-colors duration-200 sm:flex-none sm:px-3',
                  kind === tab.value
                    ? 'bg-white/[0.07] font-medium text-fg'
                    : 'text-muted hover:text-fg',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Input
              name="search"
              placeholder="Поиск по комментарию, получателю, категории"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
            />
            <Select
              name="account"
              value={accountId}
              onChange={(event) => {
                setAccountId(event.target.value)
                setPage(1)
              }}
            >
              <option value="">Все счета</option>
              {accounts?.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name} · {account.currency.code}
                  {account.is_archived ? ' (архив)' : ''}
                </option>
              ))}
            </Select>
            <Select
              name="category"
              value={categoryId}
              disabled={kind === 'transfer'}
              title={kind === 'transfer' ? 'У переводов нет категорий' : undefined}
              onChange={(event) => {
                setCategoryId(event.target.value)
                setPage(1)
              }}
            >
              <option value="">
                {kind === 'transfer' ? 'У переводов нет категорий' : 'Все категории'}
              </option>
              {categories?.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.icon} {category.name}
                  {category.is_archived ? ' (архив)' : ''}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                Период
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs text-muted transition-colors duration-200 hover:text-fg"
                >
                  Сбросить фильтры
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {periodPresets.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => handlePresetChange(preset.value)}
                  className={cn(
                    'h-7 rounded-[6px] border px-2.5 text-xs transition-colors duration-200',
                    period === preset.value
                      ? 'border-line-strong bg-white/[0.06] font-medium text-fg'
                      : 'border-transparent text-muted hover:border-line hover:text-fg',
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
              <Input
                label="С"
                name="date_from"
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(event) => handleDateChange('from', event.target.value)}
              />
              <Input
                label="По"
                name="date_to"
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(event) => handleDateChange('to', event.target.value)}
              />
            </div>
            {periodInvalid && (
              <p className="text-xs text-danger">
                Дата начала позже даты окончания — измените диапазон.
              </p>
            )}
          </div>
        </div>
      </Card>

      <ExpenseChart
        accountId={accountId ? Number(accountId) : ''}
        categoryId={categoryId ? Number(categoryId) : ''}
      />

      {isLoading ? (
        <PageLoader />
      ) : error ? (
        <Card>
          <p className="text-[13px] text-danger">Не удалось загрузить операции: {error.message}</p>
        </Card>
      ) : !data || data.results.length === 0 ? (
        <EmptyState
          icon="receipt"
          title="Операций не найдено"
          description="Измените фильтры или добавьте новую операцию."
          action={
            <Button
              size="sm"
              onClick={() => setModalMode('expense')}
              disabled={!isOnline}
              title={!isOnline ? 'Нужен интернет, чтобы добавить операцию' : undefined}
            >
              Добавить операцию
            </Button>
          }
        />
      ) : (
        <Card className="p-2">
          <div className="flex flex-col divide-y divide-line/70">
            {data.results.map((transaction) => (
              <TransactionRow
                key={transaction.id}
                transaction={transaction}
                onDelete={handleDelete}
                deleting={
                  deleteTransaction.isPending &&
                  deleteTransaction.variables === transaction.id
                }
              />
            ))}
          </div>
        </Card>
      )}

      {data && (data.next || data.previous) && (
        <div className="flex items-center justify-between">
          <Button
            variant="secondary"
            size="sm"
            disabled={!data.previous}
            onClick={() => setPage((value) => Math.max(value - 1, 1))}
          >
            <Icon name="arrowLeft" size={14} />
            Назад
          </Button>
          <span className="text-xs tabular-nums text-subtle">Страница {page}</span>
          <Button
            variant="secondary"
            size="sm"
            disabled={!data.next}
            onClick={() => setPage((value) => value + 1)}
          >
            Вперёд
            <Icon name="arrowRight" size={14} />
          </Button>
        </div>
      )}

      <TransactionModal
        open={modalMode !== null}
        initialMode={modalMode ?? 'expense'}
        onClose={() => setModalMode(null)}
      />

      {importOpen && <ImportCsvModal onClose={() => setImportOpen(false)} />}
    </div>
  )
}
