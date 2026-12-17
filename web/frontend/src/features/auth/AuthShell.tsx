import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Icon } from '@/shared/ui/Icon'

interface AuthShellProps {
  title: string
  subtitle: string
  children: ReactNode
  footer: ReactNode
}

export function AuthShell({ title, subtitle, children, footer }: AuthShellProps) {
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

          <Link
            to="/welcome"
            className="inline-flex items-center gap-1.5 text-xs text-muted transition-colors duration-200 hover:text-fg"
          >
            <Icon name="arrowLeft" size={13} />
            На главную
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6 sm:py-14">
        <div className="w-full max-w-[400px]">
          <div className="rounded-[10px] border border-line bg-surface p-6 sm:p-7">
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-fg">
              {title}
            </h1>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{subtitle}</p>
            <div className="mt-6">{children}</div>
          </div>

          <div className="mt-5 text-center text-[13px] text-muted">{footer}</div>
        </div>
      </main>
    </div>
  )
}
