import { readFile } from 'node:fs/promises'
import { expect, fill, item, setSetting, test, titles } from './app.ts'

// Les gestes qu'il ne faut jamais casser : scanner, modifier, supprimer, restaurer.

const field = (code: string, value: string) => `<mxc:subfield code="${code}">${value}</mxc:subfield>`
/** Réponse simulée du catalogue de la BnF. */
const BNF = `<srw:numberOfRecords>1</srw:numberOfRecords><srw:record><mxc:record><mxc:leader>00000cam a22000003  450 </mxc:leader>
<mxc:datafield tag="200" ind1="1" ind2=" ">${field('a', 'TEST Livre scanné')}</mxc:datafield>
<mxc:datafield tag="700" ind1=" " ind2="1">${field('a', 'Camus')}${field('b', 'Albert')}</mxc:datafield></mxc:record></srw:record>`

test('scanner : un ISBN tapé est identifié, puis ajouté seulement après validation', async ({ page }) => {
  await page.route('https://catalogue.bnf.fr/api/SRU**', (route) =>
    route.fulfill({ body: BNF, contentType: 'text/xml', headers: { 'access-control-allow-origin': '*' } }),
  )
  await page.getByRole('button', { name: /^Livres & BD/ }).click()
  await expect(page.locator('.universe-bar .universe')).toContainText('Livres & BD')
  await page.goto('/#/scan')
  await page.getByPlaceholder('Code-barres').fill('9782070360024')
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
  await expect(page.getByText('TEST Livre scanné').first()).toBeVisible()
  await page.goto('/#/collection')
  await expect(titles(page)).toHaveCount(0)
  await page.goto('/#/scan')
  await page.getByRole('button', { name: /Ajouter 1 à ma collection/ }).click()
  await expect(page.getByText('1 élément ajouté à ta collection.')).toBeVisible()
  await page.goto('/#/collection')
  await expect(titles(page)).toHaveText(['TEST Livre scanné'])
})

test('modifier : enregistré, et la saisie n’est pas perdue en changeant d’écran', async ({ page }) => {
  await fill(page, [item('a', 'TEST Avant')])
  await page.goto('/#/cd/a')
  await page.getByRole('button', { name: 'Modifier' }).click()
  await page.getByLabel('Titre de l’album').or(page.getByLabel("Titre de l'album")).fill('TEST Après')
  let question = ''
  page.once('dialog', (d) => {
    question = d.message()
    void d.dismiss()
  })
  await page.getByRole('link', { name: 'Collection' }).click()
  await expect.poll(() => question).toContain('sans enregistrer')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('button', { name: 'Modifier' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'TEST Après' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'TEST Après' })).toBeVisible()
})

test('supprimer : « Annuler » ramène la fiche', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un'), item('b', 'TEST Deux')])
  await page.goto('/#/cd/a')
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await expect(titles(page)).toHaveText(['TEST Deux'])
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click()
  await expect(titles(page)).toHaveCount(2)
})

test('restaurer : une sauvegarde ramène ce qui a été supprimé depuis', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un'), item('b', 'TEST Deux')])
  await page.goto('/#/reglages')
  const openAll = async () => {
    await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible()
    await page.locator('details').evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)))
  }
  await openAll()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Faire une sauvegarde' }).click()
  const backup = await readFile(await (await download).path())
  await page.goto('/#/cd/a')
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await expect(titles(page)).toHaveText(['TEST Deux'])
  await page.goto('/#/reglages')
  await openAll()
  await page.getByLabel('Restaurer une sauvegarde').setInputFiles({ name: 'sauvegarde.json', mimeType: 'application/json', buffer: backup })
  await expect(page.getByText('Import terminé : 1 ajouté(s)')).toBeVisible()
  await page.goto('/#/collection')
  await expect(titles(page)).toHaveCount(2)
})

