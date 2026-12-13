import { Capacitor } from '@capacitor/core'
import { cleanOcrLines, type OcrLine } from '../lib/ocrLines'
import { titleFromCover, titlesFromSpines, type OcrTextLine } from '../lib/ocrItems'
import type { MediaKind } from '../lib/media'
import { platformFromText } from '../lib/platforms'
import type { Platform } from '../db/types'
import type { SeenItem } from './vision'

// Lecture SANS CLÉ (essai) : le texte d'une photo est lu sur l'appareil, par PaddleOCR (modèles PP-OCRv5,
// licence Apache 2.0) et ONNX Runtime. Gratuit, rien n'est envoyé sur internet.
// - Le moteur et les modèles (≈ 25 Mo) ne sont téléchargés qu'au premier usage, puis gardés hors ligne.
// - Les modèles sont copiés depuis le paquet npm « pdfmarkdown-ppocrv5-models » à la construction (vite.config.ts).
// - Le calcul tourne dans un « worker » (en arrière-plan) : l'écran reste vivant pendant la lecture.
// - Dans l'appli Android Capacitor (essai), c'est ML Kit de Google qui lit, sur le téléphone : bien plus rapide.

export type OcrMode = 'face' | 'tranches'

export interface OcrReading {
  lines: OcrLine[]
  /** Temps de lecture de la photo (ms). */
  readMs: number
  /** Temps de chargement du moteur (ms), seulement la première fois. */
  loadMs?: number
}

/** Où en est la lecture (pour l'afficher). */
export type OcrProgress =
  { step: 'download'; loaded: number; total: number } | { step: 'start' } | { step: 'read'; pass: number; passes: number }

type Engine = { detect: (image: string) => Promise<{ texts: { text: string; mean: number }[] }> }
let engine: Promise<Engine> | null = null

const OCR_NEEDS_INTERNET = 'Le moteur de lecture se télécharge une seule fois (≈ 25 Mo) : vérifie ta connexion, puis réessaie.'

const BASE = `${import.meta.env.BASE_URL}ocr/`
/** Les modèles et leur taille (octets), pour afficher l'avancement du téléchargement. */
const MODEL_FILES: [string, number][] = [
  ['det.ort', 4_896_928],
  ['rec.onnx', 16_559_278],
  ['dict.txt', 74_010],
]

/**
 * Télécharge les modèles une première fois en suivant l'avancement. Ils restent ensuite dans le cache
 * du navigateur (et de l'appli hors ligne) : le moteur les relit sans les retélécharger.
 */
