import type { Page } from '@playwright/test'
import { expect, fill, item, setSetting, test } from './app.ts'

// « Chez moi » : relier l'appli à Jellyfin, puis lancer un film sur la télé. Réponses copiées d'un vrai serveur 12.4.

const HOME = 'http://192.168.1.20:8096'

/** Fait croire à l'appli Android : ses requêtes natives deviennent des requêtes du navigateur. */
const nativeApp = (page: Page) =>
  page.addInitScript(() => {
    const request = async (o: { url: string; method?: string; headers?: Record<string, string>; data?: unknown }) => {
      const r = await fetch(o.url, { method: o.method, headers: o.headers, body: o.data ? JSON.stringify(o.data) : undefined })
      return { status: r.status, data: await r.text(), headers: {}, url: o.url }
    }
    const opened: object[] = []
    const methods = (names: string[], rtype: string) => names.map((name) => ({ name, rtype }))
    Object.assign(window, {
      opened,
      CapacitorCustomPlatform: { name: 'android' },
      Capacitor: {
        PluginHeaders: [
          { name: 'CapacitorHttp', methods: methods(['request'], 'promise') },
          {
            name: 'OpenMedia',
            methods: [...methods(['video', 'book', 'cancelBook', 'removeListener'], 'promise'), ...methods(['addListener'], 'callback')],
          },
          { name: 'IncomingFile', methods: [...methods(['take'], 'promise'), ...methods(['addListener'], 'callback')] },
        ],
        nativePromise: async (plugin: string, method: string, options: Parameters<typeof request>[0]) => {
          if (plugin === 'CapacitorHttp') return request(options)
          if (plugin !== 'OpenMedia') return {}
          opened.push({ method, ...options })
          // L'appli vidéo se referme à 10 minutes.
          return method === 'video' ? { ...options, position: 600_000, ended: false } : {}
        },
        nativeCallback: async () => 'TEST',
      },
    })
  })

test('appli : connexion par code, puis lecture et arrêt sur la télé', async ({ page }) => {
  await nativeApp(page)
  const sent: string[] = []
  let approved = false
  let playing = false
  await page.route(`${HOME}/**`, (r) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const { pathname } = new URL(r.request().url())
    if (r.request().method() === 'POST') sent.push(pathname)
    if (pathname === '/Sessions/tv/Playing') playing = true
    if (pathname === '/Sessions/tv/Playing/Stop') playing = false
    const tv = {
      Id: 'tv',
      DeviceId: 'tv',
      DeviceName: 'Salon TEST',
      SupportsRemoteControl: true,
      PlayableMediaTypes: ['Video'],
      ...(playing ? { NowPlayingItem: { Id: 'f', Name: 'TEST Film' }, PlayState: { IsPaused: false } } : {}),
    }
    const json = {
      '/System/Info/Public': { ServerName: 'Serveur TEST', Version: '12.4.0' },
      '/QuickConnect/Enabled': true,
      '/QuickConnect/Initiate': { Code: '123456', Secret: 'S' },
      '/QuickConnect/Connect': { Authenticated: approved },
      '/Users/AuthenticateWithQuickConnect': { AccessToken: 'local-test-placeholder', User: { Id: 'u', Name: 'test' } },
      '/Items': { Items: [{ Id: 'f', Type: 'Movie', Name: 'TEST Film', ProviderIds: { Tmdb: '1' } }] },
      '/Sessions': [tv],
    }[pathname]
    return json === undefined ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, json })
  })
  await fill(page, [item('v', 'TEST Film', { media: 'video', tmdbId: 'movie:1' })])
  await setSetting(page, 'nativeWelcomeDone', 1)
  await setSetting(page, 'streamServices', ['netflix'])

  // Pas encore relié : le volet y invite.
  await page.goto('/#/cd/v')
  await page.getByRole('button', { name: 'Regarder en ligne' }).click()
  await page.getByRole('button', { name: 'Lire chez moi avec Jellyfin' }).click()
  await page.getByLabel('Adresse du serveur').fill('192.168.1.20')
  await page.getByRole('button', { name: 'Connecter', exact: true }).click()
  await expect(page.getByText('123456')).toBeVisible()
  approved = true
  await expect(page.getByText('Serveur TEST')).toBeVisible()

  await page.goto('/#/cd/v')
  await page.getByRole('button', { name: 'Regarder en ligne' }).click()
  const home = page.getByRole('region', { name: 'Chez moi' })
  await expect(home.getByText('Salon TEST')).toBeVisible()
  await home.getByRole('button', { name: 'Lire ici' }).click()
  await home.getByRole('button', { name: 'Arrêter' }).click()
  await expect(home.getByRole('button', { name: 'Lire ici' })).toBeVisible()
  expect(sent.slice(-2)).toEqual(['/Sessions/tv/Playing', '/Sessions/tv/Playing/Stop'])
})

