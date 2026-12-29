import { expect, fill, item, setSetting, test } from './app.ts'

// « Scanner une étagère » (29/12/2026) : rien n'est effacé ni ajouté à la collection sans un geste clair.

const CODE = '3259130172423'
const at = (level: number, position: number) => ({ furnitureId: 'TEST', slotId: `TEST:${level}-1-1-1`, position })
const SHELF = {
  id: 'TEST',
  name: 'Tiroirs TEST',
  model: 'test',
  levels: 3,
  columns: 1,
  innerWidthCm: 40,
  innerHeightCm: 30,
  depthCm: 25,
  depthRows: 1,
  layers: 1,
  reserved: [],
  freeShelving: true,
}

test.beforeEach(async ({ page }) => {
  await setSetting(page, 'furniture', [SHELF])
  await fill(page, [
    item('a', 'TEST Un', { media: 'jeu', location: at(1, 1) }),
    item('b', 'TEST Deux', { media: 'jeu', location: at(1, 2) }),
    item('c', 'TEST Trois', { media: 'jeu', barcode: CODE, location: at(2, 1) }),
  ])
})

test('ajouter à la suite : rien n’est effacé, le déplacement se défait, et le retour mène à la liste', async ({ page }) => {
  await page.goto('/#/scan')
  await page.getByRole('link', { name: 'Scanner une étagère' }).click()
  await expect(page.locator('.universe')).toHaveCount(0)
  await page.getByRole('link', { name: /Niveau 1/ }).click()
  await expect(page.getByRole('heading', { name: 'Tiroirs TEST · niveau 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Ajouter à la suite' }).click()
  await expect(page.locator('.lines li')).toHaveCount(2)
  await expect(page.getByLabel(/l’ajouter dans/)).toHaveValue('jeu')
  await page.getByRole('textbox', { name: 'Code-barres' }).fill(CODE)
  await page.getByRole('button', { name: 'Noter sur ce niveau' }).click()
  await expect(page.locator('ol.lines li')).toHaveCount(3)
  await page.getByRole('button', { name: 'Terminer ce niveau' }).click()
  await page.getByRole('button', { name: 'Remettre TEST Trois où il était' }).click()
  await expect(page.locator('ol.lines li')).toHaveCount(2)
  await page.getByRole('button', { name: 'Un autre niveau' }).click()
  await expect(page.getByRole('link', { name: /Niveau 2/ })).toContainText('1 objet')
  await expect(page.locator('.back')).toContainText('Scanner')
})

test('code inconnu : il attend, la collection ne change pas', async ({ page }) => {
  await page.goto('/#/rangement/sur-place?meuble=TEST&niveau=1')
  await page.getByRole('button', { name: 'Ajouter à la suite' }).click()
  await page.getByRole('textbox', { name: 'Code-barres' }).fill('5030917298998')
  await page.getByRole('button', { name: 'Noter sur ce niveau' }).click()
  await expect(page.locator('ol.lines li')).toHaveCount(3)
  await page.getByRole('button', { name: 'Terminer ce niveau' }).click()
  await expect(page.getByText('1 à valider')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Choisir dans le Scanner (1)' })).toBeVisible()
  await page.goto('/#/collection')
  await expect(page.locator('.page')).not.toContainText('5030917298998')
})

test('tout rescanner s’annule, même après avoir rouvert l’appli', async ({ page }) => {
  page.on('dialog', (d) => void d.accept())
  await page.goto('/#/rangement/sur-place?meuble=TEST&niveau=1')
  await page.getByRole('button', { name: 'Tout rescanner' }).click()
  await expect(page.getByText('Rien de scanné ici')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Annuler : remettre comme avant' }).click()
  await expect(page.locator('ol.lines li')).toHaveCount(2)
})

test('la fiche ouvre le bon niveau', async ({ page }) => {
  await page.goto('/#/cd/c')
  await page.getByRole('link', { name: 'Voir ce niveau' }).click()
  await expect(page.getByRole('heading', { name: 'Tiroirs TEST · niveau 2' })).toBeVisible()
})
