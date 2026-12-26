import type { TextBox } from './pdfTable'

// Texte d'un PDF, lu sur l'appareil par pdf.js (Mozilla) : rien n'est envoyé. Le module (≈ 550 Ko compressés) n'est
// téléchargé qu'au premier PDF. Version « legacy » : elle accepte des téléphones plus anciens.

/** Un PDF commence par « %PDF- » (quelques octets peuvent le précéder). */
export function isPdf(buffer: ArrayBuffer): boolean {
  return new TextDecoder('latin1').decode(buffer.slice(0, 1024)).includes('%PDF-')
}

/** Le PDF demande un mot de passe. */
export class PdfLockedError extends Error {}

/** Les morceaux de texte de chaque page ; une page sans texte est une image (scan). */
export async function readPdfText(buffer: ArrayBuffer): Promise<TextBox[][]> {
  const [pdfjs, { default: PdfWorker }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker'),
  ])
  const thread = new PdfWorker()
  // (Les types de pdf.js oublient qu'un « port » peut être un Worker.)
  const worker = new pdfjs.PDFWorker({ port: thread as unknown as null })
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), worker, verbosity: 0 }).promise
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
  } catch (e) {
    if (e instanceof Error && e.name === 'PasswordException') throw new PdfLockedError()
    throw e
  } finally {
    worker.destroy()
    thread.terminate()
  }
}
