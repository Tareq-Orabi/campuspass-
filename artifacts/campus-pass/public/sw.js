/* No offline caching of accounts, payment information, or booking APIs. */
self.addEventListener('push', event => {
  let payload = {title: 'Campus Pass', body: 'You have a ride update.', url: '/student/notifications', tag: 'campus-update'};
  try { if(event.data) payload = {...payload, ...event.data.json()}; } catch (_) {}
  event.waitUntil(self.registration.showNotification(payload.title, {body: payload.body, tag: payload.tag, data: {url: payload.url}}));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/student/notifications', self.location.origin);
  if(target.origin !== self.location.origin) return;
  event.waitUntil(self.clients.matchAll({type:'window', includeUncontrolled:true}).then(async windows => {
    const open = windows.find(c => new URL(c.url).origin === target.origin);
    if(open) { await open.navigate(target.href); return open.focus(); }
    return self.clients.openWindow(target.href);
  }));
});
