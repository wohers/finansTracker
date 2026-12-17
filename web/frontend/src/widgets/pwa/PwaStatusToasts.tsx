import { usePwaUpdate } from '@/app/pwa/usePwaUpdate'
import { Button } from '@/shared/ui/Button'
import { Icon } from '@/shared/ui/Icon'

export function PwaStatusToasts() {
  const { needRefresh, offlineReady, updateServiceWorker, dismiss } = usePwaUpdate()

  if (!needRefresh && !offlineReady) {
    return null
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem_+_env(safe-area-inset-bottom))] z-[70] flex justify-center px-3 md:bottom-[calc(1.5rem_+_env(safe-area-inset-bottom))]">
      <div className="pointer-events-auto w-full max-w-md rounded-[10px] border border-line-strong bg-elevated p-4 shadow-[0_16px_48px_rgba(0,0,0,0.5)]">
        <div className="flex items-start gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-[7px] border border-line bg-white/[0.03] text-muted">
            <Icon name={needRefresh ? 'refresh' : 'offline'} size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-fg">
              {needRefresh ? 'Доступна новая версия' : 'Приложение готово к работе офлайн'}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {needRefresh
                ? 'Обновите страницу, чтобы получить последние изменения.'
                : 'Оболочка и последние данные сохранены на устройстве.'}
            </p>

            <div className="mt-3 flex gap-2">
              {needRefresh ? (
                <>
                  <Button size="sm" onClick={() => updateServiceWorker(true)}>
                    Обновить
                  </Button>
                  <Button size="sm" variant="secondary" onClick={dismiss}>
                    Позже
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="secondary" onClick={dismiss}>
                  Понятно
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
