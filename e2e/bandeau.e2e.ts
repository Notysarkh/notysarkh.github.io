import { expect, fill, item, pickUniverse, setSetting, test, titles, universe } from './app.ts'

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

  // Et depuis la carte « Premiers pas » de l'accueil.
  await page.goto('/#/')
  await page.getByRole('link', { name: 'Importer une liste' }).click()
  await expect(back(page)).toHaveText(/Accueil/)
  await back(page).click()
  await expect(page.getByRole('heading', { name: 'MediaMwa' })).toBeVisible()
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
  ['collection', 'Collection : mode d’emploi'],
  ['brocante', 'Brocante : mode d’emploi'],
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

test('changer d’univers dans le bandeau : même écran, à neuf, et Retour ferme d’abord la liste', async ({ page }) => {
  await fill(page, [item('a', 'TEST Disque'), item('b', 'TEST Livre', { media: 'livre' })])
  await page.goto('/#/collection')
  await expect(titles(page)).toHaveText(['TEST Disque'])
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill('Disque')
  const pill = page.getByRole('button', { name: /changer d’univers/ })
  const menu = page.getByRole('dialog', { name: 'Changer d’univers' })
  await pill.click()
  await expect(menu).toBeVisible()
  await page.goBack()
  await expect(menu).toBeHidden()
  await expect(page).toHaveURL(/#\/collection$/)
  await pill.click()
  await menu.getByRole('button', { name: /Livres & BD/ }).click()
  await expect(titles(page)).toHaveText(['TEST Livre'])
  await expect(page.getByRole('searchbox', { name: 'Rechercher' })).toHaveValue('')
  // La flèche est à droite du titre : Mwa et le titre commencent au même endroit partout.
  const mwa = async () => (await page.locator('.screen-title').boundingBox())!.x
  const left = await mwa()
  // Une fiche montre son univers, sans proposer d'en changer.
  await page.goto('/#/cd/a')
  await expect(page.locator('.universe-bar .universe')).toHaveText(/Musique/)
  await expect(pill).toHaveCount(0)
  expect(await mwa()).toBe(left)
  expect((await back(page).boundingBox())!.x).toBeGreaterThan((await page.locator('.screen-name').boundingBox())!.x)
})

test('historique : la pastille filtre l’écran, sans changer l’univers en cours, et disparaît ensuite', async ({ page }) => {
  await fill(page, [
    item('a', 'TEST Disque', { enjoyedPast: ['2015'] }),
    item('b', 'TEST Livre', { media: 'livre', enjoyedPast: ['2016'] }),
  ])
  const main = page.locator('main')
  await page.goto('/#/historique')
  await expect(universe(page)).toContainText('Tous')
  await expect(main).toContainText('TEST Disque')
  await pickUniverse(page, 'Livres & BD')
  await expect(main).toContainText('TEST Livre')
  await expect(main).not.toContainText('TEST Disque')
  await page.goto('/#/reglages')
  await expect(page.locator('.universe-bar')).toContainText('Réglages')
  await expect(universe(page)).toHaveCount(0)
  await page.goto('/#/collection')
  await expect(titles(page)).toHaveText(['TEST Disque'])
})

test('changer pour les jeux vidéo la première fois : le choix des consoles d’abord', async ({ page }) => {
  await page.goto('/#/rangement')
  await page.getByRole('button', { name: /changer d’univers/ }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Jeux vidéo/ })
    .click()
  await expect(page).toHaveURL(/consoles/)
})

test('les lignes d’état se posent au-dessus des onglets, sans pousser le bandeau ni cacher la page', async ({ page, context }) => {
  await fill(
    page,
    Array.from({ length: 30 }, (_, i) => item(`a${i}`, `TEST Disque ${i}`)),
  )
  await page.goto('/#/reglages')
  const box = async (selector: string) => (await page.locator(selector).last().boundingBox())!
  await expect(page.locator('.universe-bar')).toContainText('Réglages')
  const top = (await box('.universe-bar')).y
  await context.setOffline(true)
  const line = page.locator('.status-lines')
  await expect(line).toContainText('Hors connexion')
  expect((await box('.universe-bar')).y).toBe(top)
  const l = await box('.status-lines')
  // À 1 px près : le trait en haut des onglets passe par-dessus.
  expect(Math.abs(l.y + l.height - (await box('.tabbar')).y)).toBeLessThanOrEqual(1)
  // En bas de la page, la fin du contenu reste au-dessus de la ligne.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const last = await box('main > :last-child')
  expect(last.y + last.height).toBeLessThanOrEqual(l.y)
  await context.setOffline(false)
  await expect(line).toHaveCount(0)
})

test('le bandeau : même hauteur partout, rien ne dépasse, titres de la même taille', async ({ page }) => {
  await fill(page, [item('a', 'TEST Disque')])
  await setSetting(page, 'platformsSetupDone', true)
  const SCREENS =
    'collection scan rangement reglages brocante envies a-completer classement classement/themes rangement/meubles rangement/ranger ' +
    'rangement/sur-place sans-code consoles photo ajouter importer jellyfin statistiques ce-soir prets historique partager completer-fiches codes-barres ' +
    'sante a-coter ventes a-verifier pochettes a-propos imprimer/plan imprimer/etiquettes imprimer/listes cd/a'
  // Mwa : même place et même taille partout, accueil compris (demande du 30/12/2026).
  const mwaBox = async () => {
    const { x, y, width, height } = (await page.locator('.mwa-play .mwa').first().boundingBox())!
    return [x, y, width, height].map(Math.round)
  }
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/#/')
    await expect(page.locator('.brand .mwa')).toBeVisible()
    const home = await mwaBox()
    for (const path of SCREENS.split(' ')) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto(`/#/${path}`)
      const name = page.locator('.universe-bar .screen-name')
      await expect(name).not.toBeEmpty()
      await expect(page.locator('.universe-bar .mwa')).toBeVisible()
      // Une seule Mwa à l'écran (demande du 30/12/2026).
      await expect(page.locator('.mwa'), path).toHaveCount(1)
      // Le titre se cale juste après l'affichage.
      const cut = () => name.evaluate((el) => (el.style.fontSize ? 'rapetissé' : el.scrollWidth > el.clientWidth ? 'coupé' : 'entier'))
      await expect.poll(cut, { message: `${path} à ${width} px` }).toBe('entier')
      expect(Math.round((await page.locator('.universe-bar').boundingBox())!.height), path).toBe(56)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBe(0)
      expect(await mwaBox(), path).toEqual(home)
    }
  }
})
