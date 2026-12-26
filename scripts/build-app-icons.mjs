// Fabrique toutes les images de l'icône et du logo, à partir d'un seul dessin (identité du 26/12/2026 : « Tranches »).
// Site : public/. Android : android/app/src/main/res. iPhone : ios/App/App/Assets.xcassets. Fiches des magasins : docs/.
// « npm run icons ». Se sert du Chromium de Playwright, déjà là pour les tests à l'écran.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'

// --- Le dessin, dans un carré de 512 : 5 tranches, une par univers, du bord gauche au bord droit. ---
const COLORS = {
  back: '#161412',
  // [face, bord à l'ombre, motif]
  music: ['#ff7a1a', '#d95c00', '#fff3e6'],
  book: ['#0f8a5f', '#0a6a48', '#eafff6'],
  film: ['#d4213d', '#a81229', '#ffe9ec'],
  game: ['#2a5bd7', '#1c43a8', '#eaf0ff'],
  board: ['#ffc21a', '#dd9d00', '#161412'],
}
const DARK = { ...COLORS, back: '#000000' }
/** Version « teintée » d'iOS : en gris, le téléphone met la couleur. */
const TINTED = {
  back: '#000000',
  music: ['#b8b8b8', '#8a8a8a', '#1c1c1c'],
  book: ['#8c8c8c', '#666666', '#f2f2f2'],
  film: ['#d6d6d6', '#a5a5a5', '#1c1c1c'],
  game: ['#9f9f9f', '#777777', '#f2f2f2'],
  board: ['#f0f0f0', '#bdbdbd', '#1c1c1c'],
}
const DOWN = 560
function drawing(c) {
  const spine = (x, y, w, [face, edge]) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${DOWN - y}" fill="${face}"/><rect x="${x + w - 14}" y="${y}" width="14" height="${DOWN - y}" fill="${edge}"/>`
  return [
    `<rect x="-60" y="-60" width="632" height="632" fill="${c.back}"/>`,
    spine(-60, 96, 156, c.music),
    `<circle cx="41" cy="170" r="22" fill="${c.music[2]}"/>`,
    spine(96, 40, 88, c.book),
    `<path d="M96 104h74v16H96zM96 134h74v16H96z" fill="${c.book[2]}"/>`,
    spine(184, -60, 98, c.film),
    `<rect x="202" y="70" width="48" height="120" fill="${c.film[2]}"/>`,
    spine(282, 128, 86, c.game),
    `<path d="M300 210h36M318 192v36" stroke="${c.game[2]}" stroke-width="16"/>`,
    `<g transform="translate(368 560) rotate(9)"><rect y="-470" width="92" height="520" fill="${c.board[0]}"/><rect x="78" y="-470" width="14" height="520" fill="${c.board[1]}"/>`,
    `<circle cx="24" cy="-420" r="10" fill="${c.board[2]}"/><circle cx="54" cy="-390" r="10" fill="${c.board[2]}"/></g>`,
  ].join('')
}
/** Icône pleine ; `round` arrondit les coins, `zoom` < 1 éloigne le dessin (icône ronde d'Android). */
const icon = (c, { round = 0, zoom = 1 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><clipPath id="c"><rect width="512" height="512" rx="${round}"/></clipPath></defs><g clip-path="url(#c)"><g transform="translate(256 256) scale(${zoom}) translate(-256 -256)">${drawing(c)}</g></g></svg>`

// --- Raccourcis de l'icône (appui long) : dessin Phosphor blanc sur le vermillon du bouton Scanner. ---
const glyph = (name) =>
  readFileSync(`node_modules/@phosphor-icons/core/assets/bold/${name}-bold.svg`, 'utf8').match(/ d="([^"]+)"/)[1]
const SHORTCUTS = { scan: 'barcode', brocante: 'storefront', search: 'magnifying-glass' }
const shortcut = (name) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#ff4a1c"/><path transform="translate(128 128)" fill="#fff" d="${glyph(name)}"/></svg>`

const RES = 'android/app/src/main/res'
const IOS = 'ios/App/App/Assets.xcassets'
const rounded = icon(COLORS, { round: 116 })
const full = icon(COLORS)
/** [fichier, dessin, taille en pixels, fond transparent ?] */
const images = [
  ['public/pwa-64x64.png', rounded, 64, true],
  ['public/pwa-192x192.png', rounded, 192, true],
  ['public/pwa-512x512.png', rounded, 512, true],
  ['public/maskable-icon-512x512.png', full, 512],
  ['public/apple-touch-icon-180x180.png', full, 180],
  ...Object.entries(SHORTCUTS).map(([k, n]) => [`public/shortcut-${k}.png`, shortcut(n), 192]),
  ...[
    ['mdpi', 1],
    ['hdpi', 1.5],
    ['xhdpi', 2],
    ['xxhdpi', 3],
    ['xxxhdpi', 4],
  ].flatMap(([d, k]) => [
    [`${RES}/mipmap-${d}/ic_launcher.png`, rounded, 48 * k, true],
    // Fond de l'icône adaptative : 108 dp, dont Android montre les 72 du milieu.
    [`${RES}/mipmap-${d}/ic_maskable.png`, icon(COLORS, { zoom: 72 / 108 }), 108 * k],
  ]),
  // Logo de démarrage : l'icône arrondie, au centre du cercle visible (192 dp sur 288).
  [`${RES}/drawable-nodpi/splash_logo.png`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><svg x="322" y="322" width="380" height="380">${rounded}</svg></svg>`, 1024, true],
  [`${IOS}/AppIcon.appiconset/icone.png`, full, 1024],
  [`${IOS}/AppIcon.appiconset/icone-sombre.png`, icon(DARK), 1024],
  [`${IOS}/AppIcon.appiconset/icone-teintee.png`, icon(TINTED), 1024],
  ...[1, 2, 3].flatMap((k) => ['clair', 'sombre'].map((m) => [`${IOS}/LaunchLogo.imageset/logo-${m}@${k}x.png`, rounded, 116 * k, true])),
  ['docs/app-store/icone-1024.png', full, 1024],
  ['docs/google-play/icone-512.png', full, 512],
]

writeFileSync(
  'public/icon.svg',
  rounded.replace('<defs>', "<!-- Icône de l'appli : fabriquée par scripts/build-app-icons.mjs, ne pas la modifier à la main. --><defs>") + '\n',
)
execFileSync('mkdir', ['-p', `${RES}/drawable-nodpi`])
const browser = await chromium.launch()
const shoot = async (svg, size, path, omitBackground) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100%;height:100%}body>svg{width:${size}px;height:${size}px}</style>${svg}`)
  await page.screenshot({ path, omitBackground: !!omitBackground })
  await page.close()
}
for (const [file, svg, size, clear] of images) await shoot(svg, size, file, clear)

// favicon.ico : une image PNG de 48 px dans l'enveloppe .ico.
const tmp = join(mkdtempSync(join(tmpdir(), 'ico-')), '48.png')
await shoot(rounded, 48, tmp, true)
await browser.close()
const png = readFileSync(tmp)
const head = Buffer.alloc(22)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(1, 4)
head.writeUInt8(48, 6)
head.writeUInt8(48, 7)
head.writeUInt16LE(1, 10)
head.writeUInt16LE(32, 12)
head.writeUInt32LE(png.length, 14)
head.writeUInt32LE(22, 18)
writeFileSync('public/favicon.ico', Buffer.concat([head, png]))

// Android : raccourcis et petite icône des notifications, en dessin vectoriel.
const vector = (note, dp, box, body) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${note} Fabriqué par scripts/build-app-icons.mjs. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="${dp}dp"\n    android:height="${dp}dp"\n    android:viewportWidth="${box}"\n    android:viewportHeight="${box}">\n${body}\n</vector>\n`
for (const [k, n] of Object.entries(SHORTCUTS))
  writeFileSync(
    `${RES}/drawable/ic_shortcut_${k}.xml`,
    vector(
      'Raccourci de l’icône (appui long) : dessin Phosphor (licence MIT).',
      48,
      512,
      `    <path android:fillColor="#FF4A1C" android:pathData="M256,0a256,256 0 1,0 0.01,0z" />\n    <group android:translateX="128" android:translateY="128">\n        <path android:fillColor="#FFFFFF" android:pathData="${glyph(n)}" />\n    </group>`,
    ),
  )
const bar = (x, y, w) => `    <path android:fillColor="#FFFFFF" android:pathData="M${x},${y}h${w}V440h-${w}z" />`
writeFileSync(
  `${RES}/drawable/ic_notification.xml`,
  vector(
    'Petite icône des notifications : les 5 tranches en une seule couleur, comme Android le demande.',
    24,
    512,
    [bar(52, 150, 66), bar(130, 104, 66), bar(208, 60, 66), bar(286, 170, 66)].join('\n') +
      '\n    <group android:rotation="-11" android:pivotX="364" android:pivotY="440">\n        <path android:fillColor="#FFFFFF" android:pathData="M364,120h64V440h-64z" />\n    </group>',
  ),
)