/** Appli reliée à un Jellyfin simulé ; rend ce qu'elle lui fait lire. */
async function linked(page: Page, items: object[]): Promise<string[]> {
  await nativeApp(page)
  const sent: string[] = []
  let now = ''
  let paused = false
  await page.route(`${HOME}/**`, (r) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    const url = new URL(r.request().url())
    if (r.request().method() === 'POST') {
      const body = r.request().postDataJSON() as { Name?: string; Arguments?: Record<string, string> }
      if (body.Name) {
        sent.push(`${body.Name} ${Object.values(body.Arguments!)[0]}`)
        return r.fulfill({ status: 204, headers: cors })
      }
      const order = url.pathname.split('/Playing/')[1]
      if (order === 'Seek') {
        sent.push(`Seek ${Math.round(Number(url.searchParams.get('seekPositionTicks')) / 1e7)}`)
        return r.fulfill({ status: 204, headers: cors })
      }
      now = order === 'Stop' ? '' : (url.searchParams.get('itemIds') ?? now)
      paused = order === 'PlayPause' && !paused
      sent.push(order ?? now)
    }
    const episode = (Id: string, season: number, n: number, Played = false) => ({
      Id,
      Name: 'TEST',
      ParentIndexNumber: season,
      IndexNumber: n,
      UserData: { Played },
    })
    const MediaStreams = [
      { Type: 'Audio', Index: 1, Language: 'fra' },
      { Type: 'Audio', Index: 2, Language: 'eng' },
      { Type: 'Subtitle', Index: 3, Language: 'fra' },
    ]
    const PlayState = { IsPaused: paused, PositionTicks: 400 * 1e7, VolumeLevel: 50, AudioStreamIndex: 1, SubtitleStreamIndex: 3 }
    const SupportedCommands = ['SetVolume', 'SetAudioStreamIndex', 'SetSubtitleStreamIndex']
    const playing = now
      ? { NowPlayingItem: { Id: now, Name: `TEST ${now}`, RunTimeTicks: 6000 * 1e7, MediaStreams }, PlayState, SupportedCommands }
      : {}
    const json = {
      '/Items': {
        Items: [
          { Id: 's', Type: 'Series', Name: 'TEST Série' },
          { Id: 'bleu', Type: 'Movie', Name: 'TEST Film bleu' },
          { Id: 'rouge', Type: 'Movie', Name: 'TEST Film rouge' },
        ],
      },
      '/Shows/s/Episodes': { Items: [episode('a', 1, 1), episode('b', 2, 1, true), episode('c', 2, 2), episode('d', 2, 3)] },
      '/Sessions': [
        { Id: 'tv', DeviceId: 'tv', DeviceName: 'Salon TEST', SupportsRemoteControl: true, PlayableMediaTypes: ['Video'], ...playing },
      ],
    }[url.pathname]
    return json === undefined ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ headers: cors, json })
  })
  await fill(page, items)
  await setSetting(page, 'nativeWelcomeDone', 1)
  await setSetting(page, 'jellyfin', {
    url: HOME,
    token: 'local-test-placeholder',
    userId: 'u',
    server: 'TEST',
    user: 'test',
    device: 'moi',
  })
  return sent
}

