<script setup lang="ts">
import { computed, useSlots, type VNode } from 'vue'
import { t } from '../i18n'

// Phrase traduite qui contient un lien (ou du gras) : la phrase entière est traduite d'un bloc, et chaque {nom}
// est remplacé par le contenu du slot du même nom.
// Exemple : la clé « …dans {link}. » avec un slot nommé « link » qui contient le lien.

const props = defineProps<{ k: string; params?: Record<string, string | number | undefined> }>()
const slots = useSlots()

/** Morceaux : du texte, ou le nom d'un slot. */
const parts = computed(() => {
  // Les paramètres simples sont remplis ; les {noms} qui ont un slot restent pour le rendu.
  const text = t(props.k, props.params)
  return text.split(/(\{\w+\})/).map((p) => {
    const m = p.match(/^\{(\w+)\}$/)
    return m && slots[m[1]] ? { slot: m[1] } : { text: p }
  })
})
const render = (name: string): VNode[] => slots[name]?.() ?? []
</script>

<template>
  <template v-for="(p, i) in parts" :key="i"
    ><template v-if="'slot' in p"><component :is="() => render(p.slot!)" /></template><template v-else>{{ p.text }}</template></template
  >
</template>
