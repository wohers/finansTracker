import { useOnlineStatus } from '@/shared/lib/useOnlineStatus'
import { Icon } from '@/shared/ui/Icon'

export function OfflineBanner() {
  const isOnline = useOnlineStatus()

  if (isOnline) {
    return null
  }

  return (
    <div
      role="status"
      className="sticky top-0 z-30 flex items-center justify-center gap-2 border-b border-warning/25 bg-warning/[0.08] px-4 py-2 pt-[calc(0.5rem_+_env(safe-area-inset-top))] text-center text-xs font-medium text-warning md:pt-2"
    >
      <Icon name="offline" size={14} />
      Нет сети — показаны сохранённые данные
    </div>
  )
}
