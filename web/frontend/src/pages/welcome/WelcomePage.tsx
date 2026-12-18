import { Link, useLocation } from 'react-router-dom'

import { cn } from '@/shared/lib/cn'
import { markWelcomeSeen } from '@/shared/lib/welcome'
import { Icon, type IconName } from '@/shared/ui/Icon'
import { Reveal } from '@/shared/ui/Reveal'

const features: Array<{ icon: IconName; title: string; text: string }> = [
  {
    icon: 'accounts',
    title: 'Все счета в одном месте',
    text: 'Карты, наличные, накопления и валютные счета. Общий баланс — в вашей базовой валюте.',
  },
  {
    icon: 'target',
    title: 'Сколько можно тратить сегодня',
    text: 'Safe-to-Spend учитывает остаток, обязательные платежи до зарплаты и ваш резерв.',
  },
  {
    icon: 'analytics',
    title: 'Аналитика и отчёты',
    text: 'График по месяцам, сравнение периодов и отчёт за произвольный отрезок времени.',
  },
  {
    icon: 'budgets',
    title: 'Бюджеты и лимиты',
    text: 'Месячные лимиты по категориям расходов с прогрессом и предупреждением о перерасходе.',
  },
  {
    icon: 'transfer',
    title: 'Переводы между счетами',
    text: 'Переводите деньги между своими счетами — переводы не искажают доходы и расходы.',
  },
  {
    icon: 'calendar',
    title: 'Регулярные платежи',
    text: 'Автозапись расхода в день платежа, пауза и возобновление, контроль обязательных списаний.',
  },
  {
    icon: 'bell',
    title: 'Напоминания о платежах',
    text: 'Локальные уведомления в установленном приложении подскажут, что и когда оплатить.',
  },
  {
    icon: 'coins',
    title: 'Валюты и курсы',
    text: 'Счета в разных валютах пересчитываются в базовую — общий баланс и отчёты всегда в одной валюте.',
  },
  {
    icon: 'download',
    title: 'Импорт и экспорт CSV',
    text: 'Выгружайте операции в CSV и загружайте выписки обратно — с предпросмотром перед импортом.',
  },
  {
    icon: 'categories',
    title: 'Свои категории',
    text: 'Доходы и расходы отдельно, свои названия, иконки и цвета. Архивные остаются в истории.',
  },
  {
    icon: 'shield',
    title: 'Безопасность аккаунта',
    text: 'Смена и восстановление пароля по email, завершение сессий и полное удаление аккаунта.',
  },
  {
    icon: 'offline',
    title: 'Работает как приложение',
    text: 'Устанавливается на телефон как PWA, открывает оболочку офлайн и обновляется без перезагрузки.',
  },
]

const analyticsMonths = [
  { month: 'июл', income: 78, expense: 62 },
  { month: 'авг', income: 78, expense: 68 },
  { month: 'сен', income: 78, expense: 59 },
  { month: 'окт', income: 78, expense: 64 },
  { month: 'ноя', income: 78, expense: 61 },
  { month: 'дек', income: 78, expense: 56 },
]

const analyticsStats = [
  { label: 'Доходы', value: '145 000 ₽', tone: 'text-fg' },
  { label: 'Расходы', value: '92 740 ₽', tone: 'text-fg' },
  { label: 'Чистый поток', value: '+52 260 ₽', tone: 'text-success' },
]

const analyticsCategories = [
  { name: 'Жильё', amount: '45 000 ₽', share: 48 },
  { name: 'Продукты', amount: '24 800 ₽', share: 27 },
  { name: 'Транспорт', amount: '9 600 ₽', share: 10 },
]

const periodComparison = [
  { label: 'Расходы', value: '92 740 ₽', delta: '−8,6%', tone: 'text-success' },
  { label: 'Доходы', value: '145 000 ₽', delta: 'без изменений', tone: 'text-subtle' },
  { label: 'Чистый поток', value: '+52 260 ₽', delta: '+15,4%', tone: 'text-success' },
]

const analyticsPoints = [
  {
    title: 'Динамика по месяцам',
    text: 'Доходы и расходы на одном графике за 3, 6 или 12 месяцев.',
  },
  {
    title: 'Сравнение периодов',
    text: 'Сразу видно, на сколько выросли или снизились траты по сравнению с прошлым месяцем.',
  },
  {
    title: 'Отчёт за любой отрезок',
    text: 'Выберите даты, счёт и категории — получите суммы, структуру расходов и число операций.',
  },
]

