import { describe, expect, it } from 'vitest'
import { buildPlan } from '../classification/engine'
import { defaultVideoRules } from '../classification/themes'
import type { Cd } from '../db/types'
import { parseSru } from './books'
import { filmDraftFromBnf, filmGenres, filmYearFromBnf, needsFilmYear, videoFormatFrom, videoSize } from './films'
import { sagaFromBoxTitle } from '../lib/saga'
import { bestTmdbMatch, sagaName, toSaga } from './tmdb'

// Vraies réponses du catalogue de la BnF (enregistrées le 14/11/2026).
import amelieDvd from './fixtures/bnf-3384442032803.xml?raw'
import intouchablesBr from './fixtures/bnf-3384442252324.xml?raw'
import intouchablesDvd from './fixtures/bnf-3384442252317.xml?raw'
// Coffrets (enregistrés le 16/11/2026)
import hpBox from './fixtures/bnf-coffret-7321910230527.xml?raw'
import tucheBox from './fixtures/bnf-coffret-3388337129708.xml?raw'
import dawsonS1 from './fixtures/bnf-coffret-3333290001387.xml?raw'
import reliques from './fixtures/bnf-coffret-5051889155195.xml?raw'

const draftOf = (xml: string, ean: string) => filmDraftFromBnf(parseSru(xml).records[0], ean)

describe('films : notices BnF', () => {
  it('Amélie Poulain (DVD) : réalisateur, comédie, DVD', () => {
    const d = draftOf(amelieDvd, '3384442032803')
    expect(d.media).toBe('video')
    expect(d.title).toBe("Le fabuleux destin d'Amélie Poulain")
    expect(d.artist).toBe('Jean-Pierre Jeunet')
    expect(d.artistSort).toBe('Jeunet, Jean-Pierre')
    expect(d.videoFormat).toBe('dvd')
    expect(d.genres.join(' ')).toMatch(/comédie/)
    expect(d.heightCm).toBe(19)
    expect(d.thicknessMm).toBe(14)
  })

  it('Intouchables (Blu-ray, notice pauvre) : Blu-ray reconnu, genre à compléter', () => {
    const d = draftOf(intouchablesBr, '3384442252324')
    expect(d.videoFormat).toBe('bluray')
    expect(d.heightCm).toBe(17)
    expect(d.genres).toEqual([])
    expect(d.confidence).toBe(85)
  })

  it('Intouchables (DVD) : deux réalisateurs, le premier sert au tri', () => {
    const d = draftOf(intouchablesDvd, '3384442252317')
    expect(d.artistSort).toBe('Toledano, Éric')
    expect(d.genres.join(' ')).toMatch(/comédie/)
  })
})

describe('films : année du film, pas celle du DVD', () => {
  it('copyright de la jaquette : 2001 et non 2010 ; l’année du DVD est gardée à part', () => {
    expect(draftOf(amelieDvd, '3384442032803')).toMatchObject({ year: 2001, releaseYear: 2010 })
    expect(draftOf(intouchablesDvd, '3384442252317')).toMatchObject({ year: 2011, releaseYear: 2012 })
  })
  it('acteurs et durée de la même notice', () => {
    expect(draftOf(amelieDvd, '3384442032803')).toMatchObject({
      actors: ['Audrey Tautou', 'Mathieu Kassovitz', 'Rufus'],
      durationMin: 120,
    })
    expect(draftOf(intouchablesDvd, '3384442252317')).toMatchObject({
      actors: ['François Cluzet', 'Omar Sy', 'Anne Le Ny'],
      durationMin: 112,
    })
    const poor = draftOf(intouchablesBr, '3384442252324')
    expect([poor.actors, poor.durationMin]).toEqual([undefined, undefined])
  })
  it('notice sans année du film : la case reste vide', () => {
    const d = draftOf(intouchablesBr, '3384442252324')
    expect(d.year).toBeUndefined()
    expect(d.releaseYear).toBe(2012)
  })
  it('le film lié à la notice l’emporte sur les copyrights', () => {
    const f = (tag: string, sub: Record<string, string[]>) => ({ tag, sub })
    const r = { fields: [f('100', { a: ['20181115d2018       y0frey50'] }), f('306', { a: ['cop. 1979', 'cop. 2031'] })] }
    expect(filmYearFromBnf(r)).toEqual({ year: 1979, sure: false })
    r.fields.push(f('500', { n: ['film', '1982'] }))
    expect(filmYearFromBnf(r)).toEqual({ year: 1982, sure: true })
  })
  it('coffret et saison de série : l’année de l’édition', () => {
    const box = draftOf(hpBox, '7321910230527')
    expect(box.year).toBe(2009)
    expect(needsFilmYear(box)).toBe(false)
    expect(needsFilmYear({ ...draftOf(dawsonS1, '3333290001387'), year: 2004, releaseYear: 2004 })).toBe(false)
  })
  it('fiches déjà dans la collection : seule une année reprise du DVD est à revoir', () => {
    const d = { ...draftOf(intouchablesBr, '3384442252324'), year: 2012 }
    expect(needsFilmYear(d)).toBe(true)
    expect(needsFilmYear({ ...d, year: 2011 })).toBe(false)
    expect(needsFilmYear({ ...d, source: 'manuel' })).toBe(false)
    expect(needsFilmYear({ ...d, tmdbId: 'movie:1' })).toBe(false)
  })
})

