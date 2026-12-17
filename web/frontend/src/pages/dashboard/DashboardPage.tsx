import { useState } from 'react'
import { Link } from 'react-router-dom'

import { TransactionRow } from '@/entities/transaction/TransactionRow'
import { TransactionModal, type TransactionMode } from '@/features/transactions/TransactionModal'
import { useDashboard } from '@/shared/api/queries'
import { cn } from '@/shared/lib/cn'
import { useOnlineStatus } from '@/shared/lib/useOnlineStatus'
import { formatMoney, formatMonth, moneyValue, shiftMonth, toMonthInput } from '@/shared/lib/format'
import { Button } from '@/shared/ui/Button'
import { Card } from '@/shared/ui/Card'
import { EmptyState } from '@/shared/ui/EmptyState'
import { Icon } from '@/shared/ui/Icon'
import { MonthSwitcher } from '@/shared/ui/MonthSwitcher'
import { PageLoader } from '@/shared/ui/Spinner'
import { Reveal } from '@/shared/ui/Reveal'
import { Stat, StatGrid } from '@/shared/ui/Stat'
import { SafeToSpendCard, SafeToSpendSkeleton } from '@/widgets/safe-to-spend/SafeToSpendCard'

export function DashboardPage() {
  const [month, setMonth] = useState(toMonthInput())
  const [modalMode, setModalMode] = useState<TransactionMode | null>(null)
  const isOnline = useOnlineStatus()
  const { data, isLoading, error } = useDashboard(month)

  if (isLoading) {
    return <PageLoader />
  }

  if (error || !data) {
    return (
      <Card>
        <p className="text-[13px] text-danger">
          Не удалось загрузить данные: {error?.message ?? 'неизвестная ошибка'}
        </p>
      </Card>
    )
  }

  const symbol = data.base_currency?.symbol
  const topMax = Math.max(...data.top_categories.map((item) => moneyValue(item.total)), 1)
  const isCurrentMonth = month === toMonthInput()

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-fg">
            Дашборд
          </h1>
          <p className="mt-1 text-[13px] text-muted">Картина дня и месяца в одной валюте</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <MonthSwitcher
            className="w-full sm:w-auto"
            label={formatMonth(data.month.label)}
            onPrev={() => setMonth((value) => shiftMonth(value, -1))}
            onNext={() => setMonth((value) => shiftMonth(value, 1))}
          />
          <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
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
              <span className="inline lg:hidden xl:inline">Перевод</span>
            </Button>
            <Button
              onClick={() => setModalMode('expense')}
              disabled={!isOnline}
              title={!isOnline ? 'Нужен интернет, чтобы добавить операцию' : undefined}
            >
              <Icon name="plus" size={14} />
              Операция
            </Button>
          </div>
        </div>
      </div>

      {data.accounts.length === 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-fg">Начните с первого счёта</p>
            <p className="mt-0.5 text-[13px] text-muted">
              Добавьте карту или наличные, чтобы учитывать операции и видеть Safe-to-Spend.
            </p>
          </div>
          <Link to="/accounts">
            <Button size="sm">Создать счёт</Button>
          </Link>
        </Card>
      )}

      {isCurrentMonth ? (
        <SafeToSpendCard
          data={data.safe_to_spend}
          currency={data.base_currency}
          totalBalance={data.total_balance}
        />
      ) : (
        <SafeToSpendSkeleton />
      )}

      <StatGrid className="grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Общий баланс"
          value={formatMoney(data.total_balance, { symbol })}
          tone={moneyValue(data.total_balance) < 0 ? 'text-danger' : 'text-fg'}
          hint="Все счета, включая накопления и кредитки"
        />
        <Stat label="Доходы за месяц" value={formatMoney(data.month.income, { symbol })} />
        <Stat label="Расходы за месяц" value={formatMoney(data.month.expense, { symbol })} />
        <Stat
          label="Чистый поток"
          value={formatMoney(data.month.net, { symbol })}
          tone={moneyValue(data.month.net) < 0 ? 'text-danger' : 'text-fg'}
        />
      </StatGrid>

      <Reveal>
        <div className={cn('grid grid-cols-1 gap-4', isCurrentMonth && 'lg:grid-cols-2')}>
        <Card>
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-medium text-fg">Топ расходов</h2>
            <span className="text-xs tabular-nums text-subtle">
              {formatMonth(data.month.label)}
            </span>
          </div>
          {data.top_categories.length === 0 ? (
            <EmptyState
              icon="target"
              title="Пока нет расходов"
              description="Добавьте первую операцию, чтобы увидеть структуру трат."
            />
          ) : (
            <div className="flex flex-col gap-3.5">
              {data.top_categories.map((category) => (
                <div key={category.id}>
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-[13px]">
                    <span className="min-w-0 truncate text-fg">
                      <span className="mr-1.5">{category.icon}</span>
                      {category.name}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted">
                      {formatMoney(category.total, { symbol })}
                    </span>
                  </div>
                  <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max((moneyValue(category.total) / topMax) * 100, 3)}%`,
                        backgroundColor: category.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        {isCurrentMonth && (
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-[13px] font-medium text-fg">Последние операции</h2>
              <Link
                to="/transactions"
                className="inline-flex items-center gap-1 text-xs text-accent transition-colors duration-200 hover:text-accent-hover"
              >
                Все операции
                <Icon name="arrowRight" size={12} />
              </Link>
            </div>
            {data.recent_transactions.length === 0 ? (
              <EmptyState
                icon="receipt"
                title="Операций пока нет"
                description="Первая запись занимает меньше минуты."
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
              <div className="-mx-2 flex flex-col">
                {data.recent_transactions.map((transaction) => (
                  <TransactionRow key={transaction.id} transaction={transaction} />
                ))}
              </div>
            )}
          </Card>
        )}
      </div>
      </Reveal>

      <TransactionModal
        open={modalMode !== null}
        initialMode={modalMode ?? 'expense'}
        onClose={() => setModalMode(null)}
      />
    </div>
  )
}
