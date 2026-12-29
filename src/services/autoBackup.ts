import { ref } from 'vue'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { db } from '../db/database'
import { buildBackup, importBackup } from './backup'
import { saveSetting, settings } from './settings'
import { isIosApp } from '../lib/device'
import { t } from '../i18n'
import Dexie from 'dexie'

// Sauvegarde automatique (2.0, lot B), dans l'appli Android seulement (un navigateur ne sait pas écrire un fichier seul).
// A. Un fichier choisi UNE fois avec « Enregistrer dans » d'Android (Google Drive, en général), réécrit ensuite tout seul.
//    Drive garde lui-même les anciennes versions du fichier.
// C. Une copie dans l'appli (files/backup/mediamwa.json), que la sauvegarde Google du téléphone emporte
//    (android/…/res/xml/data_extraction_rules.xml). Sur un nouveau téléphone, « Bienvenue » propose de la reprendre.
// iPhone : pareil, avec Fichiers (iCloud Drive) pour A, et la sauvegarde iCloud de l'iPhone pour C (dossier Documents de l'appli).
// Rien n'est réécrit si la collection n'a pas changé ; jamais une collection vide par-dessus une sauvegarde, ni une collection
// qui a perdu plus de la moitié de ses objets sans ton accord (backupHeld, components/BackupHeld.vue ; 29/12/2026).

/** Nom proposé dans « Enregistrer dans ». */
const BACKUP_FILE_NAME = 'mediamwa-sauvegarde.json'
/** Copie pour la sauvegarde Google du téléphone (dans le dossier privé de l'appli). */
const LOCAL_BACKUP_PATH = 'backup/mediamwa.json'
/** Au plus une écriture par heure pendant qu'on se sert de l'appli (toujours une en quittant l'appli). */
export const MIN_INTERVAL_MS = 60 * 60_000
/** iPhone : la sauvegarde part quand la collection n'a plus bougé depuis ce délai (voir startAutoBackup). */
const SETTLED_MS = 30_000
/** La sauvegarde Google du téléphone ignore une appli au-delà de 25 Mo : on garde de la marge. */
const LOCAL_MAX_BYTES = 20 * 1024 * 1024

interface BackupFilePlugin {
  pick(o: { name: string }): Promise<{ uri?: string; name?: string; provider?: string }>
  /** `uri` (iPhone) : nouveau signet, si le fichier a été déplacé ou renommé. */
  write(o: { uri: string; text: string }): Promise<{ bytes: number; uri?: string }>
  forget(o: { uri: string }): Promise<void>
}
const BackupFile = registerPlugin<BackupFilePlugin>('BackupFile')

export type Trigger = 'start' | 'pause' | 'settled' | 'timer' | 'manual'

/** En dessous, une sauvegarde est trop petite pour que l'appli pose la question. */
const HOLD_FROM = 10

/** Sauvegarde en cours (bouton « Sauvegarder maintenant »). */
export const autoBackupRunning = ref(false)

/** Nom lisible du service choisi dans « Enregistrer dans ». */
export function providerLabel(provider: string): string {
  if (/com\.google\.android\.apps\.docs/.test(provider)) return 'Drive'
  if (/microsoft\.skydrive/.test(provider)) return 'OneDrive'
  if (/dropbox/i.test(provider)) return 'Dropbox'
  if (provider === 'icloud') return 'iCloud Drive'
  if (provider === 'iphone') return 'iPhone'
  if (provider === 'ipad') return 'iPad'
  if (/nextcloud/i.test(provider)) return 'Nextcloud'
  if (/externalstorage|downloads|media/.test(provider)) return 'Téléphone'
  return ''
}

/** « Drive · mediamwa-sauvegarde.json » : où va la sauvegarde auto. */
export function backupPlace(): string {
  const service = providerLabel(settings.autoBackupProvider)
  return [service ? t(service) : '', settings.autoBackupName].filter(Boolean).join(' · ') || t('fichier choisi')
}

/** Message d'erreur de la dernière écriture, avec le remède. */
export function backupErrorText(code: string): string {
  if (code === 'permission' || code === 'missing') return t('Le fichier choisi n’est plus accessible : choisis à nouveau l’emplacement.')
  return t('Sauvegarde auto impossible pour l’instant : nouvel essai bientôt.')
}

