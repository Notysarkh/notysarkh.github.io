import type { Page } from '@playwright/test'
import { expect, fill, item, pickUniverse, setSetting, test, titles, universe } from './app.ts'

// Importer : liste collée, étagères vers les envies, collection Discogs (fichier et compte, réponses simulées).

test('liste collée : les objets déjà là sont laissés, les autres ajoutés', async ({ page }) => {
  await fill(page, [item('a', 'TEST Alien', { media: 'video', artist: 'Ridley Scott' })])
  await page.goto('/#/importer')
  await pickUniverse(page, 'Films', 'main')
  await page
    .getByLabel('Cellules collées')
    .fill('Titre\tRéalisateur\tAnnée\nTEST Alien\tRidley Scott\t1979\nTEST Heat\tMichael Mann\t1995\nTEST Brazil\tTerry Gilliam\t1985')
  await page.getByRole('button', { name: 'Lire le texte collé' }).click()
  await expect(page.getByText('3 lignes lues · 1 déjà dans ta collection')).toBeVisible()
  await page.getByLabel(/Compléter images/).uncheck()
  await page.getByLabel('Ne pas ajouter ceux que j’ai déjà').uncheck()
  await expect(page.getByRole('button', { name: 'Ajouter 3 fiches' })).toBeVisible()
  await page.getByLabel('Ne pas ajouter ceux que j’ai déjà').check()
  await page.getByRole('button', { name: 'Ajouter 2 fiches' }).click()
  await expect(page.getByText('2 fiches ajoutées.')).toBeVisible()
  await page.getByRole('link', { name: 'Voir ma collection' }).click()
  await page.goto('/#/')
  await page.getByRole('button', { name: /^Films/ }).click()
  await expect(titles(page)).toHaveText(['TEST Alien', 'TEST Brazil', 'TEST Heat'])
})

test('import en cours : l’écran quitté puis rouvert le montre, au lieu d’en laisser lancer un deuxième', async ({ page }) => {
  // La base ne répond qu'à la demande : l'import reste sur sa première ligne.
  let answer = () => {}
  const held = new Promise<void>((resolve) => (answer = resolve))
  await page.route('https://catalogue.bnf.fr/**', async (route) => {
    await held
    await route.abort()
  })
  await page.goto('/#/importer')
  await pickUniverse(page, 'Livres & BD', 'main')
  await page.getByLabel('Cellules collées').fill('Titre\tAuteur\nTEST Un\tAuteur TEST\nTEST Deux\tAuteur TEST')
  await page.getByRole('button', { name: 'Lire le texte collé' }).click()
  await page.getByRole('button', { name: 'Ajouter 2 fiches' }).click()
  await expect(universe(page, 'main')).toBeDisabled()
  await page.getByRole('link', { name: 'Accueil', exact: true }).click()
  await page.goto('/#/importer')
  await expect(page.getByRole('heading', { name: 'Import en cours' })).toBeVisible()
  await expect(page.getByLabel('Cellules collées')).toHaveCount(0)
  await page.getByRole('button', { name: 'Arrêter' }).click()
  answer()
  await expect(page.getByLabel('Cellules collées')).toBeVisible()
  await page.goto('/#/collection')
})

test('fichier Goodreads : « à lire » va dans les envies', async ({ page }) => {
  await page.goto('/#/importer')
  await page.locator('input[type=file]').setInputFiles({
    name: 'goodreads.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Book Id,Title,Author,Exclusive Shelf\n1,TEST Lu,Auteur TEST,read\n2,TEST À lire,Auteur TEST,to-read\n'),
  })
  await expect(universe(page, 'main')).toContainText('Livres & BD')
  await page.getByLabel(/Compléter images/).uncheck()
  await page.getByRole('button', { name: 'Ajouter 1 fiche · 1 envie' }).click()
  await expect(page.getByText('1 fiche ajoutée. 1 envie ajoutée.')).toBeVisible()
  await page.getByRole('button', { name: 'Importer une autre liste' }).click()
  await expect(page.getByRole('heading', { name: '1. La liste' })).toBeVisible()
})