describe('films : support, genres, épaisseur', () => {
  it('lit le support et le nombre de disques', () => {
    expect(videoFormatFrom('2 DVD vidéo monofaces simple couche zone 2 (2 h)')).toEqual({ format: 'dvd', discCount: 2 })
    expect(videoFormatFrom('5 BD vidéo (8 h 55 min)')).toEqual({ format: 'bluray', discCount: 5 })
    expect(videoFormatFrom('1 disque Blu-ray 4K Ultra HD')).toEqual({ format: 'uhd', discCount: 1 })
    expect(videoSize('dvd', 5).thicknessMm).toBe(28)
  })
  it('anciens et autres supports : VHS, Betamax, LaserDisc, HD DVD, clé USB', () => {
    expect(videoFormatFrom('2 vidéocassettes (VHS) (3 h 10 min) : coul., SECAM')).toEqual({ format: 'vhs', discCount: 2 })
    expect(videoFormatFrom('1 vidéocassette (Betamax)')).toEqual({ format: 'betamax', discCount: 1 })
    expect(videoFormatFrom('2 vidéodisques (LaserDisc)')).toEqual({ format: 'laserdisc', discCount: 2 })
    expect(videoFormatFrom('1 disque HD DVD')).toEqual({ format: 'hddvd', discCount: 1 })
    expect(videoFormatFrom('1 clé USB')).toEqual({ format: 'usb', discCount: 1 })
    expect(videoSize('vhs', 2)).toEqual({ thicknessMm: 50, heightCm: 20.5 })
    expect(videoSize('laserdisc', 1)).toEqual({ thicknessMm: 5, heightCm: 31 })
  })
  it('garde les vrais genres ; une série télévisée devient « Série TV »', () => {
    expect(filmGenres(['film policier, thriller, espionnage', 'fiction', 'édition vidéo commerciale'])).toEqual([
      'film policier, thriller, espionnage',
    ])
    expect(filmGenres(["film d'aventures et d'action", 'fiction', "document d'origine : diffusion à la télévision"], 5)).toEqual([
      'Série TV',
    ])
    // Un seul disque diffusé à la télé : un film (« La Cité de la peur »), pas une série
    expect(filmGenres(['film burlesque, comédie', "document d'origine : diffusion à la télévision"], 1)).toEqual([
      'film burlesque, comédie',
    ])
  })
  it('choisit le bon résultat TMDB', () => {
    const r = (title: string, originalTitle?: string) => ({ id: 1, kind: 'movie' as const, title, originalTitle, genres: [] })
    expect(bestTmdbMatch([r('Intouchables 2'), r('Intouchables')], 'Intouchables')?.title).toBe('Intouchables')
    expect(bestTmdbMatch([r('Le Trône de fer', 'Game of Thrones')], 'Game of thrones')?.title).toBe('Le Trône de fer')
  })
})

describe('films : classement (genre puis titre, DVD et Blu-ray mélangés)', () => {
  let n = 0
  const film = (title: string, genres: string[], extra: Partial<Cd> = {}): Cd =>
    ({
      id: `f${++n}`,
      media: 'video',
      artist: 'X',
      artistSort: 'X',
      title,
      genres,
      styles: [],
      format: 'autre',
      discCount: 1,
      thicknessMm: 14,
      coverUrls: [],
      isCompilation: false,
      status: 'identifie',
      confidence: 90,
      confidenceReasons: [],
      source: 'bnf',
      createdAt: 0,
      updatedAt: 0,
      ...extra,
    }) as Cd

  it('range par genre puis par titre ; les saisons d’une série restent ensemble', () => {
    const cds = [
      film('Le Fabuleux Destin d’Amélie Poulain', ['film burlesque, comédie'], { videoFormat: 'dvd' }),
      film('Intouchables', ['film burlesque, comédie'], { videoFormat: 'bluray' }),
      film('Astérix et Obélix : Mission Cléopâtre', ['film burlesque, comédie']),
      film('Game of thrones, saison 2', ['Série TV'], { series: 'Game of thrones', volume: 2 }),
      film('Game of thrones, saison 1', ['Série TV'], { series: 'Game of thrones', volume: 1 }),
      film('Breaking Bad, saison 1', ['Série TV'], { series: 'Breaking Bad', volume: 1 }),
    ]
    const plan = buildPlan(cds, defaultVideoRules())
    expect(plan.themes.find((t) => t.theme.id === 'comedie')!.cds.map((c) => c.title)).toEqual([
      'Astérix et Obélix : Mission Cléopâtre',
      'Le Fabuleux Destin d’Amélie Poulain',
      'Intouchables',
    ])
    expect(plan.themes.find((t) => t.theme.id === 'series')!.cds.map((c) => c.title)).toEqual([
      'Breaking Bad, saison 1',
      'Game of thrones, saison 1',
      'Game of thrones, saison 2',
    ])
  })

  it('un film forcé dans un thème (écran Classement) n’entraîne que lui', () => {
    const a = film('A', ['film burlesque, comédie'])
    const b = film('B', ['film burlesque, comédie'])
    const rules = { ...defaultVideoRules(), cdOverrides: { [a.id]: 'drame' } }
    const plan = buildPlan([a, b], rules)
    expect(plan.placement.get(a.id)?.themeId).toBe('drame')
    expect(plan.placement.get(b.id)?.themeId).toBe('comedie')
  })
})

