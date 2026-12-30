import type { Page } from '@playwright/test'
import { expect, fill, item, setSetting, test } from './app.ts'

// Mwa, la mascotte : le bon regard au bon moment, une seule à la fois, et le réglage du son.

const CODE = '3259130172423'

/** La seule Mwa de l'écran : celle du bandeau, ou du titre de l'accueil. */
async function expectFace(page: Page, face: string) {
  await expect(page.locator('.mwa')).toHaveCount(1)
  await expect(page.locator('h1 .mwa')).toHaveAttribute('data-face', face)
}

test('Brocante : étonnée si tu l’as déjà, contente sinon, puis elle se calme', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost)/, (r) => r.abort())
  await fill(page, [item('a', 'TEST Un', { barcode: CODE })])
  await page.goto('/#/brocante')
  for (const [code, face] of [
    [CODE, 'wide'],
    ['9782070360024', 'happy'],
  ]) {
    await page.getByLabel('Code-barres').fill(code)
    await page.getByRole('button', { name: 'Je l’ai déjà ?' }).click()
    await expectFace(page, face)
  }
  await expect(page.locator('article').getByText("Tu l'as déjà")).toHaveCount(1)
  await expect(page.locator('h1 .mwa')).toHaveAttribute('data-face', 'calm', { timeout: 8000 })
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
    await expectFace(page, face)
  }
  // La réaction ne suit pas sur l'écran d'après.
  await page.goto('/#/reglages')
  await expectFace(page, 'calm')
})

test('par titre : elle cherche tant que la recherche dure, puis perplexe si rien n’est trouvé', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un')])
  let answer = () => {}
  const waiting = new Promise<void>((resolve) => (answer = resolve))
  await page.route(/^https?:\/\/(?!localhost)/, async (r) => {
    await waiting
    await r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { releases: [], 'release-groups': [], results: [] } })
  })
  await page.goto('/#/ajouter')
  await page.getByLabel('Titre de l’album').fill('TEST introuvable')
  await page.getByRole('button', { name: 'Rechercher' }).click()
  await expectFace(page, 'search')
  answer()
  await expect(page.getByText('Aucun résultat.')).toBeVisible({ timeout: 20_000 })
  await expectFace(page, 'puzzled')
})

test('elle dort sur un écran vide, et sourit à la bienvenue', async ({ page }) => {
  await page.goto('/#/')
  await expectFace(page, 'happy')
  await page.goto('/#/prets')
  await expectFace(page, 'asleep')
  await page.goto('/#/reglages')
  await expectFace(page, 'calm')
})

for (const path of ['/#/brocante', '/#/scan']) {
  test(`aide de ${path} : pas de deuxième Mwa, tout le texte reste lisible`, async ({ page }) => {
    // Petit téléphone : l'aide doit défiler.
    await page.setViewportSize({ width: 360, height: 560 })
    await page.goto(path)
    await page.getByRole('button', { name: 'Aide de cet écran' }).click()
    const dialog = page.locator('dialog[open]')
    await expect(page.locator('.mwa')).toHaveCount(1)
    const close = dialog.getByRole('button', { name: 'Fermer' }).last()
    await close.scrollIntoViewIfNeeded()
    await expect(close).toBeInViewport()
    // Un appui en dehors de la fenêtre la ferme.
    await page.mouse.click(180, 10)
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
  await fill(page, [item('a', 'TEST Un')])
  await page.mouse.move(400, 60)
  await expect.poll(() => pupilShift(page)).toBeGreaterThan(1)
  await page.mouse.move(0, 60)
  await expect.poll(() => pupilShift(page)).toBeLessThan(-0.2)
  await expect.poll(async () => Math.abs(await pupilShift(page))).toBeLessThan(0.1)
})

/** Nombre de clignements vus en 15 secondes (horloge avancée). */
async function blinks(page: Page): Promise<number> {
  await fill(page, [item('a', 'TEST Un')])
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
  await fill(page, [item('a', 'TEST Un')])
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
  await fill(page, [item('a', 'TEST Un')])
  await page.locator('h1 .mwa-play').click()
  await expect(page.locator('h1 .mwa')).toHaveAttribute('data-face', 'happy')
  expect(await page.locator('h1 .body').evaluate((e) => e.getAnimations().length)).toBe(0)
  await expect(page.locator('h1 .mwa')).toHaveAttribute('data-face', 'calm')
})

/** Note chaque son joué : une goutte qui monte « + », qui descend « - » ; le bip n'a pas de glissement. */
async function listen(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { heard: string }
    w.heard = ''
    const create = AudioContext.prototype.createOscillator
    AudioContext.prototype.createOscillator = function () {
      const osc = create.call(this)
      let from = 0
      const set = osc.frequency.setValueAtTime.bind(osc.frequency)
      const ramp = osc.frequency.exponentialRampToValueAtTime.bind(osc.frequency)
      osc.frequency.setValueAtTime = (v, at) => set((from = v), at)
      osc.frequency.exponentialRampToValueAtTime = (v, at) => {
        w.heard += v > from ? '+' : '-'
        return ramp(v, at)
      }
      return osc
    }
  })
  return async () =>
    page.evaluate(() => {
      const w = window as unknown as { heard: string }
      const heard = w.heard
      w.heard = ''
      return heard
    })
}

test('toucher Mwa : un son par pitrerie, même avec le bip au scan', async ({ page }) => {
  const heard = await listen(page)
  await fill(page, [item('a', 'TEST Un')])
  await page.reload()
  for (const sound of ['+', '++', '-', '+']) {
    await page.locator('h1 .mwa-play').click({ force: true })
    expect(await heard()).toBe(sound)
  }
})

test('toucher Mwa : silence si le son est sur « Aucun »', async ({ page }) => {
  const heard = await listen(page)
  await page.goto('/#/')
  await setSetting(page, 'scanSound', 'aucun')
  await page.goto('/#/reglages')
  await page.reload()
  await page.locator('h1 .mwa-play').click({ force: true })
  await expect(page.locator('h1 .mwa')).toHaveAttribute('data-face', 'happy')
  expect(await heard()).toBe('')
})
