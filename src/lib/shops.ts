import { isbn10 } from './barcode'
import type { MediaKind } from './media'
import type { Country } from './region'

// « Acheter » et « Chercher chez… » (19/12/2026, liens directs le 26/12) : de simples liens vers des boutiques, pour rendre service.
// Aujourd'hui aucune affiliation : aucun identifiant de partenaire dans les adresses, on ne gagne rien sur les achats.
// Rien n'est envoyé tant que l'utilisateur ne touche pas un lien.

export interface ShopLink {
  /** Nom de la boutique (traduit à l'affichage si besoin). */
  label: string
  url: string
}

/**
 * Liens sponsorisés : possibles plus tard, éteints aujourd'hui (demande du 26/12/2026). Une boutique partenaire s'ajoute ici,
 * par son nom, avec la façon de transformer son adresse ; tous les liens de `shopLinks` y passent.
 * Avant d'en allumer un : l'afficher comme sponsorisé, revoir les licences non commerciales (TMDB, BoardGameGeek, notes
 * MusicBrainz, prix Discogs), la politique de confidentialité, et les fiches des magasins d'applis (« sans commission »).
 */
type Partners = Partial<Record<string, (url: string) => string>>
const PARTNERS: Partners = {}

export function withPartners(links: ShopLink[], partners: Partners = PARTNERS): ShopLink[] {
  return links.map((l) => ({ ...l, url: partners[l.label]?.(l.url) ?? l.url }))
}

export interface ShopGroups {
  /** Trouver l'objet dans un magasin près de soi (musique : disquaires). */
  magasin: ShopLink[]
  /** Boutiques de neuf (librairies, Fnac, Amazon). */
  neuf: ShopLink[]
  /** Petites annonces et occasion (Leboncoin, Vinted, eBay, Discogs pour la musique). */
  occasion: ShopLink[]
}

export interface ShopTarget {
  /** Code-barres de l'édition voulue : les boutiques qui le connaissent s'ouvrent dessus. */
  code?: string
  /** Page Discogs de l'album (toutes ses éditions). */
  discogsPage?: string
  /** Avec les disquaires (inutile en Brocante, où l'objet est devant soi). */
  inStore?: boolean
  /** L'édition voulue n'est pas un vinyle : le stock de vinyles ne sert à rien. */
  notVinyl?: boolean
}

/** Les adresses de chaque boutique : le produit par son code-barres si on le connaît, sinon une recherche par titre. */
export function shopLinks(query: string, media: MediaKind | undefined, country: Country, target: ShopTarget = {}): ShopGroups {
  const { code, discogsPage, inStore, notVinyl } = target
  const q = query.trim() || code || ''
  if (!q) return { magasin: [], neuf: [], occasion: [] }
  const e = encodeURIComponent(q)
  // Un code américain (12 chiffres) est gardé avec un 0 devant : la plupart des sites le connaissent sans.
  const c = code ? encodeURIComponent(code.replace(/^0(?=\d{12}$)/, '')) : e
  const amazon = country === 'US' ? 'www.amazon.com' : country === 'GB' ? 'www.amazon.co.uk' : 'www.amazon.fr'
  const ebay = country === 'US' ? 'www.ebay.com' : country === 'GB' ? 'www.ebay.co.uk' : 'www.ebay.fr'

  const magasin: ShopLink[] = []
  if (inStore && media === 'cd') {
    // Stock des disquaires français qui tiennent leur inventaire sur Discogs.
    if (country === 'FR' && !notVinyl) magasin.push({ label: 'TrouveTonVinyle', url: `https://trouvetonvinyle.fr/search?search=${e}` })
    // La carte se place d'elle-même : l'appli n'a pas besoin de la position.
    const shop = encodeURIComponent(country === 'FR' ? 'disquaire' : 'record store')
    magasin.push({ label: 'Disquaires autour de moi', url: `https://www.google.com/maps/search/?api=1&query=${shop}` })
  }

  const neuf: ShopLink[] = []
  // Librairies, Fnac et Leboncoin : France seulement.
  if (country === 'FR' && media === 'livre')
    neuf.push(
      code
        ? { label: 'Librairies indépendantes', url: `https://www.librairiesindependantes.com/product/${code}/` }
        : { label: 'Place des Libraires', url: `https://www.placedeslibraires.fr/listeliv.php?mots_recherche=${e}` },
    )
  if (country === 'FR') neuf.push({ label: 'Fnac', url: `https://www.fnac.com/SearchResult/ResultList.aspx?Search=${code ?? e}` })
  // Chez Amazon, un livre a pour adresse son ISBN à 10 chiffres.
  const asin = code && media === 'livre' ? isbn10(code) : undefined
  neuf.push({ label: 'Amazon', url: asin ? `https://${amazon}/dp/${asin}` : `https://${amazon}/s?k=${c}` })

  // Leboncoin et Vinted : toujours par le titre, les annonces de particuliers portent rarement le code-barres.
  const occasion: ShopLink[] = []
  if (country === 'FR') occasion.push({ label: 'Leboncoin', url: `https://www.leboncoin.fr/recherche?text=${e}` })
  // Vinted n'existe pas aux États-Unis.
  if (country !== 'US')
    occasion.push({ label: 'Vinted', url: `https://${country === 'GB' ? 'www.vinted.co.uk' : 'www.vinted.fr'}/catalog?search_text=${e}` })
  occasion.push({ label: 'eBay', url: `https://${ebay}/sch/i.html?_nkw=${c}` })
  if (media === 'cd')
    occasion.push({
      label: 'Discogs',
      url: !code && discogsPage ? discogsPage : `https://www.discogs.com/search/?q=${c}&type=all`,
    })
  return { magasin: withPartners(magasin), neuf: withPartners(neuf), occasion: withPartners(occasion) }
}
