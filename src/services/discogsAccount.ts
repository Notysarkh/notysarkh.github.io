import { t } from '../i18n'
import { collectionFields, collectionPage, identity } from './discogs'
import { itemFromApi, type DiscogsItem } from './discogsImport'

export interface DiscogsAccount {
  user: string
  /** Les champs de notes de la collection (« Notes »…), par numéro. */
  fields: Map<number, string>
  items: DiscogsItem[]
}

/** Lit toute la collection du compte Discogs (100 disques par demande). */
export async function readAccount(onPage: (page: number, pages: number) => void): Promise<DiscogsAccount> {
  const user = await identity()
  const fields = await collectionFields(user).catch(() => new Map<number, string>())
  const items: DiscogsItem[] = []
  for (let page = 1, pages = 1; page <= pages; page++) {
    const r = await collectionPage(user, page)
    pages = r.pagination.pages
    onPage(page, pages)
    items.push(...r.releases.map((x) => itemFromApi(x, fields)))
  }
  return { user, fields, items }
}

/** Ce qu'on dit quand le compte Discogs ne répond pas. */
export const accountError = () =>
  navigator.onLine
    ? t('Discogs ne répond pas, ou ton jeton est refusé : vérifie-le dans les Réglages.')
    : t('Hors connexion : la synchronisation reprendra avec le réseau.')
