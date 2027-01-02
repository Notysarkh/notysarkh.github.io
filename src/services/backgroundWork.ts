import { watch } from 'vue'
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { t } from '../i18n'
import { enrichJob, stopEnrich } from './enrichJob'
import { gapsJob, stopOnlineGaps } from './gapsOnline'
import { enrichProgress, gapsProgress, type JobLine } from './jobLines'
import { longWorks } from './longWork'

// Appli Android : toutes les recherches en série (« À remplir », « Mes manques », pochettes, imports, scans…) continuent quand l'appli est réduite
// ou l'écran éteint (22/12/2026). Tant qu'une recherche tourne, une notification permanente (BackgroundWorkPlugin.java)
// demande à Android de laisser l'appli travailler ; elle montre l'avancement et un bouton « Arrêter ».
// Pendant ce temps, la page se croit toujours affichée (WorkWebView.java), sinon Android la ralentit puis la gèle :
// pour savoir si l'appli est à l'écran, utiliser lib/appVisible.ts, pas document.hidden.
// Limite d'Android 15 et plus : 6 h par 24 h, remise à zéro à chaque retour dans l'appli. Au-delà, ou si l'appli est
// fermée, la recherche reprend à la prochaine ouverture, comme avant. Sur le site et l'iPhone, rien de tout ça n'existe.

export interface WorkNotice {
  title: string
  text: string
  done: number
  total: number
  /** Bouton de la notification (vide : pas de bouton). */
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

/** Demande l'autorisation des notifications, une seule fois (sans effet hors d'Android 13 et plus). */
export const askNotifications = (): Promise<void> => BackgroundWork.askNotifications()

/** Le contenu de la notification, ou null si aucune recherche ne tourne. */
export function workNotice(lines: (JobLine | null)[], canStop = true): WorkNotice | null {
  const active = lines.filter((l) => l !== null)
  if (!active.length) return null
  return {
    title: active[0].text,
    text: active
      .slice(1)
      .map((l) => l.text)
      .join(' · '),
    done: active.reduce((n, l) => n + l.done, 0),
    total: active.reduce((n, l) => n + l.total, 0),
    stopLabel: canStop ? t('Arrêter') : '',
    channel: t('Recherches en cours'),
  }
}

/** Une mise à jour de la notification au plus toutes les 2 secondes : chaque envoi réveille Android (batterie). */
export const NOTICE_INTERVAL_MS = 2000

/** À lancer au démarrage de l'appli Android, avant la reprise des recherches interrompues. */
export function startBackgroundWork(plugin: BackgroundWorkPlugin = BackgroundWork): void {
  // Une ancienne version de l'appli ou un refus d'Android ne doit jamais gêner la recherche elle-même.
  const quietly = (p: Promise<unknown>) => void p.catch((e: unknown) => console.warn('Notification de recherche', e))
  quietly(
    plugin.addListener('stop', () => {
      stopEnrich()
      stopOnlineGaps()
      for (const w of [...longWorks]) w.stop?.()
    }),
  )
  // Lancé par l'appli (à l'ouverture, après des ajouts), sans que personne ne l'ait demandé : pas de notification (règle de Google Play).
  // Il avance quand l'appli est à l'écran, et la prochaine ouverture finit le reste.
  const enrichLine = () => (enrichJob.auto ? null : enrichProgress.value)
  const gapsLine = () => (gapsJob.auto ? null : gapsProgress.value)
  let shownAt = 0
  let next: WorkNotice | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const show = (n: WorkNotice) => {
    next = n
    timer ??= setTimeout(
      () => {
        timer = undefined
        shownAt = Date.now()
        if (next) quietly(plugin.show(next))
      },
      Math.max(0, shownAt + NOTICE_INTERVAL_MS - Date.now()),
    )
  }
  watch(
    () =>
      workNotice(
        [enrichLine(), gapsLine(), ...longWorks.map((w) => w.line())],
        !!enrichLine() || !!gapsLine() || longWorks.some((w) => w.stop),
      ),
    (now, before) => {
      if (!now) {
        clearTimeout(timer)
        timer = undefined
        next = null
        shownAt = 0
        if (before) quietly(plugin.hide())
        return
      }
      if (before) return show(now)
      // La première tout de suite : elle garde l'appli active.
      shownAt = Date.now()
      quietly(plugin.show(now))
      quietly(plugin.askNotifications())
    },
    { immediate: true },
  )
}
