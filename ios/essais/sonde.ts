import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { readItemsWithoutKey } from '../../src/services/mlkitOcr'

// Vérifications faites de l'intérieur de l'appli iPhone (voir README.md). Chaque ligne « SONDE » sort dans le journal.

const say = (ok: boolean | '?', name: string, detail = '') =>
  console.log(`SONDE ${ok === '?' ? '?' : ok ? 'OK' : 'KO'} ${name} | ${detail}`)

async function check(name: string, run: () => Promise<string | [boolean | '?', string]>, ms = 45_000) {
  const t0 = performance.now()
  const took = () => `${Math.round(performance.now() - t0)} ms`
  try {
    const r = await Promise.race([run(), new Promise<never>((_, no) => setTimeout(() => no(new Error('délai dépassé')), ms))])
    if (typeof r === 'string') say(true, name, `${r} (${took()})`)
    else say(r[0], name, `${r[1]} (${took()})`)
  } catch (e) {
    say(false, name, `${e instanceof Error ? e.message : String(e)} (${took()})`)
  }
}

// --- Dessins ---
function canvas(w: number, h: number, bg = '#f4f1ea') {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  return { c, g }
}

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
const flip = (s: string) => [...s].map((b) => (b === '1' ? '0' : '1')).join('')
const mirror = (s: string) => [...s].reverse().join('')
function ean13(code: string) {
  const d = [...code].map(Number)
  let bits = '101'
  for (let i = 1; i <= 6; i++) bits += PARITY[d[0]][i - 1] === 'L' ? L[d[i]] : mirror(flip(L[d[i]]))
  bits += '01010'
  for (let i = 7; i <= 12; i++) bits += flip(L[d[i]])
  bits += '101'
  const { c, g } = canvas(480, 220, '#fff')
  g.fillStyle = '#000'
  ;[...bits].forEach((b, i) => b === '1' && g.fillRect(50 + i * 4, 30, 4, 160))
  return c
}

const TITLES = ['Sky Gardens', 'Iron Tides', 'Lantern Quest', 'Turbo Valley', 'Hollow Pines', 'Kart Comet']
const COLORS = ['#c8102e', '#1d2740', '#0f5257', '#7a2e3a', '#264653', '#5f0f40']
/** Pile de boîtes vues par la tranche ; `turn` : photo tournée (90 = rangée debout, 180 = à l'envers). */
function pile(turn: number, oneUpsideDown = false) {
  const { c, g } = canvas(1800, TITLES.length * 170)
  TITLES.forEach((title, i) => {
    g.fillStyle = COLORS[i]
    g.fillRect(40, i * 170 + 8, 1720, 154)
    g.save()
    g.translate(900, i * 170 + 85)
    if (oneUpsideDown && i === 2) g.rotate(Math.PI)
    g.fillStyle = '#fff'
    g.font = '700 74px Helvetica'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(title, 0, 0)
    g.restore()
  })
  if (!turn) return c.toDataURL('image/jpeg', 0.9)
  const swap = turn % 180 !== 0
  const { c: r, g: h } = canvas(swap ? c.height : c.width, swap ? c.width : c.height)
  h.translate(r.width / 2, r.height / 2)
  h.rotate((turn * Math.PI) / 180)
  h.drawImage(c, -c.width / 2, -c.height / 2)
  return r.toDataURL('image/jpeg', 0.9)
}
function coverPhoto() {
  const { c, g } = canvas(900, 1300, '#264653')
  g.fillStyle = '#e9c46a'
  g.textAlign = 'center'
  g.font = '800 96px Georgia'
  g.fillText('Le Dernier Phare', 450, 420)
  g.font = '500 48px Georgia'
  g.fillText('Elsa Varin', 450, 560)
  return c.toDataURL('image/jpeg', 0.9)
}
async function ocr(photo: string, media: 'jeu' | 'livre', expected: string[]): Promise<[boolean, string]> {
  const items = await readItemsWithoutKey(photo, media, 'auto')
  const read = items.map((i) => (i.creator ? `${i.title} / ${i.creator}` : i.title))
  const missing = expected.filter((t) => !read.some((r) => r.toLowerCase().includes(t.toLowerCase())))
  return [
    !missing.length && items.length === expected.length,
    `${expected.length - missing.length}/${expected.length} lus : ${read.join(', ')}`,
  ]
}

