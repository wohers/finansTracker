import { useState } from 'react'
import { Link } from 'react-router-dom'

import type { Currency, Money, SafeToSpend } from '@/shared/api/types'
import { cn } from '@/shared/lib/cn'
import { formatFullDate, formatMoney, moneyValue } from '@/shared/lib/format'
import { Card } from '@/shared/ui/Card'
import { Icon } from '@/shared/ui/Icon'

interface SafeToSpendCardProps {
  data: SafeToSpend
  currency: Currency | null
  totalBalance?: Money
}

export function SafeToSpendSkeleton() {
  return (
    <Card className="@container" aria-busy="true">
      <div className="animate-pulse">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="h-3.5 w-36 rounded bg-white/[0.05]" />
            <div className="mt-3 h-9 w-44 rounded-[8px] bg-white/[0.05]" />
          </div>
          <div className="h-6 w-28 rounded-[6px] bg-white/[0.05]" />
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2 @min-[26rem]:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className={cn(
                'rounded-[8px] border border-line px-3 py-2.5',
                item === 2 && 'col-span-2 @min-[26rem]:col-span-1',
              )}
            >
              <div className="h-2.5 w-14 rounded bg-white/[0.05]" />
              <div className="mt-2.5 h-3.5 w-20 rounded bg-white/[0.05]" />
            </div>
          ))}
        </div>

        <p className="mt-4 text-[11px] text-subtle">
          Лимит на сегодня рассчитывается только для текущего месяца.
        </p>
      </div>
    </Card>
  )
}

