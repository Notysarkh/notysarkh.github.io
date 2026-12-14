import { Capacitor } from '@capacitor/core'
import { ref } from 'vue'
import type { Platform } from '../db/types'
import { isNotTitle, spinePlatforms, spineTitles, titleFromCover, type OcrTextLine } from '../lib/ocrItems'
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
  const angles = anglesOf(mode)
  for (const [pass, degrees] of angles.entries()) {
    const image = await rotate(dataUrl, degrees, 1568)
    const path = `ocr-${degrees}.jpg`
    const { uri } = await Filesystem.writeFile({ path, data: image.split(',')[1], directory: Directory.Cache })
    try {
      const result = await TextRecognition.processImage({ path: uri })
      for (const b of result.blocks) {
        for (const line of b.lines) {
          lines.push({ text: line.text, block, pass, top: line.boundingBox?.top, bottom: line.boundingBox?.bottom })
        }
        block++
      }
    } finally {
      await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => {})
    }
  }
  return lines
}

/** Sens de lecture essayés : la couverture droite ; les tranches debout, couchées et à l'envers. */
const anglesOf = (mode: OcrMode) => (mode === 'face' ? [0] : [90, 270, 0, 180])

/** Essai : tout le texte lu par ML Kit sur la dernière photo (✓ gardé, ✗ écarté), avec le sens de lecture. */
export const lastOcrText = ref('')

/**
 * « Par photo » sans clé : les objets d'une photo, lus par ML Kit. La confiance est « moyenne » :
 * l'OCR ne sépare pas titre et auteur, chaque titre est à vérifier avant l'ajout.
 */
export async function readItemsWithoutKey(dataUrl: string, media: MediaKind, mode: OcrMode, hint?: Platform): Promise<SeenItem[]> {
  const lines = await mlKitLines(dataUrl, mode)
  lastOcrText.value = lines.map((l) => `${isNotTitle(l.text) ? '✗' : '✓'} [${anglesOf(mode)[l.pass ?? 0]}°] ${l.text}`).join('\n')
  if (mode === 'face') {
    const title = titleFromCover(lines)
    if (!title) return []
    // Couverture : un seul objet, la console peut être n'importe où sur la jaquette.
    const platform = media === 'jeu' ? (lines.map((l) => platformFromText(l.text)).find(Boolean) ?? hint) : undefined
    return [{ title, confidence: 'moyenne', ...(platform ? { platform } : {}) }]
  }
  const titles = spineTitles(lines)
  // Tranches : la console est cherchée tranche par tranche, jamais sur toute la photo.
  const platforms = media === 'jeu' ? spinePlatforms(lines, titles, hint) : []
  return titles.map(({ title }, i) => {
    const platform = platforms[i]
    return { title, confidence: 'moyenne' as const, ...(platform ? { platform } : {}) }
  })
}
