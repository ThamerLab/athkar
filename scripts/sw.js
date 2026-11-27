self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(precache)))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith('listener-shell-') && key !== cacheName)
      .map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  const path = url.pathname
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('Range') ||
      bypass.has(path) || /^\/(admin|api|cdn-cgi)(\/|$)/.test(path)) return

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(cacheName)
      const shell = await cache.match('/index.html')
      return shell ? new Response(shell.body, { headers: shell.headers }) : Response.error()
    }))
  } else if (path === '/catalog.json') {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName)
      try {
        const response = await fetch(request)
        if (response.ok && response.headers.get('Content-Type')?.includes('application/json')) {
          await cache.put(request, response.clone())
          return response
        }
      } catch { /* Keep the cached catalog during a network outage. */ }
      return await cache.match(request) ?? Response.error()
    })())
  } else if (precache.includes(path)) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(path, { ignoreVary: true }) ?? fetch(request)))
  }
})
