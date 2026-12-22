// Essai jetable : la recherche avance-t-elle appli réduite, puis écran éteint ? (émulateur Android de GitHub)
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
const [scenario, minutes = '7'] = process.argv.slice(2)
const PKG = 'io.github.notysarkh.mediamwa.essai'
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 5e7 })
const sh = (c) => adb('shell', c).toString()
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
mkdirSync('sortie', { recursive: true })
const shot = (n) => {
  writeFileSync(`sortie/${n}.png`, adb('exec-out', 'screencap', '-p'))
  execFileSync('convert', [`sortie/${n}.png`, '-resize', '420x', '-quality', '60', `sortie/${n}.jpg`])
  console.log(`IMG ${n} ${readFileSync(`sortie/${n}.jpg`).toString('base64')}`)
}
const open = () => sh(`am start -W -n ${PKG}/io.github.notysarkh.mediamwa.MainActivity`)

async function page(code) {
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
}
const notice = () => {
  const d = sh('dumpsys notification --noredact').split('NotificationRecord(').find((x) => x.includes(`pkg=${PKG} `)) ?? ''
  return { title: d.match(/android\.title=.*?\((.*)\)/)?.[1], progress: d.match(/android\.progress=.*?\((\d+)\)/)?.[1] }
}
const tapText = (re) => {
  for (let i = 0; i < 4; i++) {
    const r = sh('uiautomator dump /sdcard/u.xml 2>&1 || true')
    if (/dumped/.test(r)) break
    console.log('uiautomator', r.trim())
  }
  const m = [...sh('cat /sdcard/u.xml').matchAll(/<node [^>]*>/g)].map((x) => x[0]).find((n) => re.test(n))
  const b = m?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
  if (!b) return (console.log('ecran :', [...sh('cat /sdcard/u.xml').matchAll(/(?:text|resource-id)="([^"]+)"/g)].map((x) => x[1]).slice(0, 40).join(' | ')), false)
  sh(`input tap ${(+b[1] + +b[3]) / 2} ${(+b[2] + +b[4]) / 2}`)
  return true
}

adb('install', '-r', process.env.APK)
console.log('Android', sh('getprop ro.build.version.release').trim(), sh('dumpsys package com.google.android.webview | grep versionName').trim())
if (scenario === 'temoin') sh(`cmd appops set ${PKG} START_FOREGROUND ignore`)
open()
await wait(12000)
await page(`new Promise((ok, no) => { const r = indexedDB.open('trieur-cd'); r.onerror = no; r.onsuccess = () => {
  const tx = r.result.transaction(['cds','settings'], 'readwrite')
  const names = ['Miles Davis','Nina Simone','Radiohead','Daft Punk','Air','Phoenix','Nightwish','Epica','Björk','Portishead']
  for (let i = 0; i < 600; i++) tx.objectStore('cds').put({ id: 'essai-' + i, artist: names[i % 10], artistSort: names[i % 10], title: 'Essai ' + i,
    genres: [], styles: [], format: 'standard', discCount: 1, thicknessMm: 10, coverUrls: [], isCompilation: false, status: 'classe', addedAt: 1, updatedAt: 1 })
  tx.objectStore('settings').put({ key: 'nativeWelcomeDone', value: true })
  tx.oncomplete = () => { r.result.close(); ok(1) } } })`)
sh(`am force-stop ${PKG}`)
open()
await wait(10000)
await page(`location.hash = '#/completer-fiches'; new Promise(r => setTimeout(r, 3000))`)
await page(`window.__log = []; (function beat() { __log.push([Date.now(), document.visibilityState, (document.querySelector('.enrich progress')||{}).value]); setTimeout(beat, 1000) })();
  [...document.querySelectorAll('.enrich button')].find(b => /Tout compléter|Complete/.test(b.textContent)).click()`)
await wait(5000)
shot('1-demande')
console.log('accord des notifications :', tapText(/permission_allow_button/) || tapText(/text="(Allow|Autoriser)"/))
await wait(5000)
shot('2-recherche')
const marks = {}
const phase = async (name, start, minutes) => {
  start()
  marks[name] = Date.now()
  for (let i = 0; i < +minutes * 2; i++) {
    await wait(30000)
    console.log(name, `${(i + 1) / 2} min`, JSON.stringify(notice()), 'appli vivante :', !!sh(`pidof ${PKG} || true`).trim())
  }
}
await phase('reduite', () => sh('input keyevent 3'), minutes)
sh('cmd statusbar expand-notifications')
await wait(2500)
shot('3-notification')
sh('cmd statusbar collapse')
await phase('ecran eteint + veille profonde', () => {
  sh('input keyevent 223')
  sh('dumpsys battery unplug')
  console.log(sh('dumpsys deviceidle force-idle'))
}, 5)
console.log(sh(`dumpsys activity services ${PKG} | grep -iE "isForeground|types=" || true`))
const end = Date.now()
sh('dumpsys deviceidle unforce; dumpsys battery reset; input keyevent 224; wm dismiss-keyguard')
open()
await wait(3000)
shot('4-retour')
let log
try {
  log = await page('window.__log ?? null')
} catch (e) {
  console.log('page perdue', String(e))
}
const hostOffset = Date.now() - +sh('date +%s%3N')
for (const [name, from] of Object.entries(marks)) {
  const to = Object.values(marks).find((t) => t > from) ?? end
  const part = (log ?? []).filter(([t]) => t + hostOffset > from && t + hostOffset < to)
  const gaps = part.slice(1).map((x, i) => x[0] - part[i][0])
  console.log(`RESULTAT ${scenario} / ${name} : ${part.length} battements en ${Math.round((to - from) / 1000)} s, plus long trou ${Math.max(0, ...gaps) / 1000} s, visible=${[...new Set(part.map((x) => x[1]))]}, fiches ${part[0]?.[2]} -> ${part.at(-1)?.[2]}`)
}
// « Arrêter » dans la notification.
if (scenario === 'service') {
  sh('input keyevent 3')
  await wait(1500)
  sh('cmd statusbar expand-notifications')
  await wait(2500)
  let ok = tapText(/text="(Arrêter|ARRÊTER|Stop|STOP)"/)
  if (!ok) { tapText(/content-desc="Expand"/); await wait(1500); ok = tapText(/text="(Arrêter|ARRÊTER|Stop|STOP)"/) }
  shot('5-arreter')
  await wait(15000)
  console.log('RESULTAT bouton Arrêter touché :', ok, '; notification restante :', JSON.stringify(notice()))
}
console.log(adb('logcat', '-d', '-b', 'crash').toString() || 'aucun plantage')
