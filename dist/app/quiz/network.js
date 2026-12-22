// Network-only scope. Older /app/ workers intercept every top-level navigation
// and return the cached home page. Never cache guest games or handle app tabs.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
