import { useEffect } from 'react'
import { BrowserRouter } from 'react-router-dom'

import { useAuthStore } from '@/entities/session/authStore'
import { clearApiCache } from '@/shared/api/client'
import { QueryProvider } from './providers'
import { Router } from './routes/Router'
import { PwaStatusToasts } from '@/widgets/pwa/PwaStatusToasts'

function App() {
  const bootstrap = useAuthStore((state) => state.bootstrap)

  useEffect(() => {
    void clearApiCache()
    const handleUnauthorized = () => useAuthStore.getState().logout()
    window.addEventListener('auth:unauthorized', handleUnauthorized)
    void bootstrap()
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized)
  }, [bootstrap])

  return (
    <QueryProvider>
      <BrowserRouter>
        <Router />
      </BrowserRouter>
      <PwaStatusToasts />
    </QueryProvider>
  )
}

export default App
