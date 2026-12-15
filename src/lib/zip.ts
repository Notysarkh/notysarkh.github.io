// Lecture d'une archive ZIP (un fichier Excel .xlsx en est une), sans bibliothèque :
// le navigateur sait décompresser (DecompressionStream « deflate-raw »).
// On ne lit que ce qu'il faut : la liste des fichiers (répertoire central), puis chaque fichier à la demande.

export interface ZipArchive {
  /** Noms des fichiers de l'archive (« xl/worksheets/sheet1.xml »…). */
  names: string[]
  /** Contenu brut d'un fichier ; undefined s'il n'existe pas. */
  bytes(name: string): Promise<Uint8Array | undefined>
  /** Contenu texte (UTF-8) d'un fichier ; undefined s'il n'existe pas. */
  text(name: string): Promise<string | undefined>
}

interface Entry {
  method: number
  compressedSize: number
  localOffset: number
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Ouvre une archive ZIP ; lève une erreur si ce n'en est pas une. */
export function openZip(buffer: ArrayBuffer): ZipArchive {
  const view = new DataView(buffer)
  const u8 = new Uint8Array(buffer)
  // Fin du répertoire central : signature 0x06054b50, cherchée depuis la fin (après un éventuel commentaire).
  let end = -1
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error('Pas une archive ZIP')
  const count = view.getUint16(end + 10, true)
  let p = view.getUint32(end + 16, true)
  const entries = new Map<string, Entry>()
  const decoder = new TextDecoder()
  for (let k = 0; k < count && p + 46 <= u8.length; k++) {
    if (view.getUint32(p, true) !== 0x02014b50) break
    const method = view.getUint16(p + 10, true)
    const compressedSize = view.getUint32(p + 20, true)
    const nameLen = view.getUint16(p + 28, true)
    const extraLen = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const localOffset = view.getUint32(p + 42, true)
    const name = decoder.decode(u8.subarray(p + 46, p + 46 + nameLen))
    entries.set(name, { method, compressedSize, localOffset })
    p += 46 + nameLen + extraLen + commentLen
  }
  async function bytes(name: string): Promise<Uint8Array | undefined> {
    const e = entries.get(name)
    if (!e) return undefined
    const lp = e.localOffset
    if (view.getUint32(lp, true) !== 0x04034b50) return undefined
    const start = lp + 30 + view.getUint16(lp + 26, true) + view.getUint16(lp + 28, true)
    const raw = u8.subarray(start, start + e.compressedSize)
    if (e.method === 0) return raw
    if (e.method === 8) return inflateRaw(raw)
    return undefined
  }
  return {
    names: [...entries.keys()],
    bytes,
    async text(name) {
      const b = await bytes(name)
      return b ? decoder.decode(b) : undefined
    },
  }
}