export function SafeToSpendCard({ data, currency, totalBalance }: SafeToSpendCardProps) {
  const [hintOpen, setHintOpen] = useState(false)

  const daily = moneyValue(data.daily_limit)
  const liquid = moneyValue(data.liquid)
  const bufferPercent = moneyValue(data.buffer_percent)
  const symbol = data.currency_symbol ?? currency?.symbol
  const balancesDiffer =
    totalBalance !== undefined && Math.abs(moneyValue(totalBalance) - liquid) >= 0.01

  return (
    <Card className="@container p-5">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div>
            <div className="flex items-center gap-1.5">
              <p className="whitespace-nowrap text-[13px] font-medium text-muted">
                Можно тратить сегодня
              </p>
              <button
                type="button"
                onClick={() => setHintOpen((open) => !open)}
                aria-expanded={hintOpen}
                aria-controls="safe-to-spend-hint"
                aria-label="Как рассчитывается сумма"
                title="Как рассчитывается сумма"
                className={cn(
                  'flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-200',
                  hintOpen
                    ? 'border-line-strong bg-white/[0.06] text-fg'
                    : 'border-line text-subtle hover:border-line-strong hover:text-fg',
                )}
              >
                <Icon name="info" size={12} />
              </button>
            </div>
            <p className="mt-2 whitespace-nowrap text-[30px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-fg sm:text-[34px]">
              {formatMoney(data.daily_limit, { symbol })}
            </p>
          </div>
          <span className="shrink-0 rounded-[6px] border border-line bg-white/[0.03] px-2 py-1 text-[11px] font-medium tabular-nums text-muted">
            {data.days_left} дн. до дохода
          </span>
        </div>

        {hintOpen && (
          <div
            id="safe-to-spend-hint"
            className="mt-4 rounded-[8px] border border-line bg-canvas p-3.5 text-xs"
          >
            <p className="text-[13px] font-medium text-fg">Как считается лимит</p>
            <div className="mt-2.5 grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1.5 text-muted">
              <span>На счетах</span>
              <span className="whitespace-nowrap text-right tabular-nums text-fg">
                {formatMoney(data.liquid, { symbol })}
              </span>
              <span>Обязательные до зарплаты</span>
              <span className="whitespace-nowrap text-right tabular-nums text-fg">
                −{formatMoney(data.fixed_upcoming, { symbol })}
              </span>
              {moneyValue(data.buffer_amount) > 0 && (
                <>
                  <span>Резерв {bufferPercent}%</span>
                  <span className="whitespace-nowrap text-right tabular-nums text-fg">
                    −{formatMoney(data.buffer_amount, { symbol })}
                  </span>
                </>
              )}
              <span className="mt-1 border-t border-line pt-2 font-medium text-fg">
                Свободно
              </span>
              <span className="mt-1 whitespace-nowrap border-t border-line pt-2 text-right font-medium tabular-nums text-fg">
                {formatMoney(data.available, { symbol })}
              </span>
              <span>Дней до дохода</span>
              <span className="text-right tabular-nums text-fg">{data.days_left}</span>
              <span>Лимит в день</span>
              <span className="whitespace-nowrap text-right font-medium tabular-nums text-fg">
                {formatMoney(data.daily_limit, { symbol })}
              </span>
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-subtle">
              Свободные деньги делятся на дни до следующего дохода. Если свободных денег
              нет — лимит 0.
            </p>
          </div>
        )}

        {daily <= 0 && (
          <p className="mt-3 flex items-start gap-2 rounded-[8px] border border-warning/25 bg-warning/[0.06] px-3 py-2.5 text-[12px] leading-relaxed text-warning">
            <Icon name="alert" size={14} className="mt-0.5" />
            <span>
              {liquid < 0
                ? 'На счетах отрицательный баланс: Safe-to-Spend будет 0, пока долг не закрыт.'
                : 'Свободных денег пока нет: всё уходит на обязательные платежи и резерв.'}
            </span>
          </p>
        )}

        <div className="mt-5 grid grid-cols-2 gap-2 text-[13px] @min-[26rem]:grid-cols-3">
          <div
            className="rounded-[8px] border border-line bg-white/[0.02] px-3 py-2.5"
            title="Карты, наличные и банковские счета — из них считается дневной лимит"
          >
            <p className="text-[11px] text-subtle">На счетах</p>
            <p
              className={cn(
                'mt-0.5 whitespace-nowrap text-[13px] font-medium tabular-nums',
                liquid < 0 ? 'text-danger' : 'text-fg',
              )}
            >
              {formatMoney(data.liquid, { symbol })}
            </p>
          </div>
          <div
            className="rounded-[8px] border border-line bg-white/[0.02] px-3 py-2.5"
            title="Обязательные платежи до следующего дохода"
          >
            <p className="text-[11px] text-subtle">Обязательные</p>
            <p className="mt-0.5 whitespace-nowrap text-[13px] font-medium tabular-nums text-fg">
              −{formatMoney(data.fixed_upcoming, { symbol })}
            </p>
          </div>
          <div className="col-span-2 rounded-[8px] border border-line bg-white/[0.02] px-3 py-2.5 @min-[26rem]:col-span-1">
            <p className="text-[11px] text-subtle">Свободно</p>
            <p className="mt-0.5 whitespace-nowrap text-[13px] font-medium tabular-nums text-fg">
              {formatMoney(data.available, { symbol })}
            </p>
          </div>
        </div>

        {bufferPercent > 0 && moneyValue(data.buffer_amount) > 0 && (
          <div className="mt-2 rounded-[8px] border border-line bg-white/[0.02] px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
              <span className="flex items-center gap-1.5 text-muted">
                <Icon name="shield" size={13} className="text-subtle" />
                Резерв {bufferPercent}% от денег на счетах
              </span>
              <span className="whitespace-nowrap font-medium tabular-nums text-fg">
                −{formatMoney(data.buffer_amount, { symbol })}
              </span>
            </div>
            <div
              className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]"
              role="img"
              aria-label={`Зарезервировано ${bufferPercent}% денег на счетах`}
            >
              <div
                className="h-full rounded-full bg-warning/80"
                style={{ width: `${Math.min(bufferPercent, 100)}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-subtle">
              {bufferPercent >= 100
                ? 'Резерв 100%: всё на счетах неприкосновенно, поэтому дневной лимит — 0. Уменьшите процент в настройках, чтобы тратить.'
                : `Это часть денег на счетах, которую вы не тратите: ${formatMoney(data.buffer_amount, { symbol })} из ${formatMoney(data.liquid, { symbol })}. Она вычитается из дневного лимита.`}
            </p>
          </div>
        )}

        {totalBalance !== undefined && (
          <p className="mt-2.5 text-[11px] leading-snug text-faint">
            {balancesDiffer
              ? '«На счетах» — карты, наличные и банковские счета. Накопления и кредитные карты входят только в «Общий баланс».'
              : 'Совпадает с общим балансом, пока все счета — карты, наличные или банковские.'}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
          <span>
            Следующий доход: {formatFullDate(data.next_income_date)}
            {data.payday ? ` (${data.payday}-е число)` : ''}
          </span>
          {!data.payday && (
            <Link
              to="/settings"
              className="inline-flex items-center gap-1 text-accent transition-colors duration-200 hover:text-accent-hover"
            >
              Указать день зарплаты
              <Icon name="arrowRight" size={12} />
            </Link>
          )}
        </div>
      </div>
    </Card>
  )
}
