import type { Page } from '@playwright/test'
import { expect, fill, item, savedSetting, setSetting, test, titles } from './app.ts'

// Premier lancement : un nouvel utilisateur ne reste jamais bloqué, et retrouve toujours ce qu'il vient d'ajouter.

const headers = { 'access-control-allow-origin': '*' }

/** Les bases répondent « inconnu », sauf la BnF pour le film et Open Library pour le livre. */
async function catalogues(page: Page) {
  const film =
    '<srw:numberOfRecords>1</srw:numberOfRecords><srw:record><mxc:record><mxc:leader>00000cgm a22000003  450 </mxc:leader>' +
    '<mxc:datafield tag="200" ind1="1" ind2=" "><mxc:subfield code="a">TEST Le Film</mxc:subfield></mxc:datafield>' +
    '<mxc:datafield tag="215" ind1=" " ind2=" "><mxc:subfield code="a">1 DVD vidéo</mxc:subfield></mxc:datafield></mxc:record></srw:record>'
  await page.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ headers, json: {} }))
  await page.route('https://catalogue.bnf.fr/**', (r) =>
    r.fulfill({
      headers,
      contentType: 'text/xml',
      body: r.request().url().includes('3259130172423') ? film : '<srw:numberOfRecords>0</srw:numberOfRecords>',
    }),
  )
  await page.route('https://musicbrainz.org/**', (r) => r.fulfill({ headers, json: { releases: [], 'release-groups': [] } }))
  await page.route('https://openlibrary.org/**', (r) =>
    r.fulfill({
      headers,
      json: r.request().url().includes('9782070368228')
        ? { 'ISBN:9782070368228': { title: 'TEST Le Phare', authors: [{ name: 'Auteur TEST' }], publish_date: '1998' } }
        : {},
    }),
  )
}
async function scan(page: Page, code: string) {
  await page.goto('/#/scan')
  await page.getByPlaceholder('Code-barres').fill(code)
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
}

test('un livre scanné depuis Musique se retrouve : la Collection dit où il est', async ({ page }) => {
  await catalogues(page)
  await scan(page, '9782070368228')
  await page.getByRole('button', { name: /Ajouter 1 à ma collection/ }).click()
  await page.getByRole('link', { name: 'Collection', exact: true }).click()
  await expect(page.getByText('Aucun disque pour l’instant.')).toBeVisible()
  await page.getByRole('button', { name: 'Voir mes livres (1)' }).click()
  await expect(titles(page)).toHaveText(['TEST Le Phare'])
})

test('un DVD scanné depuis Musique : un appui le cherche dans les films', async ({ page }) => {
  await catalogues(page)
  await scan(page, '3259130172423')
  await expect(page.getByText('Ce n’est pas un disque ?')).toBeVisible()
  await page.getByRole('group', { name: 'Autre univers' }).getByRole('button', { name: 'Films' }).click()
  await expect(page.locator('li.item')).toContainText('TEST Le Film')
  await expect(page.getByText('Ce n’est pas un disque ?')).toHaveCount(0)
  await page.getByRole('button', { name: /Ajouter 1 à ma collection/ }).click()
  await page.getByRole('link', { name: 'Collection', exact: true }).click()
  await page.getByRole('button', { name: 'Voir mes films (1)' }).click()
  await expect(titles(page)).toHaveText(['TEST Le Film'])
})

test('jeux vidéo : « Plus tard » passe le choix des consoles, sans en supposer aucune', async ({ page }) => {
  await page.getByRole('button', { name: 'Jeux vidéo' }).click()
  await expect(page.getByText('Quelles consoles as-tu ?')).toBeVisible()
  await page.getByRole('button', { name: 'Plus tard' }).click()
  await expect(page.getByRole('link', { name: /Scanner mes premiers jeux/ })).toBeVisible()
  await page.goto('/#/scan')
  await expect(page.getByLabel('Console').first()).toBeVisible()
  await expect(page.locator('optgroup[label="Mes consoles"]')).toHaveCount(0)
})

const card = (page: Page) => page.getByRole('region', { name: 'Premiers pas' })
/** La Brocante a sa propre barre du bas : « Retour » ramène à l'accueil. */
const home = (page: Page) =>
  page
    .locator('.tabbar')
    .getByRole('link', { name: /^(Accueil|Retour)$/ })
    .click()

