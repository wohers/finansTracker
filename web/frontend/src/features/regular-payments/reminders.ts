import type { RegularPayment } from '@/shared/api/types'
import { formatMoney } from '@/shared/lib/format'

const ENABLED_KEY = 'finansTracker.reminders.enabled'
const LOG_KEY = 'finansTracker.reminders.log'

export type NotificationSupport = NotificationPermission | 'unsupported'

function storageAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
}

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function notificationPermission(): NotificationSupport {
  if (!notificationsSupported()) {
    return 'unsupported'
  }
  return Notification.permission
}

export function areRemindersEnabled(): boolean {
  if (!storageAvailable()) {
    return false
  }
  try {
    return window.localStorage.getItem(ENABLED_KEY) === '1'
  } catch {
    return false
  }
}

export function setRemindersEnabled(enabled: boolean): void {
  if (!storageAvailable()) {
    return
  }
  try {
    if (enabled) {
      window.localStorage.setItem(ENABLED_KEY, '1')
    } else {
      window.localStorage.removeItem(ENABLED_KEY)
    }
  } catch {
    // localStorage может быть недоступен в приватном режиме.
  }
}

export function requestNotificationPermission(): Promise<NotificationSupport> {
  if (!notificationsSupported()) {
    return Promise.resolve('unsupported')
  }
  if (Notification.permission !== 'default') {
    return Promise.resolve(Notification.permission)
  }
  return Notification.requestPermission()
    .then((permission) => permission as NotificationSupport)
    .catch(() => notificationPermission())
}

function localDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function readLog(): Record<string, true> {
  if (!storageAvailable()) {
    return {}
  }
  try {
    const raw = window.localStorage.getItem(LOG_KEY)
    if (!raw) {
      return {}
    }
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, true>) : {}
  } catch {
    return {}
  }
}

function writeLog(log: Record<string, true>): void {
  if (!storageAvailable()) {
    return
  }
  try {
    window.localStorage.setItem(LOG_KEY, JSON.stringify(log))
  } catch {
    // Игнорируем переполнение или запрет localStorage.
  }
}

function paymentReminderBody(payment: RegularPayment): string {
  const amount = formatMoney(payment.amount, payment.currency)
  if (payment.account) {
    return `${payment.name} — ${amount}. Счёт: ${payment.account.name}.`
  }
  return `${payment.name} — ${amount}. Не забудьте оплатить.`
}

async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null
  }
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), 3000)
      }),
    ])
  } catch {
    return null
  }
}

async function showPaymentNotification(payment: RegularPayment): Promise<boolean> {
  const title = 'Регулярный платёж сегодня'
  const options: NotificationOptions = {
    body: paymentReminderBody(payment),
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `regular-payment-${payment.id}`,
    data: { url: '/settings' },
  }

  const registration = await getServiceWorkerRegistration()
  if (registration) {
    try {
      await registration.showNotification(title, options)
      return true
    } catch {
      // Некоторые окружения запрещают showNotification — пробуем обычный Notification.
    }
  }

  try {
    new Notification(title, options)
    return true
  } catch {
    return false
  }
}

/**
 * Показывает PWA-напоминания по активным платежам, у которых сегодня день списания.
 * Повторно в тот же день по одному и тому же платежу уведомление не показывается.
 */
export async function showDuePaymentReminders(payments: RegularPayment[]): Promise<number> {
  if (!areRemindersEnabled() || notificationPermission() !== 'granted') {
    return 0
  }

  const now = new Date()
  const todayKey = localDateKey(now)
  const todayDay = now.getDate()
  const due = payments.filter(
    (payment) => payment.is_active && payment.day_of_month === todayDay,
  )
  if (due.length === 0) {
    return 0
  }

  const previous = readLog()
  const log: Record<string, true> = {}
  Object.entries(previous).forEach(([key]) => {
    if (key.endsWith(`:${todayKey}`)) {
      log[key] = true
    }
  })

  let shown = 0
  for (const payment of due) {
    const key = `${payment.id}:${todayKey}`
    if (log[key]) {
      continue
    }
    const ok = await showPaymentNotification(payment)
    if (ok) {
      log[key] = true
      shown += 1
    }
  }
  writeLog(log)
  return shown
}
