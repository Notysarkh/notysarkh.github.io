<script setup lang="ts">
import { ref } from 'vue'
import { t } from '../../i18n'
import { sendSeen, type HomeDetails } from '../../services/homeDetails'
import { offerUndo } from '../../services/undo'
import Icon from '../Icon.vue'

// Film « Vu » ici, pas encore sur Jellyfin : un bouton le lui dit, film par film (choix du 02/01/2027).
// Rien ne part sans cet appui.

const props = defineProps<{
  /** La fiche, ou la fiche et le titre de son coffret. */
  id: string
  home?: HomeDetails
  seen: boolean
  /** La dernière fois, si sa date est connue. */
  at?: number
}>()
const emit = defineEmits<{ changed: [] }>()
const busy = ref(false)
const error = ref('')
async function send() {
  const { id, home, at } = props
  if (!home || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const undo = await sendSeen(id, home, at)
    emit('changed')
    offerUndo(t('Noté « Vu » sur Jellyfin'), async () => {
      await undo()
      emit('changed')
    })
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="home?.played === false && seen" class="send">
    <button type="button" class="btn btn-small" :disabled="busy" @click="send">
      <Icon name="home" /> {{ t('Noter « Vu » sur Jellyfin') }}
    </button>
    <p v-if="error" class="small error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.send {
  text-align: center;
}
.error {
  margin: 6px 0 0;
  color: var(--danger);
}
</style>
