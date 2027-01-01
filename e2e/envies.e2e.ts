import { type Page } from '@playwright/test'
import { expect, fill, item, pickUniverse, setSetting, test } from './app.ts'

// Envies et « Compléter en ligne » : par code-barres et par photo, comme au Scanner (23/12/2026). Tout est simulé.

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
const field = (tag: string, code: string, value: string) =>
  `<mxc:datafield tag="${tag}" ind1="1" ind2=" "><mxc:subfield code="${code}">${value}</mxc:subfield></mxc:datafield>`
const book = (
  title: string,
) => `<srw:numberOfRecords>1</srw:numberOfRecords><srw:record><srw:recordIdentifier>ark:/12148/cb1</srw:recordIdentifier>
<mxc:record><mxc:leader>00000cam a22000003  450 </mxc:leader>${field('200', 'a', title)}${field('700', 'a', 'Auteur')}</mxc:record></srw:record>`

/** La BnF connaît un ISBN et deux titres ; les autres bases ne répondent rien. */
const mockBooks = (page: Page) =>
  page.route('https://catalogue.bnf.fr/api/SRU**', (route) => {
    const q = decodeURIComponent(route.request().url().replace(/\+/g, ' '))
    const title = /9782070360024|2070360024/.test(q) ? 'TEST Scanné' : (/TEST (?:Alpha|Bravo)/i.exec(q)?.[0] ?? '')
    return route.fulfill({
      headers: cors,
      contentType: 'text/xml',
      body: title ? book(title) : '<srw:numberOfRecords>0</srw:numberOfRecords>',
    })
  })
/** Claude lit ces titres sur la photo. */
const mockClaude = (page: Page, titles: string[]) =>
  page.route('https://api.anthropic.com/**', (route) => {
    const items = titles.map((title) => ({ title, creator: '', format: '', volume: '', confidence: 'haute' }))
    return route.fulfill({
      headers: cors,
      json: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'test',
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
        content: [{ type: 'text', text: JSON.stringify({ items }) }],
      },
    })
  })
/** Attend l'écran Envies : l'Accueil a aussi un bouton « Livres & BD », touché par erreur si on va trop vite. */
const openWishes = async (page: Page) => {
  await page.goto('/#/envies')
  await expect(page.getByRole('tab', { name: /Ma liste/ })).toBeVisible()
}
/** Le volet de l'envie : rien n'est ajouté avant ce bouton. */
const addFromSheet = (page: Page, title: string) =>
  page.getByRole('dialog', { name: title }).getByRole('button', { name: 'Ajouter à mes envies' }).click()
const photograph = async (page: Page) => {
  await page.getByRole('button', { name: 'Lire une photo' }).click()
  await page.locator('input[type=file]').setInputFiles('public/pwa-192x192.png')
}