test('deux fenêtres : une vente dans chacune, les deux sont gardées', async ({ page, context }) => {
  await fill(page, [item('a', 'TEST Un'), item('b', 'TEST Deux')])
  const other = await context.newPage()
  await other.goto('/#/cd/b')
  await expect(other.getByRole('heading', { name: 'TEST Deux' })).toBeVisible()
  await page.goto('/#/cd/a')
  for (const p of [page, other]) {
    await p.getByText('À qui, prêt, échange, vente').click()
    await p.getByRole('button', { name: 'Je l’ai vendu' }).click()
    await p.getByRole('button', { name: '✓ Vendu' }).click()
    await expect(p).toHaveURL(/ventes/)
  }
  await other.reload()
  await expect(other.getByText('TEST Un').first()).toBeVisible()
  await expect(other.getByText('TEST Deux').first()).toBeVisible()
})

test('tri : par titre pour les films et les jeux, par artiste pour la musique', async ({ page }) => {
  const two = (media: string | undefined, key: string) => [
    item(`${key}1`, 'Le Zèbre TEST', { media, artistSort: 'A' }),
    item(`${key}2`, 'Alpha TEST', { media, artistSort: 'B' }),
  ]
  await fill(page, [...two(undefined, 'm'), ...two('video', 'v'), ...two('societe', 's')])
  const order = async (tile: RegExp) => {
    await page.goto('/#/')
    await page.getByRole('button', { name: tile }).click()
    await expect(titles(page)).toHaveCount(2)
    return titles(page).allTextContents()
  }
  expect(await order(/^Musique/)).toEqual(['Le Zèbre TEST', 'Alpha TEST'])
  expect(await order(/^Films/)).toEqual(['Alpha TEST', 'Le Zèbre TEST'])
  expect(await order(/^Jeux de société/)).toEqual(['Alpha TEST', 'Le Zèbre TEST'])
})

test('plusieurs objets : étiqueter, supprimer, annuler', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un'), item('b', 'TEST Deux'), item('c', 'TEST Trois')])
  await page.goto('/#/collection')
  await titles(page).filter({ hasText: 'TEST Un' }).click({ button: 'right' })
  await titles(page).filter({ hasText: 'TEST Deux' }).click()
  const bar = page.getByRole('navigation', { name: 'Actions sur la sélection' })
  await bar.getByRole('button', { name: 'Plus' }).click()
  await page.getByRole('menuitem', { name: 'Étiquette…' }).click()
  await page.getByPlaceholder('Nouvelle étiquette').fill('TEST étiquette')
  await page.getByRole('button', { name: 'OK' }).click()
  await page.getByRole('button', { name: 'Fermer' }).click()
  await bar.getByRole('button', { name: 'Plus' }).click()
  await page.getByRole('menuitem', { name: 'Supprimer' }).click()
  await expect(titles(page)).toHaveText(['TEST Trois'])
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click()
  await expect(titles(page)).toHaveCount(3)
  await page.goto('/#/cd/a')
  await expect(page.getByText('TEST étiquette').first()).toBeVisible()
})

test('musique : artiste en gras, puis album, support et année ; films : le titre reste en premier', async ({ page }) => {
  await fill(page, [
    item('t-a', 'TEST Bal', { artist: 'Zoé TEST', artistSort: 'TEST, Zoé', year: 1987 }),
    item('t-v', 'TEST Vinyle', { artist: 'Abel TEST', artistSort: 'TEST, Abel', musicFormat: 'vinyle' }),
    item('t-i', 'TEST Sans artiste', { artist: 'Inconnu', artistSort: 'Inconnu' }),
    item('t-f', 'TEST Film', { media: 'video', videoFormat: 'dvd', artist: 'Réal TEST', year: 2001 }),
  ])
  await setSetting(page, 'lastMedia', 'cd')
  const rows = page.locator('.cd-row .grow')
  await page.goto('/#/collection')
  const bal = rows.filter({ hasText: 'TEST Bal' })
  await expect(bal.locator('.title')).toHaveText('Zoé TEST')
  await expect(bal.locator('.artist')).toHaveText('TEST Bal · CD · 1987')
  await expect(rows.filter({ hasText: 'TEST Vinyle' }).locator('.artist')).toHaveText('TEST Vinyle · Vinyle 33 tours')
  await expect(rows.filter({ hasText: 'TEST Sans artiste' }).locator('.title')).toHaveText('TEST Sans artiste')
  await setSetting(page, 'lastMedia', 'video')
  await page.goto('/#/collection')
  await expect(rows.locator('.title')).toHaveText('TEST Film')
  await expect(rows.locator('.artist')).toHaveText('DVD · Réal TEST · 2001')
})

