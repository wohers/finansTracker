import { Navigate, Outlet, useLocation } from 'react-router-dom'

import { useAuthStore } from '@/entities/session/authStore'
import { hasSeenWelcome } from '@/shared/lib/welcome'
import { PageLoader } from '@/shared/ui/Spinner'

function AuthGateLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas">
      <PageLoader />
    </div>
  )
}

export function ProtectedRoute() {
  const status = useAuthStore((state) => state.status)
  const location = useLocation()

  if (status === 'idle' || status === 'loading') {
    return <AuthGateLoader />
  }

  if (status !== 'authenticated') {
    return (
      <Navigate
        to={hasSeenWelcome() ? '/login' : '/welcome'}
        replace
        state={{ from: location.pathname }}
      />
    )
  }

  return <Outlet />
}

export function PublicRoute() {
  const status = useAuthStore((state) => state.status)

  if (status === 'idle' || status === 'loading') {
    return <AuthGateLoader />
  }

  if (status === 'authenticated') {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}
