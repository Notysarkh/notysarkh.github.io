import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { detailsQuery, filmDraftFromWikidata, gameDraftFromWikidata, groupDetails, pickFilmYear } from './wikidata'

// Wikidata : films, séries et jeux par leur titre, sans clé. Réponses SPARQL enregistrées (simplifiées).

const uri = (q: string) => ({ value: `http://www.wikidata.org/entity/${q}` })
const lit = (value: string) => ({ value })
const FILM_KINDS = { Q11424: 'film', Q5398426: 'serie' } as const

describe('Wikidata', () => {
  it('la requête ne contient que des identifiants (jamais le texte tapé)', () => {
    const q = detailsQuery(['Q25188', '"; DROP', 'Q42'], ['Q11424'], 'en')
    expect(q).toContain('wd:Q25188 wd:Q42')
    expect(q).not.toContain('DROP')
    expect(q).toContain('"en,fr,mul"')
  })

  it('regroupe les lignes par objet : la plus ancienne année, sans doublons ; écarte les contenus pour adultes', () => {
    const rows = [
      {
        item: uri('Q25188'),
        type: uri('Q11424'),
        date: lit('2010-07-08T00:00:00Z'),
        creatorLabel: lit('Christopher Nolan'),
        genreLabel: lit('drame'),
      },
      {
        item: uri('Q25188'),
        type: uri('Q11424'),
        date: lit('2010-07-16T00:00:00Z'),
        creatorLabel: lit('Christopher Nolan'),
        genreLabel: lit('cinéma de science-fiction'),
      },
      {
        item: uri('Q1079'),
        type: uri('Q5398426'),
        date: lit('2008-01-20T00:00:00Z'),
        creatorLabel: lit('Vince Gilligan'),
        genreLabel: lit('http://www.wikidata.org/.well-known/genid/x'),
      },
      { item: uri('Q999'), type: uri('Q11424'), genreLabel: lit('film pornographique') },
      { item: uri('Q5'), type: uri('Q5') },
    ]
    const d = groupDetails(rows, FILM_KINDS)
    expect([...d.keys()]).toEqual(['Q25188', 'Q1079'])
    expect(d.get('Q25188')).toMatchObject({
      kind: 'film',
      year: 2010,
      creators: ['Christopher Nolan'],
      genres: ['drame', 'cinéma de science-fiction'],
    })
    expect(d.get('Q1079')).toMatchObject({ kind: 'serie', year: 2008, genres: [] })
  })

  it('fiche de film et de série (« Série TV » pour ranger les saisons ensemble)', () => {
    const film = filmDraftFromWikidata(
      { id: 'Q25188', label: 'Inception' },
      { id: 'Q25188', kind: 'film', year: 2010, creators: ['Christopher Nolan'], genres: ['drama'], platforms: [], publishers: [] },
    )
    expect(film).toMatchObject({
      media: 'video',
      title: 'Inception',
      artist: 'Christopher Nolan',
      artistSort: 'Nolan, Christopher',
      year: 2010,
      genres: ['drama'],
    })
    const serie = filmDraftFromWikidata(
      { id: 'Q1079', label: 'Breaking Bad' },
      { id: 'Q1079', kind: 'serie', year: 2008, creators: [], genres: ['crime'], platforms: [], publishers: [] },
    )
    expect(serie).toMatchObject({ artist: 'Réalisateur inconnu', series: 'Breaking Bad', genres: ['Série TV', 'crime'] })
  })

  it('fiche de jeu : console reconnue si une seule, sinon celle choisie, sinon à choisir', () => {
    const base = { id: 'Q1', kind: 'jeu' as const, year: 1996, creators: [], genres: [], publishers: ['Nintendo'] }
    expect(gameDraftFromWikidata({ id: 'Q1', label: 'Super Mario 64' }, { ...base, platforms: ['Nintendo 64'] })).toMatchObject({
      platform: 'n64',
      artist: 'Nintendo',
      confidence: 85,
    })
    const multi = { ...base, platforms: ['Xbox 360', 'Microsoft Windows'] }
    expect(gameDraftFromWikidata({ id: 'Q1', label: 'Halo 3' }, multi).platform).toBeUndefined()
    expect(gameDraftFromWikidata({ id: 'Q1', label: 'Halo 3' }, multi, 'x360').platform).toBe('x360')
  })
})

describe('année d’un film (pickFilmYear)', () => {
  const film = (year: number, creators: string[], title = 'Le Phare') => ({
    titles: [title],
    d: { id: `Q${year}`, kind: 'film' as const, year, creators, genres: [], platforms: [], publishers: [] },
  })
  const both = [film(2021, ['Ana Ruiz']), film(1984, ['Léa Nord', 'Hugo Blanc'])]
  it('le réalisateur départage deux films du même titre, même s’il n’est pas le premier cité', () => {
    expect(pickFilmYear(both, { title: 'le phare', director: 'Hugo Blanc' })).toBe(1984)
    expect(pickFilmYear(both, { title: 'Le Phare', director: 'Paul Autre' })).toBeUndefined()
  })
  it('jamais un film sorti après le DVD, et rien si le doute reste', () => {
    expect(pickFilmYear(both, { title: 'Le Phare' })).toBeUndefined()
    expect(pickFilmYear(both, { title: 'Le Phare', edition: 2005 })).toBe(1984)
    expect(pickFilmYear(both, { title: 'Le Phare', near: 2020 })).toBe(2021)
    expect(pickFilmYear([film(1984, [], 'Le Phare 2')], { title: 'Le Phare' })).toBeUndefined()
  })
})
