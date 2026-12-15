import type { CdDraft } from '../db/types'
import { formatFromDiscogs } from '../lib/formats'
import { musicFormatFromText, musicSize } from '../lib/musicFormats'
import { settings } from './settings'

/** Format à la Discogs (« 2xCD, Album, Dig ») → boîtier, nombre de disques, support et épaisseur. */
export function discogsFormatFields(
  text: string,
): Pick<CdDraft, 'format' | 'discCount' | 'thicknessMm' | 'musicFormat' | 'heightCm' | 'widthCm'> {
  // Plusieurs supports sont joints par « + » (« CD, Album + DVD, NTSC ») : chacun compte ses disques.
  const parts = text.split('+').map((p) => p.trim())
  const discs = parts
    .filter((p) => /^(\d+\s*x\s*)?(cd|sacd|hdcd|dvd|blu-?ray|vinyl|cassette|minidisc)\b/i.test(p))
    .reduce((n, p) => n + Math.max(1, Number(p.match(/^(\d+)\s*x/i)?.[1] ?? 1)), 0)
  const qty = Math.max(1, discs)
  const descriptions = text.split(/[,+]/).map((s) => s.trim().replace(/^\d+\s*x\s*/i, ''))
  // Le support principal est le premier cité (un DVD en bonus ne fait pas un DVD-Audio).
  const musicFormat = musicFormatFromText(parts[0] ?? text)
  const format = formatFromDiscogs(descriptions, qty)
  return {
    format,
    discCount: qty,
    thicknessMm: settings.thickness[format],
    ...(musicFormat ? { musicFormat } : {}),
    ...(musicSize(musicFormat, qty) ?? {}),
  }
}
