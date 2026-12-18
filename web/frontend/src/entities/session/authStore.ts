import { create } from 'zustand'

import { apiRequest } from '@/shared/api/client'
import type { ApiEnvelope, User } from '@/shared/api/types'

export type AuthStatus = 'idle' | 'loading' | 'authenticated' | 'unauthenticated'

function clearLegacyAuthStorage(): void {
  if (typeof window === 'undefined') {
    return
  }
  try {
    // Удаляем токен и профиль, сохранённые старыми версиями приложения.
    window.localStorage.removeItem('finansTracker.token')
    window.localStorage.removeItem('finansTracker.user')
  } catch {
    // localStorage может быть недоступен в приватном режиме.
  }
}

interface AuthState {
  user: User | null
  status: AuthStatus
  bootstrap: () => Promise<void>
  setAuth: (user: User) => void
  setUser: (user: User | null) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  user: null,
  status: 'idle',
  bootstrap: async () => {
    if (get().status !== 'idle') {
      return
    }
    clearLegacyAuthStorage()
    set({ status: 'loading' })
    try {
      const response = await apiRequest<ApiEnvelope<{ user: User }>>('/me/')
      set({ user: response.data.user, status: 'authenticated' })
    } catch {
      set({ user: null, status: 'unauthenticated' })
    }
  },
  setAuth: (user) => set({ user, status: 'authenticated' }),
  setUser: (user) => {
    if (user) {
      set({ user, status: 'authenticated' })
    } else {
      set({ user: null })
    }
  },
  logout: () => set({ user: null, status: 'unauthenticated' }),
}))
