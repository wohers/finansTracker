import { useAuthStore } from '@/entities/session/authStore'
import type { Transaction } from '@/shared/api/types'
import { formatDate, formatMoney, moneyValue } from '@/shared/lib/format'
import { Icon } from '@/shared/ui/Icon'

interface TransactionRowProps {
  transaction: Transaction
  onDelete?: (transaction: Transaction) => void
  deleting?: boolean
}

function isIncoming(transaction: Transaction): boolean {
  return transaction.kind === 'income' || transaction.kind === 'transfer_in'
}

export function TransactionRow({ transaction, onDelete, deleting }: TransactionRowProps) {
  const baseCurrency = useAuthStore((state) => state.user?.preferred_currency)
  const incoming = isIncoming(transaction)
  const isTransfer = transaction.kind.startsWith('transfer')
  const title =
    transaction.category?.name ?? (isTransfer ? 'Перевод между счетами' : 'Без категории')
  const subtitleParts = [
    transaction.account.name,
    transaction.note,
    transaction.payee,
  ].filter(Boolean)

  return (
    <div className="group flex items-center gap-3 rounded-[8px] px-2 py-2.5 transition-colors duration-200 hover:bg-white/[0.025]">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.02] text-[15px] leading-none">
        {transaction.category?.icon ?? (
          <Icon
            name={isTransfer ? 'transfer' : 'folder'}
            size={15}
            className="text-subtle"
          />
        )}
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium text-fg">{title}</p>
        <p className="mt-0.5 truncate text-xs text-subtle">
          {formatDate(transaction.date)} · {subtitleParts.join(' · ')}
        </p>
      </div>

      <div className="shrink-0 text-right">
        <p
          className={
            'text-[13px] font-medium tabular-nums ' +
            (incoming ? 'text-success' : 'text-fg')
          }
        >
          {incoming ? '+' : '−'}
          {formatMoney(transaction.amount, transaction.currency)}
        </p>
        {moneyValue(transaction.base_amount) !== moneyValue(transaction.amount) && (
          <p className="mt-0.5 text-[11px] tabular-nums text-subtle">
            ≈ {formatMoney(transaction.base_amount, baseCurrency)}
          </p>
        )}
      </div>

      {onDelete && (
        <button
          type="button"
          onClick={() => onDelete(transaction)}
          disabled={deleting}
          className="rounded-[6px] p-1.5 text-faint transition-colors duration-200 hover:bg-danger/10 hover:text-danger disabled:opacity-40"
          aria-label="Удалить операцию"
          title={transaction.transfer_id ? 'Удалит обе части перевода' : 'Удалить'}
        >
          <Icon name="trash" size={14} />
        </button>
      )}
    </div>
  )
}
