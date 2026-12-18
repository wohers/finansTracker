import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'

import { AuthShell } from '@/features/auth/AuthShell'
import { useConfirmPasswordReset } from '@/shared/api/queries'
import { Button } from '@/shared/ui/Button'
import { Icon } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'

export function ResetPasswordPage() {
  const { uid = '', token: pathToken = '' } = useParams()
  const location = useLocation()
  // Новая ссылка: /reset-password/<uid>#token=<token> (фрагмент не уходит в логи).
  // Старые ссылки с токеном в пути продолжают работать.
  const hashToken =
    new URLSearchParams(location.hash.replace(/^#/, '')).get('token') ?? ''
  const token = hashToken || pathToken
  const confirmReset = useConfirmPasswordReset()

  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const linkInvalid = !uid || !token

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()

    if (password.length < 8) {
      setLocalError('Пароль должен быть не короче 8 символов')
      return
    }
    if (password !== repeat) {
      setLocalError('Пароли не совпадают')
      return
    }

    setLocalError(null)
    confirmReset.mutate(
      { uid, token, new_password: password },
      { onSuccess: () => setDone(true) },
    )
  }

  const error = localError ?? confirmReset.error?.message ?? null

  return (
    <AuthShell
      title="Новый пароль"
      subtitle="Придумайте пароль, которым будете входить в Финтрекер"
      footer={
        <>
          Ссылка не работает?{' '}
          <Link
            to="/forgot-password"
            className="font-medium text-accent transition-colors duration-200 hover:text-accent-hover"
          >
            Запросить новую
          </Link>
        </>
      }
    >
      {done ? (
        <div className="flex flex-col gap-4">
          <p className="flex items-start gap-2 rounded-[8px] border border-success/25 bg-success/10 px-3 py-2.5 text-[13px] leading-snug text-success">
            <Icon name="check" size={14} className="mt-0.5" />
            <span>Пароль изменён. Все старые сессии завершены.</span>
          </p>
          <Link
            to="/login"
            className="inline-flex h-9 w-full items-center justify-center rounded-[8px] border border-accent bg-accent px-3.5 text-[13px] font-medium text-white transition-colors duration-200 hover:border-accent-hover hover:bg-accent-hover"
          >
            Войти с новым паролем
          </Link>
        </div>
      ) : linkInvalid ? (
        <div className="flex flex-col gap-4">
          <p className="flex items-start gap-2 rounded-[8px] border border-danger/25 bg-danger/10 px-3 py-2.5 text-[13px] leading-snug text-danger">
            <Icon name="alert" size={14} className="mt-0.5" />
            <span>Ссылка для сброса пароля неполная или повреждена.</span>
          </p>
          <Link
            to="/forgot-password"
            className="inline-flex h-9 w-full items-center justify-center rounded-[8px] border border-line bg-transparent px-3.5 text-[13px] font-medium text-fg transition-colors duration-200 hover:border-line-strong hover:bg-white/[0.04]"
          >
            Запросить новую ссылку
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            label="Новый пароль"
            name="new_password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
              setLocalError(null)
            }}
            placeholder="Минимум 8 символов"
            hint="Не используйте простые пароли вроде 12345678"
          />
          <Input
            label="Повторите пароль"
            name="repeat_password"
            type="password"
            autoComplete="new-password"
            required
            value={repeat}
            onChange={(event) => {
              setRepeat(event.target.value)
              setLocalError(null)
            }}
            placeholder="Ещё раз"
          />

          {error && (
            <p className="flex items-start gap-2 rounded-[8px] border border-danger/25 bg-danger/10 px-3 py-2 text-[13px] leading-snug text-danger">
              <Icon name="alert" size={14} className="mt-0.5" />
              <span>{error}</span>
            </p>
          )}

          <Button type="submit" loading={confirmReset.isPending} className="mt-1 w-full">
            Сохранить пароль
          </Button>
        </form>
      )}
    </AuthShell>
  )
}
