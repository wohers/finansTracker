import { useState } from 'react'

import {
  useAccounts,
  useAnalytics,
  useCategories,
  usePeriodReport,
} from '@/shared/api/queries'
import type { MonthlyReportCategory } from '@/shared/api/types'
import { cn } from '@/shared/lib/cn'
import {
  daysAgo,
  formatMoney,
  formatMonth,
  moneyValue,
  monthRange,
  shiftMonth,
  toLocalDateInput,
  toMonthInput,
} from '@/shared/lib/format'
import { Card } from '@/shared/ui/Card'
import { EmptyState } from '@/shared/ui/EmptyState'
import { Icon } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'
import { MonthSwitcher } from '@/shared/ui/MonthSwitcher'
import { PageHeader } from '@/shared/ui/PageHeader'
import { Select } from '@/shared/ui/Select'
import { PageLoader } from '@/shared/ui/Spinner'
import { Stat, StatGrid } from '@/shared/ui/Stat'
import { DailyChart, TrendChart } from '@/widgets/analytics/AnalyticsCharts'

type PeriodPreset = 'this-month' | 'prev-month' | '7d' | '30d' | 'custom'
type ReportKind = '' | 'income' | 'expense'

const periodPresets: Array<{ value: PeriodPreset; label: string }> = [
  { value: 'this-month', label: 'Этот месяц' },
  { value: 'prev-month', label: 'Прошлый месяц' },
  { value: '7d', label: '7 дней' },
  { value: '30d', label: '30 дней' },
  { value: 'custom', label: 'Свой период' },
]

const trendRanges = [3, 6, 12] as const

const reportKindTabs: Array<{ value: ReportKind; label: string }> = [
  { value: '', label: 'Все' },
  { value: 'expense', label: 'Расходы' },
  { value: 'income', label: 'Доходы' },
]

const percentFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })

const dayFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

function formatPercent(value: number): string {
  return `${percentFormatter.format(Math.abs(value))}%`
}

function parseLocalDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

function formatDay(value: string): string {
  return dayFormatter.format(parseLocalDate(value)).replace(' г.', '')
}

function periodPresetRange(preset: PeriodPreset): { from: string; to: string } | null {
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

function ChangeBadge({
  percent,
  invert = false,
}: {
  percent: number | null
  invert?: boolean
}) {
  if (percent === null) {
    return <span className="text-xs text-faint">—</span>
  }

  const isPositive = percent > 0
  const isNeutral = percent === 0
  const isGood = invert ? !isPositive : isPositive
  const tone = isNeutral
    ? 'border-line bg-white/[0.03] text-muted'
    : isGood
      ? 'border-success/25 bg-success/10 text-success'
      : 'border-danger/25 bg-danger/10 text-danger'

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[6px] border px-1.5 py-0.5 text-[11px] font-medium tabular-nums',
        tone,
      )}
    >
      {isPositive ? (
        <Icon name="arrowUp" size={11} />
      ) : percent < 0 ? (
        <Icon name="arrowDown" size={11} />
      ) : null}
      {formatPercent(percent)}
    </span>
  )
}

function MetricCard({
  label,
  value,
  tone,
  percent,
  invert = false,
  comparison,
  hint,
}: {
  label: string
  value: string
  tone?: string
  percent?: number | null
  invert?: boolean
  comparison?: string
  hint?: string
}) {
  return (
    <Stat label={label} value={value} tone={tone} hint={hint}>
      {percent !== undefined && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <ChangeBadge percent={percent} invert={invert} />
          {comparison && <span className="text-[11px] text-subtle">{comparison}</span>}
        </div>
      )}
    </Stat>
  )
}

