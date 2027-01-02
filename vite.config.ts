/// <reference types="vitest/config" />
import vue from '@vitejs/plugin-vue'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Numéro de version : version_majeure.AAMMJJ.hhmm (heure de Paris au moment de la construction),
 * ex. 1.261118.1432. La version majeure vient de package.json (à augmenter pour les grands changements).
 */
function appVersion(date = new Date()): string {
  const major = String(JSON.parse(readFileSync('package.json', 'utf8')).version ?? '1').split('.')[0]
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      year: '2-digit',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  )
  return `${major}.${parts.year}${parts.month}${parts.day}.${parts.hour}${parts.minute}`
}

/**
 * Appli Android (npm run build:native) : numéro de version pour Google Play, lu par android/app/build.gradle.
 * versionCode = minutes écoulées depuis le 1/1/2026 (toujours croissant, une construction par minute au plus).
 */
function androidVersion(date = new Date()): { name: string; code: number } {
  return { name: appVersion(date), code: Math.floor((date.getTime() - Date.UTC(2026, 0, 1)) / 60_000) }
}

/**
 * Barre de gestes du téléphone (Android), sous les onglets : Chrome la peint avec le theme_color du manifeste, la page ne
 * peut pas la changer. D'où un manifeste par mode choisi dans les Réglages, identique au principal sauf ces deux couleurs ;
 * la page désigne le bon (index.html et services/appearance.ts). Chacun existe aussi pour les téléphones, gardés debout
 * (« telephone ») : l'orientation du manifeste vaut pour tout appareil, et Chrome refuse de la bloquer par un script.
 */
const MANIFEST_COLORS = { clair: '#ffffff', sombre: '#0c0c0f' }

function writeThemeManifests(dir: string) {
  const main = JSON.parse(readFileSync(join(dir, 'manifest.webmanifest'), 'utf8'))
  const write = (suffix: string, changes: object) =>
    writeFileSync(join(dir, `manifest${suffix}.webmanifest`), JSON.stringify({ ...main, ...changes }))
  const phone = { orientation: 'portrait' }
  write('-telephone', phone)
  for (const [mode, color] of Object.entries(MANIFEST_COLORS)) {
    const colors = { theme_color: color, background_color: color }
    write(`-${mode}`, colors)
    write(`-telephone-${mode}`, { ...colors, ...phone })
  }
}