test('appli : une saison propose ses épisodes, et lance celui qu’on choisit', async ({ page }) => {
  const sent = await linked(page, [item('v', 'TEST Série, saison 2', { media: 'video', genres: ['Série TV'], volume: 2 })])
  await page.goto('/#/cd/v')
  await page.getByRole('button', { name: 'Regarder en ligne' }).click()
  const home = page.getByRole('region', { name: 'Chez moi' })
  // La saison de la fiche, au premier épisode pas encore vu.
  await expect(home.getByLabel('Saison')).toHaveValue('2')
  await expect(home.getByLabel('Épisode')).toHaveValue('c')
  // Son titre se lit : la saison ne prend pas toute la ligne.
  expect((await home.getByLabel('Épisode').boundingBox())!.width).toBeGreaterThan(200)
  await home.getByLabel('Épisode').selectOption('d')
  await home.getByRole('button', { name: 'Lire ici' }).click()
  await expect.poll(() => sent).toEqual(['d'])
})

test('appli : un épisode se lance depuis sa ligne, sur la fiche d’une saison et sur la page d’une saison de coffret', async ({ page }) => {
  await page.route('https://api.tvmaze.com/**', (r) => {
    const episode = (season: number, number: number) => ({ season, number, name: `TEST épisode ${season}-${number}` })
    return r.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        name: 'TEST Série',
        _embedded: {
          seasons: [{ number: 1 }, { number: 2 }],
          episodes: [episode(1, 1), episode(2, 1), episode(2, 2), episode(2, 3), episode(2, 4)],
        },
      },
    })
  })
  const show = { media: 'video', genres: ['Série TV'], series: 'TEST Série' }
  const sent = await linked(page, [
    item('v', 'TEST Série, saison 2', { ...show, volume: 2 }),
    item('b', 'TEST Série, saisons 1 et 2', { ...show, boxSet: true, seasons: [1, 2] }),
  ])
  const home = page.getByRole('region', { name: 'Chez moi' })
  await page.goto('/#/cd/v')
  await page.locator('summary', { hasText: 'Épisodes' }).click()
  await page.getByRole('button', { name: 'Regarder « 3. TEST épisode 2-3 »' }).click()
  await expect(home.getByLabel('Épisode')).toHaveValue('d')
  await home.getByRole('button', { name: 'Lire ici' }).click()
  await expect.poll(() => sent).toEqual(['d'])
  await page.getByRole('button', { name: 'Fermer' }).click()
  // Annoncé par TVmaze, mais pas dans Jellyfin : on le dit.
  await page.getByRole('button', { name: 'Regarder « 4. TEST épisode 2-4 »' }).click()
  await expect(home.getByText('L’épisode 4 n’est pas dans Jellyfin.')).toBeVisible()
  await page.getByRole('button', { name: 'Fermer' }).click()

  await page.goto('/#/cd/b')
  await page.locator('.titles li').nth(0).getByRole('link').click()
  await page.getByRole('button', { name: 'Regarder « 1. TEST épisode 1-1 »' }).click()
  await expect(home.getByLabel('Épisode')).toHaveValue('a')
})

