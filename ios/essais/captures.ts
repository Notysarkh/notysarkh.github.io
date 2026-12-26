import { db } from '../../src/db/database'
import { coverDb } from '../../src/services/coverCache'
import { en, fill, until, wait } from './fictive'

// Captures de la fiche App Store (voir README.md) : remplit l'appli d'une collection FICTIVE, puis ouvre les 8 écrans
// l'un après l'autre. À chaque écran prêt, « CAPTURE PRETE nom » sort dans le journal et simulateur.sh prend la photo.
// La langue est celle de l'iPhone simulé. Seule la recherche MusicBrainz est imitée (les albums sont inventés) ;
// la photo du 2e écran est vraiment lue par l'iPhone.

const STEP = 'mediamwa-captures'
const setting = (key: string, value: unknown) => db.settings.put({ key, value })
/** Descend dans l'écran pour que cet élément arrive juste sous l'en-tête. */
function scrollTo(el: Element | null | undefined, margin = 90) {
  if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - margin)
}

// --- Écran 2 : une rangée d'albums inventés, photographiée ---
const ALBUMS: [string, string, number, string, string][] = [
  ['Copper Moon', 'Slow Tides', 2016, '#1d2740', '#e8b04b'],
  ['Lena Forst', 'Winter Garden', 2020, '#7a2e3a', '#f2d0a4'],
  ['The Paper Kites Club', 'Northbound', 2013, '#0f5257', '#9ee6cf'],
  ['Oskar Lind', 'Seven Bridges', 2008, '#3d2c8d', '#f7a1c4'],
  ['Silver Canyon', 'Dust and Gold', 2018, '#e9c46a', '#264653'],
  ['Mira Solane', 'Belle Saison', 2022, '#5f0f40', '#fb8b24'],
]
function sleeve([artist, title, , bg, fg]: (typeof ALBUMS)[number], i: number): Promise<Blob> {
  const c = document.createElement('canvas')
  c.width = c.height = 300
  const g = c.getContext('2d')!
  g.fillStyle = bg
  g.fillRect(0, 0, 300, 300)
  g.fillStyle = g.strokeStyle = fg
  g.lineWidth = 10
  if (i % 3 === 0) {
    g.beginPath()
    g.arc(185, 120, 78, 0, 7)
    g.fill()
  } else if (i % 3 === 1) for (let k = 0; k < 6; k++) g.fillRect(0, 40 + k * 28, 90 + k * 32, 12)
  else
    for (let k = 0; k < 4; k++) {
      g.beginPath()
      g.arc(150, 120, 96 - k * 24, 0, 7)
      g.stroke()
    }
  g.font = '800 26px Helvetica'
  g.fillText(title.toUpperCase(), 20, 252, 260)
  g.font = '500 16px Helvetica'
  g.fillText(artist, 20, 278, 260)
  return new Promise((ok) => c.toBlob((b) => ok(b!), 'image/jpeg', 0.9))
}
function spines(): Promise<Blob> {
  const c = document.createElement('canvas')
  c.width = 2000
  c.height = ALBUMS.length * 170
  const g = c.getContext('2d')!
  g.fillStyle = '#efe6d8'
  g.fillRect(0, 0, c.width, c.height)
  ALBUMS.forEach(([, title, , bg, fg], i) => {
    g.fillStyle = bg
    g.fillRect(30, i * 170 + 6, 1940, 158)
    g.fillStyle = fg
    g.textBaseline = 'middle'
    g.font = '700 78px Helvetica'
    g.fillText(title, 110, i * 170 + 87)
  })
  return new Promise((ok) => c.toBlob((b) => ok(b!), 'image/jpeg', 0.92))
}
const artUrl = (i: number) => `https://coverartarchive.org/release-group/fictif-${i}/front-250`

/** Les albums sont inventés : MusicBrainz ne peut pas les connaître, on répond à sa place. */
function imitateMusicBrainz() {
  const real = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = decodeURIComponent(String(input instanceof Request ? input.url : input)).replace(/\+/g, ' ')
    if (!url.includes('musicbrainz.org/ws/2')) return real(input, init)
    const i = ALBUMS.findIndex(
      ([, title]) => url.toLowerCase().includes(title.toLowerCase()) || url.includes(`fictif-${ALBUMS.findIndex((a) => a[1] === title)}`),
    )
    const group = (k: number) => {
      const [artist, title, year] = ALBUMS[k]
      return {
        id: `fictif-${k}`,
        title,
        score: 100,
        'primary-type': 'Album',
        'first-release-date': `${year}`,
        'artist-credit': [{ name: artist, artist: { id: `artiste-${k}`, name: artist, 'sort-name': artist } }],
      }
    }
    const body = url.includes('/release-group/?') ? { 'release-groups': i < 0 ? [] : [group(i)] } : i < 0 ? {} : group(i)
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
  }
}

