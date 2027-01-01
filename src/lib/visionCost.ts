// Coût estimé d'une lecture de photo par Claude Haiku 5.5, à partir des jetons comptés par Anthropic
// (champ `usage` de la réponse). Tarifs relevés sur platform.claude.com/docs/about-claude/pricing le 13/12/2026,
// en dollars US par million de jetons. Au-delà de 100 000 jetons d'entrée dans une même demande, tout coûte 5 fois plus.

export interface VisionUsage {
  input_tokens: number
  output_tokens: number
  cache_creation_input_tokens?: number | null
  cache_read_input_tokens?: number | null
  /** Détail de la réponse : jetons de réflexion, déjà comptés dans output_tokens. */
  output_tokens_details?: { thinking_tokens: number } | null
}

/** Dépense cumulée sur cet appareil (pas dans les sauvegardes). */
export interface VisionSpend {
  /** Total estimé, en dollars US. */
  usd: number
  /** Nombre de photos lues. */
  photos: number
  /** Début du comptage (0 = rien encore). */
  since: number
}

const PER_MILLION = { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 }
const LONG_PROMPT = 100_000
const LONG_FACTOR = 5

/** Coût d'une demande, en dollars US. */
export function visionCostUsd(u: VisionUsage): number {
  const write = u.cache_creation_input_tokens ?? 0
  const read = u.cache_read_input_tokens ?? 0
  const factor = u.input_tokens + write + read > LONG_PROMPT ? LONG_FACTOR : 1
  const sum =
    u.input_tokens * PER_MILLION.input +
    u.output_tokens * PER_MILLION.output +
    write * PER_MILLION.cacheWrite +
    read * PER_MILLION.cacheRead
  return (sum * factor) / 1_000_000
}

/** Ajoute une demande au cumul. */
export function addVisionCost(spend: VisionSpend, u: VisionUsage, now = Date.now()): VisionSpend {
  return { usd: spend.usd + visionCostUsd(u), photos: spend.photos + 1, since: spend.since || now }
}
