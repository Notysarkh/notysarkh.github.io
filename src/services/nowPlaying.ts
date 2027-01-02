import { shallowRef } from 'vue'
import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Cd } from '../db/types'
import { t } from '../i18n'
import { TICKS, type Choice, type Player } from '../lib/jellyfin'
import { mediaOf, type MediaKind } from '../lib/media'
import { askNotifications } from './backgroundWork'
import { command, directAccess, listPlayers, seek } from './jellyfin'
import { saveSetting, settings } from './settings'

// La lecture lancée depuis MediaMwa, tant qu'elle dure (02/01/2027) : le mini lecteur de l'accueil, et la notification Android.
// Seulement ce que MediaMwa a lancé : la tablette d'un enfant n'a rien à faire sur mon accueil.
// La notification vit sans la page (PlayerNotice.java) : elle parle elle-même au serveur, et marche appli fermée.

export interface Launched {
  player: string
  media: MediaKind
  /** La fiche d'où elle est partie, et l'écran où revenir. */
  cd: string
  path: string
  /** Dans Jellyfin : le film, l'épisode et sa série, ou l'album. */
  ids: string[]
  at: number
}

interface PlayerNoticePlugin {
  /** Suit une lecture qui vient d'être lancée : la notification apparaît quand elle commence. */
  follow(o: { url: string; authorization: string; user: string; player: string; labels: Record<string, string> }): Promise<void>
  /** La lecture a changé sous nos yeux : la notification se remet à jour. */
  refresh(): Promise<void>
  forget(): Promise<void>
}
const PlayerNotice = registerPlugin<PlayerNoticePlugin>('PlayerNotice')
/** La notification n'existe que sur Android, et ne doit jamais gêner la lecture. */
function notice(action: () => Promise<unknown>) {
  if (Capacitor.getPlatform() === 'android') void action().catch((e: unknown) => console.warn('Notification de lecture', e))
}

/** Une télé met un moment à commencer : avant, « rien ne passe » ne veut rien dire. */
const STARTING = 90_000

/** Le lecteur, tant qu'il lit quelque chose. */
export const nowPlaying = shallowRef<Player>()
/** Lectures d'affilée où rien ne passait : entre deux épisodes, un seul « rien » ne compte pas. */
let empty = 0
let shown = ''

export async function played(player: Player, choice: Choice, cd: Cd, path: string): Promise<void> {
  empty = 0
  shown = ''
  jump = undefined
  nowPlaying.value = undefined
  await saveSetting('launched', {
    player: player.id,
    media: mediaOf(cd),
    // Un film de coffret porte le numéro de sa fiche, puis le sien (services/titleItem.ts).
    cd: cd.id.split('/')[0],
    path,
    ids: [choice.id, ...(choice.series ? [choice.series] : [])],
    at: Date.now(),
  })
  const labels = {
    channel: t('En cours de lecture'),
    pause: t('Pause'),
    resume: t('Reprendre'),
    next: t('Titre suivant'),
    stop: t('Arrêter'),
    paused: t('En pause'),
    lost: t('Jellyfin ne répond pas'),
  }
  notice(async () => {
    await askNotifications()
    await PlayerNotice.follow({ ...directAccess(), player: player.id, labels })
  })
}

export async function forgetPlaying(): Promise<void> {
  nowPlaying.value = undefined
  if (settings.launched) await saveSetting('launched', null)
  notice(() => PlayerNotice.forget())
}

/** Ce que le serveur vient de dire des lecteurs, sur l'accueil ou dans un volet. */
export function seePlayers(players: readonly Player[]): void {
  const l = settings.launched
  if (!l) return
  const p = players.find((x) => x.id === l.player)
  if (p?.playing) {
    empty = 0
    nowPlaying.value = withJump(p)
    const state = `${p.playing} ${p.paused}`
    if (shown && shown !== state) notice(() => PlayerNotice.refresh())
    shown = state
    return
  }
  // Encore une fois, au cas où l'épisode suivant arrive.
  if (++empty < 2 || (!shown && Date.now() - l.at < STARTING)) return
  void forgetPlaying()
}

export async function lookPlaying(): Promise<void> {
  const l = settings.launched
  if (!l) return
  const players = await listPlayers({ media: l.media })
  // Une autre lecture a été lancée pendant la réponse.
  if (settings.launched?.at === l.at) seePlayers(players)
}

// --- Avancer, reculer ---

/** Plusieurs appuis de suite font un seul saut, une fois le doigt arrêté : la télé coupe un saut pas encore fini. */
const SETTLE = 600
/** Le lecteur met jusqu'à dix secondes à dire sa nouvelle position : d'ici là, on part de celle demandée. */
const TRUST = 12_000
let jump: { player: string; at: number; asked: number } | undefined
let settle: ReturnType<typeof setTimeout> | undefined
let waiting: (() => void) | undefined

/** Avance (ou recule) de tant de secondes dans le film lancé d'ici. */
export async function skip(seconds: number, now = Date.now()): Promise<void> {
  const p = nowPlaying.value
  const l = settings.launched
  if (!p?.time || !l) return
  const { length } = p.time
  const from =
    jump?.player === p.id && now - jump.asked < TRUST ? jump.at + (p.paused ? 0 : (now - jump.asked) * (TICKS / 1000)) : p.time.at
  // Jamais tout au bout : le film serait fini, et « vu ».
  const at = Math.max(0, Math.min(from + seconds * TICKS, Math.max(from, length - 10 * TICKS)))
  const mine = { player: p.id, at, asked: now }
  jump = mine
  nowPlaying.value = { ...p, time: { at, length }, done: at / length }
  clearTimeout(settle)
  waiting?.()
  await new Promise<void>((done) => {
    waiting = done
    settle = setTimeout(done, SETTLE)
  })
  if (jump !== mine) return
  try {
    await seek(l.player, at)
    notice(() => PlayerNotice.refresh())
  } catch (e) {
    jump = undefined
    throw e
  }
}
/** La position demandée, tant que le lecteur n'a pas dit la sienne. */
function withJump(p: Player, now = Date.now()): Player {
  if (!p.time || jump?.player !== p.id || now - jump.asked >= TRUST) return p
  const at = Math.min(p.time.length, jump.at + (p.paused ? 0 : (now - jump.asked) * (TICKS / 1000)))
  return { ...p, time: { ...p.time, at }, done: at / p.time.length }
}

export async function commandPlaying(what: Parameters<typeof command>[1]): Promise<void> {
  const l = settings.launched
  if (!l) return
  await command(l.player, what)
  if (what === 'Stop') return forgetPlaying()
  // Le lecteur met un instant à obéir, puis à le dire au serveur.
  await new Promise((r) => setTimeout(r, 900))
  await lookPlaying()
}
