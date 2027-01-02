<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { posterOf } from '../../services/jellyfin'
import CoverImage from '../CoverImage.vue'

// L'affiche d'un film ou d'un album du serveur, demandée quand sa ligne approche de l'écran. Sans image : les initiales.
// La page (https) n'a pas le droit de lire une image de la maison (http) : elle passe par les requêtes de l'appli.

const props = defineProps<{ id: string; label: string }>()
const box = ref<HTMLElement>()
const photo = ref('')
let observer: IntersectionObserver | undefined
onMounted(() => {
  observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      observer?.disconnect()
      void posterOf(props.id).then((image) => (photo.value = image))
    },
    { rootMargin: '300px 0px' },
  )
  observer.observe(box.value!)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <span ref="box"><CoverImage :photo="photo" :label="label" :size="48" /></span>
</template>
