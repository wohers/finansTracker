import { useState } from 'react'
import type { FormEvent } from 'react'

import {
  useBudgetSummary,
  useBudgets,
  useCategories,
  useCreateBudget,
  useDeleteBudget,
  useUpdateBudget,
} from '@/shared/api/queries'
import type { Budget, BudgetStatus, Category } from '@/shared/api/types'
import { cn } from '@/shared/lib/cn'
import {
  formatMoney,
  formatMonth,
  moneyInputValue,
  moneyValue,
  shiftMonth,
  toMonthInput,
} from '@/shared/lib/format'
import { useOnlineStatus } from '@/shared/lib/useOnlineStatus'
import { Button } from '@/shared/ui/Button'
import { Card } from '@/shared/ui/Card'
import { EmptyState } from '@/shared/ui/EmptyState'
import { Icon } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'
import { Modal } from '@/shared/ui/Modal'
import { MonthSwitcher } from '@/shared/ui/MonthSwitcher'
import { PageHeader } from '@/shared/ui/PageHeader'
import { Select } from '@/shared/ui/Select'
import { PageLoader } from '@/shared/ui/Spinner'
import { Stat, StatGrid } from '@/shared/ui/Stat'
import { toast } from '@/shared/ui/toastStore'

const percentFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

const STATUS_META: Record<BudgetStatus, { bar: string; badge: string; text: string }> = {
  ok: {
    bar: 'bg-accent',
    badge: 'border-line bg-white/[0.03] text-muted',
    text: 'text-fg',
  },
  warning: {
    bar: 'bg-warning',
    badge: 'border-warning/25 bg-warning/10 text-warning',
    text: 'text-warning',
  },
  exceeded: {
    bar: 'bg-danger',
    badge: 'border-danger/25 bg-danger/10 text-danger',
    text: 'text-danger',
  },
}

function statusLabel(status: BudgetStatus, remaining: number): string {
  if (status === 'exceeded') {
    return 'Превышен'
  }
  if (status === 'warning') {
    return remaining <= 0 ? 'Лимит исчерпан' : 'Почти исчерпан'
  }
  return 'В норме'
}

function formatPercent(value: number): string {
  return `${percentFormatter.format(value)}%`
}

function plural(count: number, forms: [string, string, string]): string {
  const lastTwo = count % 100
  const last = count % 10
  if (last === 1 && lastTwo !== 11) {
    return forms[0]
  }
  if (last >= 2 && last <= 4 && (lastTwo < 10 || lastTwo >= 20)) {
    return forms[1]
  }
  return forms[2]
}

function ProgressBar({ percent, status }: { percent: number; status: BudgetStatus }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-300',
          STATUS_META[status].bar,
        )}
        style={{ width: `${Math.min(Math.max(percent, 0), 100)}%` }}
      />
    </div>
  )
}

function BudgetCard({
  budget,
  symbol,
  isOnline,
  onEdit,
  onDelete,
}: {
  budget: Budget
  symbol?: string
  isOnline: boolean
  onEdit: (budget: Budget) => void
  onDelete: (budget: Budget) => void
}) {
  const meta = STATUS_META[budget.status]
  const remaining = moneyValue(budget.remaining)
  const isOver = remaining < 0

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.02] text-[16px] leading-none">
            {budget.category.icon || <Icon name="folder" size={15} className="text-subtle" />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-fg">
              {budget.category.name}
              {budget.category.is_archived && (
                <span className="ml-1.5 text-[11px] font-normal text-subtle">(архив)</span>
              )}
            </p>
            <p className="mt-0.5 text-xs tabular-nums text-subtle">
              Лимит {formatMoney(budget.amount, { symbol })}
            </p>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <p className={cn('text-[15px] font-semibold leading-tight tabular-nums', meta.text)}>
            {formatPercent(budget.percent)}
          </p>
          <span
            className={cn(
              'mt-1 inline-block rounded-[6px] border px-1.5 py-0.5 text-[11px] font-medium',
              meta.badge,
            )}
          >
            {statusLabel(budget.status, remaining)}
          </span>
        </div>
      </div>

      <ProgressBar percent={budget.percent} status={budget.status} />

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs sm:text-[13px]">
        <span className="tabular-nums text-muted">
          Потрачено {formatMoney(budget.spent, { symbol })}
        </span>
        {isOver ? (
          <span className="tabular-nums text-danger">
            Перерасход {formatMoney(Math.abs(remaining), { symbol })}
          </span>
        ) : (
          <span className="tabular-nums text-subtle">
            Осталось {formatMoney(remaining, { symbol })}
          </span>
        )}
      </div>

      <div className="mt-auto flex items-center gap-0.5 border-t border-line pt-2.5">
        <button
          type="button"
          onClick={() => onEdit(budget)}
          disabled={!isOnline}
          title={!isOnline ? 'Нужен интернет, чтобы изменить бюджет' : undefined}
          className="rounded-[6px] px-2 py-1.5 text-xs text-muted transition-colors duration-200 hover:bg-white/[0.04] hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
        >
          Изменить лимит
        </button>
        <button
          type="button"
          onClick={() => onDelete(budget)}
          disabled={!isOnline}
          title={!isOnline ? 'Нужен интернет, чтобы удалить бюджет' : 'Удалить бюджет'}
          className="ml-auto rounded-[6px] px-2 py-1.5 text-xs text-danger/90 transition-colors duration-200 hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
        >
          Удалить
        </button>
      </div>
    </Card>
  )
}