const steps = [
  {
    title: 'Добавьте счета',
    text: 'Карта, наличные или накопления — в любой валюте. Начальный баланс можно указать сразу.',
  },
  {
    title: 'Записывайте операции',
    text: 'Расходы, доходы, переводы и регулярные платежи занимают пару секунд. Всё пересчитывается автоматически.',
  },
  {
    title: 'Смотрите картину',
    text: 'Дневной лимит, бюджеты, отчёты и напоминания обновляются без таблиц и ручных формул.',
  },
]

const previewStats = [
  { label: 'На счетах', value: '62 450 ₽' },
  { label: 'Обязательные', value: '−6 850 ₽' },
  { label: 'Свободно', value: '49 355 ₽' },
]

const previewOperations: Array<{
  icon: IconName
  title: string
  meta: string
  amount: string
  tone: string
}> = [
  {
    icon: 'receipt',
    title: 'Аренда квартиры',
    meta: '5 дек · Зарплатная карта',
    amount: '−45 000 ₽',
    tone: 'text-fg',
  },
  {
    icon: 'wallet',
    title: 'Продукты',
    meta: '19 дек · Зарплатная карта',
    amount: '−2 480 ₽',
    tone: 'text-fg',
  },
  {
    icon: 'cash',
    title: 'Метро и такси',
    meta: '19 дек · Наличные',
    amount: '−640 ₽',
    tone: 'text-fg',
  },
]

const primaryButton =
  'inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-accent bg-accent px-4 text-[13px] font-medium text-white transition-colors duration-200 hover:border-accent-hover hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