test('appli : un film d’un coffret se lance depuis la fiche, sa page et la page de la saga', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost|192\.168)/, (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {} }))
  const box = { media: 'video', series: 'TEST Saga', boxSet: true, contents: ['TEST Film rouge', 'TEST Film bleu'] }
  const sent = await linked(page, [item('b', 'TEST Coffret', box)])
  const home = page.getByRole('region', { name: 'Chez moi' })
  const playThis = async () => {
    await expect(home.getByRole('button', { name: 'Lire ici' })).toBeVisible()
    // Ce film seul : pas de menu à régler.
    await expect(home.getByLabel('Film')).toHaveCount(0)
    await home.getByRole('button', { name: 'Lire ici' }).click()
  }
  await page.goto('/#/cd/b')
  await page.getByRole('button', { name: 'Regarder « TEST Film bleu »' }).click()
  await playThis()
  await expect.poll(() => sent).toEqual(['bleu'])
  await page.getByRole('button', { name: 'Fermer' }).click()
  await page.getByRole('link', { name: /TEST Film rouge/ }).click()
  await page.getByRole('button', { name: 'Regarder en ligne' }).click()
  await playThis()
  await expect.poll(() => sent).toEqual(['bleu', 'rouge'])
  await page.getByRole('button', { name: 'Fermer' }).click()
  await page.getByRole('link', { name: 'TEST Saga' }).click()
  await page.getByRole('button', { name: /Regarder « 2\. TEST Film bleu »/ }).click()
  await playThis()
  await expect.poll(() => sent).toEqual(['bleu', 'rouge', 'bleu'])
})

test('appli : le mini lecteur de l’accueil commande la lecture et ramène à sa fiche', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost|192\.168)/, (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {} }))
  const sent = await linked(page, [item('v', 'TEST Film bleu', { media: 'video' })])
  const mini = page.getByRole('region', { name: 'En cours de lecture' })
  await page.goto('/#/cd/v')
  await page.getByRole('button', { name: 'Regarder en ligne' }).click()
  await page.getByRole('region', { name: 'Chez moi' }).getByRole('button', { name: 'Lire ici' }).click()
  await expect.poll(() => sent).toEqual(['bleu'])
  await page.getByRole('button', { name: 'Fermer' }).click()
  await page.goto('/#/')
  // Appli rouverte pendant le film : il est toujours là.
  await page.reload()
  await expect(mini.getByText('Salon TEST')).toBeVisible()
  await mini.getByRole('button', { name: 'Pause' }).click()
  await expect(mini.getByText('Salon TEST · En pause')).toBeVisible()
  // Volume, langue et sous-titres : le choix reste affiché, même si le serveur tarde à le confirmer.
  await mini.getByRole('button', { name: 'Volume et langue' }).click()
  await mini.getByLabel('Volume', { exact: true }).fill('20')
  await mini.getByLabel('Langue audio').selectOption('Anglais')
  await mini.getByLabel('Sous-titres').selectOption('Sans sous-titres')
  await expect.poll(() => sent.slice(2)).toEqual(['SetVolume 20', 'SetAudioStreamIndex 2', 'SetSubtitleStreamIndex -1'])
  await page.waitForTimeout(3500)
  await expect(mini.getByLabel('Langue audio')).toHaveValue('2')
  // Deux appuis de suite : un seul saut.
  const forward = mini.getByRole('button', { name: 'Avancer de 30 secondes' })
  await forward.click()
  await forward.click()
  await expect.poll(() => sent.at(-1)).toMatch(/^Seek 4(6|7)\d$/)
  await mini.getByRole('link').click()
  await expect(page).toHaveURL(/#\/cd\/v$/)
  await page.goto('/#/')
  await mini.getByRole('button', { name: 'Arrêter' }).click()
  await expect(mini).toHaveCount(0)
  expect([sent[1], sent.at(-1)]).toEqual(['PlayPause', 'Stop'])
})

test('site : « Chez moi » n’est pas proposé (il ne peut pas joindre la maison)', async ({ page }) => {
  await fill(page, [item('v', 'TEST Film', { media: 'video' })])
  await setSetting(page, 'streamServices', ['netflix'])
  await page.goto('/#/cd/v')
  await page.getByRole('button', { name: 'Regarder en ligne' }).click()
  await expect(page.getByRole('dialog').getByRole('link', { name: /Netflix/ })).toBeVisible()
  await expect(page.getByText('Jellyfin')).toHaveCount(0)
})

