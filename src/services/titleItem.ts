import type { Cd } from '../db/types'
import type { BoxTitle } from '../lib/boxTitles'
import type { TitleInfo } from './titleDb'
import { groupName } from './titleInfo'
import { titleName } from './titleName'

/**
 * Un film ou une saison d'un coffret, vu comme un objet seul, pour le volet « Regarder » : c'est lui qu'on lance,
 * pas le coffret. Jamais enregistré : ce n'est pas une fiche.
 */
export function titleItem(cd: Cd, x: BoxTitle, info?: Partial<Pick<TitleInfo, 'year' | 'showId'>>): Cd {
  const series = groupName(cd)
  // Les numéros du coffret sont ceux de sa première partie, ou de la série entière.
  const tv = info?.showId ? `tv:${info.showId}` : cd.tmdbId?.startsWith('tv:') ? cd.tmdbId : undefined
  const alone: Cd = { ...cd, id: `${cd.id}/${x.key}`, series, boxSet: undefined, contents: undefined, imdbId: undefined, year: info?.year }
  return x.season === undefined
    ? { ...alone, title: x.title, seasons: undefined, volume: undefined, tmdbId: undefined }
    : { ...alone, title: `${series} · ${titleName(x)}`, seasons: [x.season], volume: x.season, tmdbId: tv }
}
