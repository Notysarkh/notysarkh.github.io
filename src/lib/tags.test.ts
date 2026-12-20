import { describe, expect, it } from 'vitest'
import { cleanTag, hasTag, tagChoices, tagCounts, withTag, withoutTag } from './tags'

describe('étiquettes', () => {
  it('nettoie ce qui est tapé', () => {
    expect(cleanTag('  Édition   limitée ')).toBe('Édition limitée')
    expect(cleanTag('   ')).toBe('')
    expect(cleanTag('x'.repeat(50))).toHaveLength(30)
  })
  it('ignore majuscules et accents', () => {
    expect(hasTag({ tags: ['Dédicacé'] }, 'dedicace')).toBe(true)
    expect(withTag(['Dédicacé'], 'DEDICACE')).toEqual(['Dédicacé'])
    expect(withTag(undefined, ' Cadeau ')).toEqual(['Cadeau'])
    expect(withoutTag(['Dédicacé', 'Cadeau'], 'dédicacé')).toEqual(['Cadeau'])
    expect(withoutTag(['Cadeau'], 'cadeau')).toBeUndefined()
  })
  it('compte les objets par étiquette, par ordre alphabétique', () => {
    expect(tagCounts([{ tags: ['Cadeau', 'Abîmé'] }, { tags: ['cadeau'] }, {}, { tags: ['Cadeau', 'CADEAU'] }])).toEqual([
      { name: 'Abîmé', n: 1 },
      { name: 'Cadeau', n: 3 },
    ])
  })
  it('propose mes étiquettes puis les idées de départ, sans doublon', () => {
    expect(tagChoices(['Dédicacé', 'Vinyle rouge'], ['Dedicace', 'Collector'])).toEqual(['Dédicacé', 'Vinyle rouge', 'Collector'])
  })
})
