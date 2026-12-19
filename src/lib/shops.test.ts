import { describe, expect, it } from 'vitest'
import { shopLinks } from './shops'

const labels = (g: ReturnType<typeof shopLinks>) => [g.neuf.map((l) => l.label), g.occasion.map((l) => l.label)]

describe('liens « Chercher chez… »', () => {
  it('France, musique : Fnac, Amazon / Leboncoin, Vinted, eBay, Discogs', () => {
    const g = shopLinks('The Beatles Abbey Road', 'cd', 'FR')
    expect(labels(g)).toEqual([
      ['Fnac', 'Amazon'],
      ['Leboncoin', 'Vinted', 'eBay', 'Discogs'],
    ])
    expect(g.neuf[1].url).toBe('https://www.amazon.fr/s?k=The%20Beatles%20Abbey%20Road')
    expect(g.occasion[2].url).toContain('www.ebay.fr/sch/i.html?_nkw=')
    // eBay ici = annonces en cours, pas les objets vendus (ceux-là servent à la cote).
    expect(g.occasion[2].url).not.toContain('LH_Sold')
  })

  it('aucun identifiant de partenaire dans les adresses', () => {
    const all = Object.values(shopLinks('Okami', 'jeu', 'FR')).flat()
    for (const l of all) expect(l.url).not.toMatch(/tag=|affil|partner|campid|ref=/i)
  })

  it('pas de Discogs hors musique ; Royaume-Uni et États-Unis sans Fnac ni Leboncoin', () => {
    expect(labels(shopLinks('Okami', 'jeu', 'FR'))[1]).toEqual(['Leboncoin', 'Vinted', 'eBay'])
    expect(labels(shopLinks('Okami', 'jeu', 'GB'))).toEqual([['Amazon'], ['Vinted', 'eBay']])
    expect(shopLinks('Okami', 'jeu', 'GB').occasion[0].url).toContain('vinted.co.uk')
    expect(labels(shopLinks('Okami', 'jeu', 'US'))).toEqual([['Amazon'], ['eBay']])
    expect(shopLinks('Okami', 'jeu', 'US').neuf[0].url).toContain('www.amazon.com/')
  })

  it('recherche vide : aucun lien', () => {
    expect(labels(shopLinks('  ', 'cd', 'FR'))).toEqual([[], []])
  })
})
