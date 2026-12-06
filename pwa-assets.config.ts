import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// Icônes de l'appli (npm run icons), à partir de public/icon.svg.
// Icône « maskable » (Android, Google Play) : fond bleu nuit jusqu'aux bords, sans marge blanche,
// pour que l'icône ronde ou en goutte du téléphone soit entièrement remplie. Le disque reste dans la zone sûre.
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, padding: 0, resizeOptions: { background: '#1d2740' } },
    // Icône iPhone : même fond bleu nuit jusqu'aux bords (au lieu d'un cadre blanc).
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { background: '#1d2740' } },
  },
  images: ['public/icon.svg'],
})
