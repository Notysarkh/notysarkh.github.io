import type { Page } from '@playwright/test'
import { expect, fill, item, setSetting, test, titles } from './app.ts'

// « Par titre » : cocher plusieurs résultats d'une recherche et les ajouter d'un coup.

const cors = { 'access-control-allow-origin': '*' }
const NAMES = ['TEST Premier album au titre assez long pour deux lignes', 'TEST Deuxième', 'TEST Troisième']

async function musicSearch(page: Page) {
  await page.route('https://musicbrainz.org/**', (route) => {
    const groups = NAMES.map((title, i) => ({
      id: `rg${i}`,
      title,
      'first-release-date': `202${i}-01-01`,
      'primary-type': 'Album',
      'artist-credit': [{ name: 'Artiste TEST', artist: { id: 'a1', name: 'Artiste TEST', 'sort-name': 'Artiste TEST' } }],
    }))
    const id = /release-group\/(rg\d)/.exec(route.request().url())?.[1]
    return route.fulfill({ headers: cors, json: id ? groups.find((g) => g.id === id) : { 'release-groups': groups } })
  })
}
async function search(page: Page) {
  await page.goto('/#/ajouter')
  await page.getByLabel('Artiste').first().fill('Artiste TEST')
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click()
  await expect(page.locator('.result')).toHaveCount(3)
}

test('cocher deux albums et les ajouter : la liste reste, « Annuler » les retire', async ({ page }) => {
  await fill(page, [item('a', 'TEST Troisième')])
  await musicSearch(page)
  await search(page)
  await expect(page.getByText('Déjà dans ta collection')).toHaveCount(1)
  await expect(page.getByRole('button', { name: /✓ Ajouter/ })).toHaveCount(0)
  await page.getByRole('checkbox', { name: NAMES[0] }).check()
  await page.getByRole('checkbox', { name: NAMES[1] }).check()
  await page.getByRole('button', { name: '✓ Ajouter 2 disques' }).click()
  await expect(page.getByText('2 fiches ajoutées.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Déjà dans ta collection')).toHaveCount(3)
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByText('Déjà dans ta collection')).toHaveCount(1)
})

test('un seul album : un appui ouvre sa fiche, et Retour rend la liste', async ({ page }) => {
  await musicSearch(page)
  await search(page)
  await page.getByRole('checkbox', { name: NAMES[1] }).check()
  await page.locator('.result').nth(2).click()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('heading', { name: NAMES[2] })).toBeVisible()
  await page.goBack()
  await expect(page.locator('.result')).toHaveCount(3)
  await expect(page.getByLabel('Artiste').first()).toHaveValue('Artiste TEST')
  await expect(page.getByRole('checkbox', { name: NAMES[1] })).toBeChecked()
  await expect(page.getByText('Déjà dans ta collection')).toHaveCount(1)
})

test('numérique pour toute la sélection', async ({ page }) => {
  await musicSearch(page)
  await search(page)
  await page.getByRole('checkbox', { name: NAMES[0] }).check()
  await page.getByRole('checkbox', { name: NAMES[2] }).check()
  await page.getByRole('radio', { name: 'Numérique' }).click()
  await expect(page.getByLabel('Support')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Choisis un service' })).toBeDisabled()
  await page.getByRole('button', { name: 'Qobuz' }).click()
  await page.getByRole('button', { name: 'Ajouter 2 fiches' }).click()
  await expect(page.getByText('2 fiches ajoutées.')).toBeVisible({ timeout: 15_000 })
  await page.goto('/#/collection')
  await expect(titles(page)).toHaveCount(2)
  await expect(page.locator('.cd-list').getByText('Qobuz')).toHaveCount(2)
})

test('jeton Discogs refusé : le message mène aux Réglages', async ({ page }) => {
  await setSetting(page, 'discogsToken', 'local-test-placeholder')
  await musicSearch(page)
  await page.route('https://api.discogs.com/**', (route) => route.fulfill({ status: 401, headers: cors, json: {} }))
  await search(page)
  await expect(page.getByText('Discogs refuse ton jeton.')).toBeVisible()
  await page.getByRole('link', { name: 'Vérifier le jeton →' }).click()
  await expect(page).toHaveURL(/reglages/)
})
