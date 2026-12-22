import { watch } from 'vue'
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { t } from '../i18n'
import { stopEnrich } from './enrichJob'
import { stopOnlineGaps } from './gapsOnline'
import { enrichProgress, gapsProgress, type JobLine } from './jobLines'

// Appli Android : les longues recherches (« Infos manquantes », « Mes manques ») continuent quand l'appli est réduite
// ou l'écran éteint (22/12/2026). Tant qu'une recherche tourne, une notification permanente (BackgroundWorkPlugin.java)
// demande à Android de laisser l'appli travailler ; elle montre l'avancement et un bouton « Arrêter ».
// Limite d'Android 15 et plus : 6 h par 24 h, remise à zéro à chaque retour dans l'appli. Au-delà, ou si l'appli est
// fermée, la recherche reprend à la prochaine ouverture, comme avant. Sur le site et l'iPhone, rien de tout ça n'existe.

export interface WorkNotice {
  title: string
  text: string
  done: number
  total: number
  /** Bouton de la notification. */
  stopLabel: string
  /** Nom de la catégorie dans les réglages Android des notifications. */
  channel: string
}

interface BackgroundWorkPlugin {
  /** Montre ou met à jour la notification (et garde l'appli active). */
  show(o: WorkNotice): Promise<void>
  hide(): Promise<void>
  /** Demande l'autorisation des notifications (Android 13 et plus), une seule fois. */
  askNotifications(): Promise<void>
  addListener(event: 'stop', cb: () => void): Promise<PluginListenerHandle>
}
const BackgroundWork = registerPlugin<BackgroundWorkPlugin>('BackgroundWork')

/** Le contenu de la notification, ou null si aucune recherche ne tourne. */
export function workNotice(lines: (JobLine | null)[]): WorkNotice | null {
  const active = lines.filter((l) => l !== null)
  if (!active.length) return null
  return {
    title: active[0].text,
    text: active[1]?.text ?? '',
    done: active.reduce((n, l) => n + l.done, 0),
    total: active.reduce((n, l) => n + l.total, 0),
    stopLabel: t('Arrêter'),
    channel: t('Recherches en cours'),
  }
}

/** À lancer au démarrage de l'appli Android, avant la reprise des recherches interrompues. */
export function startBackgroundWork(plugin: BackgroundWorkPlugin = BackgroundWork): void {
  // Une ancienne version de l'appli ou un refus d'Android ne doit jamais gêner la recherche elle-même.
  const quietly = (p: Promise<unknown>) => void p.catch((e: unknown) => console.warn('Notification de recherche', e))
  quietly(
    plugin.addListener('stop', () => {
      stopEnrich()
      stopOnlineGaps()
    }),
  )
  watch(
    () => workNotice([enrichProgress.value, gapsProgress.value]),
    (now, before) => {
      if (!now) {
        if (before) quietly(plugin.hide())
        return
      }
      quietly(plugin.show(now))
      if (!before) quietly(plugin.askNotifications())
    },
    { immediate: true },
  )
}
