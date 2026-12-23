import { t } from '../i18n'

/** Nom de la base d'où vient une proposition, d'après sa clé (« bnf:… », « gb:… », « tmdb:… »…). */
export function sourceLabel(key: string): string {
  const prefix = key.split(':')[0]
  return (
    (
      {
        bnf: 'BnF',
        ol: 'Open Library',
        gb: 'Google Books',
        tmdb: 'TMDB',
        rawg: 'RAWG',
        mb: 'MusicBrainz',
        wd: 'Wikidata',
        gupc: 'GameUPC',
        // Jeu de société tel que tapé ou lu sur la boîte.
        societe: t('Saisie'),
      } as Record<string, string>
    )[prefix] ?? 'Discogs'
  )
}