test('envie par code-barres : l’univers est trouvé, rien n’est ajouté avant de toucher le résultat', async ({ page }) => {
  await mockBooks(page)
  await page.goto('/#/envies')
  await expect(page.getByRole('button', { name: 'Scanner un code-barres' })).toBeVisible()
  await page.getByLabel('Code-barres', { exact: true }).fill('9782070360025')
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
  await expect(page.getByText('semble faux')).toBeVisible()
  await page.getByLabel('Code-barres', { exact: true }).fill('9782070360024')
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
  await expect(page.getByRole('button', { name: /TEST Scanné/ })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Ma liste (0)' })).toBeVisible()
  await page.getByRole('button', { name: /TEST Scanné/ }).click()
  await expect(page.getByRole('tab', { name: 'Ma liste (0)', includeHidden: true })).toBeVisible()
  await addFromSheet(page, 'TEST Scanné')
  await page.getByRole('tab', { name: 'Ma liste (1)' }).click()
  await expect(page.getByText('TEST Scanné').first()).toBeVisible()
})

test('un code inconnu efface les résultats du code précédent', async ({ page }) => {
  await mockBooks(page)
  // Les autres bases répondent « rien trouvé » (coupées, le code ne serait pas dit inconnu).
  await page.route(/openlibrary\.org|googleapis\.com/, (route) => route.fulfill({ headers: cors, json: {} }))
  await openWishes(page)
  const look = async (code: string) => {
    await page.getByLabel('Code-barres', { exact: true }).fill(code)
    await page.getByRole('button', { name: 'Chercher ce code' }).click()
  }
  await look('9782070360024')
  await expect(page.getByRole('button', { name: /TEST Scanné/ })).toBeVisible()
  await look('9782070408504')
  await expect(page.getByText('Code inconnu : cherche par le titre.')).toBeVisible()
  await expect(page.getByRole('button', { name: /TEST Scanné/ })).toHaveCount(0)
})

test('envies par photo : plusieurs livres, on touche ceux qu’on veut, même inconnus des bases', async ({ page }) => {
  await mockBooks(page)
  await mockClaude(page, ['TEST Alpha', 'TEST Bravo', 'TEST Zoulou'])
  await setSetting(page, 'anthropicKey', 'local-test-placeholder')
  await openWishes(page)
  await pickUniverse(page, 'Livres & BD', 'main')
  await photograph(page)
  await page.getByRole('button', { name: /TEST Alpha/ }).click({ timeout: 15_000 })
  await addFromSheet(page, 'TEST Alpha')
  await expect(page.getByRole('tab', { name: 'Ma liste (1)' })).toBeVisible()
  await page.getByRole('button', { name: /TEST Zoulou/ }).click({ timeout: 15_000 })
  await addFromSheet(page, 'TEST Zoulou')
  await expect(page.getByRole('tab', { name: 'Ma liste (2)' })).toBeVisible()
  await expect(page.getByRole('button', { name: /TEST Bravo/ })).toBeVisible()
  await expect(page.getByText('Dans tes envies')).toHaveCount(2)
})

test('envie par photo d’un seul livre : la recherche habituelle, avec le titre lu', async ({ page }) => {
  await mockBooks(page)
  await mockClaude(page, ['TEST Alpha'])
  await setSetting(page, 'anthropicKey', 'local-test-placeholder')
  await openWishes(page)
  await pickUniverse(page, 'Livres & BD', 'main')
  await photograph(page)
  await expect(page.getByLabel('Titre', { exact: true })).toHaveValue('TEST Alpha')
  await expect(page.getByRole('button', { name: /TEST Alpha.*BnF/ })).toBeVisible()
})

test('compléter en ligne un livre sans code-barres : celui du livre le retrouve et se garde', async ({ page }) => {
  await mockBooks(page)
  await fill(page, [item('a', 'TEST Mal écrit', { media: 'livre', artist: 'Auteur inconnu', status: 'manuel' })])
  await page.goto('/#/cd/a')
  await page.getByRole('button', { name: 'Compléter en ligne' }).click()
  await expect(page.getByRole('button', { name: 'Scanner un code-barres' })).toBeVisible({ timeout: 15_000 })
  await page.getByLabel('Code-barres', { exact: true }).fill('9782070360024')
  await page.getByLabel('Code-barres', { exact: true }).press('Enter')
  // Le titre trouvé n'est pas celui de la fiche : l'appli demande avant d'écrire le code.
  await expect(page.getByText('Ce code correspond à :')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Garder ce code' }).click()
  await page.getByRole('button', { name: 'Compléter la fiche' }).click()
  await expect(page.getByText('9782070360024')).toBeVisible()
})

test('acheter une envie : choisir une édition ouvre les boutiques sur son code-barres, et le choix reste', async ({ page }) => {
  await page.route('https://catalogue.bnf.fr/api/SRU**', (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'text/xml',
      body: book('TEST Alpha').replace(
        field('200', 'a', 'TEST Alpha'),
        field('010', 'a', '978-2-07-036002-4') + field('200', 'a', 'TEST Alpha'),
      ),
    }),
  )
  const wish = { id: 'w1', media: 'livre', title: 'TEST Alpha', addedAt: 1, updatedAt: 1 }
  await setSetting(page, 'country', 'FR')
  await setSetting(page, 'wishlist', [wish])
  await openWishes(page)
  await page.getByRole('button', { name: 'Acheter TEST Alpha' }).click()
  const sheet = page.getByRole('dialog', { name: 'Acheter' })
  await expect(sheet.getByRole('link', { name: /Fnac/ })).toHaveAttribute('href', /Search=TEST%20Alpha$/)
  await sheet.getByRole('button', { name: /Toutes les éditions/ }).click()
  await sheet.getByRole('radio', { name: /TEST Alpha/ }).click()
  await expect(sheet.getByRole('link', { name: /Fnac/ })).toHaveAttribute('href', /Search=9782070360024$/)
  await expect(sheet.getByRole('link', { name: /Place des Libraires/ })).toHaveAttribute('href', /9782070360024/)
  await sheet.getByRole('button', { name: 'Fermer' }).click()
  await page.getByRole('button', { name: 'Acheter TEST Alpha' }).click()
  await expect(sheet.getByRole('link', { name: /Fnac/ })).toHaveAttribute('href', /Search=9782070360024$/)
})

/** Une série de trois tomes à la BnF (le tome 3 n'arrive qu'avec la recherche de la série entière), plus un autre livre. */
const mockSeries = (page: Page) =>
  page.route('https://catalogue.bnf.fr/api/SRU**', (route) => {
    const url = new URL(route.request().url())
    const q = url.searchParams.get('query') ?? ''
    const record = (title: string, n: number) =>
      `<srw:record><srw:recordIdentifier>ark:/12148/cb${n}</srw:recordIdentifier><mxc:record><mxc:leader>00000cam a22000003  450 </mxc:leader>` +
      `${field('200', 'a', title)}${field('700', 'a', 'Autrice')}` +
      (n
        ? `<mxc:datafield tag="461"><mxc:subfield code="t">TEST Saga</mxc:subfield><mxc:subfield code="v">${n}</mxc:subfield></mxc:datafield>`
        : '') +
      `</mxc:record></srw:record>`
    const tomes = [record('TEST Deuxième', 2), record('TEST Premier', 1)]
    const known = /TEST Saga|Autrice/.test(q)
    const body = !known
      ? ''
      : url.searchParams.get('maximumRecords') === '100'
        ? [...tomes, record('TEST Troisième', 3)].join('')
        : [record('TEST Hors série', 0), ...tomes].join('')
    return route.fulfill({ headers: cors, contentType: 'text/xml', body: `<srw:numberOfRecords>3</srw:numberOfRecords>${body}` })
  })

test('l’auteur seul suffit, et une série entière s’ajoute d’un coup, puis s’annule', async ({ page }) => {
  await mockSeries(page)
  await setSetting(page, 'lastMedia', 'livre')
  await openWishes(page)
  await expect(page.getByRole('button', { name: 'Rechercher', exact: true })).toBeDisabled()
  await page.getByLabel('Auteur').fill('Autrice')
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click()
  await expect(page.locator('.result')).toHaveCount(3)
  await page.getByRole('button', { name: /Série TEST Saga/ }).click()
  await expect(page.locator('.result .title')).toHaveText(['TEST Premier', 'TEST Deuxième', 'TEST Troisième'])
  await page.getByRole('checkbox', { name: 'Ajouter TEST Deuxième' }).uncheck()
  await page.getByRole('button', { name: 'Ajouter 2 envies' }).click()
  await expect(page.getByRole('tab', { name: 'Ma liste (2)' })).toBeVisible()
  await expect(page.getByText('Dans tes envies')).toHaveCount(2)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('tab', { name: 'Ma liste (0)' })).toBeVisible()
  // Un 2e appui rend toute la liste.
  await page.getByRole('button', { name: /Série TEST Saga/ }).click()
  await expect(page.locator('.result')).toHaveCount(3)
  await expect(page.getByText('TEST Hors série')).toBeVisible()
})