test('appli : comparer la collection à Jellyfin, marquer, ajouter, puis « Chez moi » dans Ce soir', async ({ page }) => {
  const film = (id: string, title: string, o = {}) => item(id, title, { media: 'video', year: 2001, ...o })
  await linked(page, [film('a', 'TEST Film bleu'), film('b', 'TEST Film rouge'), film('c', 'TEST Film vert')])
  // « rouge » : deux films de ce nom, d'une autre année que la mienne ; « jaune » n'est que sur le serveur.
  const Items = [
    { Id: 'bleu', Type: 'Movie', Name: 'TEST Film bleu', ProductionYear: 2001 },
    { Id: 'rouge', Type: 'Movie', Name: 'TEST Film rouge', ProductionYear: 2015 },
    { Id: 'jaune', Type: 'Movie', Name: 'TEST Film jaune (1999)', ProductionYear: 1999 },
  ]
  await page.route(`${HOME}/Items?**`, (r) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const types = new URL(r.request().url()).searchParams.get('includeItemTypes')
    return r.fulfill({ headers: cors, json: { Items: types?.includes('Movie') ? Items : [] } })
  })
  await page.goto('/#/reglages?ouvrir=jellyfin')
  await page.getByRole('link', { name: 'Comparer à ma collection' }).click()
  const tab = (name: string) => page.getByRole('tab', { name })
  await expect(tab('Les deux')).toContainText('2')
  await expect(tab('Collection seule')).toContainText('1')

  // Une question par doute ; rien n'est marqué sans réponse.
  await expect(page.getByText('2001 ici, 2015 sur Jellyfin')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Marquer 1 fiche « Jellyfin »' })).toBeVisible()
  await page.getByRole('combobox', { name: 'TEST Film rouge' }).selectOption('2015')
  await page.getByRole('button', { name: 'Marquer 2 fiches « Jellyfin »' }).click()
  await expect(page.locator('.badge', { hasText: 'Jellyfin' })).toHaveCount(2)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.locator('.badge', { hasText: 'Jellyfin' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Marquer 2 fiches « Jellyfin »' }).click()

  await tab('Jellyfin seul').click()
  await page.getByRole('checkbox', { name: 'TEST Film jaune' }).check()
  await page.getByRole('button', { name: 'Ajouter 1 fiche en numérique' }).click()
  await expect(page.getByText('1 fiche ajoutée.')).toBeVisible()
  await expect(tab('Jellyfin seul')).toContainText('0')
  await expect(tab('Les deux')).toContainText('3')

  await page.goto('/#/ce-soir')
  await page.getByRole('button', { name: 'Filtres' }).click()
  await page.getByLabel('Où').selectOption('Chez moi (Jellyfin)')
  await expect(page.locator('.pick')).toHaveCount(3)
  await expect(page.locator('.pick', { hasText: 'vert' })).toHaveCount(0)
  await page.locator('.pick', { hasText: 'bleu' }).getByRole('button', { name: 'Lancer' }).click()
  await expect(page.getByRole('region', { name: 'Chez moi' }).getByText('Salon TEST')).toBeVisible()
})

test('appli : reprendre un film commencé, et noter les « Vu » du serveur après les avoir montrés', async ({ page }) => {
  const film = (id: string, title: string) => item(id, title, { media: 'video', year: 2001 })
  await linked(page, [film('a', 'TEST Film bleu'), film('b', 'TEST Film rouge'), film('c', 'TEST Film vert')])
  const on = (Id: string, UserData: object) => ({ Id, Type: 'Movie', Name: `TEST Film ${Id}`, ProductionYear: 2001, UserData })
  const bleu = on('bleu', { Played: false, PlaybackPositionTicks: 52 * 60 * 1e7 })
  const Items = [
    bleu,
    on('rouge', { Played: true, LastPlayedDate: '2026-12-12T20:00:00Z' }),
    on('vert', { Played: true, LastPlayedDate: '2026-12-13T20:00:00Z' }),
  ]
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  const played: (string | null)[] = []
  await page.route(/192\.168\.1\.20:8096\/(Items|UserItems\/Resume)\?/, (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const url = new URL(r.request().url())
    if (url.pathname === '/UserItems/Resume') return r.fulfill({ headers: cors, json: { Items: [bleu] } })
    return r.fulfill({ headers: cors, json: { Items: url.searchParams.get('isPlayed') ? Items.slice(1) : Items } })
  })
  await page.route(`${HOME}/Sessions/tv/Playing?**`, (r) => {
    if (r.request().method() === 'POST') played.push(new URL(r.request().url()).searchParams.get('startPositionTicks'))
    return r.fulfill({ status: 204, headers: cors })
  })

  await page.goto('/#/ce-soir')
  const started = page.locator('.continue li')
  await expect(started).toContainText('Arrêté à 52 min')
  await expect(page.locator('.pick', { hasText: 'bleu' })).toHaveCount(0)
  await started.getByRole('button', { name: 'Regarder « TEST Film bleu »' }).click()
  const home = page.getByRole('region', { name: 'Chez moi' })
  const tv = home.getByRole('listitem').filter({ hasText: 'Salon TEST' })
  await tv.getByRole('button', { name: 'Reprendre à 52 min' }).click()
  await expect.poll(() => played).toEqual([String(52 * 60 * 1e7)])
  await tv.getByRole('button', { name: 'Depuis le début' }).click()
  await expect.poll(() => played.at(-1)).toBe('0')
  await page.getByRole('button', { name: 'Fermer' }).click()

  await page.goto('/#/jellyfin')
  const tab = page.getByRole('tab', { name: 'Vus' })
  await expect(tab).toContainText('2')
  await tab.click()
  await page.getByRole('checkbox', { name: 'TEST Film vert' }).uncheck()
  await page.getByRole('button', { name: 'Noter 1 « Vu »' }).click()
  await expect(tab).toContainText('0')
  // Le réglage ne vient qu'après une première liste validée.
  await expect(page.getByRole('checkbox', { name: 'Les noter tout seul à l’ouverture' })).not.toBeChecked()
  const state = (id: string) => page.goto(`/#/cd/${id}`).then(() => page.getByRole('radio', { name: 'Vu', exact: true }))
  await expect(await state('b')).toBeChecked()
  await expect(page.getByText('12/12/2026')).toBeVisible()
  await expect(await state('c')).not.toBeChecked()
})

test('appli : texte, acteurs et affiche du serveur à défaut, et « Vu » envoyé d’un bouton', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost|192\.168)/, (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {} }))
  const seen = { media: 'video', pileStatus: 'fini', enjoyedAt: [Date.parse('2026-12-12T20:00:00Z')] }
  await linked(page, [item('a', 'TEST Film bleu', seen)])
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const sent: string[] = []
  let Played = false
  await page.route(/192\.168\.1\.20:8096\/(Items|UserPlayedItems|UserItems)/, (r) => {
    const method = r.request().method()
    if (method === 'OPTIONS') return r.fulfill({ status: 204, headers: cors })
    const url = new URL(r.request().url())
    if (method !== 'GET') {
      sent.push(`${method} ${url.pathname} ${url.searchParams.get('datePlayed') ?? r.request().postData() ?? ''}`.trim())
      if (url.pathname.startsWith('/UserPlayedItems')) Played = method === 'POST'
      return r.fulfill({ headers: cors, json: {} })
    }
    const UserData = { Played, PlaybackPositionTicks: Played ? 0 : 7 }
    const People = [{ Name: 'TEST Actrice', Type: 'Actor' }]
    return r.fulfill({
      headers: cors,
      json: { Items: [{ Id: 'bleu', Type: 'Movie', Name: 'TEST Film bleu', Overview: 'TEST texte du serveur', People, UserData }] },
    })
  })
  await page.goto('/#/cd/a')
  await expect(page.getByText('TEST texte du serveur')).toBeVisible()
  await expect(page.getByText('TEST Actrice')).toBeVisible()
  const button = page.getByRole('button', { name: 'Noter « Vu » sur Jellyfin' })
  await button.click()
  await expect(button).toHaveCount(0)
  expect(sent).toEqual(['POST /UserPlayedItems/bleu 2026-12-12T20:00:00.000Z'])
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(button).toBeVisible()
  expect(sent.slice(1)).toEqual(['DELETE /UserPlayedItems/bleu', 'POST /UserItems/bleu/UserData {"PlaybackPositionTicks":7}'])
  // Rien du serveur n'est gardé : sans lui, la fiche est comme avant.
  const kept = await page.evaluate(
    () =>
      new Promise<string>((done) => {
        const open = indexedDB.open('trieur-cd')
        open.onsuccess = () => {
          const all = open.result.transaction('cds').objectStore('cds').getAll()
          all.onsuccess = () => done(JSON.stringify(all.result))
        }
      }),
  )
  expect(kept).not.toMatch(/texte du serveur|Actrice/)
})

