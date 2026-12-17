import type { ReactNode } from 'react'

import { cn } from '@/shared/lib/cn'
import { Icon, type IconName } from '@/shared/ui/Icon'

interface EmptyStateProps {
  icon?: IconName
  title: string
  description?: string
  action?: ReactNode
  className?: string
}

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line px-6 py-10 text-center',
        className,
      )}
    >
      <span className="mb-1.5 flex size-9 items-center justify-center rounded-[8px] border border-line bg-white/[0.02] text-subtle">
        <Icon name={icon} size={18} />
      </span>
      <p className="text-[13px] font-medium text-fg">{title}</p>
      {description && (
        <p className="max-w-sm text-[13px] leading-relaxed text-muted">{description}</p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}