test('une envie de la liste s’ouvre en grand : prix et note se changent, fermer ne change rien', async ({ page }) => {
  const wish = { id: 'w1', media: 'livre', title: 'TEST Alpha', maxPrice: 10, note: 'poche', addedAt: 1, updatedAt: 1 }
  await setSetting(page, 'wishlist', [wish])
  await openWishes(page)
  const open = page.getByRole('button', { name: 'Voir TEST Alpha' })
  const sheet = page.getByRole('dialog', { name: 'TEST Alpha' })
  await open.click()
  await sheet.getByLabel('Note').fill('perdu')
  await sheet.getByRole('button', { name: 'Fermer' }).click()
  await open.click()
  await expect(sheet.getByLabel('Note')).toHaveValue('poche')
  await sheet.getByLabel('Note').fill('relié')
  await sheet.getByLabel(/Prix max/).fill('')
  await sheet.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByText('relié')).toBeVisible()
  // (exact : le volet qui se ferme a aussi un « Prix max (€) »)
  await expect(page.getByLabel('Prix max', { exact: true })).toHaveValue('')
})

/** TMDB : une saga de deux films sortis et un annoncé ; le titre du 2e ne contient pas le nom de la saga. */
const mockSaga = (page: Page) =>
  page.route('https://api.themoviedb.org/3/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice(2)
    const film = (id: number, title: string, release_date: string) => ({ id, title, release_date, genre_ids: [] })
    const first = film(1, 'TEST Saga', '2001-01-01')
    const parts = [film(2, 'TEST Autre nom', '2003-01-01'), film(3, 'TEST Annoncé', '2999-01-01'), first]
    const json = path.startsWith('/genre')
      ? { genres: [] }
      : path === '/search/movie'
        ? { results: [first] }
        : path === '/movie/1'
          ? { belongs_to_collection: { id: 9 } }
          : path === '/collection/9'
            ? { id: 9, name: 'TEST Héros - Saga', parts }
            : { results: [] }
    return route.fulfill({ headers: cors, json })
  })

