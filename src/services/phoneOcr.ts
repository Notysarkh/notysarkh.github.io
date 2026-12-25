import { registerPlugin } from '@capacitor/core'
import { isIosApp } from '../lib/device'
import type { OcrBox } from '../lib/ocrItems'

// Le moteur qui lit le texte d'une photo sur le téléphone, derrière la même porte : ML Kit (Google) sur Android,
// Vision (Apple) sur iPhone (ios/App/App/PhoneOcrPlugin.swift). La suite (mlkitOcr.ts) est commune aux deux.

export interface PhoneLine {
  text: string
  boundingBox?: OcrBox
}
/** Lignes qui vont ensemble (un paragraphe, un titre sur deux lignes). */
export type PhoneBlock = PhoneLine[]

interface PhoneOcrPlugin {
  read(o: { path: string }): Promise<{ lines: { text: string; boundingBox: OcrBox }[] }>
}
const PhoneOcr = registerPlugin<PhoneOcrPlugin>('PhoneOcr')

const height = (b: OcrBox) => b.bottom - b.top

/** b est la ligne juste sous a, dans le même paragraphe : lettres de même taille, moins d'une demi-ligne de blanc, l'une sous l'autre. */
function follows(a: OcrBox, b: OcrBox): boolean {
  const h = Math.min(height(a), height(b))
  if (Math.max(height(a), height(b)) > 1.4 * h) return false
  const gap = b.top - a.bottom
  const shared = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  return gap > -0.5 * h && gap < 0.5 * h && shared > 0.5 * Math.min(a.right - a.left, b.right - b.left)
}

/** Vision rend des lignes isolées ; ML Kit les groupe en blocs. On refait ces blocs d'après la place des lignes. */
export function groupLines(lines: { text: string; boundingBox: OcrBox }[]): PhoneBlock[] {
  const blocks: { text: string; boundingBox: OcrBox }[][] = []
  for (const line of [...lines].sort((a, b) => a.boundingBox.top - b.boundingBox.top)) {
    const block = blocks.find((b) => follows(b[b.length - 1].boundingBox, line.boundingBox))
    if (block) block.push(line)
    else blocks.push([line])
  }
  return blocks
}

/** Lit une image (adresse file://… de l'appli). */
export async function readTextOnPhone(path: string): Promise<PhoneBlock[]> {
  if (isIosApp()) return groupLines((await PhoneOcr.read({ path })).lines)
  const { TextRecognition } = await import('@capacitor-mlkit/text-recognition')
  return (await TextRecognition.processImage({ path })).blocks.map((b) => b.lines)
}
