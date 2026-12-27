/* Says so when there's no connection. It keeps no pages: they hold where someone was and what they did. */
const OFFLINE = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline</title>
<style>:root{color-scheme:light dark}body{font:17px/1.5 system-ui,sans-serif;max-width:30rem;margin:15vh auto;padding:0 1.5rem}</style>
<h1>You're offline</h1><p>Daybook needs a connection. <a href="">Try again</a></p></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    ),
  );
});

self.addEventListener('push', event => {
  const { title, body, url, lasting } = event.data.json();
  event.waitUntil(
    // One tag for each sort, so a newer nudge replaces the one before.
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      tag: lasting ? 'unsent' : 'nudge',
      renotify: true,
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const { url } = event.notification.data;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async ([open]) => {
      if (!open) return self.clients.openWindow(url);
      await open.navigate(url);
      return open.focus();
    }),
  );
});
