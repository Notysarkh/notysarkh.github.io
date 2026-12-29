import { t } from '../../i18n'
import { itemLabel } from '../../lib/media'
import { verdictOf, type BrocanteItem } from '../../services/brocante'

// La réponse de la Brocante à « Je l'ai déjà ? », dite pareil sur la caméra et dans la liste.

// Textes en français, traduits à l'affichage. Un seul regard pour « pas à toi », que l'objet soit reconnu ou non.
const VERDICT = {
  exact: { cls: 'exact', icon: 'check', face: 'wide', text: "Tu l'as déjà" },
  numerique: { cls: 'oeuvre', icon: 'layers', face: 'wide', text: "Tu l'as en numérique" },
  oeuvre: { cls: 'oeuvre', icon: 'layers', face: 'wide', text: 'Tu as déjà cette œuvre' },
  nouveau: { cls: 'nouveau', icon: 'new', face: 'happy', text: "Tu ne l'as pas" },
  // Code-barres absent de tes fiches, et pas (encore) reconnu en ligne : la réponse à « je l'ai ? » est déjà connue.
  inconnu: { cls: 'nouveau', icon: 'new', face: 'happy', text: 'Pas dans ta collection' },
} as const

export const verdictLook = (item: BrocanteItem) => VERDICT[verdictOf(item)]

/** Pas trouvé sous ce code, mais une autre édition est peut-être à toi : la réponse peut encore changer. */
export const stillSearching = (item: BrocanteItem): boolean => item.state === 'recherche' && !item.exact.length

export function itemTitle({ draft: d, code, media }: BrocanteItem): string {
  if (!d) return code ? t('Code {code}', { code }) : t('Objet inconnu')
  return itemLabel({ media, artist: d.artist || '?', title: d.title, isCompilation: d.isCompilation })
}
