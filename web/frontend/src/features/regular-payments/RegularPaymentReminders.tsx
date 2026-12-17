import { useEffect } from 'react'

import { useRegularPayments } from '@/shared/api/queries'

import { showDuePaymentReminders } from './reminders'

/** Показывает PWA-напоминания в день платежа, пока приложение открыто. */
export function RegularPaymentReminders() {
  const { data: payments } = useRegularPayments()

  useEffect(() => {
    if (!payments || payments.length === 0) {
      return
    }

    const run = () => {
      void showDuePaymentReminders(payments)
    }
    run()

    const timer = window.setInterval(run, 60_000)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        run()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [payments])

  return null
}
