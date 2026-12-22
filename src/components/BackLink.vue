<script setup lang="ts">
import { RouterLink, useRouter } from 'vue-router'
import { stepsBackTo } from '../services/screenState'

// Lien « ← Retour à… » en haut d'un écran. Si on vient de cet écran, il fait comme le bouton Retour du téléphone
// (l'écran est rendu tel qu'on l'avait laissé) ; sinon, il l'ouvre normalement.

const props = defineProps<{ to: string }>()
const router = useRouter()

function onClick(e: MouseEvent, navigate: (e?: MouseEvent) => unknown) {
  const steps = stepsBackTo(props.to)
  // Ouverture dans un nouvel onglet (Ctrl, Cmd, Maj) : laissée au navigateur.
  if (!steps || e.ctrlKey || e.metaKey || e.shiftKey) return void navigate(e)
  e.preventDefault()
  router.go(steps)
}
</script>

<template>
  <RouterLink v-slot="{ href, navigate }" :to="to" custom>
    <a :href="href" @click="onClick($event, navigate)"><slot /></a>
  </RouterLink>
</template>