test('fichier PDF : lu sur l’appareil, sans rien envoyer ; un scan est refusé clairement', async ({ page, context }) => {
  const pdf = async (html: string) => {
    const other = await context.newPage()
    await other.setContent(html)
    const buffer = await other.pdf({ format: 'A4' })
    await other.close()
    return { name: 'liste.pdf', mimeType: 'application/pdf', buffer }
  }
  const row = (tag: string, cells: string[]) => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`
  const list = await pdf(
    `<style>td, th { padding: 6px 20px }</style><h1>Mes jeux</h1><table>${row('th', ['Titre', 'Console', 'Prix payé'])}` +
      `${row('td', ['TEST Zelda', 'Switch', '12,50 €'])}${row('td', ['TEST Okami', 'PS2', ''])}</table>`,
  )
  const scan = await pdf('<svg width="300" height="300"><rect width="200" height="200" /></svg>')
  const outside: string[] = []
  page.on('request', (r) => {
    if (!/^(http:\/\/localhost|blob:|data:)/.test(r.url())) outside.push(r.url())
  })
  await page.goto('/#/importer')
  await pickUniverse(page, 'Jeux vidéo', 'main')
  await page.locator('input[type=file]').setInputFiles(scan)
  await expect(page.getByText(/ne contient que des images/)).toBeVisible()
  // Sans clé : rien ne part sans accord.
  await page.getByRole('button', { name: 'Lire avec Claude' }).click()
  await page.getByRole('button', { name: 'Non merci' }).click()
  await expect(page.getByText('Lecture annulée.')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(list)
  await expect(page.getByText('2 lignes lues')).toBeVisible()
  await expect(page.getByText(/TEST Zelda.*Switch.*payé 12,50/)).toBeVisible()
  expect(outside).toEqual([])
  await page.getByLabel(/Compléter images/).uncheck()
  await page.getByRole('button', { name: 'Ajouter 2 fiches' }).click()
  await expect(page.getByText('2 fiches ajoutées.')).toBeVisible()
})

test('PDF scanné : lu par Claude page par page, ce qui est lu est gardé si une page échoue', async ({ page, context }) => {
  await setSetting(page, 'anthropicKey', 'local-test-placeholder')
  let calls = 0
  await page.route('https://api.anthropic.com/**', (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (++calls > 1)
      return route.fulfill({ status: 401, headers, json: { type: 'error', error: { type: 'authentication_error', message: 'x' } } })
    const row = {
      title: 'TEST Zelda',
      creator: '',
      support: 'Switch',
      year: '',
      barcode: '',
      condition: '',
      paid: '12,50 €',
      value: '',
      date: '',
      notes: '',
    }
    return route.fulfill({
      headers,
      json: {
        id: 'm',
        type: 'message',
        role: 'assistant',
        model: 'claude-haiku-5-5',
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: JSON.stringify({ rows: [row] }) }],
        usage: { input_tokens: 10, output_tokens: 10 },
      },
    })
  })
  const other = await context.newPage()
  const square = '<div style="break-after: page"><svg width="300" height="300"><rect width="200" height="200" /></svg></div>'
  await other.setContent(square + square.replace('break-after: page', ''))
  const buffer = await other.pdf({ format: 'A4' })
  await other.close()
  await page.goto('/#/importer')
  await pickUniverse(page, 'Jeux vidéo', 'main')
  await page.locator('input[type=file]').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer })
  await expect(page.getByText(/2 pages.*Pages envoyées à Anthropic/)).toBeVisible()
  expect(calls).toBe(0)
  await page.getByRole('button', { name: 'Lire avec Claude' }).click()
  await expect(page.getByText(/TEST Zelda.*Switch.*payé 12,50/)).toBeVisible()
  await expect(page.getByText(/pas lue.*refuse ta clé/)).toBeVisible()
})

test('ancien classeur Excel (.xls) : lu sans connexion', async ({ page, context }) => {
  await page.goto('/#/importer')
  await expect(page.getByRole('heading', { name: '1. La liste' })).toBeVisible()
  await context.setOffline(true)
  await page.locator('input[type=file]').setInputFiles('src/lib/__fixtures__/liste.xls')
  await expect(page.getByText('40 lignes lues')).toBeVisible()
  await context.setOffline(false)
})

test('lien Google Sheets : feuille ouverte lue, feuille privée expliquée', async ({ page }) => {
  await page.route('https://docs.google.com/**', (route) =>
    route.request().url().includes('/OUVERTE/export?format=csv&gid=5')
      ? route.fulfill({ body: 'Titre,Année\nTEST Heat,1995\n', contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' } })
      : route.abort(),
  )
  await page.goto('/#/importer')
  await page.getByLabel('Cellules collées').fill('https://docs.google.com/spreadsheets/d/PRIVEE/edit')
  await page.getByRole('button', { name: 'Lire la feuille Google' }).click()
  await expect(page.getByText(/Google refuse l’accès/)).toBeVisible()
  await page.getByLabel('Cellules collées').fill('https://docs.google.com/spreadsheets/d/OUVERTE/edit?gid=5#gid=5')
  await page.getByRole('button', { name: 'Lire la feuille Google' }).click()
  await expect(page.getByText('1 ligne lue')).toBeVisible()
  await expect(page.getByText(/Google refuse l’accès/)).toBeHidden()
})

test('fichier Discogs : seuls les disques manquants sont ajoutés', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un', { discogsReleaseId: 11 })])
  await page.goto('/#/importer')
  await page.locator('input[type=file]').setInputFiles({
    name: 'discogs.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Catalog#,Artist,Title,Label,Format,Rating,Released,release_id\nA1,Artiste TEST,TEST Un,L,CD,,1999,11\nA2,Artiste TEST,TEST Deux,L,CD,5,2001,12\n',
    ),
  })
  await expect(page.getByText('2 disques dans le fichier · 1 déjà dans ta collection')).toBeVisible()
  await page.getByLabel(/Compléter par le titre/).uncheck()
  await page.getByRole('button', { name: 'Ajouter 1 disque' }).click()
  await expect(page.getByText('1 fiche ajoutée.')).toBeVisible()
})

/** Compte Discogs simulé, avec un disque ; renvoie la liste des envois reçus, remplie au fur et à mesure. */
async function fakeDiscogs(page: Page): Promise<string[]> {
  const sent: string[] = []
  await page.route('https://api.discogs.com/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'POST') sent.push(path)
    const json = path.endsWith('/identity')
      ? { username: 'compte-test' }
      : path.endsWith('/fields')
        ? { fields: [{ id: 3, name: 'Notes' }] }
        : path.endsWith('/folders/0/releases')
          ? {
              pagination: { page: 1, pages: 1, items: 1 },
              releases: [{ id: 99, basic_information: { id: 99, title: 'TEST Distant', artists: [{ name: 'Artiste TEST' }] } }],
            }
          : { instance_id: 7 }
    return route.fulfill({ json, headers })
  })
  return sent
}

test('compte Discogs : sans jeton, on propose de le saisir ; avec, on récupère et on envoie', async ({ page }) => {
  const sent = await fakeDiscogs(page)
  await fill(page, [item('a', 'TEST Ici', { discogsReleaseId: 55 }), item('b', 'TEST Sans édition')])
  await page.goto('/#/partager')
  await page.locator('summary').filter({ hasText: 'Synchroniser avec Discogs' }).click()
  await page.getByRole('button', { name: 'Récupérer depuis Discogs' }).click()
  await expect(page.getByText('Ton jeton Discogs (gratuit)')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Importer une liste' })).toBeVisible()

  await setSetting(page, 'discogsToken', 'local-test-placeholder')
  await page.goto('/#/partager')
  await page.locator('summary').filter({ hasText: 'Synchroniser avec Discogs' }).click()
  await page.getByRole('button', { name: 'Récupérer depuis Discogs' }).click()
  await expect(page.getByText('1 disque sur ton compte Discogs')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ajouter 1 disque' })).toBeVisible()
  await page.getByRole('button', { name: 'Annuler' }).click()

  await page.locator('summary').filter({ hasText: 'Synchroniser avec Discogs' }).click()
  await page.getByRole('button', { name: 'Envoyer vers Discogs' }).click()
  await expect(page.getByText('1 disque introuvable automatiquement')).toBeVisible()
  await page.getByRole('button', { name: 'Envoyer 1 disque' }).click()
  await expect(page.getByText('1 disque envoyé vers Discogs.')).toBeVisible()
  expect(sent).toEqual(['/users/compte-test/collection/folders/1/releases/55'])
  await page.getByRole('button', { name: 'Fermer' }).click()
  await expect(page.locator('summary').filter({ hasText: 'Synchroniser avec Discogs' })).toBeVisible()
})

test('compte Discogs : un disque récupéré entre dans la collection, et n’est plus proposé ensuite', async ({ page }) => {
  await fakeDiscogs(page)
  await setSetting(page, 'discogsToken', 'local-test-placeholder')
  await page.goto('/#/partager')
  await page.locator('summary').filter({ hasText: 'Synchroniser avec Discogs' }).click()
  await page.getByRole('button', { name: 'Récupérer depuis Discogs' }).click()
  await page.getByLabel(/Compléter avec Discogs/).uncheck()
  await page.getByRole('button', { name: 'Ajouter 1 disque' }).click()
  await expect(page.getByText('1 fiche ajoutée.')).toBeVisible()
  await page.getByRole('button', { name: 'Fermer' }).click()
  await page.locator('summary').filter({ hasText: 'Synchroniser avec Discogs' }).click()
  await page.getByRole('button', { name: 'Récupérer depuis Discogs' }).click()
  await expect(page.getByText('✓ Tout est déjà dans ta collection.')).toBeVisible()
})

test('synchro Discogs : le lien des Réglages ouvre « Partager » sur le bon bloc', async ({ page }) => {
  await page.goto('/#/reglages?ouvrir=cles')
  await page.getByRole('link', { name: 'Synchroniser avec Discogs' }).click()
  await expect(page.getByRole('button', { name: 'Récupérer depuis Discogs' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Envoyer vers Discogs' })).toBeVisible()
})
