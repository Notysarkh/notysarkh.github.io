import { execSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { _android } from '@playwright/test'
const sh = (c) => { try { return execSync(c, { encoding: 'utf8', timeout: 30000, maxBuffer: 1e8 }).trim() } catch (e) { return `ÉCHEC ${String(e.stdout ?? '').trim()} ${String(e.stderr ?? e.message).trim()}` } }
const adb = (c) => sh(`adb ${c}`)
const log = (...a) => console.log('»', ...a)
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000))
let n = 0
const shot = (name) => {
  const f = `/tmp/essai/${String(++n).padStart(2, '0')}-${name}`
  sh(`adb exec-out screencap -p > ${f}.png && ffmpeg -loglevel error -y -i ${f}.png -vf scale=300:-2 -q:v 6 ${f}.jpg`)
  // Les fichiers joints ne sont pas lisibles d'ici : l'image passe par le journal.
  try { console.log(`IMG ${f.split('/').pop()} ${readFileSync(`${f}.jpg`).toString('base64')}`) } catch {}
}
const front = () => adb('shell dumpsys activity activities').match(/topResumedActivity=.*|mResumedActivity.*/)?.[0]
const texts = () => { adb('shell uiautomator dump /sdcard/u.xml'); return adb('shell cat /sdcard/u.xml') }
/** Appuie sur ce texte à l'écran, s'il y est. */
const tap = (re) => {
  const m = [...texts().matchAll(/<node [^>]*>/g)].map((x) => x[0]).find((x) => re.test(/text="([^"]*)"/.exec(x)?.[1] ?? '') || re.test(/content-desc="([^"]*)"/.exec(x)?.[1] ?? ''))
  const b = m && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m)
  if (b) adb(`shell input tap ${(+b[1] + +b[3]) / 2} ${(+b[2] + +b[4]) / 2}`)
  return !!b
}
const P = 'io.github.notysarkh.mediamwa.essai'
const { tok, u } = JSON.parse(readFileSync('/tmp/jfs/acc.json', 'utf8'))
const H = { Authorization: `MediaBrowser Client="T", Device="T", DeviceId="t", Version="1", Token="${tok}"` }
const server = async (p) => (await fetch(`http://localhost:8096${p}`, { headers: H })).json()
const film = (await server(`/Items?userId=${u}&recursive=true&includeItemTypes=Movie`)).Items[0]
const state = async () => { const d = (await server(`/Items/${film.Id}?userId=${u}`)).UserData; return `position ${d.PlaybackPositionTicks / 1e7} s, vu ${d.Played}, lectures ${d.PlayCount}` }

log(adb('install -r -g android/app/build/outputs/apk/debug/app-debug.apk'))
log('VLC', adb('install /tmp/apk/vlc.apk'))
for (const f of readdirSync('/tmp/apk').filter((x) => x.startsWith('mu-') && x.endsWith('.apk'))) { const r = adb(`install /tmp/apk/${f}`); log(f, r); if (/Success/.test(r)) break }
adb('logcat -c')
let device
async function page() {
  let why
  for (let i = 0; i < 12; i++) {
    try {
      await device?.close().catch(() => {})
      ;[device] = await _android.devices()
      const view = await device.webView({ pkg: P }, { timeout: 8000 })
      const p = await view.page()
      p.setDefaultTimeout(15000)
      return p
    } catch (e) { why = e }
    await sleep(2)
  }
  log(adb(`shell pidof ${P}`), adb('shell cat /proc/net/unix | grep devtools'), front())
  throw why
}
const launch = () => adb(`shell am start -n ${P}/io.github.notysarkh.mediamwa.MainActivity`)
log(launch()); await sleep(12); shot('depart')
let p = await page()
const item = (id, title, o) => ({ id, title, artist: 'TEST', artistSort: 'TEST', genres: [], styles: [], format: 'standard', discCount: 1, thicknessMm: 10, coverUrls: [], isCompilation: false, status: 'identifie', confidence: 90, confidenceReasons: [], source: 'manuel', createdAt: 1.7e12, updatedAt: 1.7e12, ...o })
await p.evaluate(({ cds, settings }) => new Promise((ok, no) => {
  const o = indexedDB.open('trieur-cd'); o.onerror = () => no(o.error)
  o.onsuccess = () => { const tx = o.result.transaction(['cds', 'settings'], 'readwrite'); cds.forEach((x) => tx.objectStore('cds').put(x)); settings.forEach((x) => tx.objectStore('settings').put(x)); tx.oncomplete = ok }
}), {
  cds: [item('v', 'La Nuit des marees', { media: 'video', year: 2006 }), item('b', 'Koro 7', { media: 'livre', series: 'Koro', volume: 7 }), item('e', 'Le phare endormi', { media: 'livre', artist: 'Ida Test' })],
  settings: [{ key: 'language', value: 'fr' }, { key: 'nativeWelcomeDone', value: 1 }, { key: 'jellyfin', value: { url: 'http://10.0.2.2:8096', token: tok, userId: u, server: 'TEST', user: 'test', device: 'emu' } }],
})
await p.reload(); await sleep(3)
/** Choix de l'appli : VLC, toujours. */
const vlc = async () => { if (tap(/^VLC$/)) { await sleep(2); tap(/^Always$/i); await sleep(2) } }
async function sheet(id, button) {
  await p.evaluate(() => document.querySelector('dialog[open]')?.close()); await sleep(1)
  await p.evaluate((h) => { location.hash = h }, `#/cd/${id}`); await sleep(2)
  await p.evaluate(() => document.querySelector('dialog[open]')?.close())
  await p.getByRole('button', { name: button }).click(); await sleep(3)
  return p.getByRole('region', { name: 'Chez moi' })
}
/** Aides de la première lecture dans VLC. */
const tips = async () => { for (let i = 0; i < 8 && tap(/^(Got it|Next|Close|Finish|Done|Dismiss)$/i); i++) await sleep(1) }
const limited = (what, s = 150) => Promise.race([what, sleep(s).then(() => { throw new Error('trop long') })])
const step = async (name, f) => { try { await limited(f()) } catch (e) { log('ERREUR', name, String(e).slice(0, 400)); log('page', await limited(p.evaluate(() => `${location.href} ${document.body.innerText}`).then((x) => x.slice(0, 500).replaceAll('\n', ' / ')), 10).catch((x) => String(x))) } shot(name); log(name, '|', front()) }
const back = async () => { for (let i = 0; i < 5 && !front()?.includes(P); i++) { adb('shell input keyevent BACK'); await sleep(0.5); if (!front()?.includes(P)) adb('shell input keyevent BACK'); await sleep(2) } }

