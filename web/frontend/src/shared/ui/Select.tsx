import { useId } from 'react'
import type { ReactNode, SelectHTMLAttributes } from 'react'

import { cn } from '@/shared/lib/cn'

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  error?: string
  children: ReactNode
}

export function Select({ label, error, className, id, children, ...props }: SelectProps) {
  const generatedId = useId()
  const selectId = id ?? props.name ?? generatedId

  return (
    <label className="flex min-w-0 flex-col gap-1.5" htmlFor={selectId}>
      {label && <span className="text-xs font-medium text-muted">{label}</span>}
      <select
        id={selectId}
        className={cn(
          'select-field h-9 w-full min-w-0 rounded-[8px] border border-line bg-canvas px-3 text-[13px] text-fg outline-none transition-colors duration-200',
          'hover:border-line-strong',
          'focus:border-accent/70 focus:ring-2 focus:ring-accent/15',
          'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line',
          error && 'border-danger/60 focus:border-danger/70 focus:ring-danger/15',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      {error && <span className="text-[11px] leading-snug text-danger">{error}</span>}
    </label>
  )
}
