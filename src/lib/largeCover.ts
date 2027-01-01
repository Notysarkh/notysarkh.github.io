/** La même image en plus grand, pour les sites dont l'adresse dit la taille ; sinon, l'adresse telle quelle. */
export function largeCover(url: string): string {
  return url
    .replace(/^(https:\/\/covers\.openlibrary\.org\/.+)-M\.jpg/, '$1-L.jpg')
    .replace(/^(https:\/\/coverartarchive\.org\/.+\/front)-250$/, '$1-500')
    .replace(/^(https:\/\/image\.tmdb\.org\/t\/p)\/w185\//, '$1/w500/')
}