await step('volet-film', async () => { const h = await sheet('v', 'Regarder en ligne'); log(await h.innerText()) })
await step('ouvrir', async () => { await p.getByRole('region', { name: 'Chez moi' }).getByRole('button', { name: 'Ouvrir' }).click(); await sleep(8) })
await back()
// Seconde fois, permissions données.
for (const x of ['READ_EXTERNAL_STORAGE', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'POST_NOTIFICATIONS']) adb(`shell pm grant org.videolan.vlc android.permission.${x}`)
adb('shell appops set org.videolan.vlc MANAGE_EXTERNAL_STORAGE allow')
const play = { ItemId: film.Id, PositionTicks: 300e7 }
const post = (path, b) => fetch(`http://localhost:8096${path}`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
await post('/Sessions/Playing/Stopped', play); log('mis à 300 s :', await state())
await step('reprendre', async () => { p = await page(); const h = await sheet('v', 'Regarder en ligne'); log(await h.innerText()); await h.getByRole('button', { name: /Reprendre/ }).first().click(); await sleep(6); await vlc(); await sleep(6); await tips(); shot('apres-aides'); await sleep(20) })
await step('retour-2', async () => { await back(); await sleep(4); log('serveur, attendu un peu plus de 300 s :', await state()); log(await p.getByRole('region', { name: 'Chez moi' }).innerText()) })
await post('/Sessions/Playing/Stopped', { ItemId: film.Id, PositionTicks: 500e7 })
// Android ferme MediaMwa pendant le film.
await step('tue', async () => { const h = await sheet('v', 'Regarder en ligne'); await h.getByRole('button', { name: /Reprendre/ }).first().click(); await sleep(6); await vlc(); await sleep(25); log('avant', adb(`shell pidof ${P}`)); adb(`shell am kill ${P}`); await sleep(2); log('après', adb(`shell pidof ${P}`) || 'fermée') })
await step('retour-3', async () => { await back(); await sleep(12); log('serveur, attendu un peu plus de 500 s :', await state()) })
// Fin du film.
await post('/Sessions/Playing/Stopped', { ItemId: film.Id, PositionTicks: 800e7 })
await step('fin', async () => { p = await page(); const h = await sheet('v', 'Regarder en ligne'); await h.getByRole('button', { name: /Reprendre/ }).first().click(); await sleep(6); await vlc(); await sleep(125); log(front(), await state()) })
await back(); await sleep(4); log('serveur, attendu vu :', await state())
log(adb(`shell run-as ${P} ls -R cache/livres`))
writeFileSync('/tmp/essai/logcat.txt', adb('logcat -d'))
process.exit(0)