async function prefetchModels(onProgress?: (p: OcrProgress) => void): Promise<void> {
  const total = MODEL_FILES.reduce((s, [, size]) => s + size, 0)
  let loaded = 0
  for (const [name, size] of MODEL_FILES) {
    const res = await fetch(BASE + name)
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} ${name}`)
    const reader = res.body.getReader()
    let got = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      got += value.length
      onProgress?.({ step: 'download', loaded: loaded + Math.min(got, size), total })
    }
    loaded += size
  }
}

function loadEngine(onProgress?: (p: OcrProgress) => void): Promise<Engine> {
  engine ??= (async () => {
    await prefetchModels(onProgress)
    onProgress?.({ step: 'start' })
    const [{ default: Ocr }, ort] = await Promise.all([import('@gutenye/ocr-browser'), import('onnxruntime-web/wasm')])
    // Un seul fil : GitHub Pages ne permet pas le calcul multi-fil (en-têtes COOP/COEP).
    ort.env.wasm.numThreads = 1
    // Calcul dans un worker : sinon l'écran est figé pendant toute la lecture.
    ort.env.wasm.proxy = true
    return Ocr.create({
      models: {
        detectionPath: `${BASE}det.ort`,
        recognitionPath: `${BASE}rec.onnx`,
        dictionaryPath: `${BASE}dict.txt`,
      },
    }) as Promise<Engine>
  })().catch((e: unknown) => {
    engine = null
    console.error('Lecture sans clé : moteur non chargé', e)
    throw new Error(OCR_NEEDS_INTERNET)
  })
  return engine
}

/** Plus grand côté de l'image lue (comme PaddleOCR par défaut) : au-delà, la lecture est bien plus lente sur téléphone. */
export const MAX_SIDE = 960

/** Tourne une image (data URL) d'un quart de tour ou plus, en la réduisant à maxSide. */
function rotate(dataUrl: string, degrees: number, maxSide = MAX_SIDE): Promise<string> {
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
 * Lit le texte d'une photo. « face » : couverture ou jaquette (texte horizontal) ;
 * « tranches » : rangée vue par la tranche, lue dans les deux sens (bas → haut et haut → bas).
 */
export async function readTextFromPhoto(dataUrl: string, mode: OcrMode, onProgress?: (p: OcrProgress) => void): Promise<OcrReading> {
  if (Capacitor.isNativePlatform()) return readWithMlKit(dataUrl, mode, onProgress)
  const first = !engine
  const t0 = performance.now()
  const ocr = await loadEngine(onProgress)
  const loadMs = first ? Math.round(performance.now() - t0) : undefined
  const t1 = performance.now()
  const lines: OcrLine[] = []
  const angles = mode === 'face' ? [0] : [90, 270]
  for (const [i, degrees] of angles.entries()) {
    onProgress?.({ step: 'read', pass: i + 1, passes: angles.length })
    const { texts } = await ocr.detect(await rotate(dataUrl, degrees))
    lines.push(...texts.map((l) => ({ text: l.text, score: l.mean })))
  }
  return { lines: cleanOcrLines(lines), readMs: Math.round(performance.now() - t1), ...(loadMs !== undefined ? { loadMs } : {}) }
}

/** Le moteur utilisé sur cet appareil (affiché sur l'écran d'essai). */
export function ocrEngineName(): string {
  return Capacitor.isNativePlatform() ? 'ML Kit' : 'PaddleOCR'
}

/** Lecture sans clé possible ici : seulement dans l'appli Android (ML Kit, ~2 s). Sur le web, PaddleOCR est trop lent. */
export function canReadWithoutKey(): boolean {
  return Capacitor.isNativePlatform()
}

/** Lignes lues par ML Kit (avec leur bloc), dans un ou deux sens de lecture. */
async function mlKitLines(dataUrl: string, mode: OcrMode): Promise<OcrTextLine[]> {
  const [{ TextRecognition }, { Filesystem, Directory }] = await Promise.all([
    import('@capacitor-mlkit/text-recognition'),
    import('@capacitor/filesystem'),
  ])
  const lines: OcrTextLine[] = []
  let block = 0
  for (const degrees of mode === 'face' ? [0] : [90, 270]) {
    const image = await rotate(dataUrl, degrees, 1568)
    const path = `ocr-${degrees}.jpg`
    const { uri } = await Filesystem.writeFile({ path, data: image.split(',')[1], directory: Directory.Cache })
    try {
      const result = await TextRecognition.processImage({ path: uri })
      for (const b of result.blocks) {
        for (const line of b.lines) lines.push({ text: line.text, block })
        block++
      }
    } finally {
      await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => {})
    }
  }
  return lines
}

/**
 * « Par photo » sans clé : les objets d'une photo, lus par ML Kit. Une couverture donne un objet ;
 * une rangée, un objet par tranche. La confiance est « moyenne » : l'OCR ne sépare pas titre et auteur.
 */
export async function readItemsWithoutKey(dataUrl: string, media: MediaKind, mode: OcrMode, hint?: Platform): Promise<SeenItem[]> {
  const lines = await mlKitLines(dataUrl, mode)
  const platform = media === 'jeu' ? (lines.map((l) => platformFromText(l.text)).find(Boolean) ?? hint) : undefined
  const titles = mode === 'face' ? [titleFromCover(lines)].filter(Boolean) : titlesFromSpines(lines)
  return titles.map((title) => ({ title, confidence: 'moyenne' as const, ...(platform ? { platform } : {}) }))
}

/**
 * Appli Android : ML Kit lit une image enregistrée dans le cache de l'appli. Il ne donne pas de score de confiance :
 * chaque ligne compte pour 100 %, le mauvais sens de lecture se repère au charabia (à affiner après l'essai).
 */
async function readWithMlKit(dataUrl: string, mode: OcrMode, onProgress?: (p: OcrProgress) => void): Promise<OcrReading> {
  const t0 = performance.now()
  onProgress?.({ step: 'read', pass: 1, passes: 1 })
  const lines = (await mlKitLines(dataUrl, mode)).map((l) => ({ text: l.text, score: 1 }))
  return { lines: cleanOcrLines(lines), readMs: Math.round(performance.now() - t0) }
}