// Configuration de Vite (l'outil qui lance l'appli en développement et la "construit" pour la mise en ligne).
// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // L'appli est servie à la racine de notysarkh.github.io (BASE_PATH reste possible pour un sous-dossier).
  base: process.env.BASE_PATH ?? '/',

  // Numéro de version affiché dans les Réglages.
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },

  plugins: [
    vue(),
    mode === 'native' && {
      name: 'mediamwa-android-version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'app-version.json', source: JSON.stringify(androidVersion()) })
      },
    },

    mode !== 'native' && {
      name: 'mediamwa-theme-manifests',
      // Avant le service worker, qui garde aussi ces fichiers.
      writeBundle: (options: { dir?: string }) => writeThemeManifests(options.dir ?? 'dist'),
    },

    // Mode « phone » (npm run dev:phone) : HTTPS avec un certificat auto-signé,
    // indispensable pour que le téléphone accepte d'ouvrir la caméra.
    ...(mode === 'phone' ? [basicSsl()] : []),

    // Transforme le site en application installable qui fonctionne hors ligne.
    VitePWA({
      // Appli Capacitor (npm run build:native) : le code est dans l'appli, pas de service worker.
      disable: mode === 'native',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg'],
      manifest: {
        name: 'MediaMwa',
        short_name: 'MediaMwa',
        // Une seule description possible pour l'appli installée : en anglais et en français (diffusion publique).
        description:
          'Scan, identify and shelve your music, books, movies and games. Scanne, identifie et range tes disques, livres, films et jeux.',
        lang: 'en',
        // La même appli, quel que soit le manifeste (clair, sombre ou celui-ci).
        id: '/',
        // Manifeste du mode Auto : pas de theme_color, la barre de gestes suit alors le téléphone (30/12/2026).
        // « undefined » est voulu : sans cette ligne, vite-plugin-pwa met son vert par défaut.
        theme_color: undefined,
        // Fond de l'écran d'ouverture : celui de l'appli en clair.
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        // « Partager > MediaMwa » depuis WhatsApp, Fichiers… : la collection d'un proche (fichier .json) arrive
        // dans l'appli installée, sur la page « Collection partagée » (voir runtimeCaching plus bas).
        share_target: {
          action: 'recevoir-partage',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { files: [{ name: 'fichier', accept: ['application/json', '.json', 'text/plain', '.txt', 'application/octet-stream'] }] },
        },
        // Appui long sur l'icône de l'appli installée (2.0, lot C) : Scanner, Brocante, Chercher dans tout.
        // Les mêmes raccourcis existent dans l'appli Android (android/app/src/main/res/xml/shortcuts.xml).
        shortcuts: [
          { name: 'Scanner', url: './#/scan', icons: [{ src: 'shortcut-scan.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Brocante', url: './#/brocante', icons: [{ src: 'shortcut-brocante.png', sizes: '192x192', type: 'image/png' }] },
          {
            name: 'Chercher',
            short_name: 'Chercher',
            url: './#/?chercher=1',
            icons: [{ src: 'shortcut-search.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'monochrome-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'monochrome' },
        ],
      },
      workbox: {
        // Tout le code de l'appli (y compris le moteur de scan .wasm) est gardé pour le mode hors ligne.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,wasm,webmanifest,woff2}'],
        // Ancienne adresse (/trieur-cd/) et politique de confidentialité : servies à part, hors de l'appli.
        // Lecture de photos par Anthropic (SDK, zod : ≈ 180 Ko compressés) : téléchargée seulement
        // la première fois qu'on s'en sert (elle demande internet de toute façon), pas à l'installation.
        globIgnores: [
          'trieur-cd/**',
          'confidentialite.html',
          'assets/sdk-*.js',
          'assets/zod-*.js',
          'assets/json-schema-processors-*.js',
          // Lecteur de PDF (≈ 550 Ko compressés) : seulement au premier PDF importé.
          'assets/pdf-*.js',
          'assets/pdf.worker*.js',
          'assets/{jbig2,openjpeg,qcms_bg}-*.wasm',
        ],
        navigateFallbackDenylist: [/^\/trieur-cd\//, /^\/confidentialite\.html/, /^\/\.well-known\//],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            // Fichier reçu par « Partager > MediaMwa » : gardé un instant, puis ouvert par la page « Collection partagée ».
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.endsWith('/recevoir-partage'),
            method: 'POST',
            handler: async ({ request }) => {
              const form = await request.formData()
              const file = form.get('fichier')
              if (file && typeof file !== 'string') {
                // (caches : API du service worker, inconnue des types de ce fichier de configuration.)
                const store = (
                  globalThis as unknown as { caches: { open(n: string): Promise<{ put(k: string, r: Response): Promise<void> }> } }
                ).caches
                const cache = await store.open('partage-recu')
                await cache.put('/partage-recu', new Response(file))
              }
              return Response.redirect('/#/partage?recu=1', 303)
            },
          },
          {
            // Lecture de photos et de PDF : gardée après le premier usage (noms de fichiers uniques par version).
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/(sdk|zod|json-schema-processors|pdf|pdf\.worker\.min)-[\w-]+\.js$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'lecture-photos',
              expiration: { maxEntries: 20 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Les pochettes sont mises de côté au fur et à mesure pour rester visibles hors ligne.
            urlPattern: ({ url }) =>
              url.hostname === 'coverartarchive.org' ||
              url.hostname.endsWith('.archive.org') ||
              url.hostname === 'i.discogs.com' ||
              // Couvertures de livres (v2)
              url.hostname === 'covers.openlibrary.org' ||
              url.hostname === 'image.tmdb.org' ||
              url.hostname === 'media.rawg.io' ||
              (url.hostname === 'catalogue.bnf.fr' && url.pathname === '/couverture'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'pochettes',
              // Stockage plein : ce cache est vidé en premier (les pochettes se rechargent), plutôt que de bloquer
              // l'enregistrement de la collection ou la mise à jour de l'appli. Les images d'autres sites (réponses
              // « opaques ») comptent beaucoup plus que leur vraie taille dans le quota de Chrome.
              expiration: { maxEntries: 3000, maxAgeSeconds: 60 * 60 * 24 * 365, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],

  test: {
    environment: 'node',
    setupFiles: ['src/test-setup.ts'],
  },
}))