describe('films : coffrets et sagas', () => {
  it('Harry Potter années 1-5 : coffret, liste des films lue à la BnF, saga « Harry Potter »', () => {
    const d = draftOf(hpBox, '7321910230527')
    expect(d.boxSet).toBe(true)
    expect(d.title).toBe('Harry Potter : années 1-5')
    expect(d.series).toBe('Harry Potter')
    expect(d.contents).toEqual([
      "Harry Potter à l'école des sorciers",
      'Harry Potter et la chambre des secrets',
      "Harry Potter et le prisonnier d'Azkaban",
      'Harry Potter et la coupe de feu',
      "Harry Potter et l'Ordre du Phénix",
    ])
    expect(d.discCount).toBe(5)
  })

  it('« Les Tuche, l’intégrale 5 films » : coffret sans liste, saga « Les Tuche »', () => {
    const d = draftOf(tucheBox, '3388337129708')
    expect(d.boxSet).toBe(true)
    expect(d.contents).toEqual([])
    expect(d.series).toBe('Les Tuche')
  })

  it('une seule saison de série, ou un film en 2 parties sans mot « coffret », n’est pas un coffret', () => {
    expect(draftOf(dawsonS1, '3333290001387').boxSet).toBeUndefined()
    expect(draftOf(reliques, '5051889155195').boxSet).toBeUndefined()
  })

  it('nom de saga', () => {
    expect(sagaFromBoxTitle("Les Tuche, l'intégrale 5 films")).toBe('Les Tuche')
    expect(sagaFromBoxTitle('Le Seigneur des anneaux : la trilogie')).toBe('Le Seigneur des anneaux')
    expect(sagaName('Harry Potter - Saga')).toBe('Harry Potter')
    expect(sagaName('Star Wars - Collection')).toBe('Star Wars')
    expect(sagaName('Retour vers le futur - Saga')).toBe('Retour vers le futur')
  })

  it('saga TMDB : les films par date de sortie', () => {
    const saga = toSaga({
      id: 1241,
      name: 'Harry Potter - Saga',
      poster_path: '/hp.jpg',
      parts: [
        { id: 674, title: 'Harry Potter et la Coupe de feu', release_date: '2005-11-16' },
        { id: 671, title: "Harry Potter à l'école des sorciers", release_date: '2001-11-16' },
      ],
    })
    expect(saga.parts.map((p) => p.id)).toEqual([671, 674])
    expect(saga.posterUrl).toBe('https://image.tmdb.org/t/p/w185/hp.jpg')
  })

  it('une saga reste ensemble, dans l’ordre, coffret en tête, tous supports mélangés', () => {
    let n = 0
    const film = (title: string, extra: Partial<Cd>): Cd =>
      ({
        id: `f${++n}`,
        media: 'video',
        artist: 'George Lucas',
        artistSort: 'Lucas, George',
        title,
        genres: ['Science-Fiction'],
        styles: [],
        format: 'autre',
        discCount: 1,
        thicknessMm: 14,
        coverUrls: [],
        isCompilation: false,
        status: 'identifie',
        confidence: 95,
        confidenceReasons: [],
        source: 'manuel',
        createdAt: 0,
        updatedAt: 0,
        ...extra,
      }) as Cd
    const items = [
      film('Star Wars : L’Empire contre-attaque', { series: 'Star Wars', volume: 5, videoFormat: 'bluray', year: 1980 }),
      film('Alien', { artist: 'Ridley Scott', artistSort: 'Scott, Ridley', year: 1979 }),
      film('Star Wars : Un nouvel espoir', { series: 'Star Wars', volume: 4, videoFormat: 'vhs', year: 1977 }),
      film('Star Wars : la prélogie', {
        series: 'Star Wars',
        boxSet: true,
        contents: ['La Menace fantôme', 'L’Attaque des clones', 'La Revanche des Sith'],
        year: 2005,
      }),
    ]
    const plan = buildPlan(items, defaultVideoRules())
    const order = plan.themes.flatMap((t) => t.cds.map((c) => c.title))
    const sw = order.filter((t) => t.startsWith('Star Wars'))
    expect(sw).toEqual(['Star Wars : la prélogie', 'Star Wars : Un nouvel espoir', 'Star Wars : L’Empire contre-attaque'])
    // côte à côte dans le rangement
    const i = order.indexOf(sw[0])
    expect(order.slice(i, i + 3)).toEqual(sw)
  })
})
