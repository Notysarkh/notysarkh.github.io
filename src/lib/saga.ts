/** Nom de la saga d'un coffret, sans « l'intégrale », « coffret »… (« Les Tuche, l'intégrale 5 films » → « Les Tuche »). */
export function sagaFromBoxTitle(title: string): string {
  return title
    .replace(
      /\s*[,:\-–]?\s*(?:(?:le|la|l['’])\s*)?(?:coffret|int[ée]grale|trilogie|t[ée]tralogie|quadrilogie|hexalogie|saga|collection)\b.*$/i,
      '',
    )
    .replace(/[\s.,;:\-–]+$/, '')
    .trim()
}
