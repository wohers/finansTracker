import { useState } from 'react'

import { useAuthStore } from '@/entities/session/authStore'
import {
  useAccounts,
  useCreateAccount,
  useCurrencies,
  useDeleteAccount,
  useUpdateAccount,
} from '@/shared/api/queries'
import type { Account, AccountType } from '@/shared/api/types'
import { cn } from '@/shared/lib/cn'
import { formatMoney, moneyValue } from '@/shared/lib/format'
import { useOnlineStatus } from '@/shared/lib/useOnlineStatus'
import { Button } from '@/shared/ui/Button'
import { Card } from '@/shared/ui/Card'
import { EmptyState } from '@/shared/ui/EmptyState'
import { Icon, type IconName } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'
import { Modal } from '@/shared/ui/Modal'
import { PageHeader } from '@/shared/ui/PageHeader'
import { Select } from '@/shared/ui/Select'
import { PageLoader } from '@/shared/ui/Spinner'
import { toast } from '@/shared/ui/toastStore'

const accountTypes: Array<{ value: AccountType; label: string }> = [
  { value: 'card', label: 'Карта' },
  { value: 'cash', label: 'Наличные' },
  { value: 'bank', label: 'Банковский счёт' },
  { value: 'savings', label: 'Накопления' },
  { value: 'credit', label: 'Кредитная карта' },
  { value: 'crypto', label: 'Криптовалюта' },
]

const typeIcons: Record<AccountType, IconName> = {
  card: 'card',
  cash: 'cash',
  bank: 'bank',
  savings: 'wallet',
  credit: 'card',
  crypto: 'coins',
}

function AccountCard({
  account,
  onRename,
  onArchive,
  onDelete,
}: {
  account: Account
  onRename: (account: Account) => void
  onArchive: (account: Account) => void
  onDelete: (account: Account) => void
}) {
  const archived = account.is_archived
  const hasOperations = (account.transactions_count ?? 0) > 0

  return (
    <Card className={cn('flex flex-col gap-3 p-4', archived && 'bg-surface/60')}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.02] text-subtle">
            <Icon name={typeIcons[account.type]} size={15} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-fg">{account.name}</p>
            <p className="mt-0.5 text-xs text-subtle">
              {account.type_display} · {account.currency.code}
            </p>
          </div>
        </div>
        {archived && (
          <span className="shrink-0 rounded-[6px] border border-line bg-white/[0.03] px-1.5 py-0.5 text-[11px] text-subtle">
            В архиве
          </span>
        )}
      </div>

      <div>
        <p className="text-[11px] text-subtle">Баланс</p>
        <p
          className={cn(
            'mt-0.5 text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums',
            moneyValue(account.balance) < 0 ? 'text-danger' : 'text-fg',
          )}
        >
          {formatMoney(account.balance, account.currency)}
        </p>
        {moneyValue(account.balance) < 0 && (
          <p className="mt-0.5 text-[11px] text-danger/90">Отрицательный баланс — долг по счёту</p>
        )}
      </div>

      <p className="text-[11px] tabular-nums text-faint">
        Начальный баланс: {formatMoney(account.initial_balance, account.currency)}
      </p>

      <div className="mt-auto flex items-start gap-1 border-t border-line pt-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
          <button
            type="button"
            onClick={() => onRename(account)}
            className="rounded-[6px] px-1.5 py-1.5 text-xs text-muted transition-colors duration-200 hover:bg-white/[0.04] hover:text-fg"
          >
            Переименовать
          </button>
          <button
            type="button"
            onClick={() => onArchive(account)}
            className="rounded-[6px] px-1.5 py-1.5 text-xs text-muted transition-colors duration-200 hover:bg-white/[0.04] hover:text-fg"
          >
            {archived ? 'Вернуть из архива' : 'В архив'}
          </button>
        </div>
        <button
          type="button"
          onClick={() => onDelete(account)}
          disabled={hasOperations}
          title={
            hasOperations
              ? 'Есть операции — используйте архив'
              : 'Удалить счёт без операций'
          }
          className={cn(
            'shrink-0 rounded-[6px] px-1.5 py-1.5 text-xs transition-colors duration-200',
            hasOperations
              ? 'cursor-not-allowed text-faint'
              : 'text-danger/90 hover:bg-danger/10 hover:text-danger',
          )}
        >
          Удалить
        </button>
      </div>

      {hasOperations && (
        <p className="text-[11px] leading-snug text-faint">
          Есть операции — удалить нельзя, используйте архив.
        </p>
      )}
    </Card>
  )
}

