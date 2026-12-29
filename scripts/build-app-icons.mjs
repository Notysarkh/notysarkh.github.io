// Fabrique toutes les images de l'icône et du logo, à partir d'un seul dessin (« Le gardien », 28/12/2026).
// Site : public/. Android : android/app/src/main/res. iPhone : ios/App/App/Assets.xcassets. Fiches des magasins : docs/.
// « npm run icons ». Se sert du Chromium de Playwright, déjà là pour les tests à l'écran.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'

// --- Le dessin, dans un carré de 512 : un M plein, creusé en haut, avec deux yeux. « Le gardien ». ---
const TOP = 112
const BOTTOM = 416
const BODY = `M76 148Q76 ${TOP} 112 ${TOP}H150Q168 ${TOP} 181 124L238 196Q256 212 274 196L331 124Q344 ${TOP} 362 ${TOP}H400Q436 ${TOP} 436 148V384Q436 ${BOTTOM} 404 ${BOTTOM}H108Q76 ${BOTTOM} 76 384Z`
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`
const EYE = { y: 300, r: 50 }
const EYES = [178, 334]
const eyes = (r = EYE.r) => EYES.map((x) => circle(x, EYE.y, r)).join('')
const glints = EYES.map((x) => circle(x + 18, EYE.y - 19, 17)).join('')
/** Corps percé de deux trous : pour les dessins en une seule couleur. */
const PIERCED = BODY + eyes(46)
const YELLOW = '#ffc21a'
const INK = '#1b181c'
// Corps : [haut, bas, tranche]
const WHITE = ['#ffffff', '#ffe0d2', '#c23205']
const RED = ['#ff6a35', '#f23c0c', '#a82803']

/** Place le dessin au centre du carré. `zoom` : 1 = taille d'origine. */
const centered = (zoom, content) =>
  `<g transform="translate(256 256) scale(${zoom}) translate(-256 -${(TOP + BOTTOM + 20) / 2})">${content}</g>`
/** Le gardien, avec son relief. `shadow` : ombre portée (sur un fond plein). `sclera` : blanc autour des yeux. */
const guardian = ([top, bottom, edge], { shadow, sclera }) =>
  [
    `<defs><linearGradient id="b" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`,
    `<radialGradient id="e" cx=".36" cy=".28" r=".85"><stop stop-color="#4a4550"/><stop offset=".45" stop-color="${INK}"/><stop offset="1"/></radialGradient>`,
    shadow
      ? '<filter id="s" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="12" stdDeviation="10" flood-color="#5a1000" flood-opacity=".4"/></filter>'
      : '',
    `</defs><g${shadow ? ' filter="url(#s)"' : ''}><path d="${BODY}" transform="translate(0 20)" fill="${edge}"/><path d="${BODY}" fill="url(#b)"/></g>`,
    sclera ? `<path d="${eyes(63)}" fill="#fff"/>` : '',
    EYES.map((x) => `<circle cx="${x}" cy="${EYE.y}" r="${EYE.r}" fill="url(#e)"/>`).join(''),
    `<path d="${glints}" fill="${YELLOW}"/>`,
  ].join('')

/** Icône pleine ; `round` arrondit les coins, `zoom` règle la taille du gardien. */
const icon = ({ round = 0, zoom = 0.88 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><radialGradient id="g" cx=".36" cy=".28" r=".85"><stop stop-color="#ff8a4a"/><stop offset=".45" stop-color="#ff4a1c"/><stop offset="1" stop-color="#e23200"/></radialGradient></defs><rect width="512" height="512" rx="${round}" fill="url(#g)"/>${centered(zoom, guardian(WHITE, { shadow: true }))}</svg>`
/** Dans le cercle d'Android, le gardien est un peu plus petit. `zoom` : part de l'image que le téléphone montre. */
const roundIcon = (zoom = 1) => icon({ zoom: 0.8 * zoom })
/** Sans fond, dans l'appli et à l'ouverture : corps vermillon, lisible sur le clair comme sur le sombre. */
const logo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${centered(1.3, guardian(RED, { sclera: true }))}</svg>`
/** Une seule couleur, yeux percés : le téléphone la choisit. */
const mono = (zoom) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g transform="translate(256 256) scale(${zoom}) translate(-256 -${(TOP + BOTTOM) / 2})"><path fill="#fff" fill-rule="evenodd" d="${PIERCED}"/></g></svg>`