/** Empreinte courte d'un texte (FNV-1a), pour savoir si la collection a changé depuis la dernière sauvegarde. */
export function hashText(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

/** Le contenu de la sauvegarde, sans sa date (qui change à chaque fois). */
export function contentOf(text: string): string {
  return text.replace(/"exportedAt":\s*"[^"]*"/, '')
}

/**
 * Faut-il écrire ? Seulement si la collection a changé, et au plus une fois par heure,
 * sauf en quittant l'appli, une fois les modifications finies (iPhone) ou sur demande (« Sauvegarder maintenant » écrit toujours).
 */
export function shouldWrite(o: { trigger: Trigger; hash: string; lastHash: string; lastAt: number; now: number }): boolean {
  if (o.trigger === 'manual') return true
  if (o.hash === o.lastHash) return false
  return o.trigger === 'pause' || o.trigger === 'settled' || o.now - o.lastAt >= MIN_INTERVAL_MS
}

/** Sauvegarde trop lourde pour la sauvegarde Google du téléphone : sans les photos prises soi-même. */
export function withoutPhotos(text: string): string {
  const data = JSON.parse(text) as { cds: { coverPhoto?: string }[] }
  for (const cd of data.cds) delete cd.coverPhoto
  return JSON.stringify(data)
}

/** La collection a-t-elle perdu plus de la moitié de ce que garde la sauvegarde ? */
export function shrankTooMuch(count: number, saved: number): boolean {
  return saved >= HOLD_FROM && count < saved / 2
}

export function isAutoBackupAvailable(): boolean {
  return Capacitor.isNativePlatform()
}

/** Ouvre « Enregistrer dans » et retient le fichier choisi. false si rien n'a été choisi. */
export async function chooseBackupTarget(): Promise<boolean> {
  const r = await BackupFile.pick({ name: BACKUP_FILE_NAME })
  if (!r.uri) return false
  const old = settings.autoBackupUri
  if (old && old !== r.uri) await BackupFile.forget({ uri: old }).catch(() => {})
  await saveSetting('autoBackupUri', r.uri)
  await saveSetting('autoBackupName', r.name ?? '')
  await saveSetting('autoBackupProvider', r.provider ?? '')
  await saveSetting('autoBackupError', '')
  await saveSetting('autoBackupHash', '')
  await saveSetting('autoBackupOn', true)
  await runAutoBackup('manual')
  return true
}

export async function setAutoBackup(on: boolean): Promise<void> {
  if (on && !settings.autoBackupUri) {
    await chooseBackupTarget()
    return
  }
  await saveSetting('autoBackupOn', on)
  if (on) await runAutoBackup('manual')
}

async function writeLocalCopy(text: string): Promise<void> {
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
  const data = text.length > LOCAL_MAX_BYTES ? withoutPhotos(text) : text
  await Filesystem.writeFile({ path: LOCAL_BACKUP_PATH, data, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true })
}

/** La copie laissée par la sauvegarde Google du téléphone (nouveau téléphone), ou null. */
export async function readLocalBackup(): Promise<string | null> {
  if (!isAutoBackupAvailable()) return null
  try {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
    const r = await Filesystem.readFile({ path: LOCAL_BACKUP_PATH, directory: Directory.Data, encoding: Encoding.UTF8 })
    return typeof r.data === 'string' ? r.data : await r.data.text()
  } catch {
    return null
  }
}

/** Nombre d'objets de la copie du téléphone (0 : pas de copie, ou illisible). */
export async function localBackupCount(): Promise<number> {
  try {
    const cds = (JSON.parse((await readLocalBackup()) ?? '{}') as { cds?: unknown }).cds
    return Array.isArray(cds) ? cds.length : 0
  } catch {
    return 0
  }
}

/**
 * Faut-il attendre un accord avant d'écrire ? Une fois posée, la question reste jusqu'à la réponse, ou jusqu'à ce que
 * la collection ait retrouvé sa taille : scanner quelques objets de plus ne vaut pas un accord.
 */
async function mustHold(count: number): Promise<boolean> {
  if (settings.backupHeld) {
    if (count < settings.backupHeld) return true
    await saveSetting('backupHeld', 0)
    return false
  }
  // Pas encore noté : nouveau téléphone (copie rendue par Google ou iCloud), ou sauvegarde d'une version d'avant.
  const saved = settings.backupCount || (await localBackupCount())
  if (!shrankTooMuch(count, saved)) return false
  await saveSetting('backupHeld', saved)
  return true
}

/** « Remplacer la sauvegarde » : la collection d'aujourd'hui, plus petite, devient la sauvegarde. */
export async function replaceHeldBackup(): Promise<void> {
  await running
  // Collection vide : rien à écrire maintenant, mais l'accord vaut pour le prochain ajout (jamais 0, qui veut dire « pas noté »).
  await saveSetting('backupCount', Math.max(1, await db.cds.count()))
  await saveSetting('backupHeld', 0)
  await runAutoBackup('manual')
}

/** « Reprendre » : les objets de la copie du téléphone reviennent, à côté de ceux ajoutés depuis. */
export async function restoreHeldBackup(): Promise<void> {
  await running
  const text = await readLocalBackup()
  if (!text) throw new Error(t('Sauvegarde illisible.'))
  await importBackup(new File([text], BACKUP_FILE_NAME), false, true)
  await saveSetting('backupHeld', 0)
  await runAutoBackup('manual')
}

let running: Promise<void> | null = null

/** Écrit la sauvegarde (fichier choisi + copie pour Google) si besoin. Sans effet hors de l'appli Android. */
export function runAutoBackup(trigger: Trigger): Promise<void> {
  if (!isAutoBackupAvailable()) return Promise.resolve()
  // Une seule à la fois ; « Sauvegarder maintenant » pendant une écriture attend simplement la fin.
  running ??= doRun(trigger).finally(() => {
    running = null
    autoBackupRunning.value = false
  })
  return running
}

// Préparer la sauvegarde relit et réécrit toute la collection (plusieurs Mo) : inutile si rien n'a bougé depuis la dernière
// vérification (24/12/2026). `changes` compte les écritures dans la base, `checked` celles déjà vues.
let changes = 1
let checked = 0
const countChanges = (parts: object) => {
  if (!Object.keys(parts).some((k) => k.startsWith(`idb://${db.name}/`) || k === 'all')) return
  changes++
  // Les écritures de la sauvegarde elle-même (sa date, son empreinte) ne la relancent pas.
  if (!running) onChange?.()
}
let onChange: (() => void) | undefined

/** Lance `run` quand on ne l'a plus appelée depuis `ms`. */
export function whenSettled(run: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  return () => {
    clearTimeout(timer)
    timer = setTimeout(run, ms)
  }
}

async function doRun(trigger: Trigger): Promise<void> {
  if (trigger !== 'manual' && checked === changes) return
  const seen = changes
  // Collection vide (nouveau téléphone, « Commencer une collection vide ») : on n'écrase pas la sauvegarde.
  const count = await db.cds.count()
  if (count === 0) return
  if (await mustHold(count)) {
    checked = seen
    return
  }
  autoBackupRunning.value = trigger === 'manual'
  const text = await (await buildBackup()).text()
  const hash = hashText(contentOf(text))
  const now = Date.now()
  // Reste à écrire : trop tôt depuis la dernière écriture, ou erreur. On revérifiera.
  let left = false
  const pick = (lastHash: string, lastAt: number) => {
    const write = shouldWrite({ trigger, hash, lastHash, lastAt, now })
    if (!write && hash !== lastHash) left = true
    return write
  }
  const done = () => {
    if (!left) checked = seen
  }

  if (pick(settings.localBackupHash, settings.localBackupAt)) {
    try {
      await writeLocalCopy(text)
      await saveSetting('localBackupAt', now)
      await saveSetting('localBackupHash', hash)
      await saveSetting('backupCount', count)
    } catch (e) {
      left = true
      console.error(e)
    }
  }

  if (!settings.autoBackupOn || !settings.autoBackupUri) return done()
  // Après une erreur, on retente à chaque occasion (la dernière empreinte n'a pas été retenue).
  if (!pick(settings.autoBackupHash, settings.autoBackupError ? 0 : settings.autoBackupAt)) return done()
  try {
    const { uri } = await BackupFile.write({ uri: settings.autoBackupUri, text })
    if (uri) await saveSetting('autoBackupUri', uri)
    await saveSetting('autoBackupAt', now)
    await saveSetting('autoBackupHash', hash)
    await saveSetting('backupCount', count)
    await saveSetting('autoBackupError', '')
    // Le rappel « Pense à sauvegarder » se tait.
    await saveSetting('lastBackupAt', now)
    done()
  } catch (e) {
    const code = (e as { code?: string })?.code
    await saveSetting('autoBackupError', code === 'permission' || code === 'missing' ? code : 'io')
  }
}

/** Au démarrage de l'appli Android : une sauvegarde si besoin, puis en quittant l'appli et toutes les 10 minutes. */
export async function startAutoBackup(): Promise<void> {
  if (!isAutoBackupAvailable()) return
  Dexie.on('storagemutated', countChanges)
  const { App } = await import('@capacitor/app')
  // iPhone : l'appli quittée est figée au bout d'une à deux secondes (mesuré le 26/12/2026), parfois avant la fin de l'écriture.
  // On n'attend donc pas ce moment : la sauvegarde se fait dès que les modifications sont finies.
  if (isIosApp()) onChange = whenSettled(() => void runAutoBackup('settled'), SETTLED_MS)
  void App.addListener('pause', () => void runAutoBackup('pause'))
  setTimeout(() => void runAutoBackup('start'), 20_000)
  setInterval(() => void runAutoBackup('timer'), 10 * 60_000)
}
