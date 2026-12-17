import { useRegisterSW } from 'virtual:pwa-register/react'

export function usePwaUpdate() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW()

  return {
    needRefresh,
    offlineReady,
    updateServiceWorker,
    dismiss: () => {
      setNeedRefresh(false)
      setOfflineReady(false)
    },
  }
}