test('vue Pochettes : artiste ou auteur en gras, puis le titre ; films : le titre d’abord', async ({ page }) => {
  await fill(page, [
    item('t-a', 'TEST Bal', { artist: 'Zoé TEST', artistSort: 'TEST, Zoé' }),
    item('t-l', 'TEST Roman', { media: 'livre', artist: 'Lina TEST', artistSort: 'TEST, Lina' }),
    item('t-f', 'TEST Film', { media: 'video', videoFormat: 'dvd', artist: 'Réal TEST' }),
  ])
  await setSetting(page, 'collectionView', 'pochettes')
  for (const [media, first, second] of [
    ['cd', 'Zoé TEST', 'TEST Bal'],
    ['livre', 'Lina TEST', 'TEST Roman'],
    ['video', 'TEST Film', 'Réal TEST'],
  ]) {
    await setSetting(page, 'lastMedia', media)
    await page.goto('/#/collection')
    await expect(page.locator('.cover-card .title')).toHaveText(first)
    await expect(page.locator('.cover-card .artist')).toHaveText(second)
  }
})

test('jeux vidéo : la console remplace le thème ; ailleurs, le thème vient des genres sans rien ranger', async ({ page }) => {
  await fill(page, [
    item('a', 'TEST Steam', { media: 'jeu', platform: 'pc', digital: { stores: ['Steam'], only: true } }),
    item('b', 'TEST Switch', { media: 'jeu', platform: 'switch' }),
    item('c', 'TEST Choisi', { media: 'jeu', platform: 'switch', themeOverride: 'ps2' }),
  ])
  await page.getByRole('button', { name: /^Jeux vidéo/ }).click()
  await page.getByRole('button', { name: 'Filtres' }).click()
  const theme = page.getByRole('combobox', { name: 'Thème' })
  await expect(theme).toHaveCount(0)
  const platform = page.getByRole('combobox', { name: 'Console' })
  await expect(platform.getByRole('option')).toHaveText(['Toutes', 'Nintendo Switch', 'PC'])
  await platform.selectOption({ label: 'Nintendo Switch' })
  await expect(titles(page)).toHaveText(['TEST Choisi', 'TEST Switch'])
  await platform.selectOption({ label: 'PC' })
  await expect(titles(page)).toHaveText(['TEST Steam'])
  await titles(page).first().click()
  await expect(page.getByRole('main')).toContainText('Console')
  await expect(page.getByRole('main')).not.toContainText('Thème')
  await page.getByRole('button', { name: 'Modifier' }).click()
  await expect(page.getByLabel(/^Titre/)).toBeVisible()
  await expect(page.locator('main')).not.toContainText('Thème')

  // Sur la fiche aussi, et dans un autre univers.
  await fill(page, [item('d', 'TEST Livre', { media: 'livre', genres: ['Fantasy'] })])
  await page.getByRole('button', { name: /^Livres/ }).click()
  await page.getByRole('button', { name: 'Filtres' }).click()
  await theme.selectOption({ label: 'SF / Fantasy' })
  await titles(page).first().click()
  await expect(page.getByRole('main')).toContainText('SF / Fantasy')
})
