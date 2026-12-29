import { bookItems, isGarbled } from '../lib/bookOcr'
import { ref } from 'vue'
import type { Platform } from '../db/types'
import { findSerials } from '../lib/consoleSerials'
import { serialBase } from './sonySerials'
import {
  checkSerials,
  mergeSerials,
  photoOrder,
  type SpineTitle,
  type KnownSerial,
  isNotTitle,
  isRedSpine,
  lineConsole,
  spinePlatforms,
  spineTitles,
  titleFromCover,
  type OcrBox,
  type OcrTextLine,
} from '../lib/ocrItems'
import type { MediaKind } from '../lib/media'
import { readTextOnPhone } from './phoneOcr'
import { photoSize } from './photoReader'
import type { SeenItem } from './vision'

// Lecture SANS CLÉ, dans l'appli Android (Capacitor) : ML Kit de Google lit le texte de la photo sur le téléphone
// (≈ 2 s, gratuit, rien n'est envoyé) ; dans l'appli iPhone, Vision d'Apple fait de même (phoneOcr.ts). Sur le web, pas de lecture sans clé : la clé Anthropic reste demandée.

/** « face » : couverture ou jaquette (un objet) ; « tranches » : rangée vue par la tranche (un objet par tranche). */
export type OcrMode = 'face' | 'tranches'

/** Charge la photo dans un canevas, réduite à maxSide (c'est l'image de travail, qu'on masque au fil des lectures). */
function loadCanvas(dataUrl: string, maxSide: number): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve(canvas)
    }
    img.onerror = () => reject(new Error('Photo illisible.'))
    img.src = dataUrl
  })
}

/** L'image de travail tournée d'un quart de tour ou plus, en JPEG (base64 sans en-tête). */
function rotated(work: HTMLCanvasElement, degrees: number): string {
  const canvas = document.createElement('canvas')
  const swap = degrees % 180 !== 0
  canvas.width = swap ? work.height : work.width
  canvas.height = swap ? work.width : work.height
  const ctx = canvas.getContext('2d')!
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((degrees * Math.PI) / 180)
  ctx.drawImage(work, -work.width / 2, -work.height / 2)
  return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
}

/** Coins d'un cadre lu sur l'image tournée de « degrees », ramenés sur l'image de travail (rotation inverse). */
function toWork(work: HTMLCanvasElement, box: OcrBox, degrees: number, pad = 0): number[][] {
  const swap = degrees % 180 !== 0
  const rw = swap ? work.height : work.width
  const rh = swap ? work.width : work.height
  const a = (-degrees * Math.PI) / 180
  return [
    [box.left - pad, box.top - pad],
    [box.right + pad, box.top - pad],
    [box.right + pad, box.bottom + pad],
    [box.left - pad, box.bottom + pad],
  ].map(([x, y]) => {
    const dx = x - rw / 2
    const dy = y - rh / 2
    return [dx * Math.cos(a) - dy * Math.sin(a) + work.width / 2, dx * Math.sin(a) + dy * Math.cos(a) + work.height / 2]
  })
}

/** Cadre d'une ligne sur la photo d'origine. */
function workBox(work: HTMLCanvasElement, box: OcrBox, degrees: number): OcrBox {
  const corners = toWork(work, box, degrees)
  const xs = corners.map((c) => c[0])
  const ys = corners.map((c) => c[1])
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}

/** Masque sur l'image de travail une ligne déjà lue : la lecture suivante ne voit plus que le texte pas encore lu. */
function mask(work: HTMLCanvasElement, box: OcrBox, degrees: number) {
  const corners = toWork(work, box, degrees, (box.bottom - box.top) * 0.2)
  const ctx = work.getContext('2d')!
  ctx.fillStyle = '#808080'
  ctx.beginPath()
  corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
  ctx.fill()
}

/**
 * Lignes lues par ML Kit (avec leur bloc et leur sens), dans un sens (couverture) ou les quatre (tranches).
 * ML Kit lit surtout le texte du sens majoritaire : une boîte à l'envers sur une pile lui échappe. Après chaque
 * lecture, on masque ce qui a été lu, puis on tourne l'image : le texte restant devient le sens majoritaire.
 */
async function mlKitLines(dataUrl: string, mode: OcrMode): Promise<{ lines: OcrTextLine[]; photo: HTMLCanvasElement }> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem')
  // Grande image : les petits codes produit (SLES 01234) restent lisibles.
  const work = await loadCanvas(dataUrl, photoSize('telephone'))
  // Copie intacte (avant masquage) : pour regarder la couleur des tranches.
  const photo = document.createElement('canvas')
  photo.width = work.width
  photo.height = work.height
  photo.getContext('2d')!.drawImage(work, 0, 0)
  const lines: OcrTextLine[] = []
  let block = 0
  for (const [pass, degrees] of anglesOf(mode).entries()) {
    const path = `ocr-${degrees}.jpg`
    const { uri } = await Filesystem.writeFile({ path, data: rotated(work, degrees), directory: Directory.Cache })
    try {
      for (const b of await readTextOnPhone(uri)) {
        for (const line of b) {
          const box = line.boundingBox
          lines.push({ text: line.text, block, pass, ...(box ? { box: workBox(work, box, degrees) } : {}) })
          // Texte illisible dans ce sens (« anVNAREINVHGIIS ») : pas masqué, pour être relu dans le bon sens.
          if (box && !isGarbled(line.text)) mask(work, box, degrees)
        }
        block++
      }
    } finally {
      await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => {})
    }
  }
  return { lines, photo }
}

/** Sens de lecture essayés : la couverture droite ; les tranches debout, couchées et à l'envers. */
const anglesOf = (mode: OcrMode) => (mode === 'face' ? [0] : [0, 90, 180, 270])

