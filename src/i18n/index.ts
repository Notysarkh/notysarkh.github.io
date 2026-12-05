import { EN } from './en'
import { lang, locale, type Lang } from './lang'

// Traduction (version internationale, étape 2).
// Méthode « le texte français est la clé » : t('Mes disques') rend « Mes disques » en français et
// « My records » en anglais. Une phrase pas encore traduite reste en français (jamais de trou à l'écran).
// Les valeurs variables passent en paramètres : t('{n} disques', { n: 3 }) — jamais de ${…} dans la clé.

export { lang, locale, type Lang }

/** Clé normalisée : espaces regroupés (texte coupé sur plusieurs lignes) et apostrophes droites. */
export function normKey(s: string): string {
  return s.replace(/\s+/g, ' ').trim().replace(/[’‘]/g, "'")
}

const EN_MAP = new Map(Object.entries(EN).map(([k, v]) => [normKey(k), v]))

type Params = Record<string, string | number | undefined>

function fill(s: string, params?: Params): string {
  if (!params) return s
  return s.replace(/\{(\w+)\}/g, (m, p: string) => (params[p] !== undefined ? String(params[p]) : m))
}

/** Le texte dans la langue choisie. */
export function t(key: string, params?: Params): string {
  const text = lang.current === 'en' ? (EN_MAP.get(normKey(key)) ?? key.replace(/\s+/g, ' ').trim()) : key.replace(/\s+/g, ' ').trim()
  return fill(text, params)
}

/**
 * Singulier ou pluriel selon les règles de la langue (en français 0 et 1 sont au singulier, en anglais 0 est au
 * pluriel) : plural(n, '{n} disque', '{n} disques').
 */
export function plural(n: number, one: string, other: string, params?: Params): string {
  const form = new Intl.PluralRules(lang.current).select(n)
  return t(form === 'one' ? one : other, { n, ...params })
}

const RAW = new WeakMap<object, Record<string, string>>()

/**
 * Une table de libellés (« standard » → « Boîtier standard ») qui se traduit toute seule à chaque lecture :
 * FORMAT_LABELS.slim, Object.entries(…) et v-for donnent le libellé dans la langue choisie.
 */
export function labels<T extends Record<string, string>>(map: T): T {
  const proxy = new Proxy(map, {
    get: (target, key, receiver) => {
      const v = Reflect.get(target, key, receiver)
      return typeof key === 'string' && typeof v === 'string' ? t(v) : v
    },
    getOwnPropertyDescriptor: (target, key) => {
      const d = Reflect.getOwnPropertyDescriptor(target, key)
      return d && typeof d.value === 'string' ? { ...d, value: t(d.value) } : d
    },
  })
  RAW.set(proxy, map)
  return proxy
}

/** Les libellés français d'origine d'une table créée par labels() (pour lire un fichier dans les deux langues). */
export function rawLabels<T extends Record<string, string>>(map: T): T {
  return (RAW.get(map) as T | undefined) ?? map
}

/** Vrai si n se dit au singulier dans la langue choisie (pour choisir entre deux mots déjà traduits). */
export function isOne(n: number): boolean {
  return new Intl.PluralRules(lang.current).select(n) === 'one'
}

/** Une date courte (« 05/12/2026 », « 12/5/2026 » aux États-Unis). */
export function fmtDate(at: number | Date, options?: Intl.DateTimeFormatOptions): string {
  return new Date(at).toLocaleDateString(locale(), options)
}

/** Date et heure. */
export function fmtDateTime(at: number | Date, options?: Intl.DateTimeFormatOptions): string {
  return new Date(at).toLocaleString(locale(), options)
}

/** Heure seule. */
export function fmtTime(at: number | Date, options?: Intl.DateTimeFormatOptions): string {
  return new Date(at).toLocaleTimeString(locale(), options)
}
