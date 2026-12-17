import { useState } from 'react'

import { useAuthStore } from '@/entities/session/authStore'
import { useMonthlyReport } from '@/shared/api/queries'
import type { MonthlyReportCategory } from '@/shared/api/types'
import {
  formatMoney,
  formatMonth,
  moneyValue,
  shiftMonth,
  toMonthInput,
} from '@/shared/lib/format'
import { Card } from '@/shared/ui/Card'
import { EmptyState } from '@/shared/ui/EmptyState'
import { MonthSwitcher } from '@/shared/ui/MonthSwitcher'

interface ExpenseChartProps {
  accountId: number | ''
  categoryId: number | ''
}

interface ChartSlice {
  key: string
  name: string
  icon: string
  color: string
  total: number
}

const MAX_SLICES = 5
const REST_COLOR = '#71717a'
const UNCATEGORIZED_COLOR = '#3f3f46'

function buildSlices(
  categories: MonthlyReportCategory[],
  totalExpense: number,
): ChartSlice[] {
  const sorted = categories
    .filter((category) => category.kind === 'expense')
    .sort((left, right) => moneyValue(right.total) - moneyValue(left.total))

  const visible = sorted.slice(0, MAX_SLICES).map((category) => ({
    key: String(category.id),
    name: category.name,
    icon: category.icon,
    color: category.color,
    total: moneyValue(category.total),
  }))

  const rest = sorted
    .slice(MAX_SLICES)
    .reduce((sum, category) => sum + moneyValue(category.total), 0)

  if (rest > 0.009) {
    visible.push({
      key: 'rest',
      name: 'Остальное',
      icon: '•',
      color: REST_COLOR,
      total: rest,
    })
  }

  const categorized = visible.reduce((sum, slice) => sum + slice.total, 0)
  const uncategorized = totalExpense - categorized

  if (uncategorized > 0.009) {
    visible.push({
      key: 'uncategorized',
      name: 'Без категории',
      icon: '•',
      color: UNCATEGORIZED_COLOR,
      total: uncategorized,
    })
  }

  return visible
}

function Donut({ slices }: { slices: ChartSlice[] }) {
  const total = slices.reduce((sum, slice) => sum + slice.total, 0)
  const radius = 40
  const strokeWidth = 12
  const circumference = 2 * Math.PI * radius
  const gap = slices.length > 1 ? 1.5 : 0

  const lengths = slices.map((slice) =>
    total > 0 ? (slice.total / total) * circumference : 0,
  )
  const offsets = lengths.map((_, index) =>
    lengths.slice(0, index).reduce((sum, length) => sum + length, 0),
  )

  return (
    <svg viewBox="0 0 100 100" className="size-40 -rotate-90 sm:size-44" aria-hidden>
      <circle
        cx="50"
        cy="50"
        r={radius}
        fill="none"
        stroke="rgba(255,255,255,0.06)"
        strokeWidth={strokeWidth}
      />
      {slices.map((slice, index) => {
        const length = lengths[index]
        const dash = Math.max(length - gap, 0.01)
        return (
          <circle
            key={slice.key}
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke={slice.color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${dash} ${Math.max(circumference - dash, 0.01)}`}
            strokeDashoffset={-offsets[index]}
          />
        )
      })}
    </svg>
  )
}

export function ExpenseChart({ accountId, categoryId }: ExpenseChartProps) {
  const [month, setMonth] = useState(toMonthInput())
  const baseCurrency = useAuthStore((state) => state.user?.preferred_currency ?? null)
  const { data, isLoading, error } = useMonthlyReport(month, {
    account: accountId,
    category: categoryId,
  })

  const slices = data ? buildSlices(data.by_category, moneyValue(data.expense)) : []
  const total = slices.reduce((sum, slice) => sum + slice.total, 0)
  const hasFilters = accountId !== '' || categoryId !== ''

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-medium text-fg">Расходы по категориям</h2>
          <p className="mt-0.5 text-xs text-subtle">Структура трат за выбранный месяц</p>
        </div>
        <MonthSwitcher
          label={formatMonth(month)}
          onPrev={() => setMonth((value) => shiftMonth(value, -1))}
          onNext={() => setMonth((value) => shiftMonth(value, 1))}
          prevLabel="Предыдущий месяц диаграммы"
          nextLabel="Следующий месяц диаграммы"
        />
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center gap-6 lg:flex-row lg:items-center">
          <div className="size-40 shrink-0 animate-pulse rounded-full border-[12px] border-white/[0.05] sm:size-44" />
          <div className="w-full flex-1 animate-pulse space-y-3">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="h-3.5 rounded bg-white/[0.05]" />
            ))}
          </div>
        </div>
      ) : error ? (
        <p className="text-[13px] text-danger">
          Не удалось загрузить диаграмму: {error.message}
        </p>
      ) : slices.length === 0 ? (
        <EmptyState
          icon="target"
          title="Нет расходов"
          description="За выбранный месяц расходов нет — диаграмма появится после первой операции."
        />
      ) : (
        <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
          <div className="relative flex shrink-0 items-center justify-center">
            <Donut slices={slices} />
            <div className="absolute flex max-w-24 flex-col items-center text-center">
              <span className="text-[11px] text-subtle">Расходы</span>
              <span className="mt-0.5 text-[15px] font-semibold leading-tight tracking-[-0.01em] tabular-nums text-fg">
                {formatMoney(total, baseCurrency)}
              </span>
            </div>
          </div>

          <ul className="flex w-full flex-1 flex-col gap-2">
            {slices.map((slice) => {
              const percent = total > 0 ? (slice.total / total) * 100 : 0
              const percentLabel =
                percent > 0 && percent < 0.1
                  ? '<0,1%'
                  : `${percent.toFixed(1).replace('.', ',')}%`
              return (
                <li
                  key={slice.key}
                  className="flex items-center justify-between gap-3 text-[13px]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="truncate text-fg">
                      {slice.icon} {slice.name}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="tabular-nums text-muted">
                      {formatMoney(slice.total, baseCurrency)}
                    </span>
                    <span className="w-12 text-right text-xs tabular-nums text-subtle">
                      {percentLabel}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {hasFilters && !isLoading && !error && (
        <p className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-subtle">
          Диаграмма учитывает фильтр{' '}
          {accountId !== '' && categoryId !== ''
            ? 'по счёту и категории'
            : accountId !== ''
              ? 'по счёту'
              : 'по категории'}
          . Период списка на неё не влияет.
        </p>
      )}
    </Card>
  )
}
