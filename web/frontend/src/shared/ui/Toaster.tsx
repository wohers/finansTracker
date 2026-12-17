import { cn } from '@/shared/lib/cn'
import { Icon } from '@/shared/ui/Icon'
import { useToastStore } from '@/shared/ui/toastStore'

export function Toaster() {
  const items = useToastStore((state) => state.items)
  const remove = useToastStore((state) => state.remove)

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => remove(item.id)}
          className={cn(
            'pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-[8px] border bg-elevated px-3.5 py-2.5 text-left text-[13px] text-fg shadow-[0_8px_28px_rgba(0,0,0,0.45)] transition-colors duration-200',
            item.type === 'error' ? 'border-danger/35' : 'border-line-strong',
          )}
        >
          <Icon
            name={item.type === 'error' ? 'alert' : 'check'}
            size={15}
            className={cn(
              'mt-0.5',
              item.type === 'error' ? 'text-danger' : 'text-success',
            )}
          />
          <span className="min-w-0 flex-1 leading-snug">{item.message}</span>
        </button>
      ))}
    </div>
  )
}
