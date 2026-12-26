import { describe, expect, it } from 'vitest'
import type { MediaKind } from '../lib/media'
import { MEDIA } from '../lib/media'
import { universesByCount } from './universeOrder'

const items = (n: Partial<Record<MediaKind, number>>) =>
  Object.entries(n).flatMap(([media, k]) => Array.from({ length: k }, () => ({ media: media as MediaKind })))
const ids = (n: Partial<Record<MediaKind, number>>) => universesByCount(items(n)).map((m) => m.id)

describe('ordre des univers', () => {
  it('du plus rempli au moins rempli', () => {
    expect(ids({ cd: 623, livre: 70, video: 60, jeu: 180, societe: 3 })).toEqual(['cd', 'jeu', 'livre', 'video', 'societe'])
  })
  it('à égalité ou vides : l’ordre habituel, sans modifier la liste commune', () => {
    const usual = MEDIA.map((m) => m.id)
    expect(ids({})).toEqual(usual)
    expect(ids({ societe: 2, video: 2 })).toEqual(['video', 'societe', 'cd', 'livre', 'jeu'])
    expect(MEDIA.map((m) => m.id)).toEqual(usual)
  })
  it('une fiche sans univers compte comme de la musique', () => {
    expect(universesByCount([{}, {}, { media: 'jeu' }]).map((m) => m.id)[0]).toBe('cd')
  })
})