/** Essai : tout le texte lu par ML Kit sur la dernière photo (✓ gardé, ✗ écarté), avec le sens de lecture. */
export const lastOcrText = ref('')

/**
 * « Par photo » sans clé : les objets d'une photo, lus par ML Kit. La confiance est « moyenne » :
 * l'OCR ne sépare pas titre et auteur, chaque titre est à vérifier avant l'ajout.
 */
/** Couverture ou jaquette : un seul objet (code produit s'il est lu, sinon le plus gros texte). */
async function coverItem(lines: OcrTextLine[], media: MediaKind, hint?: Platform): Promise<SeenItem[]> {
  const [serial] = media === 'jeu' ? await knownSerials(lines) : []
  if (serial) return [{ title: serial.title, confidence: 'haute', platform: serial.platform }]
  const title = titleFromCover(lines)
  if (!title) return []
  // Couverture : un seul objet, la console peut être n'importe où sur la jaquette.
  const platform = media === 'jeu' ? (lines.map((l) => lineConsole(l.text)).find(Boolean) ?? hint) : undefined
  return [{ title, confidence: 'moyenne', ...(platform ? { platform } : {}) }]
}

/**
 * « auto » (lecteur « téléphone » de tous les écrans) : la photo est lue comme une rangée ; si elle ne donne qu'un
 * objet ou aucun, c'est une couverture, lue dans son sens (le plus gros texte, ou le code produit).
 */
export async function readItemsWithoutKey(dataUrl: string, media: MediaKind, mode: OcrMode | 'auto', hint?: Platform): Promise<SeenItem[]> {
  if (mode !== 'auto') return readLines(dataUrl, media, mode, hint)
  const row = await readLines(dataUrl, media, 'tranches', hint)
  if (row.length >= 2) return row
  const cover = await coverItem(
    lastLines.filter((l) => l.pass === 0),
    media,
    hint,
  )
  return cover.length ? cover : row
}

/** Lignes de la dernière lecture : la couverture se relit sans repasser par ML Kit. */
let lastLines: OcrTextLine[] = []

async function readLines(dataUrl: string, media: MediaKind, mode: OcrMode, hint?: Platform): Promise<SeenItem[]> {
  const { lines, photo } = await mlKitLines(dataUrl, mode)
  lastLines = lines
  lastOcrText.value = lines.map((l) => `${isNotTitle(l.text) ? '✗' : '✓'} [${anglesOf(mode)[l.pass ?? 0]}°] ${l.text}`).join('\n')
  if (mode === 'face') return coverItem(lines, media, hint)
  if (media === 'livre') {
    // Livres : pas de code, on regroupe les lignes de chaque tranche ou couverture (titre, sous-titre, auteur).
    const books = bookItems(lines)
    lastOcrText.value += `\n\n→ ${books.map((b) => (b.creator ? `${b.title} / ${b.creator}` : b.title)).join('\n→ ')}`
    return books.map((b) => ({ title: b.title, ...(b.creator ? { creator: b.creator } : {}), confidence: 'moyenne' as const }))
  }
  const titles = spineTitles(lines)
  lastOcrText.value += `\n\n→ ${titles.map((t) => t.title).join('\n→ ')}`
  if (media === 'jeu') {
    const ctx = photo.getContext('2d')!
    for (const t of titles) {
      if (!t.box) continue
      const w = Math.max(1, Math.round(t.box.right - t.box.left))
      const h = Math.max(1, Math.round(t.box.bottom - t.box.top))
      t.red = isRedSpine(ctx.getImageData(Math.round(t.box.left), Math.round(t.box.top), w, h).data)
    }
  }
  // Tranches : la console est cherchée tranche par tranche, jamais sur toute la photo.
  const platforms = media === 'jeu' ? spinePlatforms(lines, titles, hint) : []
  // Codes produit Sony lus (SLES 02688…) : titre exact et console, même pour un titre japonais ou illisible.
  const known = media === 'jeu' ? await knownSerials(lines, titles) : []
  const items = mergeSerials(titles, known)
  lastOcrText.value += `\n\n= ${items.map((i) => (i.fromSerial ? `${i.title} (${i.fromSerial})` : i.title)).join('\n= ')}`
  if (known.length) lastOcrText.value += `\n\n# ${known.map((k) => `${k.code} = ${k.title}`).join('\n# ')}`
  // De gauche à droite, comme Claude : « Scanner une étagère » en tire la place de chaque objet.
  const boxOf = (i: (typeof items)[number]) =>
    (i.index !== undefined ? titles[i.index].box : undefined) ?? known.find((k) => k.code === i.fromSerial)?.box
  return photoOrder(items, boxOf).map((item) => {
    const read = item.index !== undefined ? titles[item.index] : undefined
    const platform = item.platform ?? (item.index !== undefined ? platforms[item.index] : undefined)
    return {
      title: item.title,
      confidence: item.fromSerial ? ('haute' as const) : ('moyenne' as const),
      ...(platform ? { platform } : {}),
      ...(!item.fromSerial && read?.retries ? { retries: read.retries } : {}),
    }
  })
}

/** Codes produit lus sur la photo, trouvés dans la base Sony et vérifiés avec le titre lu sur leur tranche. */
async function knownSerials(lines: OcrTextLine[], titles: SpineTitle[] = []): Promise<KnownSerial[]> {
  const read = findSerials(lines)
  if (!read.length) return []
  const lookup = await serialBase()
  const out: KnownSerial[] = []
  for (const s of read) {
    const hit = lookup(s.code)
    if (hit) out.push({ ...s, ...hit })
  }
  return checkSerials(titles, out, lookup)
}
