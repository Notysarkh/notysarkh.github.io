/// <reference types="vitest/config" />
import vue from '@vitejs/plugin-vue'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'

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
 * js-clipper (utilisé par la lecture sans clé) contient des caractères Latin-1 dans un commentaire :
 * Rolldown exige de l'UTF-8, on relit donc ce fichier en Latin-1. Sert à la construction ET au serveur de dev
 * (pré-regroupement des dépendances, qui n'utilise pas les plugins Vite).
 */
const latin1Clipper = {
  name: 'latin1-js-clipper',
  load(id: string) {
    if (/node_modules[\\/]js-clipper[\\/]clipper\.js$/.test(id)) return readFileSync(id, 'latin1')
  },
}

/**
 * Lecture sans clé (OCR local) : les modèles PP-OCRv5 (Apache 2.0) viennent du paquet npm
 * « pdfmarkdown-ppocrv5-models » ; ils sont servis sous /ocr/ (jamais copiés dans le dépôt).
 * Le dictionnaire commence par le caractère « vide » du modèle : on le retire, car la bibliothèque l'ajoute elle-même.
 */
function ocrModels(): Plugin {
  const dir = dirname(createRequire(import.meta.url).resolve('pdfmarkdown-ppocrv5-models/package.json'))
  const files: Record<string, () => Buffer | string> = {
    'det.ort': () => readFileSync(join(dir, 'detection/PP-OCRv5_mobile_det_infer.ort')),
    'rec.onnx': () => readFileSync(join(dir, 'recognition/PP-OCRv5_mobile_rec_infer.onnx')),
    'dict.txt': () => readFileSync(join(dir, 'recognition/ppocrv5_dict.txt'), 'utf8').split('\n').slice(1).join('\n'),
  }
  return {
    name: 'ocr-models',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split('?')[0].replace(/^.*\/ocr\//, '')
        if (!req.url?.includes('/ocr/') || !name || !files[name]) return next()
        res.setHeader('Content-Type', name.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/octet-stream')
        res.end(files[name]())
      })
    },
    load: latin1Clipper.load,
    generateBundle() {
      for (const [name, read] of Object.entries(files)) this.emitFile({ type: 'asset', fileName: `ocr/${name}`, source: read() })
    },
  }
}

// Configuration de Vite (l'outil qui lance l'appli en développement et la "construit" pour la mise en ligne).
// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  // L'appli est servie à la racine de notysarkh.github.io (BASE_PATH reste possible pour un sous-dossier).
  base: process.env.BASE_PATH ?? '/',

  // Numéro de version affiché dans les Réglages.
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },

  // Lecture sans clé : ONNX Runtime en version « wasm » seulement (pas WebGPU : 2 fois plus lourd).
  resolve: { alias: [{ find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/wasm' }] },

  optimizeDeps: { rolldownOptions: { plugins: [latin1Clipper] } },

  build: {
    rollupOptions: {
      output: {
        // Lecture sans clé : tout le moteur (OpenCV, ONNX Runtime…) dans un seul fichier, chargé au premier usage.
        manualChunks: (id: string) =>
          /node_modules\/(@gutenye|@techstark|onnxruntime-|js-clipper|clipper-lib)/.test(id) ? 'localOcrEngine' : undefined,
      },
    },
  },

  plugins: [
    vue(),
    ocrModels(),

    // Mode « phone » (npm run dev:phone) : HTTPS avec un certificat auto-signé,
    // indispensable pour que le téléphone accepte d'ouvrir la caméra.
    ...(mode === 'phone' ? [basicSsl()] : []),

    // Transforme le site en application installable qui fonctionne hors ligne.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg'],
      manifest: {
        name: 'Mediamwa',
        short_name: 'Mediamwa',
        // Une seule description possible pour l'appli installée : en anglais et en français (diffusion publique).
        description:
          'Scan, identify and shelve your music, books, movies and games. Scanne, identifie et range tes disques, livres, films et jeux.',
        lang: 'en',
        theme_color: '#1d2740',
        // Fond de l'écran d'ouverture : le même bleu nuit que l'icône.
        background_color: '#1d2740',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        // « Partager > Mediamwa » depuis WhatsApp, Fichiers… : la collection d'un proche (fichier .json) arrive
        // dans l'appli installée, sur la page « Collection partagée » (voir runtimeCaching plus bas).
        share_target: {
          action: 'recevoir-partage',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { files: [{ name: 'fichier', accept: ['application/json', '.json', 'text/plain', '.txt', 'application/octet-stream'] }] },
        },
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Tout le code de l'appli (y compris le moteur de scan .wasm) est gardé pour le mode hors ligne.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,wasm,webmanifest}'],
        // Ancienne adresse (/trieur-cd/) et politique de confidentialité : servies à part, hors de l'appli.
        // Lecture de photos par Anthropic (SDK, zod : ≈ 180 Ko compressés) : téléchargée seulement
        // la première fois qu'on s'en sert (elle demande internet de toute façon), pas à l'installation.
        // Lecture sans clé (moteur + modèles ≈ 25 Mo) : téléchargée elle aussi au premier usage seulement.
        globIgnores: [
          'trieur-cd/**',
          'confidentialite.html',
          'assets/sdk-*.js',
          'assets/zod-*.js',
          'assets/json-schema-processors-*.js',
          'ocr/**',
          'assets/ort-*.wasm',
          'assets/localOcrEngine-*.js',
        ],
        navigateFallbackDenylist: [/^\/trieur-cd\//, /^\/confidentialite\.html/, /^\/\.well-known\//],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            // Fichier reçu par « Partager > Mediamwa » : gardé un instant, puis ouvert par la page « Collection partagée ».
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
            // Lecture de photos : gardée après le premier usage (noms de fichiers uniques par version).
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/(sdk|zod|json-schema-processors)-[\w-]+\.js$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'lecture-photos',
              expiration: { maxEntries: 20 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Lecture sans clé : moteur et modèles gardés après le premier usage (hors ligne ensuite).
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin &&
              (/^\/ocr\//.test(url.pathname) || /^\/assets\/(ort-[\w-]+\.wasm|localOcrEngine-[\w-]+\.js)$/.test(url.pathname)),
            handler: 'CacheFirst',
            options: {
              cacheName: 'lecture-sans-cle',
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