// --- Bases de données : l'adresse capacitor://… est-elle acceptée ? (une réponse 401 sans clé est lisible, donc bonne) ---
const SITES: Record<string, string> = {
  MusicBrainz: 'https://musicbrainz.org/ws/2/release?query=barcode:5099902987620&fmt=json&limit=1',
  BnF: 'https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&query=bib.isbn%20adj%20%229782070612758%22&maximumRecords=1',
  'Open Library': 'https://openlibrary.org/api/books?bibkeys=ISBN:9782070612758&format=json&jscmd=data',
  'Google Books': 'https://www.googleapis.com/books/v1/volumes?q=isbn:9782070612758',
  Wikidata: 'https://www.wikidata.org/w/api.php?action=wbsearchentities&search=catan&language=fr&format=json&origin=*',
  'Wikidata SPARQL':
    'https://query.wikidata.org/sparql?format=json&query=SELECT%20%3Fa%20WHERE%20%7B%3Fa%20wdt%3AP31%20wd%3AQ5%7D%20LIMIT%201',
  TVmaze: 'https://api.tvmaze.com/singlesearch/shows?q=lost',
  'Open Products Facts': 'https://world.openproductsfacts.org/api/v2/product/0045496420055.json?fields=product_name',
  'Discogs (sans jeton)': 'https://api.discogs.com/database/search?q=test&token=local-test-placeholder',
  'TMDB (sans clé)': 'https://api.themoviedb.org/3/search/movie?query=test&api_key=local-test-placeholder',
  'OMDb (sans clé)': 'https://www.omdbapi.com/?t=test&apikey=local-test-placeholder',
  'RAWG (sans clé)': 'https://api.rawg.io/api/games?search=test&key=local-test-placeholder',
}

/** Vérification anti-robot de Cloudflare (lectures offertes) : jeton obtenu, ou code d'erreur. */
async function turnstile(sitekey: string): Promise<string> {
  const w = window as unknown as { turnstile?: { render(el: HTMLElement, o: Record<string, unknown>): string } }
  if (!w.turnstile)
    await new Promise<void>((ok, no) => {
      const s = document.createElement('script')
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      s.onload = () => ok()
      s.onerror = () => no(new Error('script Turnstile refusé'))
      document.head.appendChild(s)
    })
  const el = document.body.appendChild(document.createElement('div'))
  return new Promise((ok, no) =>
    w.turnstile!.render(el, {
      sitekey,
      callback: (t: string) => ok(`jeton de ${t.length} caractères`),
      // Case à cocher demandée : l'adresse de l'appli est acceptée, il ne manque qu'un doigt (un simulateur a l'air d'un robot).
      'before-interactive-callback': () => ok('accepté, mais demande de cocher la case'),
      'error-callback': (code: unknown) => no(new Error(`refus ${String(code)}`)),
    }),
  )
}

async function main() {
  say(location.origin === 'capacitor://notysarkh.github.io', 'Adresse de l’appli', location.origin)
  say(!!document.querySelector('#app')?.children.length, 'L’appli s’affiche', location.hash)
  await check('Stockage', async () => {
    const e = await navigator.storage.estimate()
    const kept = await navigator.storage.persist()
    return `durable : ${kept}, place : ${Math.round((e.quota ?? 0) / 1e9)} Go`
  })
  say('?', 'Caméra', `getUserMedia : ${!!navigator.mediaDevices?.getUserMedia}`)
  await check('Code-barres (ZXing)', async () => {
    prepareZXingModule({ overrides: { locateFile: (p: string, x: string) => (p.endsWith('.wasm') ? wasmUrl : x + p) } })
    const found = await new BarcodeDetector({ formats: ['ean_13'] }).detect(ean13('9782070612758'))
    return [found[0]?.rawValue === '9782070612758', found[0]?.rawValue ?? 'rien lu']
  })
  await check('Photo : pile à l’endroit', () => ocr(pile(0), 'jeu', TITLES))
  await check('Photo : rangée debout', () => ocr(pile(90), 'jeu', TITLES))
  await check('Photo : une boîte à l’envers', () => ocr(pile(0, true), 'jeu', TITLES))
  await check('Photo : couverture de livre', () => ocr(coverPhoto(), 'livre', ['Le Dernier Phare']))
  await Promise.all(
    Object.entries(SITES).map(([name, url]) =>
      check(`Accès ${name}`, async () => {
        // Discogs et RAWG refusent une fausse clé sans laisser lire leur réponse, sur le site web comme sur l'iPhone.
        const r = await fetch(url).catch(() => null)
        if (!r) return [/Discogs|RAWG/.test(name) ? '?' : false, 'réponse illisible']
        return [r.ok || (r.status === 401 && name.includes('sans')) ? true : '?', `réponse ${r.status}`]
      }),
    ),
  )
  await check('Accès Anthropic (fausse clé)', async () => {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': 'local-test-placeholder',
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: '{}',
    })
    return [r.status === 401, `réponse ${r.status}`]
  })
  await check('Anti-robot, clé d’essai de Cloudflare', () => turnstile('1x00000000000000000000AA'))
  // Sans lire la réponse (refusée tant que le relais ne connaît pas l'appli iPhone) : à regarder après la mise en ligne.
  await check('Relais des lectures offertes', async () => {
    const r = await fetch('https://mediamwa-demo.florian-bonnet.workers.dev/jeu-de-societe/3558380126133').catch(() => null)
    return [r ? r.ok : '?', r ? `réponse ${r.status}` : 'pas encore autorisé (il faut publier)']
  })
  await check('Anti-robot, vraie clé de Mediamwa', () => turnstile('0x4AAAAAAGxe2cKtBNiqc1gP'))
  console.log('SONDE FIN')
}

setTimeout(() => void main(), 4000)