// --- iPhone : un fichier Icon Composer (iOS 26 et suivants). Le téléphone en tire lui-même les six aspects : clair, sombre,
//     transparent clair ou sombre, teinté clair ou sombre. Pour les iPhone plus anciens, Xcode en fait des images.
//     Le verre ne donne presque pas de relief au corps : une tranche et des dégradés l'ajoutent, comme sur les autres icônes. ---
const rgb = (hex) => `srgb:${[1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(5)).join(',')},1.00000`
/** Une couleur, ou un dégradé [haut, bas]. */
const fill = (c) => (Array.isArray(c) ? { 'linear-gradient': c.map(rgb) } : { solid: rgb(c) })
function writeGlassIcon(dir) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(`${dir}/Assets`, { recursive: true })
  const layer = (name, d, { light, dark = light, glass = false, onlyMono = false, down = 0 }) => {
    writeFileSync(
      `${dir}/Assets/${name}.svg`,
      `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 512 512"><g transform="translate(256 256) scale(0.88) translate(-256 -${(TOP + BOTTOM + 20) / 2 - down})"><path fill="#fff" fill-rule="evenodd" d="${d}"/></g></svg>\n`,
    )
    return {
      'fill-specializations': [
        { value: fill(light) },
        { appearance: 'dark', value: fill(dark) },
        { appearance: 'tinted', value: fill(light) },
      ],
      glass,
      'hidden-specializations': [{ value: onlyMono }, { appearance: 'tinted', value: !onlyMono }],
      'image-name': `${name}.svg`,
      name,
    }
  }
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
        // En sombre : fond presque noir et corps vermillon, comme le logo dans l'appli.
        'fill-specializations': [{ value: fill(['#ff7a3d', '#e23200']) }, { appearance: 'dark', value: fill('#161412') }],
        // Le premier groupe est au-dessus. En transparent et en teinté, le corps percé remplace le corps et les yeux.
        groups: [
          group('yeux', [layer('reflets', glints, { light: YELLOW }), layer('yeux', eyes(), { light: INK })], 0),
          group('corps', [layer('corps', BODY, { light: WHITE.slice(0, 2), dark: RED.slice(0, 2), glass: true })], 0),
          group('tranche', [layer('tranche', BODY, { light: WHITE[2], dark: RED[2], down: 20 })], 0),
          group('une-couleur', [layer('perce', PIERCED, { light: '#ffffff', glass: true, onlyMono: true, down: 10 })], 0.4),
        ],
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
const rounded = icon({ round: 116 })
const full = icon()
/** [fichier, dessin, taille en pixels, fond transparent ?] */
const images = [
  ['public/pwa-64x64.png', rounded, 64, true],
  ['public/pwa-192x192.png', rounded, 192, true],
  ['public/pwa-512x512.png', rounded, 512, true],
  ['public/maskable-icon-512x512.png', roundIcon(), 512],
  // Une seule couleur : pour les téléphones qui mettent les icônes à leur thème.
  ['public/monochrome-icon-512x512.png', mono(0.86), 512, true],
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
const pierced = `        <path android:fillColor="#FFFFFF" android:fillType="evenOdd" android:pathData="${PIERCED}" />`
/** Le gardien percé, centré dans une boîte carrée, à la largeur voulue. */
const placed = (box, width) => {
  const k = width / 360
  return `    <group android:translateX="${+(box / 2 - 256 * k).toFixed(3)}" android:translateY="${+(box / 2 - ((TOP + BOTTOM) / 2) * k).toFixed(3)}" android:scaleX="${+k.toFixed(5)}" android:scaleY="${+k.toFixed(5)}">\n${pierced}\n    </group>`
}
writeFileSync(
  `${RES}/drawable/ic_notification.xml`,
  vector('Petite icône des notifications : le gardien en une seule couleur, comme Android le demande.', 24, 24, placed(24, 21)),
)

// Android 13 et suivants, « icônes à thème » : une couche d'une seule couleur, dans la zone sûre (66 dp sur 108).
writeFileSync(
  `${RES}/drawable/ic_launcher_monochrome.xml`,
  vector('Icône à thème (Android 13 et suivants) : le gardien, le téléphone met la couleur.', 108, 108, placed(108, 44)),
)
