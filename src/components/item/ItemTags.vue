<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAllItems } from '../../services/allItems'
import { db } from '../../db/database'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'
import { cleanTag, tagChoices, tagCounts, tagKey, withoutTag } from '../../lib/tags'
import { addTags, updateCd } from '../../services/collection'
import { starterTags } from '../../services/tags'
import Icon from '../Icon.vue'

// Fiche : étiquettes libres (« Dédicacé », « À revendre »…), enregistrées tout de suite, sans passer par « Modifier ».

const props = defineProps<{ cd: Cd }>()

const items = useAllItems()
const allTags = computed(() => tagCounts(items.value).map((x) => x.name))
const tagDraft = ref('')
/** Retirées pendant cette visite : elles restent proposées, un appui les remet (même si aucune autre fiche ne les a). */
const removed = ref<string[]>([])
/** Suggestions : mes étiquettes déjà utilisées, puis quelques idées de départ, sauf celles déjà sur la fiche. */
const tagSuggestions = computed(() => {
  const mine = new Set((props.cd.tags ?? []).map(tagKey))
  return tagChoices([...new Set([...removed.value, ...allTags.value])], starterTags()).filter((x) => !mine.has(tagKey(x)))
})
async function addTag(raw: string) {
  tagDraft.value = ''
  if (cleanTag(raw)) await addTags(props.cd.id, [raw])
}
async function removeTag(tag: string) {
  removed.value = [tag, ...removed.value.filter((x) => tagKey(x) !== tagKey(tag))]
  const tags = withoutTag(props.cd.tags, tag)
  if (tags) await updateCd(props.cd.id, { tags })
  else {
    await db.cds
      .where('id')
      .equals(props.cd.id)
      .modify((cd) => {
        delete cd.tags
        cd.updatedAt = Date.now()
      })
  }
}
/** Une virgule tapée valide l'étiquette en cours (comme Entrée). */
function onTagInput() {
  if (!tagDraft.value.includes(',')) return
  const parts = tagDraft.value.split(',')
  tagDraft.value = parts.pop() ?? ''
  void addTags(props.cd.id, parts)
}
</script>

<template>
  <details class="card">
    <summary>
      <strong>{{ t('Mes étiquettes') }}</strong>
      <span v-if="cd.tags?.length" class="small muted"> · {{ cd.tags.join(', ') }}</span>
    </summary>
    <div class="stack tags-body">
      <form class="tag-box" @submit.prevent="addTag(tagDraft)">
        <button
          v-for="tag in cd.tags ?? []"
          :key="tag"
          type="button"
          class="chip active tag-chip"
          :aria-label="t('Retirer {name}', { name: tag })"
          @click="removeTag(tag)"
        >
          {{ tag }} <Icon name="close" />
        </button>
        <input
          v-model="tagDraft"
          class="tag-input"
          type="text"
          autocomplete="off"
          enterkeyhint="done"
          :maxlength="30"
          :placeholder="t('Ajouter…')"
          :aria-label="t('Nouvelle étiquette')"
          @input="onTagInput"
          @blur="addTag(tagDraft)"
        />
      </form>
      <div v-if="tagSuggestions.length" class="chips sheet-chips">
        <button v-for="tag in tagSuggestions" :key="tag" type="button" class="chip" @click="addTag(tag)">
          <Icon name="plus" /> {{ tag }}
        </button>
      </div>
    </div>
  </details>
</template>

<style scoped>
.tags-body {
  margin-top: 10px;
}
.tag-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg);
}
.tag-chip {
  padding: 4px 10px;
}
.tag-input {
  flex: 1 1 8rem;
  min-width: 6rem;
  border: 0;
  background: none;
  padding: 4px;
}
.sheet-chips {
  flex-wrap: wrap;
}
</style>
