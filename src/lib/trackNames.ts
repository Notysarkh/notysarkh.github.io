import { lang, t } from '../i18n'
import type { Track } from './jellyfin'

/** « fra » → « Français ». Vide si la langue est inconnue, ou sur un navigateur trop vieux. */
function languageName(code: string): string {
  try {
    const name = new Intl.DisplayNames([lang.current], { type: 'language', fallback: 'none' }).of(code)
    return name && code !== 'und' ? name[0].toUpperCase() + name.slice(1) : ''
  } catch {
    return ''
  }
}

/** Le nom de chaque piste : sa langue, ou le nom donné par Jellyfin quand elle ne suffit pas (deux pistes en français). */
export function trackNames(tracks: readonly Track[]): string[] {
  const languages = tracks.map((x) => languageName(x.language))
  return tracks.map((x, i) => {
    const alone = languages[i] && languages.filter((l) => l === languages[i]).length === 1
    return (alone ? languages[i] : x.title) || languages[i] || t('Piste {n}', { n: i + 1 })
  })
}
