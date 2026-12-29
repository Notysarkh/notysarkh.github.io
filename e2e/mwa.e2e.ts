import { expect, fill, item, setSetting, test } from './app.ts'

// Mwa, la mascotte : le bon regard au bon moment, une seule à la fois, et le réglage du son.

const CODE = '3259130172423'

test('Brocante : seul le dernier objet vérifié porte la mascotte', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost)/, (r) => r.abort())
  await fill(page, [item('a', 'TEST Un', { barcode: CODE }), item('b', 'TEST Deux', { barcode: '9782070360024' })])
  await page.goto('/#/brocante')
  for (const code of [CODE, '9782070360024']) {
    await page.getByLabel('Code-barres').fill(code)
    await page.getByRole('button', { name: 'Je l’ai déjà ?' }).click()
  }
  await expect(page.locator('article')).toHaveCount(2)
  await expect(page.locator('article').getByText("Tu l'as déjà")).toHaveCount(2)
  await expect(page.locator('article .mwa')).toHaveCount(1)
  await expect(page.locator('article').first().locator('.mwa')).toHaveAttribute('data-face', 'wide')
})

test('scanner : contente pour un code ajouté, étonnée s’il y est déjà, perplexe s’il est faux', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost)/, (r) => r.abort())
  await page.goto('/#/scan')
  for (const [code, face] of [
    [CODE, 'happy'],
    [CODE, 'wide'],
    ['3259130172424', 'puzzled'],
  ]) {
    await page.getByPlaceholder('Code-barres').fill(code)
    await page.getByRole('button', { name: 'Chercher ce code' }).click()
    await expect(page.locator('p.notice .mwa')).toHaveAttribute('data-face', face)
  }
})

for (const [path, name] of [
  ['/#/brocante', 'Aide de cet écran'],
  ['/#/scan', 'Comment marche MediaMwa'],
]) {
  test(`aide de ${path} : la mascotte dépasse, tout le texte reste lisible`, async ({ page }) => {
    // Petit téléphone : l'aide doit défiler.
    await page.setViewportSize({ width: 360, height: 560 })
    await page.goto(path)
    await page.getByRole('button', { name }).click()
    const dialog = page.locator('dialog[open]')
    const peek = await dialog.locator('.mwa').boundingBox()
    expect(peek!.y).toBeGreaterThanOrEqual(0)
    const close = dialog.getByRole('button', { name: 'Fermer' }).last()
    await close.scrollIntoViewIfNeeded()
    await expect(close).toBeInViewport()
    // Un appui sur la mascotte, donc en dehors de la fenêtre, la ferme.
    await page.mouse.click(peek!.x + peek!.width / 2, peek!.y + 20)
    await expect(dialog).toHaveCount(0)
  })
}

test('réglages : la voix de Mwa se choisit et reste choisie', async ({ page }) => {
  await page.goto('/#/reglages?ouvrir=lecture')
  const sound = page.getByLabel('Son à chaque code lu')
  await expect(sound).toHaveValue('bip')
  await sound.selectOption('mwa')
  await page.reload()
  await expect(sound).toHaveValue('mwa')
})

test('réglages : qui avait coupé « Bip et vibration » garde le silence', async ({ page }) => {
  await page.goto('/#/')
  await setSetting(page, 'feedback', false)
  await page.goto('/#/reglages?ouvrir=lecture')
  await expect(page.getByLabel('Son à chaque code lu')).toHaveValue('aucun')
  await expect(page.getByLabel('Vibration à chaque code lu')).not.toBeChecked()
})
