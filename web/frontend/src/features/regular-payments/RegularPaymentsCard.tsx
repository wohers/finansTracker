import { useState } from 'react'

import { useAuthStore } from '@/entities/session/authStore'
import {
  useDeleteRegularPayment,
  useRegularPayments,
  useUpdateRegularPayment,
} from '@/shared/api/queries'
import type { RegularPayment } from '@/shared/api/types'
import { cn } from '@/shared/lib/cn'
import { convertMoney, formatMoney } from '@/shared/lib/format'
import { Button } from '@/shared/ui/Button'
import { Card } from '@/shared/ui/Card'
import { EmptyState } from '@/shared/ui/EmptyState'
import { Icon } from '@/shared/ui/Icon'
import { Modal } from '@/shared/ui/Modal'
import { PageLoader } from '@/shared/ui/Spinner'
import { toast } from '@/shared/ui/toastStore'

import { RegularPaymentModal } from './RegularPaymentModal'
import {
  areRemindersEnabled,
  notificationPermission,
  notificationsSupported,
  requestNotificationPermission,
  setRemindersEnabled,
  showDuePaymentReminders,
} from './reminders'

function ReminderToggle({ payments }: { payments: RegularPayment[] }) {
  const [enabled, setEnabled] = useState(
    () => areRemindersEnabled() && notificationPermission() === 'granted',
  )
  const [busy, setBusy] = useState(false)

  const supported = notificationsSupported()
  const permission = notificationPermission()
  const active = supported && permission === 'granted' && enabled

  const handleToggle = async () => {
    if (busy) {
      return
    }
    if (!supported) {
      toast('Браузер не поддерживает уведомления', 'error')
      return
    }
    if (active) {
      setRemindersEnabled(false)
      setEnabled(false)
      toast('Напоминания о платежах выключены')
      return
    }
    if (permission === 'denied') {
      toast('Уведомления запрещены в настройках браузера для этого сайта', 'error')
      return
    }

    setBusy(true)
    try {
      const result = await requestNotificationPermission()
      if (result !== 'granted') {
        setRemindersEnabled(false)
        setEnabled(false)
        toast('Без разрешения на уведомления напоминания не работают', 'error')
        return
      }
      setRemindersEnabled(true)
      setEnabled(true)
      const shown = await showDuePaymentReminders(payments)
      toast(
        shown > 0
          ? `Напоминания включены — сегодняшних платежей: ${shown}`
          : 'Напоминания о платежах включены',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 flex items-start justify-between gap-3 border-t border-line pt-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <Icon name="bell" size={14} className="text-subtle" />
          <p className="text-[13px] font-medium text-fg">Напоминания о платежах</p>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-subtle">
          {!supported
            ? 'Этот браузер не поддерживает уведомления.'
            : permission === 'denied'
              ? 'Уведомления запрещены в настройках браузера для этого сайта.'
              : 'PWA-уведомление в день платежа — один раз в сутки для каждого активного платежа.'}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={active}
        aria-label="Напоминания о платежах"
        disabled={!supported || busy}
        onClick={() => {
          void handleToggle()
        }}
        className={cn(
          'relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50',
          active ? 'border-accent bg-accent' : 'border-line-strong bg-white/[0.04]',
        )}
      >
        <span
          className={cn(
            'block size-3.5 rounded-full bg-white transition-transform duration-200',
            active ? 'translate-x-[18px]' : 'translate-x-[2px]',
          )}
        />
      </button>
    </div>
  )
}

export function RegularPaymentsCard() {
  const user = useAuthStore((state) => state.user)
  const baseCurrency = user?.preferred_currency ?? null
  const { data: payments, isLoading } = useRegularPayments()
  const updatePayment = useUpdateRegularPayment()
  const deletePayment = useDeleteRegularPayment()

  const [editorOpen, setEditorOpen] = useState(false)
  const [editingPayment, setEditingPayment] = useState<RegularPayment | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<RegularPayment | null>(null)

  const openCreate = () => {
    setEditingPayment(null)
    setEditorOpen(true)
  }

  const openEdit = (payment: RegularPayment) => {
    setEditingPayment(payment)
    setEditorOpen(true)
  }

  const closeEditor = () => {
    setEditorOpen(false)
    setEditingPayment(null)
  }

  const handleTogglePause = (payment: RegularPayment) => {
    updatePayment.mutate(
      { id: payment.id, input: { is_active: !payment.is_active } },
      {
        onSuccess: () =>
          toast(payment.is_active ? 'Платёж приостановлен' : 'Платёж возобновлён'),
        onError: (error) => toast(error.message, 'error'),
      },
    )
  }

  const closeDeleteModal = () => {
    if (deletePayment.isPending) {
      return
    }
    setDeleteTarget(null)
  }

  const handleDelete = () => {
    if (!deleteTarget) {
      return
    }
    deletePayment.mutate(deleteTarget.id, {
      onSuccess: () => {
        setDeleteTarget(null)
        toast('Платёж удалён')
      },
      onError: (error) => toast(error.message, 'error'),
    })
  }

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[13px] font-medium text-fg">Обязательные платежи</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-subtle">
            Аренда, кредиты, подписки. В день платежа расход создаётся автоматически и
            учитывается в Safe-to-Spend до зарплаты.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={openCreate}
          className="shrink-0"
        >
          <Icon name="plus" size={14} />
          Добавить
        </Button>
      </div>

      <div className="mt-4 flex flex-col divide-y divide-line border-t border-line">
        {isLoading && <PageLoader />}

        {!isLoading && (!payments || payments.length === 0) && (
          <EmptyState
            icon="calendar"
            title="Платежей пока нет"
            description="Добавьте аренду или кредит — операция будет создаваться в день платежа."
            className="mt-4"
          />
        )}

        {payments?.map((payment) => {
          const paused = !payment.is_active
          const converted =
            baseCurrency && baseCurrency.id !== payment.currency.id
              ? convertMoney(payment.amount, payment.currency, baseCurrency)
              : null
          const setup = [
            payment.account ? `Счёт: ${payment.account.name}` : 'Счёт не выбран',
            payment.category ? `Категория: ${payment.category.name}` : 'Категория не выбрана',
          ].join(' · ')

          return (
            <div
              key={payment.id}
              className="flex items-start justify-between gap-3 py-3"
            >
              <div className={cn('min-w-0', paused && 'opacity-55')}>
                <div className="flex min-w-0 items-center gap-2">
                  <p className="truncate text-[13px] font-medium text-fg">
                    {payment.name}
                  </p>
                  {paused && (
                    <span className="shrink-0 rounded-[6px] border border-line bg-white/[0.03] px-1.5 py-0.5 text-[10px] font-medium text-subtle">
                      Пауза
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs tabular-nums text-subtle">
                  {payment.day_of_month}-е число ·{' '}
                  {formatMoney(payment.amount, payment.currency)}
                  {converted !== null && (
                    <span className="text-muted">
                      {' '}
                      ≈ {formatMoney(converted, baseCurrency)}
                    </span>
                  )}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-faint">{setup}</p>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => handleTogglePause(payment)}
                  disabled={updatePayment.isPending}
                  className="flex size-8 items-center justify-center rounded-[6px] text-subtle transition-colors duration-200 hover:bg-white/[0.05] hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label={paused ? 'Возобновить платёж' : 'Приостановить платёж'}
                  title={paused ? 'Возобновить' : 'Приостановить'}
                >
                  <Icon name={paused ? 'play' : 'pause'} size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(payment)}
                  disabled={updatePayment.isPending || deletePayment.isPending}
                  className="flex size-8 items-center justify-center rounded-[6px] text-subtle transition-colors duration-200 hover:bg-white/[0.05] hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Редактировать платёж"
                  title="Редактировать"
                >
                  <Icon name="edit" size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(payment)}
                  disabled={deletePayment.isPending}
                  className="flex size-8 items-center justify-center rounded-[6px] text-subtle transition-colors duration-200 hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Удалить платёж"
                  title="Удалить"
                >
                  <Icon name="trash" size={15} />
                </button>
              </div>
            </div>
          )
        })}
      </div>

      <ReminderToggle payments={payments ?? []} />

      {editorOpen && (
        <RegularPaymentModal
          key={editingPayment ? `edit-${editingPayment.id}` : 'create'}
          payment={editingPayment}
          onClose={closeEditor}
        />
      )}

      <Modal
        open={deleteTarget !== null}
        onClose={closeDeleteModal}
        title="Удалить платёж?"
        description={
          deleteTarget
            ? `Регулярный платёж «${deleteTarget.name}» перестанет создаваться. Уже созданные операции останутся.`
            : undefined
        }
        swipeToClose
      >
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={closeDeleteModal}
            disabled={deletePayment.isPending}
          >
            Отмена
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={handleDelete}
            loading={deletePayment.isPending}
          >
            Удалить
          </Button>
        </div>
      </Modal>
    </Card>
  )
}
