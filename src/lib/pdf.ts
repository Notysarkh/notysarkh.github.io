import type { TextBox } from './pdfTable'
import jbig2Url from 'pdfjs-dist/wasm/jbig2.wasm?url'
import openjpegUrl from 'pdfjs-dist/wasm/openjpeg.wasm?url'
import qcmsUrl from 'pdfjs-dist/wasm/qcms_bg.wasm?url'

// Texte d'un PDF, lu sur l'appareil par pdf.js (Mozilla) : rien n'est envoyé. Le module (≈ 550 Ko compressés) n'est
// téléchargé qu'au premier PDF. Version « legacy » : elle accepte des téléphones plus anciens.

/** Un PDF commence par « %PDF- » (quelques octets peuvent le précéder). */
export function isPdf(buffer: ArrayBuffer): boolean {
  return new TextDecoder('latin1').decode(buffer.slice(0, 1024)).includes('%PDF-')
}

/** Le PDF demande un mot de passe. */
export class PdfLockedError extends Error {}

/** Décodeurs d'images des scans (JBIG2 et JPEG 2000, fréquents dans les scanners) et couleurs, chargés si besoin. */
const DECODERS: Record<string, string> = { 'jbig2.wasm': jbig2Url, 'openjpeg.wasm': openjpegUrl, 'qcms_bg.wasm': qcmsUrl }
class DecoderFiles {
  async fetch({ filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const url = DECODERS[filename]
    const res = url ? await fetch(url) : undefined
    if (!res?.ok) throw new Error(`Fichier de pdf.js absent : ${filename}`)
    return new Uint8Array(await res.arrayBuffer())
  }
}

async function openPdf(buffer: ArrayBuffer) {
  const [pdfjs, { default: PdfWorker }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker'),
  ])
  const thread = new PdfWorker()
  // (Les types de pdf.js oublient qu'un « port » peut être un Worker.)
  const worker = new pdfjs.PDFWorker({ port: thread as unknown as null })
  const close = () => {
    worker.destroy()
    thread.terminate()
  }
  try {
    const doc = await pdfjs.getDocument({
      // Une copie : pdf.js garde pour lui les octets reçus, et le même PDF peut être relu par Claude.
      data: new Uint8Array(buffer.slice(0)),
      worker,
      verbosity: 0,
      BinaryDataFactory: DecoderFiles,
      useWorkerFetch: false,
      wasmUrl: '/',
    }).promise
    return { pdfjs, doc, close }
  } catch (e) {
    close()
    if (e instanceof Error && e.name === 'PasswordException') throw new PdfLockedError()
    throw e
  }
}

/** Les morceaux de texte de chaque page ; une page sans texte est une image (scan). */
export async function readPdfText(buffer: ArrayBuffer): Promise<TextBox[][]> {
  const { pdfjs, doc, close } = await openPdf(buffer)
  try {
    const pages: TextBox[][] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      // Repère de la page telle qu'on la voit (page tournée comprise), y vers le bas.
      const { transform } = page.getViewport({ scale: 1 })
      const { items } = await page.getTextContent()
      pages.push(
        items.flatMap((i) => {
          if (!('str' in i) || !i.str.trim()) return []
          const [, , c, d, x, y] = pdfjs.Util.transform(transform, i.transform) as number[]
          return [{ text: i.str, x, y, width: i.width, height: Math.hypot(c, d) }]
        }),
      )
      page.cleanup()
    }
    return pages
  } finally {
    close()
  }
}

/** Plus grand côté d'une page envoyée à Claude : au-delà, il la réduit lui-même. */
const PAGE_SIDE = 1568

/** Les pages en images JPEG (data URL), dessinées une par une à la demande. */
export async function openPdfPages(buffer: ArrayBuffer): Promise<{ picture: (n: number) => Promise<string>; close: () => void }> {
  const { doc, close } = await openPdf(buffer)
  const picture = async (n: number) => {
    const page = await doc.getPage(n)
    const { width, height } = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: PAGE_SIDE / Math.max(width, height) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport }).promise
    page.cleanup()
    return canvas.toDataURL('image/jpeg', 0.85)
  }
  return { picture, close }
}