// --- Les 8 écrans ---
interface Screen {
  name: string
  hash: string | (() => Promise<string>)
  before?: () => Promise<unknown>
  after?: () => Promise<unknown>
}
function releases() {
  const next = (series: string, seriesName: string, title: string, number: number, creator: string, days: number) => ({
    id: `bnf:livre:${series}:${number}`,
    series: `livre:${series}`,
    media: 'livre',
    source: 'bnf',
    seriesName,
    title,
    number,
    creator,
    date: new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10),
  })
  return {
    checked: { 'livre:capitaine comete': Date.now(), 'livre:kumo no michi': Date.now() },
    found: [
      next('kumo no michi', 'Kumo no Michi', '', 6, 'Mia Sato', 15),
      next('capitaine comete', 'Capitaine Comète', 'La Comète noire', 6, 'Théo Lamarck', 50),
    ],
  }
}
const byTitle = async (title: string) => (await db.cds.toArray()).find((c) => c.title === title)!
const screens: Screen[] = [
  { name: '1-accueil', hash: '/' },
  {
    name: '2-photo',
    hash: '/photo',
    before: async () => {
      await setting('lastMedia', 'cd')
      await setting('photoReader', 'telephone')
      for (const [i, a] of ALBUMS.entries()) await coverDb.thumbs.put({ url: artUrl(i), blob: await sleeve(a, i), at: Date.now() })
    },
    after: async () => {
      imitateMusicBrainz()
      const input = await until(() => document.querySelector<HTMLInputElement>('input[type=file]'))
      const files = new DataTransfer()
      files.items.add(new File([await spines()], 'photo.jpg', { type: 'image/jpeg' }))
      input.files = files.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await until(
        () =>
          document.querySelectorAll('.list .item').length >= ALBUMS.length &&
          !document.body.textContent!.includes(en ? 'Searching…' : 'Recherche…'),
        60_000,
      )
      await wait(1000)
      scrollTo(document.querySelector('.list'), 130)
    },
  },
  {
    name: '3-livres',
    hash: '/collection',
    before: async () => {
      await setting('lastMedia', 'livre')
      await setting('collectionView', 'pochettes')
    },
  },
  {
    name: '4-ranger',
    hash: async () => `/cd/${(await byTitle('Blue Corners')).id}`,
    before: async () => {
      await setting('lastMedia', 'cd')
      await setting('collectionView', 'liste')
    },
    after: async () => {
      const box = await until(() =>
        [...document.querySelectorAll('details')].find((d) => /Où le ranger|Where to/.test(d.textContent ?? '')),
      )
      box.open = true
      await wait(1200)
    },
  },
  {
    name: '5-brocante',
    hash: '/brocante',
    after: async () => {
      const owned = await byTitle('Atlas intérieur')
      const input = await until(() => document.querySelector<HTMLInputElement>('input[inputmode=numeric]'))
      input.value = owned.barcode!
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await wait(200)
      input.form ? input.form.requestSubmit() : input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      input.blur()
      await until(() => document.body.textContent!.includes('Atlas intérieur'))
      await wait(5000)
    },
  },
  {
    name: '6-manques',
    hash: '/a-completer',
    // L'appli a pu chercher de vraies nouveautés entre-temps : on remet celles de la collection fictive.
    before: () => setting('releases', releases()),
  },
  { name: '7-prets', hash: '/prets' },
  {
    name: '8-partager',
    hash: '/partager',
    before: () => setting('shareName', 'Camille'),
    after: async () => {
      ;(await until(() => document.querySelector('details'))).open = true
    },
  },
]

async function open(step: number) {
  const s = screens[step]
  await s.before?.()
  localStorage.setItem(STEP, String(step))
  location.hash = `#${typeof s.hash === 'string' ? s.hash : await s.hash()}`
  await wait(300)
  location.reload()
}

/** « parcours » : l'appli a-t-elle su qu'elle partait à l'arrière-plan, et combien de temps a-t-elle encore tourné ? */
function followPause() {
  const app = (window as { Capacitor?: { Plugins?: { App?: { addListener(e: string, f: () => void): unknown } } } }).Capacitor?.Plugins?.App
  app?.addListener('pause', () => {
    const from = Date.now()
    console.log('ESSAI pause reçue')
    const beat = setInterval(() => console.log(`ESSAI encore active ${Date.now() - from} ms`), 250)
    setTimeout(() => clearInterval(beat), 10_000)
  })
  window.addEventListener('unhandledrejection', (e) => console.log(`ESSAI erreur ${String(e.reason).slice(0, 300)}`))
}

async function main() {
  followPause()
  await wait(1500)
  // Essai sur un ordinateur (sans iPhone) : ?ecran=6 commence à cet écran.
  const step = localStorage.getItem(STEP)
  if (step === null) {
    await fill()
    console.log('CAPTURES collection remplie')
    return open(Number(new URLSearchParams(location.search).get('ecran') ?? 1) - 1)
  }
  const s = screens[+step]
  await wait(3000)
  try {
    await s.after?.()
  } catch (e) {
    console.log(
      `CAPTURE RATEE ${s.name} ${e instanceof Error ? e.message : String(e)} ${document.body.innerText.slice(0, 600).replace(/\s+/g, ' ')}`,
    )
  }
  await wait(1200)
  console.log(`CAPTURE PRETE ${s.name}`)
  await wait(45_000)
  console.log(`CAPTURE SUIVANTE ${s.name}`)
  if (+step + 1 < screens.length) return open(+step + 1)
  console.log('CAPTURES FIN')
}

void main().catch((e: unknown) => console.log(`CAPTURES ERREUR ${e instanceof Error ? e.stack : String(e)}`))
