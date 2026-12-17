import { create } from 'zustand'

export type ToastType = 'success' | 'error'

interface ToastItem {
  id: number
  message: string
  type: ToastType
}

interface ToastState {
  items: ToastItem[]
  push: (message: string, type: ToastType) => void
  remove: (id: number) => void
}

let nextId = 1

export const useToastStore = create<ToastState>((set) => ({
  items: [],
  push: (message, type) => {
    const id = nextId++
    set((state) => ({ items: [...state.items, { id, message, type }] }))
    window.setTimeout(() => {
      set((state) => ({ items: state.items.filter((item) => item.id !== id) }))
    }, 4000)
  },
  remove: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) })),
}))

export function toast(message: string, type: ToastType = 'success') {
  useToastStore.getState().push(message, type)
}
