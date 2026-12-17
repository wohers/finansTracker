import { useState } from 'react'
import { Link } from 'react-router-dom'

import { AuthShell } from '@/features/auth/AuthShell'
import { useRequestPasswordReset } from '@/shared/api/queries'
import { Button } from '@/shared/ui/Button'
import { Icon } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'

export function ForgotPasswordPage() {
  const requestReset = useRequestPasswordReset()
  const [email, setEmail] = useState('')
  const [sentMessage, setSentMessage] = useState<string | null>(null)

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    requestReset.mutate(email.trim(), {
      onSuccess: (response) => setSentMessage(response.data.message),
    })
  }

  return (
    <AuthShell
      title="Восстановление пароля"
      subtitle="Пришлём ссылку для сброса пароля на ваш email"
      footer={
        <>
          Вспомнили пароль?{' '}
          <Link
            to="/login"
            className="font-medium text-accent transition-colors duration-200 hover:text-accent-hover"
          >
            Войти
          </Link>
        </>
      }
    >
      {sentMessage ? (
        <div className="flex flex-col gap-4">
          <p className="flex items-start gap-2 rounded-[8px] border border-success/25 bg-success/10 px-3 py-2.5 text-[13px] leading-snug text-success">
            <Icon name="check" size={14} className="mt-0.5" />
            <span>{sentMessage}</span>
          </p>
          <p className="text-xs leading-relaxed text-subtle">
            Письмо может прийти в течение нескольких минут. Проверьте папку «Спам», если не
            нашли его во входящих.
          </p>
          <button
            type="button"
            onClick={() => setSentMessage(null)}
            className="self-start text-[13px] font-medium text-accent transition-colors duration-200 hover:text-accent-hover"
          >
            Отправить на другой email
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            hint="Укажите email, с которым регистрировались в Финтрекере"
          />

          {requestReset.error && (
            <p className="flex items-start gap-2 rounded-[8px] border border-danger/25 bg-danger/10 px-3 py-2 text-[13px] leading-snug text-danger">
              <Icon name="alert" size={14} className="mt-0.5" />
              <span>{requestReset.error.message}</span>
            </p>
          )}

          <Button type="submit" loading={requestReset.isPending} className="mt-1 w-full">
            Отправить ссылку
          </Button>
        </form>
      )}
    </AuthShell>
  )
}
