import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import type { User } from '@/shared/api/types'
import { TOKEN_KEY } from '@/shared/api/client'

interface AuthState {
  token: string | null
  user: User | null
  setAuth: (token: string, user: User) => void
  setToken: (token: string) => void
  setUser: (user: User | null) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: localStorage.getItem(TOKEN_KEY),
      user: null,
      setAuth: (token, user) => {
        localStorage.setItem(TOKEN_KEY, token)
        set({ token, user })
      },
      setToken: (token) => {
        localStorage.setItem(TOKEN_KEY, token)
        set({ token })
      },
      setUser: (user) => set({ user }),
      logout: () => {
        localStorage.removeItem(TOKEN_KEY)
        set({ token: null, user: null })
      },
    }),
    {
      name: 'finansTracker.user',
      partialize: (state) => ({ user: state.user }),
    },
  ),
)
