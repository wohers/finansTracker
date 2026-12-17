import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { AuthShell } from '@/features/auth/AuthShell'
import { useLogin } from '@/shared/api/queries'
import { clearFlash, readFlash } from '@/shared/lib/flash'
import { Button } from '@/shared/ui/Button'
import { Icon } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const login = useLogin()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [flash] = useState(() => readFlash())

  useEffect(() => {
    clearFlash()
  }, [])

  const state = location.state as { from?: string; notice?: string } | null
  const from = state?.from ?? '/'
  const notice = state?.notice ?? flash

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    login.mutate(
      { email: email.trim(), password },
      { onSuccess: () => navigate(from, { replace: true }) },
    )
  }

  return (
    <AuthShell
      title="Вход"
      subtitle="Продолжите вести учёт своих денег"
      footer={
        <>
          Нет аккаунта?{' '}
          <Link
            to="/register"
            className="font-medium text-accent transition-colors duration-200 hover:text-accent-hover"
          >
            Зарегистрироваться
          </Link>
        </>
      }
    >
      {notice && (
        <p className="mb-4 flex items-start gap-2 rounded-[8px] border border-success/25 bg-success/10 px-3 py-2 text-[13px] leading-snug text-success">
          <Icon name="check" size={14} className="mt-0.5" />
          <span>{notice}</span>
        </p>
      )}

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
        />
        <div className="flex flex-col gap-1.5">
          <Input
            label="Пароль"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
          />
          <Link
            to="/forgot-password"
            className="self-end text-xs font-medium text-accent transition-colors duration-200 hover:text-accent-hover"
          >
            Забыли пароль?
          </Link>
        </div>

        {login.error && (
          <p className="flex items-start gap-2 rounded-[8px] border border-danger/25 bg-danger/10 px-3 py-2 text-[13px] leading-snug text-danger">
            <Icon name="alert" size={14} className="mt-0.5" />
            <span>{login.error.message}</span>
          </p>
        )}

        <Button type="submit" loading={login.isPending} className="mt-1 w-full">
          Войти
        </Button>
      </form>
    </AuthShell>
  )
}
