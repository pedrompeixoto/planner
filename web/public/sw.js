// Service worker for Web Push only: no caching, no offline (not a PWA).
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = { title: 'Reminder', body: '', tag: undefined }
  try {
    data = { ...data, ...event.data.json() }
  } catch {
    // keep the default text
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag, // same tag as the open tab uses, so one reminder shows once
      icon: '/favicon.svg',
      data: { date: data.date },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = all.find((c) => new URL(c.url).origin === self.location.origin)
      if (open) return open.focus()
      return self.clients.openWindow('/')
    })(),
  )
})
