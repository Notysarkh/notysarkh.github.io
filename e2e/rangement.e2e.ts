import { expect, fill, item, setSetting, test } from './app.ts'

// L'onglet Rangement (revue du 30/12/2026) : un seul bouton noir, celui de la situation.

const PIECE = {
  id: 'TEST',
  name: 'Meuble TEST',
  model: 'test',
  levels: 3,
  columns: 1,
  innerWidthCm: 40,
  innerHeightCm: 14,
  depthCm: 15,
  depthRows: 1,
  layers: 1,
  reserved: [],
}
const primary = 'main .btn-primary'

test('un nouveau dans un meuble déjà rangé : il se range sans toucher au reste, et s’annule', async ({ page }) => {
  await setSetting(page, 'furniture', [PIECE])
  await fill(page, [item('a', 'TEST Aaa', { artistSort: 'Aaa' }), item('c', 'TEST Ccc', { artistSort: 'Ccc' })])
  await page.goto('/#/rangement')
  await expect(page.locator(primary)).toHaveText('Proposer les places')
  await page.locator(primary).click()
  await expect(page.getByRole('heading', { name: '2 disques à ranger' })).toBeVisible()
  await expect(page.locator(primary)).toHaveText('Ranger en scannant')
  const at = (n: number) => ({ location: { furnitureId: 'TEST', slotId: 'TEST:1-1-1-1', position: n }, shelvedAt: 1 })
  await fill(page, [
    item('a', 'TEST Aaa', { artistSort: 'Aaa', ...at(1) }),
    item('b', 'TEST Bbb', { artistSort: 'Bbb' }),
    item('c', 'TEST Ccc', { artistSort: 'Ccc', ...at(2) }),
  ])
  await page.goto('/#/rangement')
  await expect(page.getByRole('heading', { name: '1 nouveau à ranger' })).toBeVisible()
  await expect(page.locator(primary)).toHaveText('Ranger en scannant')
  await page.getByRole('button', { name: 'Rangé : TEST Bbb' }).click()
  await expect(page.getByText('3 disques : tout est rangé')).toBeVisible()
  await expect(page.locator(primary)).toHaveCount(0)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('heading', { name: '1 nouveau à ranger' })).toBeVisible()
})

test('un meuble déjà rangé seulement : ni calcul, ni fausse alerte de place', async ({ page }) => {
  await setSetting(page, 'furniture', [{ ...PIECE, freeShelving: true }])
  await fill(page, [item('a', 'TEST Aaa')])
  await page.goto('/#/rangement')
  await expect(page.locator(primary)).toHaveText('Scanner une étagère')
  await expect(page.getByText('1 disque sans place')).toBeVisible()
  await expect(page.locator('main').getByText(/Il manque de la place|Proposer les places|Tout réorganiser/)).toHaveCount(0)
})
