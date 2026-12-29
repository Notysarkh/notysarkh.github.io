<script setup lang="ts">
import { demo, demoConfigured, withdrawConsent } from '../services/demo'
import { isNativeApp, PRIVACY_URL } from '../services/native'
import Icon from '../components/Icon.vue'
import SupportCard from '../components/SupportCard.vue'
import { t } from '../i18n'
import { APP_VERSION } from '../version'
import googleLogo from '../assets/logos/powered-by-google.png'
import tmdbLogo from '../assets/logos/tmdb.svg'
import BackLink from '../components/BackLink.vue'

// Confidentialité et sources des données (préparation publique, étape 3).
// La liste des services vient du code (adresses appelées par l'appli, vérifiées le 05/12/2026).

// Libellés en français, traduits à l'affichage.
const SOURCES: { name: string; url: string; note: string; logo?: string; light?: boolean }[] = [
  { name: 'MusicBrainz', url: 'https://musicbrainz.org', note: 'Musique (données CC0 ; notes sous licence CC BY-NC-SA).' },
  { name: 'Cover Art Archive', url: 'https://coverartarchive.org', note: 'Pochettes de disques.' },
  {
    name: 'Discogs',
    url: 'https://www.discogs.com',
    note: 'Musique et prix. Données fournies par Discogs. MediaMwa n’est ni affilié à Discogs ni approuvé par Discogs.',
  },
  {
    name: 'TMDB',
    url: 'https://www.themoviedb.org',
    note: 'Ce produit utilise l’API TMDB mais n’est ni approuvé ni certifié par TMDB.',
    logo: tmdbLogo,
  },
  {
    name: 'JustWatch',
    url: 'https://www.justwatch.com',
    note: 'Films et séries dans les abonnements de ton pays (données reçues par TMDB).',
  },
  { name: 'OMDb', url: 'https://www.omdbapi.com', note: 'Notes de films.' },
  { name: 'RAWG', url: 'https://rawg.io', note: 'Données et images de jeux vidéo.' },
  { name: 'Steam', url: 'https://store.steampowered.com', note: 'Ta bibliothèque de jeux, avec ta clé.' },
  { name: 'BnF', url: 'https://catalogue.bnf.fr', note: 'Catalogue général de la Bibliothèque nationale de France.' },
  { name: 'Open Library', url: 'https://openlibrary.org', note: 'Livres et couvertures.' },
  { name: 'Google Books', url: 'https://books.google.com', note: 'Livres (« Powered by Google »).', logo: googleLogo, light: true },
  { name: 'Wikidata', url: 'https://www.wikidata.org', note: 'Films, séries et jeux (données CC0).' },
  { name: 'GameUPC', url: 'https://gameupc.com', note: 'Jeux de société par leur code-barres.' },
  { name: 'Open Products Facts', url: 'https://world.openproductsfacts.org', note: 'Noms de produits (base sous licence ODbL).' },
  { name: 'Phosphor', url: 'https://phosphoricons.com', note: 'Icônes de l’appli (licence MIT).' },
  { name: 'PDF.js', url: 'https://mozilla.github.io/pdf.js/', note: 'Lecture des listes en PDF (Mozilla, licence Apache 2.0).' },
]
</script>

<template>
  <main class="page stack">
    <BackLink to="/reglages" class="small">{{ t('← Réglages') }}</BackLink>
    <h1><Icon name="lock" /> {{ t('Confidentialité et sources') }}</h1>

    <section class="card stack">
      <h2>{{ t('Tes données') }}</h2>
      <p>
        {{
          t(
            'Tes données et tes clés restent sur ton appareil. Pas de compte, pas de serveur, pas de statistiques, pas de publicité, pas de cookies.',
          )
        }}
      </p>
      <p>{{ t('Une sauvegarde ne quitte l’appareil que si tu l’exportes ; tes clés n’y sont jamais.') }}</p>
      <p v-if="demoConfigured()" class="small">
        {{
          t(
            'Exception, si tu l’acceptes : les lectures de photos offertes passent par le relais de MediaMwa (Cloudflare), puis Anthropic. Le relais ne garde pas les photos.',
          )
        }}
      </p>
    </section>

    <section class="card stack">
      <h2>{{ t('Ce qui est envoyé, et à qui') }}</h2>
      <p>
        {{
          t(
            'Pour reconnaître un objet, l’appli envoie seulement son code-barres ou le titre tapé aux bases ci-dessous, objet par objet. Jamais ta liste entière, jamais ton nom.',
          )
        }}
      </p>
      <ul class="small">
        <li>{{ t('Musique : MusicBrainz et Cover Art Archive ; Discogs avec ton jeton.') }}</li>
        <li>{{ t('Livres : BnF, Open Library, Google Books.') }}</li>
        <li>{{ t('Films : BnF et Wikidata ; TMDB et OMDb avec tes clés.') }}</li>
        <li>{{ t('Jeux : BnF et Wikidata ; RAWG avec ta clé.') }}</li>
        <li>
          {{ t('Jeux de société : Wikidata ; GameUPC par le relais de MediaMwa (Cloudflare), code-barres, titre cherché et jeu choisi.') }}
        </li>
        <li>{{ t('Code-barres inconnu (film ou jeu) : Open Products Facts.') }}</li>
        <li>{{ t('Google Sheets : contacté seulement si tu colles le lien d’une feuille à importer.') }}</li>
        <li>{{ t('Photos : envoyées à Anthropic seulement si tu as une clé et demandes leur lecture.') }}</li>
        <li>{{ t('Chaque clé n’est envoyée qu’à son propre service.') }}</li>
        <li>{{ t('Les images viennent de ces services, qui voient ton adresse IP (comme tout site).') }}</li>
        <li>
          {{ t('Sites de vente et services en ligne : ouverts seulement quand tu touches un lien.') }}
        </li>
        <li v-if="!isNativeApp()">{{ t('Hébergement : GitHub Pages, qui voit ton adresse IP au chargement.') }}</li>
      </ul>
      <p>
        <a :href="PRIVACY_URL" target="_blank" rel="noopener">{{ t('Politique de confidentialité') }}</a>
      </p>
      <button v-if="demo.consent || demo.keyConsent" class="btn" type="button" @click="withdrawConsent">
        {{ t('Ne plus envoyer mes photos à Claude') }}
      </button>
    </section>

    <section class="card stack">
      <h2>{{ t('Sources des données') }}</h2>
      <ul class="plain sources">
        <li v-for="s in SOURCES" :key="s.name">
          <a :href="s.url" target="_blank" rel="noopener"
            ><strong>{{ s.name }}</strong> ↗</a
          >
          <img v-if="s.logo" :src="s.logo" :alt="s.name" class="logo" :class="{ light: s.light }" />
          <span class="small muted"> — {{ t(s.note) }}</span>
        </li>
      </ul>
    </section>

    <SupportCard />

    <p class="small muted center">{{ t('MediaMwa · version') }} {{ APP_VERSION }}</p>
  </main>
</template>

<style scoped>
.card p,
.card ul {
  margin: 0;
}
.card ul:not(.plain) {
  padding-left: 18px;
}
.logo {
  height: 14px;
  margin-left: 6px;
  vertical-align: middle;
}
/* Fond clair : le logo Google reste lisible en thème sombre, sans être modifié. */
.logo.light {
  height: 24px;
  background: #fff;
  border-radius: 4px;
  padding: 1px 3px;
}
.sources {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
</style>