export function AccountsPage() {
  const user = useAuthStore((state) => state.user)
  const isOnline = useOnlineStatus()
  const { data: accounts, isLoading } = useAccounts()
  const { data: currencies } = useCurrencies()
  const createAccount = useCreateAccount()

  const updateAccount = useUpdateAccount()
  const deleteAccount = useDeleteAccount()

  const [isModalOpen, setModalOpen] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<AccountType>('card')
  const [currencyId, setCurrencyId] = useState('')
  const [initialBalance, setInitialBalance] = useState('0')
  const [renameTarget, setRenameTarget] = useState<Account | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Account | null>(null)

  const activeAccounts = (accounts ?? []).filter((account) => !account.is_archived)
  const archivedAccounts = (accounts ?? []).filter((account) => account.is_archived)

  const preferredCurrency =
    currencies?.find((currency) => currency.id === user?.preferred_currency?.id) ??
    currencies?.find((currency) => currency.code === 'KZT') ??
    currencies?.[0]
  const effectiveCurrencyId = currencyId || (preferredCurrency ? String(preferredCurrency.id) : '')

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim() || !effectiveCurrencyId) {
      toast('Заполните название и валюту', 'error')
      return
    }

    createAccount.mutate(
      {
        name: name.trim(),
        type,
        currency_id: Number(effectiveCurrencyId),
        initial_balance: Number(initialBalance) || 0,
      },
      {
        onSuccess: () => {
          toast('Счёт создан')
          setModalOpen(false)
          setName('')
          setInitialBalance('0')
        },
      },
    )
  }

  const openRename = (account: Account) => {
    updateAccount.reset()
    setRenameTarget(account)
    setRenameValue(account.name)
  }

  const handleRename = (event: React.FormEvent) => {
    event.preventDefault()
    if (!renameTarget) {
      return
    }
    const trimmed = renameValue.trim()
    if (!trimmed) {
      toast('Введите название счёта', 'error')
      return
    }

    updateAccount.mutate(
      { id: renameTarget.id, input: { name: trimmed } },
      {
        onSuccess: () => {
          toast('Счёт переименован')
          setRenameTarget(null)
        },
      },
    )
  }

  const handleArchive = (account: Account) => {
    updateAccount.mutate(
      { id: account.id, input: { is_archived: !account.is_archived } },
      {
        onSuccess: () => {
          if (account.is_archived) {
            toast('Счёт возвращён из архива')
          } else if (moneyValue(account.balance) !== 0) {
            toast('Счёт в архиве. Его баланс больше не входит в общий')
          } else {
            toast('Счёт в архиве')
          }
        },
        onError: (error) => toast(error.message, 'error'),
      },
    )
  }

  const handleDelete = () => {
    if (!deleteTarget) {
      return
    }
    deleteAccount.mutate(deleteTarget.id, {
      onSuccess: () => {
        toast('Счёт удалён')
        setDeleteTarget(null)
      },
      onError: (error) => toast(error.message, 'error'),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Счета"
        description="Карты, наличные и накопления — можно вести в разных валютах"
      >
        <Button
          onClick={() => setModalOpen(true)}
          disabled={!isOnline}
          title={!isOnline ? 'Нужен интернет, чтобы создать счёт' : undefined}
        >
          <Icon name="plus" size={14} />
          Счёт
        </Button>
      </PageHeader>

      {isLoading ? (
        <PageLoader />
      ) : !accounts || accounts.length === 0 ? (
        <EmptyState
          icon="accounts"
          title="Счетов пока нет"
          description="Добавьте карту или наличные, чтобы начать учитывать деньги."
          action={
            <Button
              size="sm"
              onClick={() => setModalOpen(true)}
              disabled={!isOnline}
              title={!isOnline ? 'Нужен интернет, чтобы создать счёт' : undefined}
            >
              Создать счёт
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {activeAccounts.length === 0 ? (
            <Card>
              <p className="text-[13px] text-fg">Все счета в архиве.</p>
              <p className="mt-1 text-xs text-subtle">
                Верните счёт из архива ниже, чтобы снова учитывать его в балансе.
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {activeAccounts.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  onRename={openRename}
                  onArchive={handleArchive}
                  onDelete={setDeleteTarget}
                />
              ))}
            </div>
          )}

          {archivedAccounts.length > 0 && (
            <details className="rounded-[10px] border border-line bg-panel px-4 py-3">
              <summary className="cursor-pointer select-none text-[13px] font-medium text-muted transition-colors duration-200 hover:text-fg">
                Архив · {archivedAccounts.length}
              </summary>
              <p className="mt-1.5 text-xs leading-relaxed text-subtle">
                Архивные счета не входят в общий баланс и Safe-to-Spend, но их операции
                остаются в истории.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {archivedAccounts.map((account) => (
                  <AccountCard
                    key={account.id}
                    account={account}
                    onRename={openRename}
                    onArchive={handleArchive}
                    onDelete={setDeleteTarget}
                  />
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      <Modal
        open={isModalOpen}
        onClose={() => setModalOpen(false)}
        title="Новый счёт"
        description="Баланс будет пересчитываться автоматически по операциям"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            label="Название"
            name="name"
            required
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Например, Kaspi Gold"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Тип"
              name="type"
              value={type}
              onChange={(event) => setType(event.target.value as AccountType)}
            >
              {accountTypes.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
            <Select
              label="Валюта"
              name="currency"
              value={effectiveCurrencyId}
              onChange={(event) => setCurrencyId(event.target.value)}
            >
              {currencies?.map((currency) => (
                <option key={currency.id} value={currency.id}>
                  {currency.code} — {currency.name}
                </option>
              ))}
            </Select>
          </div>
          <Input
            label="Начальный баланс"
            name="initial_balance"
            type="number"
            step="0.01"
            value={initialBalance}
            onChange={(event) => setInitialBalance(event.target.value)}
          />

          {createAccount.error && (
            <p className="rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
              {createAccount.error.message}
            </p>
          )}

          <div className="mt-1 flex gap-2">
            <Button type="submit" loading={createAccount.isPending} className="flex-1">
              Создать
            </Button>
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Отмена
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title="Переименовать счёт"
      >
        <form onSubmit={handleRename} className="flex flex-col gap-4">
          <Input
            label="Название"
            name="account_name"
            required
            autoFocus
            maxLength={100}
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            placeholder="Например, Kaspi Gold"
          />

          {updateAccount.error && (
            <p className="rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
              {updateAccount.error.message}
            </p>
          )}

          <div className="mt-1 flex gap-2">
            <Button type="submit" loading={updateAccount.isPending} className="flex-1">
              Сохранить
            </Button>
            <Button type="button" variant="secondary" onClick={() => setRenameTarget(null)}>
              Отмена
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="Удалить счёт?"
      >
        <p className="text-[13px] text-fg">
          Счёт «{deleteTarget?.name}» будет удалён безвозвратно.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-subtle">
          На счёте нет операций, поэтому история не пострадает. Начальный баланс перестанет
          учитываться в общем балансе.
        </p>

        {deleteAccount.error && (
          <p className="mt-3 rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
            {deleteAccount.error.message}
          </p>
        )}

        <div className="mt-4 flex gap-2">
          <Button
            variant="danger"
            loading={deleteAccount.isPending}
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