interface Opened {
  method: string
  url?: string
  position?: number
  name?: string
  authorization?: string
}
const openedOn = (page: Page) => page.evaluate(() => (window as unknown as { opened: Opened[] }).opened)

test('Android : un film s’ouvre dans une appli du téléphone, sans le jeton, et Jellyfin sait où il s’est arrêté', async ({ page }) => {
  await linked(page, [item('v', 'TEST Film bleu', { media: 'video' })])
  const stopped: unknown[] = []
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  await page.route(`${HOME}/Videos/**`, (r) => r.fulfill({ status: 200, headers: cors }))
  await page.route(`${HOME}/Sessions/Playing/Stopped`, (r) => {
    if (r.request().method() === 'POST') stopped.push(r.request().postDataJSON())
    return r.fulfill({ status: 204, headers: cors })
  })
  await page.goto('/#/cd/v')
  await page.getByRole('button', { name: 'Regarder en ligne' }).click()
  const phone = page.getByRole('region', { name: 'Chez moi' }).getByRole('listitem').filter({ hasText: 'Ce téléphone' })
  await phone.getByRole('button', { name: 'Ouvrir' }).click()
  await expect.poll(() => stopped).toEqual([{ ItemId: 'bleu', PositionTicks: 600 * 1e7 }])
  const [video] = await openedOn(page)
  expect(video).toMatchObject({ method: 'video', position: 0 })
  expect(video.url).toContain(`${HOME}/Videos/bleu/stream?static=true`)
  expect(JSON.stringify(video)).not.toContain('local-test-placeholder')
})

test('Android : une BD du serveur s’ouvre dans la liseuse', async ({ page }) => {
  await linked(page, [item('b', 'TEST La digue', { media: 'livre', artist: 'TEST', series: 'TEST Koro', volume: 7 })])
  await page.route(`${HOME}/Items?**`, (r) =>
    r.fulfill({
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      json: { Items: [{ Id: 'k', Type: 'Book', Name: 'TEST Koro T07', Path: '/bd/TEST Koro/TEST Koro T07.cbz' }] },
    }),
  )
  await page.goto('/#/cd/b')
  await page.getByRole('button', { name: 'Lire en ligne' }).click()
  await page.getByRole('region', { name: 'Chez moi' }).getByRole('button', { name: 'Ouvrir' }).click()
  await expect.poll(async () => (await openedOn(page)).find((o) => o.method === 'book')?.name).toBe('TEST Koro T07.cbz')
  expect((await openedOn(page)).find((o) => o.method === 'book')?.url).toBe(`${HOME}/Items/k/Download`)
})