test('saga de films : tous les films sortis d’un coup ; sans clé TMDB, le bouton propose de la saisir', async ({ page }) => {
  await mockSaga(page)
  await page.route(/catalogue\.bnf\.fr/, (r) =>
    r.fulfill({ headers: cors, contentType: 'text/xml', body: '<srw:numberOfRecords>0</srw:numberOfRecords>' }),
  )
  await page.route(/wikidata\.org/, (r) =>
    r.fulfill({ headers: cors, json: { search: [], results: { bindings: [] }, query: { search: [] } } }),
  )
  await setSetting(page, 'lastMedia', 'video')
  const search = async () => {
    await openWishes(page)
    await page.getByLabel('Titre', { exact: true }).fill('TEST Saga')
    await page.getByRole('button', { name: 'Rechercher', exact: true }).click()
  }
  await search()
  await page.getByRole('button', { name: 'Saga entière' }).click()
  await expect(page.getByText('Il manque ta clé TMDB')).toBeVisible()
  await setSetting(page, 'tmdbKey', 'local-test-placeholder')
  await search()
  await page.getByRole('button', { name: /Saga TEST Héros.*2 films/ }).click()
  await expect(page.locator('.result .title')).toHaveText(['TEST Saga', 'TEST Autre nom'])
  await page.getByRole('button', { name: 'Ajouter 2 envies' }).click()
  await expect(page.getByRole('tab', { name: 'Ma liste (2)' })).toBeVisible()
  // Un film déjà dans un coffret n'est pas coché.
  await setSetting(page, 'wishlist', [])
  await fill(page, [item('c1', 'TEST Coffret', { media: 'video', series: 'TEST Héros', boxSet: true, contents: ['TEST Autre nom'] })])
  await search()
  await page.getByRole('button', { name: /Saga TEST Héros.*2 films/ }).click()
  await expect(page.getByText('Déjà dans ta collection')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Ajouter 1 envie' })).toBeVisible()
})

test('série TV : ses saisons diffusées d’un coup, sauf celle d’un coffret que tu as', async ({ page }) => {
  await page.route('https://api.themoviedb.org/3/**', (route) => {
    const path = new URL(route.request().url()).pathname.slice(2)
    const season = (n: number, air_date: string | null) => ({ season_number: n, name: `Saison ${n}`, air_date })
    const seasons = [season(0, '2001-01-01'), season(1, '2001-01-01'), season(2, '2002-01-01'), season(3, '2003-01-01'), season(4, null)]
    const json = path.startsWith('/genre')
      ? { genres: [] }
      : path === '/search/movie'
        ? { results: [{ id: 1, title: 'TEST Feuilleton, le film', release_date: '2005-01-01', genre_ids: [] }] }
        : path === '/search/tv'
          ? { results: [{ id: 5, name: 'TEST Feuilleton', first_air_date: '2001-01-01', genre_ids: [] }] }
          : path === '/tv/5'
            ? { id: 5, name: 'TEST Feuilleton', created_by: [{ name: 'Ana Ruiz' }], seasons }
            : { results: [] }
    return route.fulfill({ headers: cors, json })
  })
  await page.route(/catalogue\.bnf\.fr/, (r) =>
    r.fulfill({ headers: cors, contentType: 'text/xml', body: '<srw:numberOfRecords>0</srw:numberOfRecords>' }),
  )
  await setSetting(page, 'lastMedia', 'video')
  await setSetting(page, 'tmdbKey', 'local-test-placeholder')
  await fill(page, [
    item('c1', 'TEST Coffret', { media: 'video', series: 'TEST Feuilleton', boxSet: true, seasons: [1], genres: ['Série TV'] }),
  ])
  await openWishes(page)
  await page.getByLabel('Titre', { exact: true }).fill('TEST Feuilleton')
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click()
  await page.getByRole('button', { name: /Série TEST Feuilleton.*3 saisons/ }).click()
  await expect(page.locator('.result .title')).toHaveText([1, 2, 3].map((n) => `TEST Feuilleton, saison ${n}`))
  await page.getByRole('button', { name: 'Ajouter 2 envies' }).click()
  await expect(page.getByRole('tab', { name: 'Ma liste (2)' })).toBeVisible()
})
