import { Capacitor } from '@capacitor/core'
import type { Platform } from '../db/types'
import { platformFromSerial, spineTitles, titleFromCover, type OcrTextLine } from '../lib/ocrItems'
import type { MediaKind } from '../lib/media'
import { platformFromText } from '../lib/platforms'
import type { SeenItem } from './vision'

// Lecture SANS CLÉ, dans l'appli Android (Capacitor) : ML Kit de Google lit le texte de la photo sur le téléphone
// (≈ 2 s, gratuit, rien n'est envoyé). Sur le web, pas de lecture sans clé : la clé Anthropic reste demandée.

/** « face » : couverture ou jaquette (un objet) ; « tranches » : rangée vue par la tranche (un objet par tranche). */
export type OcrMode = 'face' | 'tranches'

/** Lecture sans clé possible ici : seulement dans l'appli Android. */
export function canReadWithoutKey(): boolean {
  return Capacitor.isNativePlatform()
}

/** Tourne une image (data URL) d'un quart de tour ou plus, en la réduisant à maxSide. */
function rotate(dataUrl: string, degrees: number, maxSide: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
      const w = Math.round(img.width * scale)
      const h = Math.round(img.height * scale)
      const canvas = document.createElement('canvas')
      const swap = degrees % 180 !== 0
      canvas.width = swap ? h : w
      canvas.height = swap ? w : h
      const ctx = canvas.getContext('2d')!
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((degrees * Math.PI) / 180)
      ctx.drawImage(img, -w / 2, -h / 2, w, h)
      resolve(canvas.toDataURL('image/jpeg', 0.9))
    }
    img.onerror = () => reject(new Error('Photo illisible.'))
    img.src = dataUrl
  })
}

/**
 * Lignes lues par ML Kit (avec leur bloc et leur sens), dans un sens (couverture) ou les quatre (tranches) :
 * rangée debout (tranches verticales), pile couchée (tranches horizontales), boîte posée à l'envers.
 */
async function mlKitLines(dataUrl: string, mode: OcrMode): Promise<OcrTextLine[]> {
  const [{ TextRecognition }, { Filesystem, Directory }] = await Promise.all([
    import('@capacitor-mlkit/text-recognition'),
    import('@capacitor/filesystem'),
  ])
  const lines: OcrTextLine[] = []
  let block = 0
  const angles = mode === 'face' ? [0] : [90, 270, 0, 180]
  for (const [pass, degrees] of angles.entries()) {
    const image = await rotate(dataUrl, degrees, 1568)
    const path = `ocr-${degrees}.jpg`
    const { uri } = await Filesystem.writeFile({ path, data: image.split(',')[1], directory: Directory.Cache })
    try {
      const result = await TextRecognition.processImage({ path: uri })
      for (const b of result.blocks) {
        for (const line of b.lines) lines.push({ text: line.text, block, pass })
        block++
      }
    } finally {
      await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => {})
    }
  }
  return lines
}

/**
 * « Par photo » sans clé : les objets d'une photo, lus par ML Kit. La confiance est « moyenne » :
 * l'OCR ne sépare pas titre et auteur, chaque titre est à vérifier avant l'ajout.
 */
export async function readItemsWithoutKey(dataUrl: string, media: MediaKind, mode: OcrMode, hint?: Platform): Promise<SeenItem[]> {
  const lines = await mlKitLines(dataUrl, mode)
  const found = (pass?: number) => [
    ...new Set(
      lines
        .filter((l) => pass === undefined || l.pass === pass)
        .map((l) => platformFromText(l.text) ?? platformFromSerial(l.text))
        .filter((p): p is Platform => !!p),
    ),
  ]
  // Console par sens de lecture : le jeu PS5 posé à l'envers sur une pile de jeux Switch est lu dans un autre sens.
  const fallback = hint ?? found()[0]
  const platformOf = (pass?: number): Platform | undefined => {
    if (media !== 'jeu') return undefined
    const here = found(pass)
    return here.length === 1 ? here[0] : fallback
  }
  const items = mode === 'face' ? [{ title: titleFromCover(lines), pass: 0 }].filter((t) => t.title) : spineTitles(lines)
  return items.map(({ title, pass }) => {
    const platform = platformOf(pass)
    return { title, confidence: 'moyenne' as const, ...(platform ? { platform } : {}) }
  })
}
