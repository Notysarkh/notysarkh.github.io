import { cleanOcrLines, type OcrLine } from '../lib/ocrLines'

// Lecture SANS CLÉ (essai) : le texte d'une photo est lu sur l'appareil, par PaddleOCR (modèles PP-OCRv5,
// licence Apache 2.0) et ONNX Runtime. Gratuit, rien n'est envoyé sur internet.
// - Le moteur et les modèles (≈ 25 Mo) ne sont téléchargés qu'au premier usage, puis gardés hors ligne.
// - Les modèles sont copiés depuis le paquet npm « pdfmarkdown-ppocrv5-models » à la construction (vite.config.ts).

export type OcrMode = 'face' | 'tranches'

export interface OcrReading {
  lines: OcrLine[]
  /** Temps de lecture de la photo (ms). */
  readMs: number
  /** Temps de chargement du moteur (ms), seulement la première fois. */
  loadMs?: number
}

type Engine = { detect: (image: string) => Promise<{ texts: { text: string; mean: number }[] }> }
let engine: Promise<Engine> | null = null

const OCR_NEEDS_INTERNET = 'Le moteur de lecture se télécharge une seule fois (≈ 25 Mo) : vérifie ta connexion, puis réessaie.'

function loadEngine(): Promise<Engine> {
  engine ??= (async () => {
    const [{ default: Ocr }, ort] = await Promise.all([import('@gutenye/ocr-browser'), import('onnxruntime-web/wasm')])
    // Un seul fil : GitHub Pages ne permet pas le calcul multi-fil (en-têtes COOP/COEP).
    ort.env.wasm.numThreads = 1
    const base = `${import.meta.env.BASE_URL}ocr/`
    return Ocr.create({
      models: {
        detectionPath: `${base}det.ort`,
        recognitionPath: `${base}rec.onnx`,
        dictionaryPath: `${base}dict.txt`,
      },
    }) as Promise<Engine>
  })().catch(() => {
    engine = null
    throw new Error(OCR_NEEDS_INTERNET)
  })
  return engine
}

/** Tourne une image (data URL) d'un quart de tour ou plus. */
function rotate(dataUrl: string, degrees: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      const swap = degrees % 180 !== 0
      canvas.width = swap ? img.height : img.width
      canvas.height = swap ? img.width : img.height
      const ctx = canvas.getContext('2d')!
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((degrees * Math.PI) / 180)
      ctx.drawImage(img, -img.width / 2, -img.height / 2)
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
export async function readTextFromPhoto(dataUrl: string, mode: OcrMode): Promise<OcrReading> {
  const first = !engine
  const t0 = performance.now()
  const ocr = await loadEngine()
  const loadMs = first ? Math.round(performance.now() - t0) : undefined
  const t1 = performance.now()
  const lines: OcrLine[] = []
  for (const degrees of mode === 'face' ? [0] : [90, 270]) {
    const image = degrees ? await rotate(dataUrl, degrees) : dataUrl
    const { texts } = await ocr.detect(image)
    lines.push(...texts.map((l) => ({ text: l.text, score: l.mean })))
  }
  return { lines: cleanOcrLines(lines), readMs: Math.round(performance.now() - t1), ...(loadMs !== undefined ? { loadMs } : {}) }
}
