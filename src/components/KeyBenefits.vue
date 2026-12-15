<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../i18n'

// « Sans clé / Avec la clé » : ce que chaque clé change vraiment, côte à côte (mode démo des clés gratuites).
// Rien n'est caché sans clé : l'appli marche, la clé ajoute ce qui est dans la colonne de droite.

export type KeyService = 'anthropic' | 'tmdb' | 'rawg' | 'discogs' | 'omdb' | 'googleBooks'

const props = defineProps<{ service: KeyService }>()

const COMPARE: Record<KeyService, () => { without: string[]; with: string[] }> = {
  anthropic: () => ({
    without: [t('Code-barres'), t('Recherche par titre'), t('Saisie à la main')],
    with: [t('Photo d’une couverture ou d’une boîte'), t('Rangée de 20 à 30 tranches en une photo'), t('Logos et titres stylisés')],
  }),
  tmdb: () => ({
    without: [t('Titre, réalisateur, genre (BnF)'), t('Recherche par titre (Wikidata)')],
    with: [t('Affiche du film'), t('Sagas et année de sortie'), t('Recherche par titre plus précise')],
  }),
  rawg: () => ({
    without: [t('Titre, console, éditeur (BnF)'), t('Recherche par titre (Wikidata)')],
    with: [t('Image du jeu'), t('Année d’origine et genres'), t('Note Metacritic')],
  }),
  discogs: () => ({
    without: [t('Titre, artiste, année, pochette (MusicBrainz)')],
    with: [t('Genres et styles précis'), t('Plus de disques reconnus'), t('Prix du marché'), t('Synchro avec ta collection Discogs')],
  }),
  omdb: () => ({
    without: [t('Pas de notes de critiques')],
    with: [t('Notes IMDb, Rotten Tomatoes et Metacritic')],
  }),
  googleBooks: () => ({
    without: [t('Livres français (BnF), Open Library'), t('Google Books gratuit, souvent saturé')],
    with: [t('Livres anglais et américains mieux trouvés')],
  }),
}

const rows = computed(() => COMPARE[props.service]())
</script>

<template>
  <div class="compare small" role="group" :aria-label="t('Sans clé ou avec la clé')">
    <div class="col">
      <strong class="muted">{{ t('Sans clé') }}</strong>
      <ul>
        <li v-for="line in rows.without" :key="line">{{ line }}</li>
      </ul>
    </div>
    <div class="col with">
      <strong>{{ t('Avec la clé') }}</strong>
      <ul>
        <li v-for="line in rows.with" :key="line">{{ line }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.compare {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.col {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 8px 10px;
}
.with {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--on-accent);
}
ul {
  margin: 4px 0 0;
  padding-left: 18px;
}
li + li {
  margin-top: 2px;
}
</style>
