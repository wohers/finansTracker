import type { Money } from '@/shared/api/types'

const numberFormatter = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
})

const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
})

const fullDateFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

export function moneyValue(value: Money | null | undefined): number {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

export function formatNumber(value: Money | null | undefined): string {
  return numberFormatter.format(moneyValue(value))
}

/** Значение для числового поля ввода: без потери точности и лишних нулей. */
export function moneyInputValue(value: Money | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return ''
  }
  return moneyValue(value).toFixed(2).replace(/\.?0+$/, '')
}

export function formatMoney(
  value: Money | null | undefined,
  currency?: { symbol?: string } | null,
): string {
  const symbol = currency?.symbol
  return symbol ? `${formatNumber(value)} ${symbol}` : formatNumber(value)
}

export function convertMoney(
  value: Money | null | undefined,
  source?: { rate_to_usd?: Money } | null,
  target?: { rate_to_usd?: Money } | null,
): number | null {
  const sourceRate = Number(source?.rate_to_usd ?? 0)
  const targetRate = Number(target?.rate_to_usd ?? 0)

  if (sourceRate <= 0 || targetRate <= 0) {
    return null
  }

  return (moneyValue(value) * targetRate) / sourceRate
}

export function formatDate(value: string): string {
  return dateFormatter.format(new Date(value))
}

export function formatFullDate(value: string): string {
  return fullDateFormatter.format(new Date(value))
}

export function formatMonth(label: string): string {
  const [year, month] = label.split('-').map(Number)
  if (!year || !month) {
    return label
  }
  return new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1),
  )
}

export function toLocalDateInput(date: Date = new Date()): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

export function toMonthInput(date: Date = new Date()): string {
  return toLocalDateInput(date).slice(0, 7)
}

export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(year, monthNumber - 1 + delta, 1)
  return toMonthInput(date)
}

export function monthRange(month: string): { from: string; to: string } {
  const [year, monthNumber] = month.split('-').map(Number)
  return {
    from: toLocalDateInput(new Date(year, monthNumber - 1, 1)),
    to: toLocalDateInput(new Date(year, monthNumber, 0)),
  }
}

export function daysAgo(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return toLocalDateInput(date)
}

export function toApiDate(value: string): string {
  return `${value}T12:00:00Z`
}
