<script setup lang="ts">
import Icon from '../components/Icon.vue'
import ReviewList from '../components/ReviewList.vue'
import { t } from '../i18n'
import BackLink from '../components/BackLink.vue'

// « À vérifier » (depuis la Collection) : les objets reconnus avec un doute, ou pas reconnus du tout.
</script>

<template>
  <main class="page stack">
    <BackLink to="/collection" class="small">{{ t('← Retour à la collection') }}</BackLink>
    <h1 class="head"><Icon name="search" /> {{ t('À vérifier') }}</h1>
    <ReviewList />
  </main>
</template>

<style scoped>
.head {
  margin: 0;
}
</style>
