import { computed, watch } from 'vue'
import { boxTitles } from '../lib/boxTitles'
import { hasTmdbKey } from '../services/tmdb'
import { useAllItems } from '../services/allItems'
import { refreshSeries, seriesInfo, seriesTitles } from '../services/seriesInfo'
import { findSeries, seriesPage } from '../services/seriesPage'
import type { SeriesInfo, TitleInfo } from '../services/titleDb'
import { refreshTitles, titleInfos } from '../services/titleInfo'
import { useLiveQuery } from './useLiveQuery'

interface Found {
  info?: SeriesInfo
  titles: Map<string, TitleInfo>
  boxes: Map<string, Map<string, TitleInfo>>
}
const nothing = (): Found => ({ titles: new Map(), boxes: new Map() })

/** Une saga ou une série, avec ce que les bases en savent : sa page et celle d'un titre qui manque. */
export function useSeries(key: () => string, cdId: () => string | undefined) {
  const all = useAllItems()
  const group = computed(() => findSeries(all.value, key(), cdId()))
  const boxes = computed(() => group.value?.items.filter((c) => boxTitles(c).length) ?? [])
  // Ce que contient la série, sans les « Vu » : cocher ne doit pas faire clignoter les affiches.
  const content = computed(
    () => group.value && JSON.stringify([group.value.key, group.value.items.map((c) => [c.id, c.title, c.contents, c.seasons, c.volume])]),
  )
  const found = useLiveQuery(
    async (): Promise<Found> => {
      const g = group.value
      if (!g) return nothing()
      const infos = await Promise.all(boxes.value.map(async (c) => [c.id, await titleInfos(c)] as const))
      return { info: await seriesInfo(g), titles: await seriesTitles(g.key), boxes: new Map(infos) }
    },
    nothing(),
    content,
  )
  const page = computed(() => group.value && seriesPage(group.value, found.value))
  watch(
    [content, () => page.value?.missing.join(), hasTmdbKey],
    () => {
      if (!group.value || !page.value) return
      void refreshSeries(group.value, page.value.missing)
      for (const c of boxes.value) void refreshTitles(c)
    },
    { immediate: true },
  )
  return { all, group, found, page }
}
