import type { Page } from '@playwright/test'
import { expect, setSetting, test } from './app.ts'

// « Par titre » : le titre d'abord ; la photo et la saisie à la main viennent ensuite.

const cors = { 'access-control-allow-origin': '*' }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

/** RAWG simulé : le jeu existe, mais pas sur la console demandée. */
async function games(page: Page) {
  await page.route('https://api.rawg.io/**', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/platforms')) {
      return route.fulfill({ headers: cors, json: { results: [{ id: 7, name: 'Nintendo Switch', slug: 'nintendo-switch' }] } })
    }
    const found = [{ id: 1, name: 'TEST Jeu', released: '1998-01-01', genres: [], platforms: [{ platform: { slug: 'playstation1' } }] }]
    return route.fulfill({ headers: cors, json: { results: url.searchParams.has('platforms') ? [] : found } })
  })
  await setSetting(page, 'rawgKey', 'local-test-placeholder')
  await setSetting(page, 'lastMedia', 'jeu')
  await setSetting(page, 'platformsSetupDone', 1)
  await setSetting(page, 'scanPlatform', 'switch')
}

test('jeu introuvable sur la console du Scanner : un appui cherche sur toutes', async ({ page }) => {
  await games(page)
  await page.goto('/#/ajouter')
  await expect(page.getByLabel('Console')).toHaveValue('switch')
  await page.getByLabel('Titre du jeu').fill('TEST Jeu')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Aucun résultat.')).toBeVisible()
  await page.getByRole('button', { name: 'Chercher sur toutes les consoles' }).click()
  await expect(page.locator('.result')).toHaveCount(1)
  await expect(page.getByLabel('Console')).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Pas dans la liste : saisir à la main' })).toBeVisible()
})

test('la photo s’ajoute sur la fiche, et elle est enregistrée avec', async ({ page }) => {
  await setSetting(page, 'lastMedia', 'livre')
  await page.goto('/#/ajouter')
  await expect(page.getByRole('button', { name: 'Prendre une photo' })).toHaveCount(0)
  await page.getByLabel('Titre').fill('TEST Livre')
  await page.getByLabel('Auteur').fill('Autrice TEST')
  await page.getByRole('button', { name: 'Saisir à la main' }).click()
  await page.getByRole('button', { name: 'Ajouter ma photo' }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG })
  await expect(page.getByRole('button', { name: 'Changer ma photo' })).toBeVisible()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('heading', { name: 'TEST Livre' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Changer ma photo' })).toBeVisible()
})
