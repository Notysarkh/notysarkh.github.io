<script setup lang="ts">
import { reactive, ref } from 'vue'
import { beginLongWork, LONG_ENOUGH } from '../../services/longWork'
import type { CdDraft, Platform } from '../../db/types'
import { plural, t } from '../../i18n'
import { type MediaKind } from '../../lib/media'
import { useUniverseOrder } from '../../services/universeOrder'
import { checkFound } from '../../services/brocante'
import { brocante, putItem } from '../../services/brocanteStore'
import { demoStepLabel } from '../../services/demo'
import { resolveSeenItem, resolveSeenItems, withReadVolume } from '../../services/photoItems'
import { readPhoto, readerReady } from '../../services/photoReader'
import { currentMedia } from '../../services/settings'
import Icon from '../Icon.vue'
import PhotoCapture from '../PhotoCapture.vue'
import PlatformSelect from '../PlatformSelect.vue'
import ReaderSwitch from '../ReaderSwitch.vue'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// Brocante, sans code-barres : chercher par titre ou lire une photo. Il faut dire l'univers.

const mode = ref<'' | 'titre' | 'photo'>('')
const media = ref<MediaKind>(currentMedia())
const title = ref('')
const who = ref('')
const platform = ref<Platform | undefined>()
const busy = ref(false)
const message = ref('')

/** Fiche minimale quand la recherche ne trouve rien : ce que tu as tapé ou ce qui a été lu. */
const typedDraft = (t: string, creator: string | undefined, m: MediaKind, p?: Platform): CdDraft => ({
  media: m === 'cd' ? undefined : m,
  title: t,
  artist: creator ?? '',
  artistSort: creator ?? '',
  platform: p,
  genres: [],
  styles: [],
  format: 'autre',
  discCount: 1,
  thicknessMm: 10,
  coverUrls: [],
  isCompilation: false,
  status: 'a_verifier',
  confidence: 0,
  confidenceReasons: [],
  source: 'manuel',
})

async function searchTitle() {
  if (!title.value.trim()) {
    message.value = t('Tape d’abord un titre.')
    return
  }
  busy.value = true
  message.value = ''
  try {
    const seen = {
      title: title.value.trim(),
      creator: who.value.trim() || undefined,
      platform: platform.value,
      confidence: 'haute' as const,
    }
    const r = await resolveSeenItem(seen, media.value)
    const draft = r.chosen?.draft ?? typedDraft(seen.title, seen.creator, media.value, seen.platform)
    putItem(await checkFound(draft, media.value, brocante.nextId++))
    if (!r.chosen) message.value = t('Pas trouvé dans les bases : vérification faite sur le titre tapé.')
    title.value = ''
    who.value = ''
  } catch (e) {
    message.value = e instanceof Error ? t(e.message) : t('Recherche impossible.')
  } finally {
    busy.value = false
  }
}

async function onPhoto(dataUrl: string) {
  busy.value = true
  message.value = t('Lecture de la photo…')
  let end: (() => void) | undefined
  try {
    const seen = await readPhoto(dataUrl, media.value, media.value === 'jeu' ? platform.value : undefined)
    message.value = seen.length
      ? plural(seen.length, '{n} objet lu : recherche…', '{n} objets lus : recherche…')
      : t('Rien de reconnu sur la photo.')
    const progress = reactive({ done: 0, total: seen.length })
    if (seen.length >= LONG_ENOUGH)
      end = beginLongWork({ line: () => ({ ...progress, text: t('Objets de la photo : {done} / {total}', progress) }) })
    const m = media.value
    for (const [i, found] of resolveSeenItems(seen, m).entries()) {
      const r = await found
      const s = seen[i]
      const { draft } = withReadVolume(r.chosen?.draft ?? typedDraft(s.title, s.creator, m, s.platform), s, m)
      putItem(await checkFound(draft, m, brocante.nextId++))
      progress.done++
    }
    if (seen.length) message.value = ''
  } catch (e) {
    message.value = e instanceof Error ? t(e.message) : t('Lecture impossible.')
  } finally {
    end?.()
    busy.value = false
  }
}
</script>

<template>
  <section class="card stack">
    <div class="row">
      <button class="btn grow" :class="{ 'btn-primary': mode === 'titre' }" @click="mode = mode === 'titre' ? '' : 'titre'">
        <Icon name="search" /> {{ t('Chercher par titre') }}
      </button>
      <button class="btn grow" :class="{ 'btn-primary': mode === 'photo' }" @click="mode = mode === 'photo' ? '' : 'photo'">
        <Icon name="camera" /> {{ t('Lire une photo') }}
      </button>
    </div>
    <template v-if="mode">
      <div class="row chips" role="radiogroup" :aria-label="t('Univers')">
        <button
          v-for="m in universeOrder"
          :key="m.id"
          type="button"
          class="chip"
          :class="{ active: media === m.id }"
          role="radio"
          :aria-checked="media === m.id"
          @click="media = m.id"
        >
          <Icon :name="m.icon" /> {{ m.label }}
        </button>
      </div>
      <form v-if="mode === 'titre'" class="stack" @submit.prevent="searchTitle">
        <input
          v-model="title"
          type="search"
          :placeholder="media === 'cd' ? t('Titre de l’album') : t('Titre')"
          :aria-label="t('Titre')"
          autocomplete="off"
        />
        <input
          v-if="media === 'cd' || media === 'livre'"
          v-model="who"
          :placeholder="media === 'cd' ? t('Artiste') : t('Auteur (facultatif)')"
          autocomplete="off"
        />
        <PlatformSelect v-if="media === 'jeu'" v-model="platform" :empty-label="t('Toutes les consoles')" />
        <button class="btn btn-primary" type="submit" :disabled="busy">
          {{ busy ? t('Recherche…') : t('Je l’ai déjà ?') }}
        </button>
      </form>
      <template v-else>
        <PlatformSelect v-if="media === 'jeu'" v-model="platform" :empty-label="t('Console : à deviner')" />
        <!-- Qui lit la photo : le téléphone ou Claude ; sans clé ou hors de l'appli Android, explique et propose. -->
        <ReaderSwitch compact :why="t('Par photo, l’appli lit la pochette ou toute une rangée de tranches et te dit ce que tu as déjà.')" />
        <PhotoCapture
          v-if="readerReady()"
          :has-photo="false"
          hd
          reads
          :label="t('Photographier (pochette, jaquette ou rangée)')"
          @photo="onPhoto"
        />
      </template>
      <p v-if="message" class="notice small">{{ demoStepLabel() || message }}</p>
    </template>
  </section>
</template>

<style scoped>
.chips {
  gap: 6px;
}
</style>