const secondaryButton =
  'inline-flex h-10 items-center justify-center whitespace-nowrap rounded-[8px] border border-line px-4 text-[13px] font-medium text-fg transition-colors duration-200 hover:border-line-strong hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export function WelcomePage() {
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/'
  const loginState = { from }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link to="/welcome" className="flex items-center gap-2.5">
            <span className="flex size-7 items-center justify-center rounded-[7px] bg-accent text-[13px] font-semibold text-white">
              ₸
            </span>
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-fg">
              Финтрекер
            </span>
          </Link>

          <div className="flex items-center gap-6">
            <nav className="hidden items-center gap-6 text-[13px] text-muted sm:flex">
              <a href="#analytics" className="transition-colors duration-200 hover:text-fg">
                Аналитика
              </a>
              <a href="#features" className="transition-colors duration-200 hover:text-fg">
                Возможности
              </a>
              <a href="#how" className="transition-colors duration-200 hover:text-fg">
                Как это работает
              </a>
            </nav>
            <Link
              to="/login"
              state={loginState}
              onClick={markWelcomeSeen}
              className="inline-flex h-8 items-center justify-center rounded-[8px] border border-line px-3 text-xs font-medium text-fg transition-colors duration-200 hover:border-line-strong hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Войти
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 sm:px-8">
        <section className="grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:py-24">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-subtle">
              Личные финансы в одной картине
            </p>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.06] tracking-[-0.03em] text-fg sm:text-5xl lg:text-[54px]">
              Деньги под контролем — без таблиц и хаоса
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-muted sm:text-base">
              Финтрекер собирает счета, доходы и расходы в одном месте, показывает, сколько
              можно спокойно тратить сегодня, следит за регулярными платежами и помогает видеть
              картину в динамике — с бюджетами, отчётами, импортом CSV и напоминаниями.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/login"
                state={loginState}
                onClick={markWelcomeSeen}
                className={primaryButton}
              >
                Начать
                <Icon name="arrowRight" size={14} />
              </Link>
              <a href="#how" className={secondaryButton}>
                Как это работает
              </a>
            </div>
          </div>

          <div className="w-full max-w-[460px] lg:ml-auto">
            <div className="overflow-hidden rounded-[10px] border border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-5 py-3">
                <span className="text-xs font-medium text-muted">Дашборд</span>
                <span className="inline-flex items-center gap-1.5 text-[11px] tabular-nums text-subtle">
                  <Icon name="calendar" size={12} />
                  декабрь 2026
                </span>
              </div>

              <div className="p-5">
                <p className="text-[13px] text-muted">Можно тратить сегодня</p>
                <div className="mt-2 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                  <p className="text-[32px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-fg sm:text-[34px]">
                    8 225 ₽
                  </p>
                  <span className="rounded-[6px] border border-line bg-white/[0.03] px-2 py-1 text-[11px] font-medium tabular-nums text-muted">
                    6 дн. до дохода
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-[8px] border border-line bg-line">
                  {previewStats.map((stat) => (
                    <div key={stat.label} className="min-w-0 bg-surface px-2 py-2.5 sm:px-3">
                      <p className="truncate text-[10px] text-subtle sm:text-[11px]">{stat.label}</p>
                      <p className="mt-0.5 whitespace-nowrap text-[11px] font-medium tabular-nums text-fg sm:text-[13px]">
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-3 rounded-[8px] border border-line bg-white/[0.02] px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-1.5 text-muted">
                      <Icon name="shield" size={13} className="text-subtle" />
                      Резерв 10%
                    </span>
                    <span className="font-medium tabular-nums text-fg">−6 245 ₽</span>
                  </div>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="h-full w-[10%] rounded-full bg-warning/80" />
                  </div>
                </div>
              </div>

              <div className="border-t border-line px-5 py-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-medium text-muted">Последние операции</span>
                  <span className="text-[11px] text-faint">декабрь</span>
                </div>
                <div className="flex flex-col gap-2.5">
                  {previewOperations.map((operation) => (
                    <div key={operation.title} className="flex items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.02] text-subtle">
                        <Icon name={operation.icon} size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-fg">
                          {operation.title}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-subtle">
                          {operation.meta}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'shrink-0 text-[13px] font-medium tabular-nums',
                          operation.tone,
                        )}
                      >
                        {operation.amount}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="analytics" className="scroll-mt-20 border-t border-line py-14 sm:py-20">
          <Reveal className="grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
            <div className="w-full max-w-[540px]">
              <div className="overflow-hidden rounded-[10px] border border-line bg-surface">
                <div className="flex items-center justify-between border-b border-line px-5 py-3">
                  <span className="text-xs font-medium text-muted">Аналитика</span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] tabular-nums text-subtle">
                    <Icon name="calendar" size={12} />
                    декабрь 2026
                  </span>
                </div>

                <div className="p-5">
                  <div className="grid grid-cols-3 gap-px overflow-hidden rounded-[8px] border border-line bg-line">
                    {analyticsStats.map((stat) => (
                      <div key={stat.label} className="min-w-0 bg-surface px-2 py-2.5 sm:px-3">
                        <p className="text-[10px] leading-[1.25] text-subtle sm:text-[11px]">
                          {stat.label}
                        </p>
                        <p
                          className={cn(
                            'mt-1 whitespace-nowrap text-[11px] font-medium tabular-nums sm:text-[13px]',
                            stat.tone,
                          )}
                        >
                          {stat.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 rounded-[8px] border border-line bg-white/[0.02] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-fg">Динамика по месяцам</span>
                      <div className="flex items-center gap-3 text-[11px] text-subtle">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-1.5 rounded-full bg-accent" />
                          Доходы
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-1.5 rounded-full bg-[#52525b]" />
                          Расходы
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 flex h-28 items-end gap-2 sm:gap-3" aria-hidden="true">
                      {analyticsMonths.map((item) => (
                        <div
                          key={item.month}
                          className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                        >
                          <div className="flex h-full w-full items-end justify-center gap-[3px]">
                            <div
                              className="w-1/3 max-w-[10px] rounded-t-[2px] bg-accent/80"
                              style={{ height: `${item.income}%` }}
                            />
                            <div
                              className="w-1/3 max-w-[10px] rounded-t-[2px] bg-[#3f3f46]"
                              style={{ height: `${item.expense}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-subtle">{item.month}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-medium text-fg">Расходы по категориям</p>
                      <div className="mt-3 flex flex-col gap-2.5">
                        {analyticsCategories.map((category) => (
                          <div key={category.name}>
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="truncate text-muted">{category.name}</span>
                              <span className="shrink-0 tabular-nums text-fg">
                                {category.amount}
                              </span>
                            </div>
                            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                              <div
                                className="h-full rounded-full bg-accent/80"
                                style={{ width: `${Math.min(category.share * 2, 100)}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="text-xs font-medium text-fg">Сравнение периодов</p>
                      <p className="mt-1 text-[11px] text-subtle">декабрь к ноябрю</p>
                      <div className="mt-2.5 flex flex-col gap-2">
                        {periodComparison.map((row) => (
                          <div
                            key={row.label}
                            className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-[11px]"
                          >
                            <span className="text-muted">{row.label}</span>
                            <span className="flex items-baseline gap-2">
                              <span className="font-medium tabular-nums text-fg">{row.value}</span>
                              <span className={cn('tabular-nums', row.tone)}>{row.delta}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-subtle">
                Аналитика и отчёты
              </p>
              <h2 className="mt-3 text-2xl font-semibold tracking-[-0.02em] text-fg sm:text-[28px]">
                Видно, куда уходят деньги и что изменилось
              </h2>
              <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted">
                Графики и отчёты строятся по вашим операциям автоматически. Переводы между
                счетами не искажают картину, а сравнение периодов показывает реальную динамику.
              </p>

              <ul className="mt-6 flex flex-col gap-4">
                {analyticsPoints.map((point) => (
                  <li key={point.title} className="flex gap-3">
                    <Icon name="check" size={14} className="mt-0.5 text-accent" />
                    <div>
                      <p className="text-[13px] font-medium text-fg">{point.title}</p>
                      <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
                        {point.text}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </section>

        <section id="features" className="scroll-mt-20 border-t border-line py-14 sm:py-20">
          <Reveal>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-subtle">
              Возможности
            </p>
            <h2 className="mt-3 text-2xl font-semibold tracking-[-0.02em] text-fg sm:text-[28px]">
              Всё, чтобы видеть полную картину
            </h2>
            <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted">
              Без сложных настроек и ручных формул: счета, операции, регулярные платежи, аналитика и лимиты
              считаются автоматически.
            </p>
          </Reveal>

          <Reveal className="mt-8">
            <div className="grid gap-px overflow-hidden rounded-[10px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <article key={feature.title} className="bg-surface p-5 sm:p-6">
                  <span className="flex size-8 items-center justify-center rounded-[7px] border border-line bg-white/[0.02] text-muted">
                    <Icon name={feature.icon} size={16} />
                  </span>
                  <h3 className="mt-4 text-[14px] font-medium text-fg">{feature.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{feature.text}</p>
                </article>
              ))}
            </div>
          </Reveal>
        </section>

        <section id="how" className="scroll-mt-20 border-t border-line py-14 sm:py-20">
          <Reveal>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-subtle">
              Как это работает
            </p>
            <h2 className="mt-3 text-2xl font-semibold tracking-[-0.02em] text-fg sm:text-[28px]">
              Три шага до понятного бюджета
            </h2>
          </Reveal>

          <Reveal className="mt-8">
            <ol className="grid gap-8 md:grid-cols-3 md:gap-0">
              {steps.map((step, index) => (
                <li
                  key={step.title}
                  className={cn(
                    'border-t border-line pt-5',
                    index > 0 && 'md:border-l md:pl-6',
                    index < steps.length - 1 && 'md:pr-6',
                  )}
                >
                  <span className="text-xs font-medium tabular-nums text-subtle">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <h3 className="mt-2 text-[14px] font-medium text-fg">{step.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{step.text}</p>
                </li>
              ))}
            </ol>
          </Reveal>
        </section>

        <section className="border-t border-line py-14 sm:py-20">
          <Reveal>
            <div className="rounded-[10px] border border-line bg-surface p-6 sm:p-10">
              <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
                <div className="max-w-xl">
                  <h2 className="text-2xl font-semibold tracking-[-0.02em] text-fg sm:text-[28px]">
                    Начните с одного счёта
                  </h2>
                  <p className="mt-2 text-[15px] leading-relaxed text-muted">
                    Через минуту вы увидите, сколько можно тратить сегодня — и куда на самом
                    деле уходят деньги.
                  </p>
                </div>
                <Link
                  to="/login"
                  state={loginState}
                  onClick={markWelcomeSeen}
                  className={cn(primaryButton, 'self-start md:self-auto')}
                >
                  Войти в Финтрекер
                  <Icon name="arrowRight" size={14} />
                </Link>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-subtle sm:px-8">
          <span>© 2026 Финтрекер — личный финансовый трекер</span>
          <Link
            to="/login"
            state={loginState}
            onClick={markWelcomeSeen}
            className="text-muted transition-colors duration-200 hover:text-fg"
          >
            Войти
          </Link>
        </div>
      </footer>
    </div>
  )
}
