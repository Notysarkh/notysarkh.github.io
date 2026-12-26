import { describe, expect, it } from 'vitest'
import { shopLinks, withPartners } from './shops'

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

  it('une boutique partenaire transforme son adresse, pas celle des autres', () => {
    const links = shopLinks('Okami', 'jeu', 'FR').neuf
    const [fnac, amazon] = withPartners(links, { Amazon: (url) => `${url}&tag=test` })
    expect(amazon.url).toBe(`${links[1].url}&tag=test`)
    expect(fnac).toEqual(links[0])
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

  it('édition connue : les boutiques s’ouvrent sur son code-barres, les petites annonces sur le titre', () => {
    const url = (l: { label: string; url: string }[], label: string) => l.find((x) => x.label === label)?.url
    const g = shopLinks('L’Écume des jours Boris Vian', 'livre', 'FR', { code: '9782253140870' })
    expect(url(g.neuf, 'Place des Libraires')).toBe('https://www.placedeslibraires.fr/listeliv.php?mots_recherche=9782253140870')
    expect(url(g.neuf, 'Fnac')).toMatch(/Search=9782253140870$/)
    expect(url(g.neuf, 'Amazon')).toBe('https://www.amazon.fr/dp/2253140872')
    expect(url(g.occasion, 'eBay')).toMatch(/_nkw=9782253140870$/)
    expect(url(g.occasion, 'Vinted')).toContain('Boris%20Vian')
    // Sans code : la recherche par titre des librairies.
    expect(labels(shopLinks('Dune', 'livre', 'FR'))[0]).toEqual(['Place des Libraires', 'Fnac', 'Amazon'])
    expect(labels(shopLinks('Dune', 'livre', 'GB'))[0]).toEqual(['Amazon'])
    // Code américain : sans le 0 ajouté devant.
    expect(url(shopLinks('X', 'cd', 'US', { code: '0074646938720' }).occasion, 'eBay')).toMatch(/_nkw=074646938720$/)
  })

  it('En magasin : la musique seulement, depuis une envie, et le stock de vinyles pour un vinyle', () => {
    const inStore = (...a: Parameters<typeof shopLinks>) => shopLinks(...a).magasin.map((l) => l.label)
    expect(inStore('Once', 'cd', 'FR', { inStore: true })).toEqual(['TrouveTonVinyle', 'Disquaires autour de moi'])
    expect(inStore('Once', 'cd', 'FR', { inStore: true, notVinyl: true })).toEqual(['Disquaires autour de moi'])
    expect(inStore('Once', 'cd', 'GB', { inStore: true })).toEqual(['Disquaires autour de moi'])
    expect(inStore('Dune', 'livre', 'FR', { inStore: true })).toEqual([])
    expect(inStore('Once', 'cd', 'FR')).toEqual([])
  })

  it('Discogs : la page de l’album, sauf si une édition est choisie', () => {
    const discogsPage = 'https://www.discogs.com/master/2837'
    const last = (code?: string) => shopLinks('Once', 'cd', 'FR', { discogsPage, code }).occasion.at(-1)?.url
    expect(last()).toBe(discogsPage)
    expect(last('4006381333931')).toContain('q=4006381333931')
  })
})
