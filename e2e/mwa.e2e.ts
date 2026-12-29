import type { Page } from '@playwright/test'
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

/** Décalage horizontal de la pupille gauche dans son œil (en pixels). */
const pupilShift = (page: Page) =>
  page.locator('h1 .mwa').evaluate((svg) => {
    const middle = (e: Element) => {
      const r = e.getBoundingClientRect()
      return r.left + r.width / 2
    }
    return middle(svg.querySelector('.pupil circle')!) - middle(svg.querySelector('.eyes > circle')!)
  })

test('les yeux suivent le doigt, puis reviennent', async ({ page }) => {
  await page.goto('/#/')
  await page.mouse.move(400, 60)
  await expect.poll(() => pupilShift(page)).toBeGreaterThan(1)
  await page.mouse.move(0, 60)
  await expect.poll(() => pupilShift(page)).toBeLessThan(-0.2)
  await expect.poll(async () => Math.abs(await pupilShift(page))).toBeLessThan(0.1)
})

/** Nombre de clignements vus en 15 secondes (horloge avancée). */
async function blinks(page: Page): Promise<number> {
  await page.clock.install()
  await page.goto('/#/')
  await expect(page.locator('h1 .mwa')).toBeVisible()
  await page.evaluate(() => {
    const w = window as unknown as { blinks: number }
    w.blinks = 0
    new MutationObserver((all) => {
      for (const m of all) if ((m.target as Element).classList.contains('blinking')) w.blinks++
    }).observe(document.querySelector('h1 .eyes')!, { attributeFilter: ['class'] })
  })
  for (let i = 0; i < 150; i++) await page.clock.runFor(100)
  return page.evaluate(() => (window as unknown as { blinks: number }).blinks)
}

test('les yeux clignent de temps en temps', async ({ page }) => {
  const n = await blinks(page)
  expect(n).toBeGreaterThanOrEqual(2)
  expect(n).toBeLessThanOrEqual(6)
})

test('« moins d’animations » sur le téléphone : rien ne bouge', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await blinks(page)).toBe(0)
  await page.mouse.move(400, 60)
  await page.clock.runFor(200)
  expect(Math.abs(await pupilShift(page))).toBeLessThan(0.1)
})

test('accueil : toucher Mwa la fait jouer, chaque fois autrement, puis elle se calme', async ({ page }) => {
  await page.goto('/#/')
  const mwa = page.locator('h1 .mwa')
  // Toucher pendant une animation passe à la suivante : trois appuis, trois regards.
  for (const face of ['happy', 'wide', 'dizzy', 'happy']) {
    await page.locator('h1 .mwa-play').click({ force: true })
    await expect(mwa).toHaveAttribute('data-face', face)
  }
  await expect(mwa).toHaveAttribute('data-face', 'calm')
  expect(await page.locator('h1 .body').evaluate((e) => e.getAnimations().length)).toBe(0)
  await expect(page).toHaveURL(/#\/$/)
})

test('accueil, « moins d’animations » : Mwa sourit sans bouger', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/')
  await page.locator('h1 .mwa-play').click()
  await expect(page.locator('h1 .mwa')).toHaveAttribute('data-face', 'happy')
  expect(await page.locator('h1 .body').evaluate((e) => e.getAnimations().length)).toBe(0)
  await expect(page.locator('h1 .mwa')).toHaveAttribute('data-face', 'calm')
})
