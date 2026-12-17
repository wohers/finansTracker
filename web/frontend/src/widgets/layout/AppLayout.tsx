import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'

import { useAuthStore } from '@/entities/session/authStore'
import { RegularPaymentReminders } from '@/features/regular-payments/RegularPaymentReminders'
import { cn } from '@/shared/lib/cn'
import { useLogout, useMe } from '@/shared/api/queries'
import { Icon, type IconName } from '@/shared/ui/Icon'
import { Modal } from '@/shared/ui/Modal'
import { Toaster } from '@/shared/ui/Toaster'
import { OfflineBanner } from '@/widgets/offline/OfflineBanner'

interface NavItem {
  to: string
  label: string
  icon: IconName
  end?: boolean
  mobile?: boolean
  description?: string
  group: 'main' | 'manage'
}

const navItems: NavItem[] = [
  { to: '/', label: 'Дашборд', icon: 'dashboard', end: true, mobile: true, group: 'main' },
  { to: '/transactions', label: 'Операции', icon: 'transactions', mobile: true, group: 'main' },
  {
    to: '/analytics',
    label: 'Аналитика',
    icon: 'analytics',
    description: 'Тренды, графики и отчёты за период',
    group: 'main',
  },
  {
    to: '/budgets',
    label: 'Бюджеты',
    icon: 'budgets',
    mobile: true,
    group: 'main',
  },
  {
    to: '/accounts',
    label: 'Счета',
    icon: 'accounts',
    description: 'Балансы, переводы и архивация',
    group: 'manage',
  },
  {
    to: '/categories',
    label: 'Категории',
    icon: 'categories',
    description: 'Иконки, цвета и архив',
    group: 'manage',
  },
  {
    to: '/settings',
    label: 'Настройки',
    icon: 'settings',
    description: 'Профиль, валюта и платежи',
    group: 'manage',
  },
]

const navGroups: Array<{ id: NavItem['group']; label: string }> = [
  { id: 'main', label: 'Обзор' },
  { id: 'manage', label: 'Управление' },
]

const mobilePrimaryNav = navItems.filter((item) => item.mobile)
const mobileMoreNav = navItems.filter((item) => !item.mobile)

function initials(name: string): string {
  const trimmed = name.trim()
  return trimmed ? trimmed.charAt(0).toUpperCase() : '·'
}

