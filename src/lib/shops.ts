import type { MediaKind } from './media'
import type { Country } from './region'

// « Chercher chez… » (2.1, lot I, 19/12/2026) : de simples liens de recherche vers des boutiques, pour rendre service.
// Aucune affiliation, aucun identifiant de partenaire dans les adresses : on ne gagne rien sur les achats
// (la licence TMDB interdit l'usage commercial). Rien n'est envoyé tant que l'utilisateur ne touche pas un lien.

export interface ShopLink {
  /** Nom de la boutique (pas traduit). */
  label: string
  url: string
}

export interface ShopGroups {
  /** Boutiques de neuf (Fnac, Amazon). */
  neuf: ShopLink[]
  /** Petites annonces et occasion (Leboncoin, Vinted, eBay, Discogs pour la musique). */
  occasion: ShopLink[]
}

/** Les adresses de recherche de chaque boutique, selon le pays choisi dans les Réglages. */
export function shopLinks(query: string, media: MediaKind | undefined, country: Country): ShopGroups {
  const q = query.trim()
  if (!q) return { neuf: [], occasion: [] }
  const e = encodeURIComponent(q)
  const amazon = country === 'US' ? 'www.amazon.com' : country === 'GB' ? 'www.amazon.co.uk' : 'www.amazon.fr'
  const ebay = country === 'US' ? 'www.ebay.com' : country === 'GB' ? 'www.ebay.co.uk' : 'www.ebay.fr'
  const neuf: ShopLink[] = []
  // Fnac et Leboncoin : France seulement.
  if (country === 'FR') neuf.push({ label: 'Fnac', url: `https://www.fnac.com/SearchResult/ResultList.aspx?Search=${e}` })
  neuf.push({ label: 'Amazon', url: `https://${amazon}/s?k=${e}` })
  const occasion: ShopLink[] = []
  if (country === 'FR') occasion.push({ label: 'Leboncoin', url: `https://www.leboncoin.fr/recherche?text=${e}` })
  // Vinted n'existe pas aux États-Unis.
  if (country !== 'US')
    occasion.push({ label: 'Vinted', url: `https://${country === 'GB' ? 'www.vinted.co.uk' : 'www.vinted.fr'}/catalog?search_text=${e}` })
  occasion.push({ label: 'eBay', url: `https://${ebay}/sch/i.html?_nkw=${e}` })
  if (media === 'cd') occasion.push({ label: 'Discogs', url: `https://www.discogs.com/search/?q=${e}&type=all` })
  return { neuf, occasion }
}
