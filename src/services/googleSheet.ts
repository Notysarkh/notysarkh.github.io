import { Capacitor } from '@capacitor/core'
import { t } from '../i18n'

// Feuille Google Sheets lue par son lien de partage, sans compte Google : seule une feuille ouverte à « Tous les
// utilisateurs disposant du lien » (ou publiée sur le web) se lit. Google renvoie l'onglet du lien, en CSV.

/** Adresse CSV d'un lien Google Sheets collé seul (avec, au plus, un titre devant) ; undefined si ce n'en est pas un. */
export function googleSheetCsvUrl(text: string): string | undefined {
  const line = text.trim()
  if (/[\t\n]/.test(line)) return undefined
  const m = line.match(/https?:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/(e\/)?([\w-]+)(\S*)/i)
  if (!m) return undefined
  const [, published, id, rest] = m
  const gid = rest.match(/[?&#]gid=(\d+)/)?.[1]
  const tab = gid ? `&gid=${gid}` : ''
  return published
    ? `https://docs.google.com/spreadsheets/d/e/${id}/pub?output=csv${gid ? `&single=true${tab}` : ''}`
    : `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${tab}`
}

const refused = () =>
  new Error(
    t('Google refuse l’accès. Dans Sheets : Partager → Accès général → « Tous les utilisateurs disposant du lien », puis réessaie.'),
  )

async function get(url: string): Promise<{ status: number; text: string }> {
  if (Capacitor.isNativePlatform()) {
    // Applis Android et iPhone : la requête part du téléphone, sans les limites des navigateurs.
    const { CapacitorHttp } = await import('@capacitor/core')
    const r = await CapacitorHttp.get({ url, responseType: 'text', connectTimeout: 15_000, readTimeout: 30_000 })
    return { status: r.status, text: typeof r.data === 'string' ? r.data : '' }
  }
  const r = await fetch(url, { credentials: 'omit' })
  return { status: r.status, text: await r.text() }
}

/** Télécharge la feuille en CSV ; l'erreur levée dit quoi faire. */
export async function fetchGoogleSheet(csvUrl: string): Promise<string> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error(t('Pas de connexion internet.'))
  // Feuille privée : Google renvoie vers sa page de connexion, que le navigateur bloque (échec) ou que l'appli reçoit (HTML).
  const r = await get(csvUrl).catch(() => {
    throw refused()
  })
  if (r.status === 404 || r.status === 410) throw new Error(t('Feuille Google introuvable : vérifie le lien.'))
  if (r.status === 429 || r.status >= 500) throw new Error(t('Google ne répond pas : réessaie dans un moment.'))
  if (r.status < 200 || r.status >= 300 || /^\s*<(!doctype|html)/i.test(r.text)) throw refused()
  return r.text
}
