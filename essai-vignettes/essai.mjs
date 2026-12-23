// Essai jetable : vignettes gardées et batterie, sur un Android simulé (émulateur de GitHub).
import { execFileSync } from 'node:child_process'
const [nom] = process.argv.slice(2)
const PKG = 'io.github.notysarkh.mediamwa.essai'
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 5e7 })
const sh = (c) => adb('shell', c).toString()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const open = () => sh(`am start -W -n ${PKG}/io.github.notysarkh.mediamwa.MainActivity`)
const say = (k, v) => console.log(`RESULTAT ${nom} / ${k} :`, typeof v === 'string' ? v : JSON.stringify(v))
async function page(code) {
  for (let i = 0; ; i++)
    try {
      const pid = sh(`pidof ${PKG}`).trim()
      adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`)
      const list = await (await fetch('http://127.0.0.1:9333/json')).json()
      const ws = new WebSocket(list.find((p) => p.type === 'page').webSocketDebuggerUrl)
      await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)))
      const res = await new Promise((r) => {
        ws.onmessage = (m) => r(JSON.parse(m.data))
        ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } }))
      })
      ws.close()
      if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails))
      return res.result.result.value
    } catch (e) {
      if (i > 5) throw e
      await wait(3000)
    }
}
const restart = async (ms = 6000) => {
  sh(`am force-stop ${PKG}`)
  open()
  await wait(ms)
}
const kept = () => page(`new Promise((ok) => { const r = indexedDB.open('mediamwa-pochettes'); r.onsuccess = () => { const o = {}; const tx = r.result.transaction(['thumbs','failures']);
  tx.objectStore('thumbs').getAllKeys().onsuccess = (e) => (o.gardees = e.target.result.length);
  tx.objectStore('failures').getAll().onsuccess = (e) => (o.echecs = e.target.result.map((f) => f.url.slice(8, 70) + ' bad=' + f.bad));
  tx.oncomplete = () => { r.result.close(); ok(o) } } })`)
const collection = (n) => page(`new Promise((ok) => { const t = performance.now(); let first = 0; document.querySelector('.tile:nth-child(${n})').click();
  const f = () => { const c = [...document.querySelectorAll('.cd-row .cover')].filter((e) => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight - 70 }); const now = Math.round(performance.now() - t);
    const im = c.map((e) => e.querySelector('img')).filter((i) => i && i.complete && i.naturalWidth); if (c.length && !first) first = now;
    if ((c.length > 3 && im.length === c.length) || now > 12000) return ok({ lignes: first, pochettes: now, visibles: c.length, affichees: im.length, locales: im.filter((i) => i.src.startsWith('blob:')).length }); requestAnimationFrame(f) }; requestAnimationFrame(f) })`)
const net = () => page(`JSON.stringify({ type: navigator.connection?.type, enLigne: navigator.onLine })`)

adb('install', '-r', process.env.APK)
say('Android', sh('getprop ro.build.version.release').trim() + ' ' + sh('dumpsys package com.google.android.webview | grep versionName | head -1').trim())
say('permission reseau', sh(`dumpsys package ${PKG} | grep ACCESS_NETWORK_STATE | head -1 || true`).trim())
open()
await wait(12000)
await page(`new Promise((ok, no) => { const r = indexedDB.open('trieur-cd'); r.onerror = no; r.onsuccess = () => {
  const tx = r.result.transaction(['cds','settings'], 'readwrite'), s = tx.objectStore('cds')
  const base = { genres: [], styles: [], format: 'standard', discCount: 1, thicknessMm: 10, isCompilation: false, status: 'identifie', confidence: 90, confidenceReasons: [], source: 'manuel', createdAt: 1, updatedAt: 1 }
  for (let i = 0; i < 40; i++) s.put({ ...base, id: 'essai-l' + i, media: 'livre', title: 'Essai ' + i, artist: 'A' + i, artistSort: 'A' + String(i).padStart(2, '0'), coverUrls: (i % 4 ? [] : ['https://covers.openlibrary.org/b/id/99999999' + i + '-M.jpg?default=false']).concat('https://covers.openlibrary.org/b/id/' + (8226190 + i) + '-M.jpg?default=false') })
  ;['b1392450-e666-3926-a536-22c65f834433','f5093c06-23e3-404f-aeaa-40f72885ee3a','1b022e01-4da6-387b-8658-8678046e4cef','9162580e-5df4-32de-80cc-f45a8d8a9b1d'].forEach((id, i) => s.put({ ...base, id: 'essai-m' + i, media: 'cd', title: 'Disque ' + i, artist: 'B' + i, artistSort: 'B' + i, coverUrls: ['https://coverartarchive.org/release-group/' + id + '/front-250'] }))
  for (const [key, value] of [['nativeWelcomeDone', true], ['welcomeDone', 1], ['platformsSetupDone', 1]]) tx.objectStore('settings').put({ key, value })
  tx.oncomplete = () => { r.result.close(); ok(1) } } })`)
await restart()
say('reseau', await net())
say('1re ouverture, livres', await collection(2))
await wait(75000)
say('gardees apres 80 s', await kept())
sh('svc wifi disable; svc data disable')
await wait(4000)
await restart()
say('hors ligne reseau', await net())
say('hors ligne, livres', await collection(2))
await page(`location.hash = '#/'; new Promise(r => setTimeout(r, 1500))`)
say('hors ligne, musique', await collection(1))
// Réseau mobile seul : tout effacer, puis voir ce qui se télécharge.
sh('svc data enable')
await wait(8000)
await page(`new Promise((ok) => { const r = indexedDB.open('mediamwa-pochettes'); r.onsuccess = () => { const tx = r.result.transaction(['thumbs','failures'], 'readwrite'); tx.objectStore('thumbs').clear(); tx.objectStore('failures').clear(); tx.oncomplete = () => { r.result.close(); ok(1) } } })`)
await restart(45000)
say('mobile reseau', await net())
say('mobile, sans rien ouvrir', await kept())
await collection(2)
await wait(12000)
say('mobile, apres la liste', await kept())
sh('svc wifi enable')
await wait(8000)
await restart(4000)
await page(`location.hash = '#/completer-fiches'; new Promise(r => setTimeout(r, 3000))`)
await page(`[...document.querySelectorAll('.enrich button')].find(b => /Tout compléter|Complete/.test(b.textContent)).click()`)
await wait(6000)
say('recherche, verrous', sh('dumpsys power | grep -iE "WAKE_LOCK.*(mediamwa|WindowManager|webview)|mHoldingDisplay" || true').trim())
say('ecran garde allume', sh(`dumpsys window | grep -iE "mHoldScreenWindow|KEEP_SCREEN_ON" | head -5 || true`).trim() || 'non')
say('plantages', adb('logcat', '-d', '-b', 'crash').toString().slice(0, 1500) || 'aucun')