function CategoryList({
  rows,
  total,
  symbol,
  emptyText,
}: {
  rows: MonthlyReportCategory[]
  total: number
  symbol?: string
  emptyText: string
}) {
  if (rows.length === 0) {
    return <p className="text-[13px] text-subtle">{emptyText}</p>
  }

  const maxValue = Math.max(...rows.map((row) => moneyValue(row.total)), 1)
  const totalValue = total || rows.reduce((sum, row) => sum + moneyValue(row.total), 0)

  return (
    <div className="flex flex-col gap-3">
      {rows.map((row) => {
        const value = moneyValue(row.total)
        const share = totalValue > 0 ? (value / totalValue) * 100 : 0

        return (
          <div key={`${row.kind}-${row.id}`}>
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[13px]">
              <span className="min-w-0 truncate text-fg">
                <span className="mr-1.5">{row.icon}</span>
                {row.name}
              </span>
              <span className="shrink-0 tabular-nums text-muted">
                {formatMoney(row.total, { symbol })}
                <span className="ml-2 text-xs text-subtle">{share.toFixed(0)}%</span>
              </span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full opacity-90"
                style={{
                  width: `${Math.max((value / maxValue) * 100, 3)}%`,
                  backgroundColor: row.color,
                }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function PeriodReportPanel({ symbol }: { symbol?: string }) {
  const initialRange = monthRange(toMonthInput())
  const [preset, setPreset] = useState<PeriodPreset>('this-month')
  const [dateFrom, setDateFrom] = useState(initialRange.from)
  const [dateTo, setDateTo] = useState(initialRange.to)
  const [kind, setKind] = useState<ReportKind>('')
  const [accountId, setAccountId] = useState('')
  const [categoryId, setCategoryId] = useState('')

  const { data: accounts } = useAccounts()
  const { data: allCategories } = useCategories()
  const rangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo)

  const { data: report, isLoading, error } = usePeriodReport({
    date_from: dateFrom,
    date_to: dateTo,
    kind,
    account: accountId ? Number(accountId) : '',
    category: categoryId ? Number(categoryId) : '',
  })

  const categories = allCategories?.filter((category) => !kind || category.kind === kind)
  const hasFilters = Boolean(kind || accountId || categoryId)

  const handlePreset = (next: PeriodPreset) => {
    setPreset(next)
    if (next === 'custom') {
      return
    }
    const range = periodPresetRange(next)
    if (range) {
      setDateFrom(range.from)
      setDateTo(range.to)
    }
  }

  const handleDateChange = (side: 'from' | 'to', value: string) => {
    setPreset('custom')
    if (side === 'from') {
      setDateFrom(value)
    } else {
      setDateTo(value)
    }
  }

  const handleKindChange = (next: ReportKind) => {
    setKind(next)
    setCategoryId('')
  }

  const resetFilters = () => {
    setKind('')
    setAccountId('')
    setCategoryId('')
  }

  const expenseRows = report?.by_category.filter((row) => row.kind === 'expense') ?? []
  const incomeRows = report?.by_category.filter((row) => row.kind === 'income') ?? []

  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-4">
        <h2 className="text-[13px] font-medium text-fg">Отчёт за период</h2>
        <p className="mt-0.5 text-xs leading-relaxed text-subtle">
          Произвольные даты, фильтры по счёту и категории, сравнение с предыдущим отрезком
          такой же длины.
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-1.5">
          {periodPresets.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => handlePreset(item.value)}
              className={cn(
                'h-7 rounded-[6px] border px-2.5 text-xs transition-colors duration-200',
                preset === item.value
                  ? 'border-line-strong bg-white/[0.06] font-medium text-fg'
                  : 'border-transparent text-muted hover:border-line hover:text-fg',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
          <Input
            label="С"
            name="period_from"
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(event) => handleDateChange('from', event.target.value)}
          />
          <Input
            label="По"
            name="period_to"
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(event) => handleDateChange('to', event.target.value)}
          />
        </div>

        {rangeInvalid && (
          <p className="text-xs text-danger">
            Дата начала позже даты окончания — измените диапазон.
          </p>
        )}

        <div className="flex w-full gap-0.5 rounded-[8px] border border-line bg-canvas p-0.5 sm:inline-flex sm:w-auto sm:self-start">
          {reportKindTabs.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => handleKindChange(tab.value)}
              className={cn(
                'h-8 flex-1 rounded-[6px] px-3 text-xs transition-colors duration-200 sm:flex-none',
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
          <Select
            name="period_account"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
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
            name="period_category"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">Все категории</option>
            {categories?.map((category) => (
              <option key={category.id} value={category.id}>
                {category.icon} {category.name}
                {category.is_archived ? ' (архив)' : ''}
              </option>
            ))}
          </Select>
          <div className="flex items-center sm:col-span-2 lg:col-span-1 lg:justify-end">
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs text-muted transition-colors duration-200 hover:text-fg"
              >
                Сбросить фильтры
              </button>
            )}
          </div>
        </div>

        {rangeInvalid ? null : isLoading && !report ? (
          <PageLoader />
        ) : error ? (
          <p className="text-[13px] text-danger">
            Не удалось построить отчёт: {error.message}
          </p>
        ) : report ? (
          <div className="flex flex-col gap-4 border-t border-line pt-4">
            {report.previous && (
              <p className="text-xs text-subtle">
                Сравнение с предыдущим периодом:{' '}
                {formatDay(report.previous.date_from)} – {formatDay(report.previous.date_to)}
              </p>
            )}

            <StatGrid className="grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label="Доходы"
                value={formatMoney(report.income, { symbol })}
                percent={report.previous ? report.change.income_percent : undefined}
                comparison={report.previous ? 'к пред. периоду' : undefined}
              />
              <MetricCard
                label="Расходы"
                value={formatMoney(report.expense, { symbol })}
                percent={report.previous ? report.change.expense_percent : undefined}
                invert
                comparison={report.previous ? 'к пред. периоду' : undefined}
              />
              <MetricCard
                label="Чистый поток"
                value={formatMoney(report.net, { symbol })}
                tone={moneyValue(report.net) < 0 ? 'text-danger' : 'text-fg'}
                percent={report.previous ? report.change.net_percent : undefined}
                comparison={report.previous ? 'к пред. периоду' : undefined}
              />
              <MetricCard
                label="Операций"
                value={String(report.transactions_count)}
                hint="Доходы и расходы, без переводов"
              />
            </StatGrid>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div>
                <h3 className="mb-3 text-xs font-medium text-muted">Расходы по категориям</h3>
                <CategoryList
                  rows={expenseRows}
                  total={moneyValue(report.expense)}
                  symbol={symbol}
                  emptyText="За выбранный период расходов нет."
                />
              </div>
              <div>
                <h3 className="mb-3 text-xs font-medium text-muted">Доходы по категориям</h3>
                <CategoryList
                  rows={incomeRows}
                  total={moneyValue(report.income)}
                  symbol={symbol}
                  emptyText="За выбранный период доходов нет."
                />
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  )
}

export function AnalyticsPage() {
  const currentMonth = toMonthInput()
  const [month, setMonth] = useState(currentMonth)
  const [months, setMonths] = useState<number>(6)
  const { data, isLoading, error } = useAnalytics(month, months)

  if (isLoading && !data) {
    return <PageLoader />
  }

  if (error && !data) {
    return (
      <Card>
        <p className="text-[13px] text-danger">
          Не удалось загрузить аналитику: {error.message}
        </p>
      </Card>
    )
  }

  if (!data) {
    return null
  }

  const symbol = data.base_currency?.symbol
  const { current, previous, change } = data
  const isCurrentMonth = data.month === currentMonth
  const nextDisabled = month >= currentMonth
  const expenseRows = data.by_category.filter((row) => row.kind === 'expense')
  const incomeRows = data.by_category.filter((row) => row.kind === 'income')
  const previousHint = (value: number | string | null | undefined) =>
    `В прошлом месяце: ${formatMoney(value, { symbol })}`

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Аналитика" description="Тренды, структура трат и сравнение периодов">
        <MonthSwitcher
          label={formatMonth(data.month)}
          onPrev={() => setMonth((value) => shiftMonth(value, -1))}
          onNext={() => setMonth((value) => shiftMonth(value, 1))}
          nextDisabled={nextDisabled}
        />
      </PageHeader>

      <StatGrid className="grid-cols-1 sm:grid-cols-3">
        <MetricCard
          label="Доходы за месяц"
          value={formatMoney(current.income, { symbol })}
          percent={change.income_percent}
          comparison="к прошлому месяцу"
          hint={previousHint(previous.income)}
        />
        <MetricCard
          label="Расходы за месяц"
          value={formatMoney(current.expense, { symbol })}
          percent={change.expense_percent}
          invert
          comparison="к прошлому месяцу"
          hint={previousHint(previous.expense)}
        />
        <MetricCard
          label="Чистый поток"
          value={formatMoney(current.net, { symbol })}
          tone={moneyValue(current.net) < 0 ? 'text-danger' : 'text-fg'}
          percent={change.net_percent}
          comparison="к прошлому месяцу"
          hint={previousHint(previous.net)}
        />
      </StatGrid>

      <StatGrid className="grid-cols-1 sm:grid-cols-3">
        <MetricCard
          label="В среднем в день"
          value={formatMoney(current.avg_daily_expense, { symbol })}
          hint={`За ${current.days_counted} из ${current.days_in_month} дн. месяца`}
        />
        <MetricCard
          label="Прогноз расходов"
          value={formatMoney(current.forecast_expense, { symbol })}
          hint={
            isCurrentMonth
              ? 'При текущем темпе до конца месяца'
              : 'Оценка по среднему дневному расходу'
          }
        />
        <MetricCard
          label="Операций за месяц"
          value={String(current.transactions_count)}
          hint="Доходы и расходы, без переводов"
        />
      </StatGrid>

      <Card>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-medium text-fg">Динамика по месяцам</h2>
            <p className="mt-0.5 text-xs text-subtle">
              Доходы и расходы за последние {months} мес.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[#717ce2]" />
                Доходы
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[#71717a]" />
                Расходы
              </span>
            </div>
            <div className="flex gap-0.5 rounded-[8px] border border-line bg-canvas p-0.5">
              {trendRanges.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setMonths(value)}
                  className={cn(
                    'h-7 rounded-[6px] px-2.5 text-xs transition-colors duration-200',
                    months === value
                      ? 'bg-white/[0.07] font-medium text-fg'
                      : 'text-muted hover:text-fg',
                  )}
                >
                  {value} мес.
                </button>
              ))}
            </div>
          </div>
        </div>
        <TrendChart points={data.trend} />
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[13px] font-medium text-fg">Расходы по дням</h2>
            <span className="text-xs tabular-nums text-subtle">
              {formatMonth(data.month)} · пунктир — средний дневной расход
            </span>
          </div>
          <DailyChart
            points={data.daily_expense}
            average={moneyValue(current.avg_daily_expense)}
          />
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-medium text-fg">По счетам</h2>
            <span className="text-xs tabular-nums text-subtle">{formatMonth(data.month)}</span>
          </div>
          {data.by_account.length === 0 ? (
            <EmptyState
              icon="accounts"
              title="Нет операций"
              description="За этот месяц по счетам ещё не было доходов и расходов."
              className="border-0 px-0 py-6"
            />
          ) : (
            <div className="flex flex-col divide-y divide-line/70">
              {data.by_account.map((account) => (
                <div
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] text-fg">{account.name}</p>
                    <p className="mt-0.5 text-xs text-subtle">{account.type_display}</p>
                  </div>
                  <div className="text-right text-[13px] tabular-nums">
                    {moneyValue(account.income) > 0 && (
                      <p className="text-success">+{formatMoney(account.income, { symbol })}</p>
                    )}
                    {moneyValue(account.expense) > 0 && (
                      <p className="text-danger">−{formatMoney(account.expense, { symbol })}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-medium text-fg">Расходы по категориям</h2>
            <span className="text-xs tabular-nums text-subtle">
              {formatMoney(current.expense, { symbol })}
            </span>
          </div>
          <CategoryList
            rows={expenseRows}
            total={moneyValue(current.expense)}
            symbol={symbol}
            emptyText="За этот месяц расходов по категориям нет."
          />
        </Card>
        <Card>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-medium text-fg">Доходы по категориям</h2>
            <span className="text-xs tabular-nums text-subtle">
              {formatMoney(current.income, { symbol })}
            </span>
          </div>
          <CategoryList
            rows={incomeRows}
            total={moneyValue(current.income)}
            symbol={symbol}
            emptyText="За этот месяц доходов по категориям нет."
          />
        </Card>
      </div>

      <PeriodReportPanel symbol={symbol} />
    </div>
  )
}