test('premiers pas : chaque étape se coche seule, la carte part une fois finie, le mode d’emploi la remontre', async ({ page }) => {
  await catalogues(page)
  await expect(card(page)).toContainText('0 / 4')
  await expect(card(page).getByRole('link', { name: 'Importer une liste' })).toBeVisible()

  await card(page).getByRole('link', { name: 'Ajouter un premier objet' }).click()
  await page.getByPlaceholder('Code-barres').fill('9782070368228')
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
  await page.getByRole('button', { name: /Ajouter 1 à ma collection/ }).click()
  await home(page)
  await expect(card(page)).toContainText('1 / 4')
  await expect(card(page).getByRole('link', { name: 'Importer une liste' })).toHaveCount(0)

  await card(page).getByRole('link', { name: 'Vérifier un objet en brocante' }).click()
  await page.getByRole('textbox', { name: 'Code-barres' }).fill('9782070368228')
  await page.getByRole('textbox', { name: 'Code-barres' }).press('Enter')
  await expect(page.getByText('TEST Le Phare').first()).toBeVisible()
  await home(page)
  await expect(card(page)).toContainText('2 / 4')

  await card(page).getByRole('link', { name: 'Protéger ma collection' }).click()
  await page.getByRole('button', { name: 'Faire une sauvegarde' }).first().click()
  await expect(page.getByText(/téléchargé/)).toBeVisible()
  await home(page)
  await expect(card(page)).toContainText('3 / 4')

  await setSetting(page, 'furniture', [
    {
      id: 'm',
      name: 'TEST Meuble',
      media: 'cd',
      levels: 5,
      columns: 1,
      innerWidthCm: 76,
      innerHeightCm: 35,
      depthCm: 28,
      depthRows: 1,
      layers: 1,
      reserved: [],
    },
  ])
  await expect(card(page)).toContainText('4 / 4')
  await page.getByRole('link', { name: 'Brocante', exact: true }).click()
  // L'accueil n'est quitté qu'une fois la Brocante chargée : revenir avant, c'est ne pas l'avoir quitté.
  await expect(page).toHaveURL(/brocante/)
  await home(page)
  await expect(page.getByRole('button', { name: /^Livres/ })).toBeVisible()
  await expect(card(page)).toHaveCount(0)

  await page.getByRole('link', { name: 'Brocante', exact: true }).click()
  await page.locator('.help-btn').click()
  await page.getByRole('button', { name: /mode d’emploi/i }).click()
  await page.getByRole('button', { name: 'Premiers pas' }).click()
  await expect(card(page)).toContainText('4 / 4')
})

test('premiers pas : fermée, la carte ne revient pas', async ({ page }) => {
  await card(page).getByRole('button', { name: 'Fermer' }).click()
  await savedSetting(page, 'firstSteps', 2)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Musique' })).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})

test('premiers pas : jamais pour qui a déjà une collection', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un')])
  await expect(card(page)).toBeVisible()
  // Comme un appareil d'avant cette version : rien n'est encore décidé.
  await setSetting(page, 'firstSteps', 0)
  await expect(page.getByRole('button', { name: 'Musique, 1 disque' })).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})

test('bienvenue : une sauvegarde se vérifie, puis se reprend', async ({ page }) => {
  await page.getByRole('link', { name: 'J’ai une sauvegarde' }).click()
  // L'ancienne appli dans Chrome ne concerne que l'appli Android.
  await expect(page.getByRole('button', { name: 'J’ai un fichier de sauvegarde' })).toBeVisible()
  await expect(page.getByText(/ancienne appli/)).toHaveCount(0)
  await page.locator('input[type=file]').setInputFiles({
    name: 'sauvegarde.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'trieur-cd', version: 1, cds: [item('a', 'TEST Un')] })),
  })
  await page.getByRole('button', { name: 'Valider et importer' }).click()
  await page.getByRole('link', { name: 'Voir ma collection' }).click()
  await expect(page.getByRole('button', { name: 'Musique, 1 disque' })).toBeVisible()
})
