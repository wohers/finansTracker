import { cn } from '@/shared/lib/cn'

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-block size-4 animate-spin rounded-full border-[1.5px] border-line-strong border-t-accent',
        className,
      )}
    />
  )
}

export function PageLoader() {
  return (
    <div className="flex min-h-40 items-center justify-center">
      <Spinner />
    </div>
  )
}
