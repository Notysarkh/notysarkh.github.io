// Fabrique toutes les images de l'icône et du logo, à partir d'un seul dessin (identité du 26/12/2026 : « Tranches »).
// Site : public/. Android : android/app/src/main/res. iPhone : ios/App/App/Assets.xcassets. Fiches des magasins : docs/.
// « npm run icons ». Se sert du Chromium de Playwright, déjà là pour les tests à l'écran.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
/** Icône pleine ; `round` arrondit les coins. */
const icon = (c, { round = 0 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><clipPath id="c"><rect width="512" height="512" rx="${round}"/></clipPath></defs><g clip-path="url(#c)">${drawing(c)}</g></svg>`

// --- Les mêmes tranches, posées une à une : haut, largeur, coins arrondis. Trois usages :
//     icône ronde d'Android (les 5 tranches tiennent dans le cercle), logo sans fond (dans l'appli, à l'ouverture),
//     dessin en une seule couleur (icônes à thème d'Android). ---
const KINDS = ['music', 'book', 'film', 'game', 'board']
const place = (tops, bottom, tilt) => {
  const widths = [74, 74, 82, 72, 72]
  let x = tilt.left
  return KINDS.map((kind, i) => {
    const s = { kind, x, y: tops[i], w: widths[i], h: bottom - tops[i], turn: i === 4 ? tilt.angle : 0, pivot: bottom }
    x += widths[i] + tilt.gap
    return s
  })
}
/** Motif de chaque tranche, en tracé (repère : coin haut gauche de la tranche). */
const mark = {
  music: () => circle(37, 62, 17),
  book: (w) => `M0 46h${w}v14H0zM0 72h${w}v14H0z`,
  film: () => 'M21 48h40v96H21z',
  game: () => 'M29 50h14v13h13v14H43v13H29V77H16V63h13z',
  board: () => circle(25, 42, 9) + circle(47, 68, 9),
}
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`
const body = (w, h, r) =>
  `M${r} 0H${w - r}a${r} ${r} 0 0 1 ${r} ${r}V${h - r}a${r} ${r} 0 0 1 ${-r} ${r}H${r}a${r} ${r} 0 0 1 ${-r} ${-r}V${r}a${r} ${r} 0 0 1 ${r} ${-r}z`
const pose = (s) => `translate(${s.x} ${s.y})${s.turn ? ` rotate(${s.turn} 0 ${s.h})` : ''}`
const colored = (list) =>
  list
    .map((s, i) => {
      const [face, edge, motif] = COLORS[s.kind]
      return `<g transform="${pose(s)}"><clipPath id="s${i}"><path d="${body(s.w, s.h, 9)}"/></clipPath><g clip-path="url(#s${i})"><path fill="${face}" d="M0 0h${s.w}v${s.h}H0z"/><path fill="${edge}" d="M${s.w - 11} 0h11v${s.h}h-11z"/><path fill="${motif}" d="${mark[s.kind](s.w)}"/></g></g>`
    })
    .join('')
/** Dans le cercle : les tranches descendent sous le bord, leurs hauts suivent l'arrondi. */
const ROUND = place([176, 112, 66, 134, 178], 600, { left: 52, gap: 3, angle: 5 })
/** Sans fond : les tranches sont posées, entières. */
const FREE = place([134, 88, 48, 118, 96], 464, { left: 32, gap: 5, angle: 8 })
const roundIcon = (zoom = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${COLORS.back}"/><g transform="translate(256 256) scale(${zoom}) translate(-256 -256)">${colored(ROUND)}</g></svg>`
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${colored(FREE)}</svg>`
/** Une seule couleur, motifs percés : le téléphone la choisit. `zoom` : part du carré occupée par le dessin. */
const mono = (zoom) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g transform="translate(256 256) scale(${zoom}) translate(-256 -256)" fill="#fff" fill-rule="evenodd">${FREE.map((s) => `<path transform="${pose(s)}" d="${body(s.w, s.h, 9)}${mark[s.kind](s.w)}"/>`).join('')}</g></svg>`

// --- iPhone : un fichier Icon Composer (iOS 26 et suivants). Le téléphone en tire lui-même les six aspects : clair, sombre,
//     transparent clair ou sombre, teinté clair ou sombre. Pour les iPhone plus anciens, Xcode en fait des images. ---
/** Tranches de l'icône carrée, sans l'ombre du bord (le verre la donne). En transparent et en teinté, elles
 *  cacheraient le fond d'écran : on montre à la place le dessin sans fond (FREE), motifs percés. */
const GLASS = [
  { kind: 'music', x: -60, y: 96, w: 153 },
  { kind: 'book', x: 97, y: 40, w: 84 },
  { kind: 'film', x: 185, y: -60, w: 94 },
  { kind: 'game', x: 283, y: 128, w: 82 },
  { kind: 'board', x: 0, y: -470, w: 92, tilt: true },
]
const GLASS_MARK = {
  music: circle(41, 170, 22),
  book: 'M97 104h84v16H97zM97 134h84v16H97z',
  film: 'M208 70h48v120h-48z',
  game: 'M316 192h16v18h18v16h-18v18h-16v-18h-18v-16h18z',
  board: circle(28, -420, 11) + circle(60, -388, 11),
}
const rgb = (hex) => `srgb:${[1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(5)).join(',')},1.00000`
const white = (v) => `srgb:${v.toFixed(5)},${v.toFixed(5)},${v.toFixed(5)},1.00000`
function writeGlassIcon(dir) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(`${dir}/Assets`, { recursive: true })
  const tilt = 'transform="translate(368 560) rotate(9)"'
  const save = (name, s, d) =>
    writeFileSync(
      `${dir}/Assets/${name}.svg`,
      `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 512 512"><path ${s.tilt ? tilt + ' ' : ''}fill="#fff" d="${d}"/></svg>\n`,
    )
  const layer = (name, fill, glass, onlyMono) => ({
    'fill-specializations': [{ value: { solid: fill } }, { appearance: 'tinted', value: { solid: fill } }],
    glass,
    'hidden-specializations': [{ value: onlyMono }, { appearance: 'tinted', value: !onlyMono }],
    'image-name': `${name}.svg`,
    name,
  })
  const spines = []
  const marks = []
  for (const s of GLASS) {
    save(s.kind, s, `M${s.x} ${s.y}h${s.w}v${(s.tilt ? 50 : 572) - s.y}h${-s.w}z`)
    save(`${s.kind}-motif`, s, GLASS_MARK[s.kind])
    spines.push(layer(s.kind, rgb(COLORS[s.kind][0]), true, false))
    marks.push(layer(`${s.kind}-motif`, rgb(COLORS[s.kind][2]), false, false))
  }
  // Clarté de chaque tranche, dans l'ordre : assez différentes pour qu'on les distingue sans couleur.
  const GREY = [0.8, 0.62, 1, 0.7, 0.9]
  const alone = FREE.map((s, i) => {
    writeFileSync(
      `${dir}/Assets/${s.kind}-seule.svg`,
      `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 512 512"><g transform="translate(256 256) scale(0.74) translate(-256 -256)"><path transform="${pose(s)}" fill="#fff" fill-rule="evenodd" d="${body(s.w, s.h, 9)}${mark[s.kind](s.w)}"/></g></svg>\n`,
    )
    return layer(`${s.kind}-seule`, white(GREY[i]), true, true)
  })
  const group = (name, layers, translucency) => ({
    layers,
    name,
    shadow: { kind: 'neutral', opacity: 0.5 },
    translucency: { enabled: translucency > 0, value: translucency },
  })
  writeFileSync(
    `${dir}/icon.json`,
    JSON.stringify(
      {
        'fill-specializations': [{ value: { solid: rgb(COLORS.back) } }, { appearance: 'dark', value: { solid: rgb('#000000') } }],
        // Le premier groupe est au-dessus.
        groups: [group('motifs', marks, 0), group('tranches', spines, 0), group('sans-fond', alone, 0.4)],
        'supported-platforms': { squares: ['iOS'] },
      },
      null,
      2,
    ) + '\n',
  )
}

// --- Raccourcis de l'icône (appui long) : dessin Phosphor blanc sur le vermillon du bouton Scanner. ---
const glyph = (name) => readFileSync(`node_modules/@phosphor-icons/core/assets/bold/${name}-bold.svg`, 'utf8').match(/ d="([^"]+)"/)[1]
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
  ['public/maskable-icon-512x512.png', roundIcon(), 512],
  // Une seule couleur : pour les téléphones qui mettent les icônes à leur thème.
  ['public/monochrome-icon-512x512.png', mono(0.72), 512, true],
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
    [`${RES}/mipmap-${d}/ic_maskable.png`, roundIcon(72 / 108), 108 * k],
  ]),
  // Logo de démarrage, sans fond, au centre du cercle visible (192 dp sur 288).
  [
    `${RES}/drawable-nodpi/splash_logo.png`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><svg x="292" y="292" width="440" height="440">${logo}</svg></svg>`,
    1024,
    true,
  ],
  ...[1, 2, 3].flatMap((k) => ['clair', 'sombre'].map((m) => [`${IOS}/LaunchLogo.imageset/logo-${m}@${k}x.png`, logo, 116 * k, true])),
  ['docs/app-store/icone-1024.png', full, 1024],
  ['docs/google-play/icone-512.png', full, 512],
]

writeFileSync(
  'public/icon.svg',
  rounded.replace('<defs>', "<!-- Icône de l'appli : fabriquée par scripts/build-app-icons.mjs, ne pas la modifier à la main. --><defs>") +
    '\n',
)
execFileSync('mkdir', ['-p', `${RES}/drawable-nodpi`])
writeFileSync(
  'public/logo.svg',
  logo.replace('<g', '<!-- Logo sans fond : fabriqué par scripts/build-app-icons.mjs, ne pas le modifier à la main. --><g') + '\n',
)
writeGlassIcon('ios/App/App/AppIcon.icon')
const browser = await chromium.launch()
const shoot = async (svg, size, path, omitBackground) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:100%;height:100%}body>svg{width:${size}px;height:${size}px}</style>${svg}`,
  )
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

// Android 13 et suivants, « icônes à thème » : une couche d'une seule couleur, dans la zone sûre (66 dp sur 108).
const MONO = 58 / 512
writeFileSync(
  `${RES}/drawable/ic_launcher_monochrome.xml`,
  vector(
    'Icône à thème (Android 13 et suivants) : les 5 tranches, le téléphone met la couleur.',
    108,
    108,
    `    <group android:translateX="25" android:translateY="25" android:scaleX="${MONO}" android:scaleY="${MONO}">\n` +
      FREE.map(
        (s) =>
          `        <group android:translateX="${s.x}" android:translateY="${s.y}" android:rotation="${s.turn}" android:pivotX="0" android:pivotY="${s.h}">\n            <path android:fillColor="#FFFFFF" android:fillType="evenOdd" android:pathData="${body(s.w, s.h, 9)}${mark[s.kind](s.w)}" />\n        </group>`,
      ).join('\n') +
      '\n    </group>',
  ),
)
