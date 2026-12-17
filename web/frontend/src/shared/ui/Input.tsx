import { useId } from 'react'
import type { InputHTMLAttributes } from 'react'

import { cn } from '@/shared/lib/cn'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  hint?: string
}

export function Input({ label, error, hint, className, id, ...props }: InputProps) {
  const generatedId = useId()
  const inputId = id ?? props.name ?? generatedId

  return (
    <label className="flex min-w-0 flex-col gap-1.5" htmlFor={inputId}>
      {label && <span className="text-xs font-medium text-muted">{label}</span>}
      <input
        id={inputId}
        className={cn(
          'h-9 w-full min-w-0 rounded-[8px] border border-line bg-canvas px-3 text-[13px] text-fg outline-none transition-colors duration-200',
          'placeholder:text-faint hover:border-line-strong',
          'focus:border-accent/70 focus:ring-2 focus:ring-accent/15',
          'disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line',
          error && 'border-danger/60 focus:border-danger/70 focus:ring-danger/15',
          className,
        )}
        {...props}
      />
      {hint && !error && <span className="text-[11px] leading-snug text-subtle">{hint}</span>}
      {error && <span className="text-[11px] leading-snug text-danger">{error}</span>}
    </label>
  )
}
