// Met chaque capture brute du simulateur dans son cadre, avec sa légende : 1320 × 2868, PNG sans transparence (exigé par Apple).
// Usage : node docs/app-store/composer.cjs <dossier des captures brutes : fr-1-accueil.jpg, en-1-accueil.jpg…>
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

void (async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1320, height: 2868 } })
  for (const lang of ['fr', 'en']) {
    const out = join(__dirname, `captures-${lang}`)
    mkdirSync(out, { recursive: true })
    for (const file of readdirSync(raw).filter((f) => f.startsWith(`${lang}-`))) {
      const n = Number(file.split('-')[1])
      const [a, b, c] = TEXTS[lang][n - 1]
      await page.setContent(`<html lang="${lang}"><style>
        @font-face { font-family: M; src: url(data:font/woff2;base64,${b64(resolve(__dirname, '../../src/assets/fonts', font))}); font-weight: 200 800 }
        body { margin: 0; width: 1320px; height: 2868px; overflow: hidden; font-family: M; text-align: center;
          background: radial-gradient(circle at 50% 8%, #2a3760, #1d2740 45%, #171e33) }
        h1 { margin: 150px 0 0; font-size: 104px; line-height: 1.12; letter-spacing: -0.02em; font-weight: 800; color: #f7f4ea }
        h1 b { display: block; font-weight: 800; color: #e8b04b }
        p { margin: 34px 40px 0; font-size: 45px; font-weight: 500; color: #c9cfdf; white-space: nowrap }
        .phone { position: absolute; left: 50%; top: 600px; width: 970px; margin-left: -511px; padding: 20px; border-radius: 172px; background: #080c17;
          border: 6px solid #46527a; box-shadow: 0 40px 120px #0009 }
        img { display: block; width: 100%; border-radius: 152px }
        </style><h1>${a}<b>${b}</b></h1><p>${c}</p><div class="phone"><img src="data:image/jpeg;base64,${b64(join(raw, file))}"></div></html>`)
      await page.evaluate(() => Promise.all([document.fonts.ready, document.querySelector('img').decode()]))
      const wide = await page.evaluate(() => document.querySelector('p').scrollWidth > document.querySelector('p').clientWidth)
      if (wide) console.log(`Légende trop longue : ${lang} ${n}`)
      await page.screenshot({ path: join(out, `${n}.png`) })
    }
  }
  await browser.close()
})()
