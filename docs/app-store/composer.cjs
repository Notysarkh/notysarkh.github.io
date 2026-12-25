// Met chaque capture brute du simulateur dans son cadre, avec sa légende : 1320 × 2868, PNG sans transparence (exigé par Apple).
// Usage : node docs/app-store/composer.cjs <dossier des captures brutes : fr-1-accueil.jpg, en-1-accueil.jpg…>
// Celles de l'iPhone Duo ouvert (duo-fr-1-accueil.jpg…) vont dans captures-duo-fr et captures-duo-en : 2007 × 2853.
// Celles de l'iPad (ipad-fr-1-accueil.jpg…) vont dans captures-ipad-fr et captures-ipad-en : 2064 × 2752.
const { readdirSync, readFileSync, mkdirSync } = require('node:fs')
const { resolve, join } = require('node:path')
const { chromium } = require('playwright')

const raw = resolve(process.argv[2])
const font = readdirSync(resolve(__dirname, '../../src/assets/fonts')).find((f) => /manrope.*latin.*woff2$/i.test(f) && !/ext/.test(f))
const b64 = (path) => readFileSync(path).toString('base64')
const TEXTS = {
  fr: [
    ['Toute ta collection,', '5 univers', 'Musique, livres et BD, films, jeux vidéo et de société'],
    ['Une photo,', 'toute une étagère', 'Ton iPhone lit les tranches et retrouve chaque titre'],
    ['Pochettes, séries,', 'tomes', 'Ta collection en un coup d’œil'],
    ['Chaque objet', 'a sa place', 'Décris tes meubles : l’appli te dit où ranger'],
    ['En brocante :', 'tu l’as déjà ?', 'Un scan suffit pour éviter les doublons'],
    ['Tomes manquants', 'et nouveautés', 'Suis tes séries, ne rate plus une sortie'],
    ['Prêté à qui ?', 'Depuis quand ?', 'Un rappel quand un prêt traîne'],
    ['Partage, foyer,', 'sauvegarde', 'Sans compte, sans pub'],
  ],
  en: [
    ['Your whole collection,', '5 universes', 'Music, books & comics, movies, video & board games'],
    ['One photo,', 'a whole shelf', 'Your iPhone reads the spines and finds every title'],
    ['Covers, series,', 'volumes', 'Your collection at a glance'],
    ['A place for', 'everything', 'Describe your shelves: the app tells you where it goes'],
    ['Bargain hunting?', 'Got it already?', 'One scan and no more doubles'],
    ['Missing volumes', 'and new releases', 'Follow your series, never miss a release'],
    ['Lent to whom?', 'Since when?', 'A gentle nudge when a loan is overdue'],
    ['Share, sync,', 'back up', 'No account, no ads'],
  ],
}

const SHAPES = {
  '': { width: 1320, height: 2868, h1: 104, h1Top: 150, p: 45, pTop: 34, top: 600, screen: 970, pad: 20, outer: 172, inner: 152 },
  'duo-': { width: 2007, height: 2853, h1: 124, h1Top: 110, p: 56, pTop: 26, top: 560, screen: 1480, pad: 24, outer: 124, inner: 100 },
  'ipad-': { width: 2064, height: 2752, h1: 124, h1Top: 100, p: 56, pTop: 26, top: 540, screen: 1500, pad: 46, outer: 90, inner: 44 },
}

void (async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage()
  for (const [shape, lang] of Object.keys(SHAPES).flatMap((s) => ['fr', 'en'].map((l) => [s, l]))) {
    const files = readdirSync(raw).filter((f) => f.startsWith(`${shape}${lang}-`))
    if (!files.length) continue
    const d = SHAPES[shape]
    await page.setViewportSize({ width: d.width, height: d.height })
    const out = join(__dirname, `captures-${shape}${lang}`)
    mkdirSync(out, { recursive: true })
    for (const file of files) {
      const n = Number(file.slice(`${shape}${lang}-`.length).split('-')[0])
      const [a, b, text] = TEXTS[lang][n - 1]
      const c = shape === 'ipad-' ? text.replace('iPhone', 'iPad') : text
      await page.setContent(`<html lang="${lang}"><style>
        @font-face { font-family: M; src: url(data:font/woff2;base64,${b64(resolve(__dirname, '../../src/assets/fonts', font))}); font-weight: 200 800 }
        body { margin: 0; width: ${d.width}px; height: ${d.height}px; overflow: hidden; font-family: M; text-align: center;
          background: radial-gradient(circle at 50% 8%, #2a3760, #1d2740 45%, #171e33) }
        h1 { margin: ${d.h1Top}px 0 0; font-size: ${d.h1}px; line-height: 1.12; letter-spacing: -0.02em; font-weight: 800; color: #f7f4ea }
        h1 b { display: block; font-weight: 800; color: #e8b04b }
        p { margin: ${d.pTop}px 40px 0; font-size: ${d.p}px; font-weight: 500; color: #c9cfdf; white-space: nowrap }
        .phone { position: absolute; left: 50%; top: ${d.top}px; width: ${d.screen}px; margin-left: -${d.screen / 2 + d.pad + 6}px; padding: ${d.pad}px; border-radius: ${d.outer}px; background: #080c17;
          border: 6px solid #46527a; box-shadow: 0 40px 120px #0009 }
        /* iPad : cache la poignée de fenêtre, dans le coin de la barre d'onglets (blanche). */
        .phone::after { content: ''; position: absolute; right: ${d.pad}px; bottom: ${d.pad}px; width: ${shape === 'ipad-' ? 44 : 0}px; height: ${shape === 'ipad-' ? 44 : 0}px;
          background: #fff; border-radius: 0 0 ${d.inner}px 0 }
        /* iPad en français : cache la date, que le simulateur écrit en anglais dans la barre du haut. */
        .phone::before { content: ''; position: absolute; left: ${d.pad + 124}px; top: ${d.pad + 8}px; width: ${shape === 'ipad-' && lang === 'fr' ? 106 : 0}px; height: 30px; background: #f6f2ea }
        img { display: block; width: 100%; border-radius: ${d.inner}px }
        </style><h1>${a}<b>${b}</b></h1><p>${c}</p><div class="phone"><img src="data:image/jpeg;base64,${b64(join(raw, file))}"></div></html>`)
      await page.evaluate(() => Promise.all([document.fonts.ready, document.querySelector('img').decode()]))
      const wide = await page.evaluate(() => document.querySelector('p').scrollWidth > document.querySelector('p').clientWidth)
      if (wide) console.log(`Légende trop longue : ${shape}${lang} ${n}`)
      await page.screenshot({ path: join(out, `${n}.png`) })
    }
  }
  await browser.close()
})()