export function BudgetsPage() {
  const isOnline = useOnlineStatus()
  const currentMonth = toMonthInput()
  const [month, setMonth] = useState(currentMonth)

  const { data: budgets, isLoading: budgetsLoading, error: budgetsError } = useBudgets(month)
  const { data: summary, isLoading: summaryLoading, error: summaryError } =
    useBudgetSummary(month)
  const { data: categories } = useCategories()

  const createBudget = useCreateBudget()
  const updateBudget = useUpdateBudget()
  const deleteBudget = useDeleteBudget()

  const [isEditorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<Budget | null>(null)
  const [categoryId, setCategoryId] = useState('')
  const [amount, setAmount] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Budget | null>(null)

  const symbol = summary?.base_currency?.symbol
  const nextDisabled = month >= currentMonth
  const loading = (budgetsLoading || summaryLoading) && !budgets && !summary
  const error = (!budgets && budgetsError) || (!summary && summaryError)

  const budgetedIds = new Set((budgets ?? []).map((budget) => budget.category.id))
  const availableCategories = (categories ?? []).filter(
    (category) =>
      category.kind === 'expense' && !category.is_archived && !budgetedIds.has(category.id),
  )

  const openCreate = (presetCategoryId?: number) => {
    createBudget.reset()
    updateBudget.reset()
    setEditing(null)
    setCategoryId(presetCategoryId ? String(presetCategoryId) : '')
    setAmount('')
    setEditorOpen(true)
  }

  const openEdit = (budget: Budget) => {
    createBudget.reset()
    updateBudget.reset()
    setEditing(budget)
    setCategoryId(String(budget.category.id))
    setAmount(moneyInputValue(budget.amount))
    setEditorOpen(true)
  }

  const closeEditor = () => {
    setEditorOpen(false)
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const parsed = Number(amount.replace(',', '.'))
    if (!Number.isFinite(parsed) || parsed <= 0) {
      toast('Введите лимит больше нуля', 'error')
      return
    }
    const normalized = Math.round(parsed * 100) / 100

    if (editing) {
      updateBudget.mutate(
        { id: editing.id, input: { amount: normalized } },
        {
          onSuccess: () => {
            toast('Лимит обновлён')
            closeEditor()
          },
          onError: (mutationError) => toast(mutationError.message, 'error'),
        },
      )
      return
    }

    if (!categoryId) {
      toast('Выберите категорию расходов', 'error')
      return
    }

    createBudget.mutate(
      { category_id: Number(categoryId), amount: normalized },
      {
        onSuccess: () => {
          toast('Бюджет создан')
          closeEditor()
        },
        onError: (mutationError) => toast(mutationError.message, 'error'),
      },
    )
  }

  const handleDelete = () => {
    if (!deleteTarget) {
      return
    }
    deleteBudget.mutate(deleteTarget.id, {
      onSuccess: () => {
        toast('Бюджет удалён')
        setDeleteTarget(null)
      },
      onError: (mutationError) => toast(mutationError.message, 'error'),
    })
  }

  if (loading) {
    return <PageLoader />
  }

  if (error) {
    return (
      <Card>
        <p className="text-[13px] text-danger">
          Не удалось загрузить бюджеты: {error.message}
        </p>
      </Card>
    )
  }

  if (!budgets || !summary) {
    return null
  }

  const hasBudgets = budgets.length > 0
  const summaryRemaining = moneyValue(summary.remaining)
  const summaryOver = summaryRemaining < 0
  const exceededNote =
    summary.exceeded_count > 0
      ? `Лимит превышен: ${summary.exceeded_count} ${plural(summary.exceeded_count, [
          'бюджет',
          'бюджета',
          'бюджетов',
        ])}`
      : null
  const warningNote =
    summary.warning_count > 0
      ? `Почти исчерпан: ${summary.warning_count} ${plural(summary.warning_count, [
          'бюджет',
          'бюджета',
          'бюджетов',
        ])}`
      : null
  const mutationError = editing ? updateBudget.error : createBudget.error
  const isSaving = editing ? updateBudget.isPending : createBudget.isPending
  const selectedCategory: Category | undefined = categories?.find(
    (category) => category.id === Number(categoryId),
  )
  const canOpenEditor = isOnline
  const editorHasChoices = editing !== null || availableCategories.length > 0

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Бюджеты"
        description="Месячные лимиты по категориям и контроль перерасхода"
      >
        <MonthSwitcher
          label={formatMonth(month)}
          onPrev={() => setMonth((value) => shiftMonth(value, -1))}
          onNext={() => setMonth((value) => shiftMonth(value, 1))}
          nextDisabled={nextDisabled}
        />
        <Button
          onClick={() => openCreate()}
          disabled={!canOpenEditor}
          title={!canOpenEditor ? 'Нужен интернет, чтобы создать бюджет' : undefined}
        >
          <Icon name="plus" size={14} />
          Бюджет
        </Button>
      </PageHeader>

      {month !== currentMonth && (
        <p className="text-xs text-subtle">
          Показаны траты за выбранный месяц ({formatMonth(month)}). Лимиты действуют на
          каждый месяц.
        </p>
      )}

      {hasBudgets && (
        <>
          <StatGrid className="grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Общий бюджет"
              value={formatMoney(summary.total_budget, { symbol })}
              hint={`${summary.budgets_count} ${plural(summary.budgets_count, [
                'категория',
                'категории',
                'категорий',
              ])} с лимитом`}
            />
            <Stat
              label="Потрачено"
              value={formatMoney(summary.total_spent, { symbol })}
              hint="Только по категориям с бюджетом"
            />
            <Stat
              label={summaryOver ? 'Перерасход' : 'Осталось'}
              value={formatMoney(Math.abs(summaryRemaining), { symbol })}
              tone={summaryOver ? 'text-danger' : 'text-fg'}
              hint={
                summaryOver
                  ? 'Суммарно по всем бюджетам'
                  : 'Свободный остаток по бюджетам'
              }
            />
            <Stat
              label="Использовано"
              value={formatPercent(summary.percent)}
              tone={
                summary.status === 'exceeded'
                  ? 'text-danger'
                  : summary.status === 'warning'
                    ? 'text-warning'
                    : 'text-fg'
              }
              hint="Доля потраченного от общего бюджета"
            >
              <div className="mt-2">
                <ProgressBar percent={summary.percent} status={summary.status} />
              </div>
            </Stat>
          </StatGrid>

          {(exceededNote || warningNote) && (
            <div
              className={cn(
                'flex items-start gap-2.5 rounded-[10px] border px-4 py-3',
                summary.exceeded_count > 0
                  ? 'border-danger/25 bg-danger/[0.05]'
                  : 'border-warning/25 bg-warning/[0.05]',
              )}
            >
              <Icon
                name="alert"
                size={15}
                className={cn(
                  'mt-0.5',
                  summary.exceeded_count > 0 ? 'text-danger' : 'text-warning',
                )}
              />
              <p
                className={cn(
                  'text-[13px] tabular-nums',
                  summary.exceeded_count > 0 ? 'text-danger' : 'text-warning',
                )}
              >
                {[exceededNote, warningNote].filter(Boolean).join(' · ')}
              </p>
            </div>
          )}
        </>
      )}

      {hasBudgets ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {budgets.map((budget) => (
            <BudgetCard
              key={budget.id}
              budget={budget}
              symbol={symbol}
              isOnline={isOnline}
              onEdit={openEdit}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon="budgets"
          title="Бюджеты не заданы"
          description="Задайте месячный лимит для категорий расходов — увидите, сколько осталось и где перерасход."
          action={
            <Button
              size="sm"
              onClick={() => openCreate()}
              disabled={!canOpenEditor}
              title={!canOpenEditor ? 'Нужен интернет, чтобы создать бюджет' : undefined}
            >
              Добавить бюджет
            </Button>
          }
        />
      )}

      {summary.unbudgeted.length > 0 && (
        <Card className="p-4 sm:p-5">
          <div className="mb-3">
            <h2 className="text-[13px] font-medium text-fg">Расходы без бюджета</h2>
            <p className="mt-0.5 text-xs text-subtle">
              По этим категориям в выбранном месяце были траты, но лимит не задан.
            </p>
          </div>
          <div className="flex flex-col divide-y divide-line/70">
            {summary.unbudgeted.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] border border-line bg-white/[0.02] text-[14px] leading-none">
                    {item.icon || <Icon name="folder" size={14} className="text-subtle" />}
                  </span>
                  <span className="truncate text-[13px] text-fg">
                    {item.name}
                    {item.is_archived && (
                      <span className="ml-1.5 text-[11px] text-subtle">(архив)</span>
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[13px] tabular-nums text-muted">
                    {formatMoney(item.total, { symbol })}
                  </span>
                  <button
                    type="button"
                    onClick={() => openCreate(item.id)}
                    disabled={!isOnline || item.is_archived}
                    title={
                      item.is_archived
                        ? 'Категория в архиве — бюджет можно задать только для активной категории'
                        : !isOnline
                          ? 'Нужен интернет, чтобы создать бюджет'
                          : undefined
                    }
                    className="h-7 rounded-[6px] border border-line px-2.5 text-xs text-fg transition-colors duration-200 hover:border-line-strong hover:bg-white/[0.04] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Задать бюджет
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Modal
        open={isEditorOpen}
        onClose={closeEditor}
        title={editing ? 'Изменить бюджет' : 'Новый бюджет'}
        description={
          editing
            ? 'Новый лимит применяется ко всем месяцам'
            : 'Лимит расходов на месяц по выбранной категории'
        }
      >
        {!editorHasChoices ? (
          <div className="flex flex-col gap-4">
            <p className="text-[13px] leading-relaxed text-muted">
              Все активные категории расходов уже с бюджетами. Создайте новую категорию
              или верните категорию из архива — тогда для неё можно будет задать лимит.
            </p>
            <Button type="button" variant="secondary" onClick={closeEditor}>
              Понятно
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {editing ? (
              <div className="flex items-center gap-2.5 rounded-[8px] border border-line bg-white/[0.02] p-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.02] text-[16px] leading-none">
                  {editing.category.icon || (
                    <Icon name="folder" size={15} className="text-subtle" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-fg">
                    {editing.category.name}
                  </p>
                  <p className="mt-0.5 text-xs text-subtle">
                    Категория расходов{editing.category.is_archived ? ' · в архиве' : ''}
                  </p>
                </div>
              </div>
            ) : (
              <Select
                label="Категория"
                name="budget_category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="">Выберите категорию расходов</option>
                {availableCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.icon} {category.name}
                  </option>
                ))}
              </Select>
            )}

            <Input
              label="Лимит на месяц"
              name="budget_amount"
              type="number"
              inputMode="decimal"
              required
              autoFocus
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="Например, 30000"
              hint={
                summary.base_currency
                  ? `Сумма в ${summary.base_currency.code} (${summary.base_currency.symbol}) — валюте профиля`
                  : 'Сумма в валюте профиля'
              }
            />

            {selectedCategory && !editing && (
              <p className="-mt-2 text-xs text-subtle">
                {selectedCategory.icon} {selectedCategory.name} · лимит будет применяться к
                каждому месяцу
              </p>
            )}

            {mutationError && (
              <p className="rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
                {mutationError.message}
              </p>
            )}

            <div className="mt-1 flex gap-2">
              <Button
                type="submit"
                loading={isSaving}
                disabled={!isOnline || (!editing && !categoryId)}
                className="flex-1"
              >
                {editing ? 'Сохранить' : 'Создать'}
              </Button>
              <Button type="button" variant="secondary" onClick={closeEditor}>
                Отмена
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Удалить бюджет?"
      >
        <p className="text-[13px] text-fg">
          Бюджет для категории «{deleteTarget?.category.name}» будет удалён.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-subtle">
          Операции и история останутся без изменений — лимит просто перестанет
          отслеживаться.
        </p>

        {deleteBudget.error && (
          <p className="mt-3 rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
            {deleteBudget.error.message}
          </p>
        )}

        <div className="mt-4 flex gap-2">
          <Button
            variant="danger"
            loading={deleteBudget.isPending}
            onClick={handleDelete}
            className="flex-1"
          >
            Удалить
          </Button>
          <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>
            Отмена
          </Button>
        </div>
      </Modal>
    </div>
  )
}
