import type { DailyExpensePoint, TrendPoint } from '@/shared/api/types'
import { formatMoney, moneyValue } from '@/shared/lib/format'

const INCOME_COLOR = '#717ce2'
const EXPENSE_COLOR = '#71717a'

function shortMonth(label: string): string {
  const [year, month] = label.split('-').map(Number)
  if (!year || !month) {
    return label
  }
  return new Intl.DateTimeFormat('ru-RU', { month: 'short' })
    .format(new Date(year, month - 1, 1))
    .replace('.', '')
}

function parseLocalDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

export function TrendChart({ points }: { points: TrendPoint[] }) {
  const width = 720
  const height = 240
  const padding = { top: 16, right: 10, bottom: 30, left: 10 }
  const chartWidth = width - padding.left - padding.right
  const chartHeight = height - padding.top - padding.bottom
  const maxValue = Math.max(
    ...points.flatMap((point) => [moneyValue(point.income), moneyValue(point.expense)]),
    1,
  )
  const groupWidth = chartWidth / Math.max(points.length, 1)
  const barWidth = Math.min(groupWidth * 0.28, 24)
  const gap = 3
  const labelStep = points.length > 8 ? 2 : 1

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-56 w-full"
      role="img"
      aria-label="Динамика доходов и расходов по месяцам"
    >
      {[0.25, 0.5, 0.75, 1].map((level) => (
        <line
          key={level}
          x1={padding.left}
          x2={width - padding.right}
          y1={padding.top + chartHeight * (1 - level)}
          y2={padding.top + chartHeight * (1 - level)}
          stroke="rgba(255,255,255,0.05)"
          strokeWidth={1}
        />
      ))}

      {points.map((point, index) => {
        const centerX = padding.left + groupWidth * index + groupWidth / 2
        const incomeHeight = (moneyValue(point.income) / maxValue) * chartHeight
        const expenseHeight = (moneyValue(point.expense) / maxValue) * chartHeight
        const baseY = padding.top + chartHeight
        const showLabel = index % labelStep === 0 || index === points.length - 1

        return (
          <g key={point.month}>
            <rect
              x={centerX - barWidth - gap / 2}
              y={baseY - incomeHeight}
              width={barWidth}
              height={moneyValue(point.income) > 0 ? Math.max(incomeHeight, 1.5) : 0}
              rx={2}
              fill={INCOME_COLOR}
            >
              <title>
                {shortMonth(point.month)} · доходы: {formatMoney(point.income)}
              </title>
            </rect>
            <rect
              x={centerX + gap / 2}
              y={baseY - expenseHeight}
              width={barWidth}
              height={moneyValue(point.expense) > 0 ? Math.max(expenseHeight, 1.5) : 0}
              rx={2}
              fill={EXPENSE_COLOR}
            >
              <title>
                {shortMonth(point.month)} · расходы: {formatMoney(point.expense)}
              </title>
            </rect>
            {showLabel && (
              <text
                x={centerX}
                y={height - 9}
                textAnchor="middle"
                fill="#71717a"
                fontSize={12}
              >
                {shortMonth(point.month)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export function DailyChart({
  points,
  average,
}: {
  points: DailyExpensePoint[]
  average: number
}) {
  const width = 720
  const height = 180
  const padding = { top: 14, right: 6, bottom: 24, left: 6 }
  const chartWidth = width - padding.left - padding.right
  const chartHeight = height - padding.top - padding.bottom
  const maxValue = Math.max(...points.map((point) => moneyValue(point.total)), average, 1)
  const slotWidth = chartWidth / Math.max(points.length, 1)
  const barWidth = Math.max(slotWidth - 2, 1)
  const baseY = padding.top + chartHeight
  const averageY = baseY - (average / maxValue) * chartHeight
  const labelIndexes = new Set([0, 9, 19, points.length - 1].filter((i) => i >= 0 && i < points.length))

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-44 w-full"
      role="img"
      aria-label="Расходы по дням месяца"
    >
      {points.map((point, index) => {
        const value = moneyValue(point.total)
        const barHeight = (value / maxValue) * chartHeight
        return (
          <g key={point.date}>
            <rect
              x={padding.left + slotWidth * index + 1}
              y={baseY - barHeight}
              width={barWidth}
              height={Math.max(barHeight, value > 0 ? 2 : 0)}
              rx={2}
              fill="#5e6ad2"
              opacity={0.85}
            >
              <title>
                {new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(
                  parseLocalDate(point.date),
                )}
                : {formatMoney(point.total)}
              </title>
            </rect>
            {labelIndexes.has(index) && (
              <text
                x={padding.left + slotWidth * index + slotWidth / 2}
                y={height - 8}
                textAnchor="middle"
                fill="#71717a"
                fontSize={11}
              >
                {index + 1}
              </text>
            )}
          </g>
        )
      })}

      {average > 0 && (
        <>
          <line
            x1={padding.left}
            x2={width - padding.right}
            y1={averageY}
            y2={averageY}
            stroke="#a1a1aa"
            strokeWidth={1}
            strokeDasharray="3 4"
          />
          <text
            x={width - padding.right}
            y={Math.max(averageY - 5, 10)}
            textAnchor="end"
            fill="#a1a1aa"
            fontSize={11}
          >
            средний
          </text>
        </>
      )}
    </svg>
  )
}
