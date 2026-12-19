<script setup lang="ts">
import Icon from '../components/Icon.vue'
import EnrichPanel from '../components/EnrichPanel.vue'
import { t } from '../i18n'

// « Compléter mes fiches », en raccourci depuis l'accueil (demande du 19/12/2026) : le même contenu que la
// section des Réglages, sans avoir à passer par eux.
</script>

<template>
  <main class="page stack enrich">
    <h1><Icon name="wrench" /> {{ t('Compléter mes fiches') }}</h1>
    <section class="card stack">
      <EnrichPanel />
    </section>
    <section class="card stack">
      <h2 class="sub">{{ t('Pochettes et valeurs') }}</h2>
      <div class="row">
        <RouterLink to="/pochettes" class="btn"><Icon name="image" /> {{ t('Trouver les pochettes manquantes') }}</RouterLink>
        <RouterLink to="/a-coter" class="btn"><Icon name="euro" /> {{ t('Estimer les autres') }}</RouterLink>
      </div>
    </section>
  </main>
</template>

<style scoped>
.enrich h1 {
  display: flex;
  align-items: center;
  gap: 10px;
}
.sub {
  margin: 0;
  font-size: 1rem;
}
</style>
