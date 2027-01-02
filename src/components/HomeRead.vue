<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Cd } from '../db/types'
import { t } from '../i18n'
import { booksAtHome, type BookChoice } from '../services/jellyfin'
import { readHere, stopReading } from '../services/openMedia'
import Icon from './Icon.vue'

// « Chez moi », en haut du volet « Lire » : le livre du serveur Jellyfin, ouvert dans la liseuse du téléphone (Android).

const props = defineProps<{ cd: Cd }>()
const books = ref<BookChoice[]>()
const error = ref('')
/** Livre en cours de téléchargement, et où il en est (de 0 à 1). */
const loading = ref('')
const done = ref(0)

const say = (e: unknown) => (error.value = e instanceof Error ? e.message : String(e))

async function look() {
  error.value = ''
  books.value = undefined
  await booksAtHome(props.cd).then((found) => (books.value = found), say)
}
async function read(book: BookChoice) {
  error.value = ''
  loading.value = book.id
  done.value = 0
  try {
    await readHere(book, (n) => (done.value = n))
  } catch (e) {
    say(e)
  } finally {
    loading.value = ''
  }
}

onMounted(look)
// Volet refermé : la liseuse ne doit pas s'ouvrir toute seule plus tard.
onBeforeUnmount(() => loading.value && stopReading())
</script>

<template>
  <section class="home" :aria-label="t('Chez moi')">
    <h3><Icon name="home" /> {{ t('Chez moi') }}</h3>
    <p v-if="error" class="small error" role="alert">
      {{ error }} <button v-if="!books" type="button" class="btn btn-small" @click="look">{{ t('Réessayer') }}</button>
    </p>
    <p v-else-if="!books" class="small muted" role="status">{{ t('Recherche dans Jellyfin…') }}</p>
    <p v-else-if="!books.length" class="small muted">{{ t('Pas trouvé dans Jellyfin.') }}</p>
    <ul v-if="books?.length">
      <li v-for="b in books" :key="b.id">
        <strong>{{ b.label }}</strong>
        <button v-if="loading === b.id" type="button" class="btn btn-small" :aria-label="t('Annuler')" @click="stopReading">
          {{ Math.round(done * 100) }} % <Icon name="close" />
        </button>
        <button v-else type="button" class="btn btn-small btn-primary" :disabled="!!loading" @click="read(b)">
          <Icon name="book" /> {{ t('Ouvrir') }}
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
/* Hauteur d'un livre, dès la recherche : les liens du dessous ne descendent pas sous le doigt. */
.home {
  min-height: 76px;
}
h3 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 6px 0;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--muted);
}
p {
  margin: 0 0 8px;
}
.error {
  color: var(--danger);
}
ul {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  gap: 8px;
}
li strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
