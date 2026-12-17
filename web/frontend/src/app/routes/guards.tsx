import { Navigate, Outlet, useLocation } from 'react-router-dom'

import { useAuthStore } from '@/entities/session/authStore'
import { hasSeenWelcome } from '@/shared/lib/welcome'

export function ProtectedRoute() {
  const token = useAuthStore((state) => state.token)
  const location = useLocation()

  if (!token) {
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
  const token = useAuthStore((state) => state.token)

  if (token) {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}
