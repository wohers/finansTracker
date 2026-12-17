import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'

import { useAuthStore } from '@/entities/session/authStore'
import {
  useAccounts,
  useCategories,
  useCreateRegularPayment,
  useCurrencies,
  useUpdateRegularPayment,
} from '@/shared/api/queries'
import type { RegularPaymentInput, RegularPaymentUpdateInput } from '@/shared/api/queries'
import type { RegularPayment } from '@/shared/api/types'
import { cn } from '@/shared/lib/cn'
import { moneyInputValue } from '@/shared/lib/format'
import { Button } from '@/shared/ui/Button'
import { Input } from '@/shared/ui/Input'
import { Modal } from '@/shared/ui/Modal'
import { PageLoader } from '@/shared/ui/Spinner'
import { Select } from '@/shared/ui/Select'
import { toast } from '@/shared/ui/toastStore'

interface RegularPaymentModalProps {
  /** null — создание нового платежа */
  payment: RegularPayment | null
  onClose: () => void
}

export function RegularPaymentModal({ payment, onClose }: RegularPaymentModalProps) {
  const user = useAuthStore((state) => state.user)
  const { data: currencies } = useCurrencies()
  const { data: accounts, isLoading: accountsLoading } = useAccounts()
  const { data: categories, isLoading: categoriesLoading } = useCategories('expense')
  const createPayment = useCreateRegularPayment()
  const updatePayment = useUpdateRegularPayment()

  const [name, setName] = useState(payment?.name ?? '')
  const [amount, setAmount] = useState(
    payment ? moneyInputValue(payment.amount) : '',
  )
  const [currencyId, setCurrencyId] = useState(
    payment ? String(payment.currency.id) : '',
  )
  const [day, setDay] = useState(payment ? String(payment.day_of_month) : '1')
  const [accountId, setAccountId] = useState(
    payment?.account ? String(payment.account.id) : '',
  )
  const [categoryId, setCategoryId] = useState(
    payment?.category ? String(payment.category.id) : '',
  )

  const accountOptions = useMemo(() => {
    const list = (accounts ?? []).filter((account) => !account.is_archived)
    const current = payment?.account
    if (current && !list.some((account) => account.id === current.id)) {
      list.push(current)
    }
    return list
  }, [accounts, payment])

  const categoryOptions = useMemo(() => {
    const list = (categories ?? []).filter((category) => !category.is_archived)
    const current = payment?.category
    if (current && !list.some((category) => category.id === current.id)) {
      list.push(current)
    }
    return list
  }, [categories, payment])

  const defaultCurrencyId = user?.preferred_currency?.id ?? currencies?.[0]?.id
  const effectiveCurrencyId =
    currencyId || (defaultCurrencyId ? String(defaultCurrencyId) : '')
  const effectiveAccountId =
    accountId || (accountOptions[0] ? String(accountOptions[0].id) : '')
  const effectiveCategoryId =
    categoryId || (categoryOptions[0] ? String(categoryOptions[0].id) : '')

  const isPending = createPayment.isPending || updatePayment.isPending
  const isLoading = accountsLoading || categoriesLoading
  const missingSetup =
    !isLoading &&
    (accountOptions.length === 0 || categoryOptions.length === 0)

  const handleClose = () => {
    if (!isPending) {
      onClose()
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()

    const trimmedName = name.trim()
    const parsedAmount = Number(amount.replace(',', '.'))
    const parsedDay = Number(day)

    if (!trimmedName) {
      toast('Укажите название платежа', 'error')
      return
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      toast('Сумма должна быть больше нуля', 'error')
      return
    }
    if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 28) {
      toast('День месяца должен быть от 1 до 28', 'error')
      return
    }
    if (!effectiveCurrencyId) {
      toast('Выберите валюту платежа', 'error')
      return
    }
    if (!effectiveAccountId) {
      toast('Сначала создайте счёт для списания', 'error')
      return
    }
    if (!effectiveCategoryId) {
      toast('Сначала создайте категорию расходов', 'error')
      return
    }

    const payload: RegularPaymentInput = {
      name: trimmedName,
      amount: parsedAmount,
      currency_id: Number(effectiveCurrencyId),
      day_of_month: parsedDay,
      account_id: Number(effectiveAccountId),
      category_id: Number(effectiveCategoryId),
    }

    if (payment) {
      const updateInput: RegularPaymentUpdateInput = payload
      updatePayment.mutate(
        { id: payment.id, input: updateInput },
        {
          onSuccess: () => {
            toast('Платёж обновлён')
            onClose()
          },
          onError: (error) => toast(error.message, 'error'),
        },
      )
      return
    }

    createPayment.mutate(payload, {
      onSuccess: () => {
        toast('Платёж добавлен')
        onClose()
      },
      onError: (error) => toast(error.message, 'error'),
    })
  }

  return (
    <Modal
      open
      onClose={handleClose}
      title={payment ? 'Редактировать платёж' : 'Новый регулярный платёж'}
      description={
        payment
          ? 'Изменения применятся к следующим списаниям. Уже созданные операции останутся прежними.'
          : 'Операция расхода будет создаваться автоматически в выбранный день месяца.'
      }
      swipeToClose
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input
          label="Название"
          name="regular_payment_name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Аренда"
          autoFocus
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Сумма"
            name="regular_payment_amount"
            type="number"
            step="0.01"
            min="0.01"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0"
          />
          <Select
            label="Валюта платежа"
            name="regular_payment_currency"
            value={effectiveCurrencyId}
            onChange={(event) => setCurrencyId(event.target.value)}
          >
            {!effectiveCurrencyId && (
              <option value="" disabled>
                Выберите валюту
              </option>
            )}
            {currencies?.map((currency) => (
              <option key={currency.id} value={currency.id}>
                {currency.code} — {currency.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="День месяца"
            name="regular_payment_day"
            type="number"
            min="1"
            max="28"
            required
            value={day}
            onChange={(event) => setDay(event.target.value)}
            hint="1–28, чтобы число было в любом месяце"
          />
          <Select
            label="Счёт списания"
            name="regular_payment_account"
            value={effectiveAccountId}
            onChange={(event) => setAccountId(event.target.value)}
            disabled={accountOptions.length === 0}
          >
            {accountOptions.length === 0 && (
              <option value="">Нет доступных счетов</option>
            )}
            {accountOptions.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} · {account.currency.code}
                {account.is_archived ? ' (в архиве)' : ''}
              </option>
            ))}
          </Select>
        </div>

        <Select
          label="Категория расхода"
          name="regular_payment_category"
          value={effectiveCategoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          disabled={categoryOptions.length === 0}
        >
          {categoryOptions.length === 0 && (
            <option value="">Нет категорий расходов</option>
          )}
          {categoryOptions.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
              {category.is_archived ? ' (в архиве)' : ''}
            </option>
          ))}
        </Select>

        {isLoading && <PageLoader />}

        {missingSetup && (
          <p
            className={cn(
              'rounded-[8px] border border-line bg-white/[0.02] px-3 py-2.5',
              'text-xs leading-relaxed text-muted',
            )}
          >
            Для автосписания нужны счёт и категория расходов. Создайте их в разделах
            «Счета» и «Категории», затем вернитесь к платежу.
          </p>
        )}

        <p className="text-[11px] leading-relaxed text-faint">
          В день платежа расход появится на выбранном счёте. Если валюта счёта
          отличается от валюты платежа, сумма пересчитается по курсу.
        </p>

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={handleClose}
            disabled={isPending}
          >
            Отмена
          </Button>
          <Button type="submit" loading={isPending} disabled={missingSetup}>
            {payment ? 'Сохранить' : 'Добавить платёж'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
