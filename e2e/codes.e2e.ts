import type { Page } from '@playwright/test'
import { expect, fill, item, test } from './app.ts'

// Livres sans code-barres (liste importée) : l'ajouter depuis la fiche, ou l'un après l'autre depuis « À remplir ».

/** Open Library connaît un seul livre, « TEST Le Phare » ; les autres bases ne savent rien. */
async function library(page: Page) {
  const headers = { 'access-control-allow-origin': '*' }
  await page.route('https://catalogue.bnf.fr/**', (r) =>
    r.fulfill({ headers, contentType: 'text/xml', body: '<srw:searchRetrieveResponse xmlns:srw="http://www.loc.gov/zing/srw/"/>' }),
  )
  await page.route('https://openlibrary.org/**', (r) =>
    r.fulfill({
      headers,
      json: r.request().url().includes('9782070368228')
        ? {
            'ISBN:9782070368228': {
              title: 'TEST Le Phare',
              authors: [{ name: 'Auteur TEST' }],
              publish_date: '1998',
              number_of_pages: 212,
              publishers: [{ name: 'Éditions TEST' }],
            },
          }
        : r.request().url().includes('/search.json')
          ? { docs: [] }
          : {},
    }),
  )
  await page.route('https://www.googleapis.com/**', (r) => r.fulfill({ headers, json: { items: [] } }))
}
const book = (id: string, title: string, o = {}) =>
  item(id, title, { media: 'livre', bookKind: 'livre', artist: 'Auteur TEST', format: 'autre', ...o })

test('depuis la fiche : ISBN à 10 chiffres tapé, code écrit, infos proposées ; annuler retire le code', async ({ page }) => {
  await library(page)
  await fill(page, [book('a', 'TEST Le Phare', { noBarcode: true, year: 1990 })])
  await page.goto('/#/cd/a')
  await page.getByRole('button', { name: 'Ajouter le code-barres' }).click()
  const field = page.getByLabel('Code-barres', { exact: true })
  await field.fill('2070368221')
  await field.press('Enter')
  await expect(page.getByText(/semble faux/)).toBeVisible()
  await field.fill('2-07-036822-X')
  await field.press('Enter')
  await expect(page.getByRole('checkbox', { name: /Pages/ })).toBeChecked({ timeout: 15_000 })
  // L'année déjà écrite n'est pas remplacée d'office.
  await expect(page.getByRole('checkbox', { name: /Année/ })).not.toBeChecked()
  await expect(page.locator('.read-info')).toContainText('9782070368228')
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByText('9782070368228')).toHaveCount(0)
})

test('depuis « À remplir » : l’une après l’autre, code d’un autre livre signalé, « pas de code » et « passer »', async ({ page }) => {
  await library(page)
  await fill(page, [
    book('a', 'TEST Abeilles'),
    book('b', 'TEST Le Phare'),
    book('c', 'TEST Vieux livre'),
    book('d', 'TEST Zéro'),
    book('e', 'TEST Déjà', { barcode: '9780439023481' }),
  ])
  await page.goto('/#/completer-fiches')
  await page.locator('summary', { hasText: 'Code-barres' }).click()
  await page.getByRole('link', { name: 'Scanner un par un' }).click()
  const field = page.getByLabel('Code-barres', { exact: true })
  const title = page.locator('.item .title')
  await expect(title).toHaveText('TEST Abeilles')
  await field.fill('9780439023481')
  await field.press('Enter')
  await expect(page.getByText('Ce code est déjà sur une autre fiche :')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Un autre code' }).click()
  await field.fill('9782070368228')
  await field.press('Enter')
  await expect(page.getByText('Ce code correspond à :')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Un autre code' }).click()
  await page.getByRole('button', { name: 'Passer' }).click()
  await expect(title).toHaveText('TEST Le Phare')
  await field.fill('9782070368228')
  await field.press('Enter')
  await expect(title).toHaveText('TEST Vieux livre', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Pas de code' }).click()
  await expect(title).toHaveText('TEST Zéro')
  await page.getByRole('button', { name: 'Passer' }).click()
  await expect(page.getByText('1 code-barres ajouté.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reprendre les 2 fiches passées' })).toBeVisible()
  // Les cases vides se remplissent en arrière-plan.
  await expect(async () => {
    await page.goto('/#/')
    await page.goto('/#/cd/b')
    await expect(page.locator('.read-info')).toContainText('9782070368228', { timeout: 1000 })
    await expect(page.locator('.head-title')).toContainText('1998', { timeout: 1000 })
  }).toPass({ timeout: 15_000 })
})
