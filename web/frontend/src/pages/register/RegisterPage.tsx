import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { AuthShell } from '@/features/auth/AuthShell'
import { useCurrencies, useRegister } from '@/shared/api/queries'
import { toast } from '@/shared/ui/toastStore'
import { Button } from '@/shared/ui/Button'
import { Icon } from '@/shared/ui/Icon'
import { Input } from '@/shared/ui/Input'
import { Select } from '@/shared/ui/Select'

export function RegisterPage() {
  const navigate = useNavigate()
  const register = useRegister()
  const { data: currencies, isLoading: currenciesLoading } = useCurrencies()

  const [firstName, setFirstName] = useState('')
  const [secondName, setSecondName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [currencyId, setCurrencyId] = useState('')

  const defaultCurrency = currencies?.find((currency) => currency.code === 'KZT') ?? currencies?.[0]
  const effectiveCurrencyId = currencyId || (defaultCurrency ? String(defaultCurrency.id) : '')

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()

    if (password.length < 8) {
      toast('Пароль должен быть не короче 8 символов', 'error')
      return
    }
    if (!effectiveCurrencyId) {
      toast('Выберите базовую валюту', 'error')
      return
    }

    register.mutate(
      {
        email: email.trim(),
        first_name: firstName.trim(),
        second_name: secondName.trim(),
        password,
        preferred_currency: Number(effectiveCurrencyId),
      },
      {
        onSuccess: () => {
          toast('Аккаунт создан. Добавьте первый счёт')
          navigate('/accounts', { replace: true })
        },
      },
    )
  }

  return (
    <AuthShell
      title="Создать аккаунт"
      subtitle="Базовая валюта нужна для отчётов и Safe-to-Spend"
      footer={
        <>
          Уже есть аккаунт?{' '}
          <Link
            to="/login"
            className="font-medium text-accent transition-colors duration-200 hover:text-accent-hover"
          >
            Войти
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Имя"
            name="first_name"
            required
            value={firstName}
            onChange={(event) => setFirstName(event.target.value)}
            placeholder="Алия"
          />
          <Input
            label="Фамилия"
            name="second_name"
            required
            value={secondName}
            onChange={(event) => setSecondName(event.target.value)}
            placeholder="Ахметова"
          />
        </div>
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
        <Input
          label="Пароль"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Минимум 8 символов"
          hint="Используйте буквы и цифры"
        />
        <Select
          label="Базовая валюта"
          name="preferred_currency"
          required
          value={effectiveCurrencyId}
          onChange={(event) => setCurrencyId(event.target.value)}
          disabled={currenciesLoading}
        >
          {currenciesLoading && <option>Загрузка...</option>}
          {currencies?.map((currency) => (
            <option key={currency.id} value={currency.id}>
              {currency.code} — {currency.name}
            </option>
          ))}
        </Select>

        {register.error && (
          <p className="flex items-start gap-2 rounded-[8px] border border-danger/25 bg-danger/10 px-3 py-2 text-[13px] leading-snug text-danger">
            <Icon name="alert" size={14} className="mt-0.5" />
            <span>{register.error.message}</span>
          </p>
        )}

        <Button type="submit" loading={register.isPending} className="mt-1 w-full">
          Зарегистрироваться
        </Button>
      </form>
    </AuthShell>
  )
}
