// Ancienne adresse (notysarkh.github.io/trieur-cd/) : ce service worker remplace celui de l'ancienne appli installée.
// Il efface seulement les fichiers de l'appli mis en cache à cette ancienne adresse, se désinscrit,
// puis recharge la page, qui renvoie vers la nouvelle adresse.
// La collection (IndexedDB), les réglages et le cache des pochettes ne sont pas touchés : ils sont partagés avec la nouvelle adresse.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k.includes('/trieur-cd/')).map((k) => caches.delete(k)))
      await self.registration.unregister()
      const windows = await self.clients.matchAll({ type: 'window' })
      for (const w of windows) w.navigate(w.url)
    })(),
  )
})
