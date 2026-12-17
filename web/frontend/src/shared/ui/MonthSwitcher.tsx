import { cn } from '@/shared/lib/cn'
import { Icon } from '@/shared/ui/Icon'

interface MonthSwitcherProps {
  label: string
  onPrev: () => void
  onNext: () => void
  nextDisabled?: boolean
  prevLabel?: string
  nextLabel?: string
  className?: string
}

export function MonthSwitcher({
  label,
  onPrev,
  onNext,
  nextDisabled = false,
  prevLabel = 'Предыдущий месяц',
  nextLabel = 'Следующий месяц',
  className,
}: MonthSwitcherProps) {
  return (
    <div
      className={cn(
        'flex h-9 items-stretch overflow-hidden rounded-[8px] border border-line bg-surface',
        className,
      )}
    >
      <button
        type="button"
        onClick={onPrev}
        aria-label={prevLabel}
        className="flex w-8 shrink-0 items-center justify-center text-muted transition-colors duration-200 hover:bg-white/[0.04] hover:text-fg"
      >
        <Icon name="chevronLeft" size={15} />
      </button>
      <span className="flex min-w-[8.5rem] flex-1 items-center justify-center border-x border-line px-3 text-[13px] font-medium tabular-nums text-fg">
        {label}
      </span>
      <button
        type="button"
        onClick={onNext}
        disabled={nextDisabled}
        aria-label={nextLabel}
        className="flex w-8 shrink-0 items-center justify-center text-muted transition-colors duration-200 hover:bg-white/[0.04] hover:text-fg disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted"
      >
        <Icon name="chevronRight" size={15} />
      </button>
    </div>
  )
}
