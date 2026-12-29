import { expect, fill, item, test } from './app.ts'

// Le bandeau du haut : la flèche de retour des écrans secondaires, et l'aide propre à chaque écran.

const back = (page: import('@playwright/test').Page) => page.locator('.universe-bar').getByRole('link', { name: /^Retour :/ })

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost)/, (r) => r.abort())
})

test('la flèche ramène à l’écran d’où l’on vient', async ({ page }) => {
  await page.goto('/#/scan')
  await expect(back(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Importer une liste' }).click()
  await expect(back(page)).toHaveText(/Scanner/)
  await back(page).click()
  await expect(page).toHaveURL(/#\/scan$/)

  // Même écran, ouvert depuis les Réglages : la flèche le sait.
  await page.goto('/#/reglages')
  await page.locator('summary', { hasText: 'Sauvegarde et export' }).click()
  await page.getByRole('link', { name: 'Importer une liste' }).click()
  await expect(back(page)).toHaveText(/Réglages/)
})

test('ouvert directement, un écran secondaire a quand même sa flèche', async ({ page }) => {
  await page.goto('/#/rangement/meubles')
  await expect(back(page)).toHaveText(/Rangement/)
  await back(page).click()
  await expect(page).toHaveURL(/#\/rangement$/)
})

for (const [path, title] of [
  ['statistiques', 'Statistiques : mode d’emploi'],
  ['prets', 'Prêtés : mode d’emploi'],
  ['partager', 'Partager : mode d’emploi'],
  ['reglages', 'Réglages : mode d’emploi'],
]) {
  test(`aide de ${path} : la sienne, et le tuto général derrière`, async ({ page }) => {
    await page.goto(`/#/${path}`)
    await page.getByRole('button', { name: 'Aide de cet écran' }).click()
    const dialog = page.locator('dialog[open]')
    await expect(dialog.getByRole('heading')).toHaveText(title)
    await dialog.getByRole('button', { name: 'Mode d’emploi de MediaMwa' }).click()
    await expect(page.getByRole('dialog', { name: 'Comment marche MediaMwa' })).toBeVisible()
  })
}

test('à remplir : une seule ligne pour toutes les clés, et pas de code demandé pour un vieux livre', async ({ page }) => {
  await fill(page, [
    item('f', 'TEST Film', { media: 'video', barcode: '3259130172423' }),
    item('j', 'TEST Jeu', { media: 'jeu', barcode: '9782070360024' }),
    item('v', 'TEST Vieux livre', { media: 'livre', year: 1769, barcode: undefined }),
  ])
  await page.goto('/#/completer-fiches')
  await expect(page.getByRole('link', { name: /Clés gratuites à ajouter : TMDB, OMDb, RAWG/ })).toHaveCount(1)
  await expect(page.locator('details.info', { hasText: 'Code-barres' })).toHaveCount(0)
})

test('scanner : le lecteur de photos et le son se règlent dans Réglages, plus sous les boutons', async ({ page }) => {
  await page.goto('/#/scan')
  await expect(page.getByRole('link', { name: 'Importer une liste' })).toBeVisible()
  await expect(page.getByText(/Photos lues par|Son :/)).toHaveCount(0)
  await page.goto('/#/reglages?ouvrir=lecture')
  await expect(page.getByLabel('Son à chaque code lu')).toBeInViewport()
  await expect(page.getByRole('radiogroup', { name: 'Qui lit les photos' })).toBeVisible()
  await expect(page.getByText('« Où le ranger » : voisins affichés')).toBeHidden()
})
