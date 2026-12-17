/* Клик по PWA-уведомлению: фокус на открытом приложении или новая вкладка. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  const relativeUrl =
    (event.notification.data && event.notification.data.url) || '/'
  const targetUrl = new URL(relativeUrl, self.location.origin).href

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        const client = clients.find((item) => 'focus' in item)
        if (client) {
          if ('navigate' in client && client.url !== targetUrl) {
            return client.navigate(targetUrl).then((navigated) => {
              if (navigated && 'focus' in navigated) {
                return navigated.focus()
              }
              return client.focus()
            })
          }
          return client.focus()
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl)
        }
        return undefined
      }),
  )
})
