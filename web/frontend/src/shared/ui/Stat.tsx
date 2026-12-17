import type { ReactNode } from 'react'

import { cn } from '@/shared/lib/cn'

interface StatGridProps {
  children: ReactNode
  className?: string
}

export function StatGrid({ children, className }: StatGridProps) {
  return (
    <div
      className={cn(
        'grid gap-px overflow-hidden rounded-[10px] border border-line bg-line',
        className,
      )}
    >
      {children}
    </div>
  )
}

interface StatProps {
  label: string
  value: string
  tone?: string
  hint?: string
  children?: ReactNode
  className?: string
}

export function Stat({ label, value, tone = 'text-fg', hint, children, className }: StatProps) {
  return (
    <div className={cn('min-w-0 bg-surface px-4 py-3.5', className)}>
      <p className="text-xs text-muted">{label}</p>
      <p
        className={cn(
          'mt-1 text-[17px] font-semibold leading-snug tracking-[-0.02em] tabular-nums sm:text-[20px]',
          tone,
        )}
      >
        {value}
      </p>
      {children}
      {hint && <p className="mt-0.5 text-[11px] leading-snug text-subtle">{hint}</p>}
    </div>
  )
}
