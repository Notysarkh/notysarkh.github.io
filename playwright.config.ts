import { defineConfig } from '@playwright/test'

// Tests à l'écran (npm run e2e) : l'appli construite est ouverte dans Chromium, au format téléphone.
// Chaque test part d'un navigateur neuf, donc d'une collection vide ; aucune vraie clé, aucun vrai site appelé.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  timeout: 20_000,
  // Chaque test a son propre navigateur : 4 à la fois, dans n'importe quel ordre.
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 412, height: 850 },
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
  },
  webServer: { command: 'npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI },
})