export function AppLayout() {
  const { data: me } = useMe()
  const setUser = useAuthStore((state) => state.setUser)
  const user = useAuthStore((state) => state.user)
  const logout = useLogout()
  const location = useLocation()
  const [moreOpenPath, setMoreOpenPath] = useState<string | null>(null)
  const isMoreOpen = moreOpenPath === location.pathname

  useEffect(() => {
    if (me) {
      setUser(me)
    }
  }, [me, setUser])

  const openMore = () => setMoreOpenPath(location.pathname)
  const closeMore = () => setMoreOpenPath(null)

  const displayName = user?.first_name || user?.email || 'Пользователь'
  const isMoreSection = mobileMoreNav.some((item) => item.to === location.pathname)

  return (
    <div className="flex min-h-screen bg-canvas">
      <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col border-r border-line bg-panel px-3 py-4 md:flex">
        <div className="mb-5 flex items-center gap-2.5 px-1.5">
          <span className="flex size-7 items-center justify-center rounded-[7px] bg-accent text-[13px] font-semibold text-white">
            ₸
          </span>
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-fg">Финтрекер</span>
        </div>

        <nav className="flex flex-1 flex-col">
          {navGroups.map((group, groupIndex) => (
            <div key={group.id} className={groupIndex > 0 ? 'mt-5' : undefined}>
              <p className="mb-1.5 px-2.5 text-[11px] font-medium text-faint">{group.label}</p>
              <div className="flex flex-col gap-0.5">
                {navItems
                  .filter((item) => item.group === group.id)
                  .map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) =>
                        cn(
                          'flex h-8 items-center gap-2.5 rounded-[7px] px-2.5 text-[13px] transition-colors duration-200',
                          isActive
                            ? 'bg-white/[0.06] font-medium text-fg'
                            : 'text-muted hover:bg-white/[0.03] hover:text-fg',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            name={item.icon}
                            size={16}
                            className={isActive ? 'text-fg' : 'text-subtle'}
                          />
                          {item.label}
                        </>
                      )}
                    </NavLink>
                  ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="mt-4 flex items-center gap-2.5 border-t border-line pt-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.03] text-[11px] font-medium text-muted">
            {initials(displayName)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-medium leading-tight text-fg">{displayName}</p>
            <p className="truncate text-[11px] leading-tight text-subtle">{user?.email}</p>
          </div>
          <button
            type="button"
            onClick={() => logout.mutate()}
            className="rounded-[6px] p-1.5 text-subtle transition-colors duration-200 hover:bg-white/[0.05] hover:text-fg"
            aria-label="Выйти"
            title="Выйти"
          >
            <Icon name="logout" size={15} />
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col pt-[env(safe-area-inset-top)]">
        <OfflineBanner />

        <header className="flex h-12 items-center justify-between border-b border-line bg-canvas px-4 md:hidden">
          <div className="flex items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-[6px] bg-accent text-[11px] font-semibold text-white">
              ₸
            </span>
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-fg">
              Финтрекер
            </span>
          </div>
          <button
            type="button"
            onClick={openMore}
            aria-label="Открыть меню разделов"
            aria-expanded={isMoreOpen}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-[8px] border px-2.5 text-xs font-medium transition-colors duration-200',
              isMoreSection || isMoreOpen
                ? 'border-line-strong bg-white/[0.05] text-fg'
                : 'border-line text-muted hover:border-line-strong hover:text-fg',
            )}
          >
            <Icon name="menu" size={14} />
            Ещё
            {isMoreSection && <span className="size-1.5 rounded-full bg-accent" />}
          </button>
        </header>

        <main className="flex-1 px-4 pb-[calc(5.5rem_+_env(safe-area-inset-bottom))] pt-5 sm:px-7 sm:pt-6 md:px-8 md:pb-12 md:pt-8">
          <div key={location.pathname} className="page-enter mx-auto w-full max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 gap-1 border-t border-line bg-panel px-2 pb-[calc(0.375rem_+_env(safe-area-inset-bottom))] pt-1.5 md:hidden">
        {mobilePrimaryNav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center gap-1 rounded-[8px] py-1.5 text-[11px] font-medium transition-colors duration-200',
                isActive ? 'bg-white/[0.05] text-fg' : 'text-subtle active:text-fg',
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  name={item.icon}
                  size={18}
                  className={isActive ? 'text-accent' : undefined}
                />
                {item.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <Modal
        open={isMoreOpen}
        onClose={closeMore}
        title="Ещё"
        swipeToClose
        description={
          user ? `${displayName}${user.email ? ` · ${user.email}` : ''}` : undefined
        }
      >
        <div className="flex flex-col gap-4">
          <nav className="flex flex-col divide-y divide-line overflow-hidden rounded-[8px] border border-line">
            {mobileMoreNav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={closeMore}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 px-3 py-2.5 transition-colors duration-200',
                    isActive ? 'bg-white/[0.05]' : 'hover:bg-white/[0.03]',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      name={item.icon}
                      size={16}
                      className={isActive ? 'text-accent' : 'text-subtle'}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-fg">{item.label}</span>
                      {item.description && (
                        <span className="mt-0.5 block text-[11px] leading-snug text-subtle">
                          {item.description}
                        </span>
                      )}
                    </span>
                    <Icon name="chevronRight" size={14} className="text-faint" />
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => {
              closeMore()
              logout.mutate()
            }}
            disabled={logout.isPending}
            className="flex h-9 items-center justify-center gap-2 rounded-[8px] border border-line text-[13px] font-medium text-muted transition-colors duration-200 hover:border-danger/30 hover:bg-danger/[0.06] hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Icon name="logout" size={15} />
            Выйти
          </button>
        </div>
      </Modal>

      <Toaster />
      <RegularPaymentReminders />
    </div>
  )
}
