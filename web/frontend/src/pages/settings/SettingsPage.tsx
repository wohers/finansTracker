import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { useAuthStore } from '@/entities/session/authStore'
import { RegularPaymentsCard } from '@/features/regular-payments/RegularPaymentsCard'
import {
  useChangePassword,
  useCurrencies,
  useDeleteUserAccount,
  useUpdateProfile,
} from '@/shared/api/queries'
import { clearApiCache } from '@/shared/api/client'
import type { User } from '@/shared/api/types'
import { setFlash } from '@/shared/lib/flash'
import { Button } from '@/shared/ui/Button'
import { Card } from '@/shared/ui/Card'
import { Icon } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'
import { Modal } from '@/shared/ui/Modal'
import { PageHeader } from '@/shared/ui/PageHeader'
import { Select } from '@/shared/ui/Select'
import { PageLoader } from '@/shared/ui/Spinner'
import { toast } from '@/shared/ui/toastStore'

export function SettingsPage() {
  const user = useAuthStore((state) => state.user)

  if (!user) {
    return <PageLoader />
  }

  return <SettingsContent key={user.id} user={user} />
}

function SettingsContent({ user }: { user: User }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const logout = useAuthStore((state) => state.logout)
  const { data: currencies } = useCurrencies()
  const updateProfile = useUpdateProfile()
  const changePassword = useChangePassword()
  const deleteAccount = useDeleteUserAccount()

  const [payday, setPayday] = useState(user.payday ? String(user.payday) : '')
  const [bufferPercent, setBufferPercent] = useState(String(Number(user.buffer_percent)))
  const [currencyId, setCurrencyId] = useState(
    user.preferred_currency ? String(user.preferred_currency.id) : '',
  )

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [repeatPassword, setRepeatPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deletePassword, setDeletePassword] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState('')
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const preferredCurrencyId =
    currencies?.find((currency) => currency.id === user.preferred_currency?.id)?.id ??
    currencies?.[0]?.id
  const effectiveCurrencyId = currencyId || (preferredCurrencyId ? String(preferredCurrencyId) : '')

  const handleSaveProfile = (event: React.FormEvent) => {
    event.preventDefault()

    updateProfile.mutate(
      {
        payday: payday ? Number(payday) : null,
        buffer_percent: Number(bufferPercent) || 0,
        preferred_currency_id: effectiveCurrencyId
          ? Number(effectiveCurrencyId)
          : undefined,
      },
      {
        onSuccess: () => toast('Настройки сохранены'),
        onError: (error) => toast(error.message, 'error'),
      },
    )
  }

  const handleChangePassword = (event: React.FormEvent) => {
    event.preventDefault()

    if (newPassword.length < 8) {
      setPasswordError('Новый пароль должен быть не короче 8 символов')
      return
    }
    if (newPassword !== repeatPassword) {
      setPasswordError('Новые пароли не совпадают')
      return
    }
    if (newPassword === currentPassword) {
      setPasswordError('Новый пароль должен отличаться от текущего')
      return
    }

    setPasswordError(null)
    changePassword.mutate(
      { current_password: currentPassword, new_password: newPassword },
      {
        onSuccess: () => {
          setCurrentPassword('')
          setNewPassword('')
          setRepeatPassword('')
          toast('Пароль изменён. Остальные сессии завершены')
        },
        onError: (error) => setPasswordError(error.message),
      },
    )
  }

  const openDeleteModal = () => {
    setDeletePassword('')
    setDeleteConfirm('')
    setDeleteError(null)
    setDeleteOpen(true)
  }

  const closeDeleteModal = () => {
    if (deleteAccount.isPending) {
      return
    }
    setDeleteOpen(false)
  }

  const handleDeleteAccount = (event: React.FormEvent) => {
    event.preventDefault()

    if (!deletePassword) {
      setDeleteError('Введите пароль')
      return
    }
    if (deleteConfirm.trim().toUpperCase() !== 'УДАЛИТЬ') {
      setDeleteError('Введите слово УДАЛИТЬ для подтверждения')
      return
    }

    setDeleteError(null)
    deleteAccount.mutate(
      { password: deletePassword, confirm: deleteConfirm },
      {
        onSuccess: () => {
          setDeleteOpen(false)
          setFlash('Аккаунт и все его данные удалены')
          logout()
          queryClient.clear()
          void clearApiCache()
          navigate('/login', { replace: true })
        },
        onError: (error) => setDeleteError(error.message),
      },
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Настройки"
        description="Формула Safe-to-Spend, валюта профиля и обязательные платежи"
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4 sm:p-5">
          <h2 className="text-[13px] font-medium text-fg">Профиль и Safe-to-Spend</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-subtle">
            Базовая валюта используется для отчётов, день дохода — для расчёта дневного лимита.
          </p>

          <form onSubmit={handleSaveProfile} className="mt-4 flex flex-col gap-4">
            <Input label="Email" name="email" value={user.email} disabled />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="День зарплаты"
                name="payday"
                type="number"
                min="1"
                max="28"
                value={payday}
                onChange={(event) => setPayday(event.target.value)}
                placeholder="Например, 20"
                hint="1–28, чтобы было во всех месяцах"
              />
              <Input
                label="Резерв, %"
                name="buffer_percent"
                type="number"
                min="0"
                max="100"
                step="1"
                value={bufferPercent}
                onChange={(event) => setBufferPercent(event.target.value)}
                hint="Доля денег на счетах, которую не тратим. При 100% дневной лимит станет 0"
              />
            </div>

            <Select
              label="Базовая валюта"
              name="preferred_currency"
              value={effectiveCurrencyId}
              onChange={(event) => setCurrencyId(event.target.value)}
            >
              {currencies?.map((currency) => (
                <option key={currency.id} value={currency.id}>
                  {currency.code} — {currency.name}
                </option>
              ))}
            </Select>

            {updateProfile.error && (
              <p className="rounded-[8px] border border-danger/25 bg-danger/[0.07] px-3 py-2.5 text-[13px] text-danger">
                {updateProfile.error.message}
              </p>
            )}

            <div>
              <Button type="submit" loading={updateProfile.isPending}>
                Сохранить
              </Button>
            </div>
          </form>
        </Card>

        <RegularPaymentsCard />

        <Card className="p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Icon name="shield" size={15} className="text-subtle" />
            <h2 className="text-[13px] font-medium text-fg">Безопасность</h2>
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-subtle">
            После смены пароля остальные сессии завершатся — на этом устройстве вход
            сохранится.
          </p>

          <form onSubmit={handleChangePassword} className="mt-4 flex flex-col gap-3">
            <Input
              label="Текущий пароль"
              name="current_password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => {
                setCurrentPassword(event.target.value)
                setPasswordError(null)
              }}
              placeholder="••••••••"
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Новый пароль"
                name="new_password"
                type="password"
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(event) => {
                  setNewPassword(event.target.value)
                  setPasswordError(null)
                }}
                placeholder="Минимум 8 символов"
              />
              <Input
                label="Повторите новый пароль"
                name="repeat_password"
                type="password"
                autoComplete="new-password"
                required
                value={repeatPassword}
                onChange={(event) => {
                  setRepeatPassword(event.target.value)
                  setPasswordError(null)
                }}
                placeholder="Ещё раз"
              />
            </div>

            {passwordError && (
              <p className="flex items-start gap-2 rounded-[8px] border border-danger/25 bg-danger/10 px-3 py-2 text-[13px] leading-snug text-danger">
                <Icon name="alert" size={14} className="mt-0.5" />
                <span>{passwordError}</span>
              </p>
            )}

            <div>
              <Button type="submit" loading={changePassword.isPending}>
                Сменить пароль
              </Button>
            </div>
          </form>
        </Card>

        <Card className="p-4 sm:p-5 lg:col-span-2">
          <h2 className="text-[13px] font-medium text-danger">Удаление аккаунта</h2>
          <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-subtle">
            Аккаунт, счета, операции, бюджеты, категории и регулярные платежи будут удалены
            навсегда. Это действие нельзя отменить.
          </p>
          <div className="mt-4">
            <Button type="button" variant="danger" onClick={openDeleteModal}>
              <Icon name="trash" size={14} />
              Удалить аккаунт
            </Button>
          </div>
        </Card>
      </div>

      <Modal
        open={deleteOpen}
        onClose={closeDeleteModal}
        title="Удалить аккаунт?"
        description="Все ваши данные будут удалены без возможности восстановления."
        swipeToClose
      >
        <form onSubmit={handleDeleteAccount} className="flex flex-col gap-4">
          <Input
            label="Текущий пароль"
            name="delete_password"
            type="password"
            autoComplete="current-password"
            required
            value={deletePassword}
            onChange={(event) => {
              setDeletePassword(event.target.value)
              setDeleteError(null)
            }}
            placeholder="••••••••"
          />
          <Input
            label="Подтверждение"
            name="delete_confirm"
            required
            value={deleteConfirm}
            onChange={(event) => {
              setDeleteConfirm(event.target.value)
              setDeleteError(null)
            }}
            placeholder="УДАЛИТЬ"
            hint="Введите слово УДАЛИТЬ, чтобы подтвердить удаление"
          />

          {deleteError && (
            <p className="flex items-start gap-2 rounded-[8px] border border-danger/25 bg-danger/10 px-3 py-2 text-[13px] leading-snug text-danger">
              <Icon name="alert" size={14} className="mt-0.5" />
              <span>{deleteError}</span>
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={closeDeleteModal}
              disabled={deleteAccount.isPending}
            >
              Отмена
            </Button>
            <Button type="submit" variant="danger" loading={deleteAccount.isPending}>
              Удалить навсегда
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
