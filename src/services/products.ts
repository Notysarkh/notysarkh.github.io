import type { MediaKind } from '../lib/media'
import { Throttle, throttledJson, type Priority } from '../lib/throttle'

// Nom d'un produit par son code-barres (version internationale, étape 1).
// Les DVD, Blu-ray et jeux américains ou britanniques ne sont pas dans le catalogue de la BnF, et aucune base de
// codes-barres gratuite n'accepte les appels d'une appli web (UPCitemdb, Library of Congress : testé le 05/12/2026).
// Open Products Facts (base libre et collaborative, sans clé) en connaît quelques-uns : son nom de produit sert alors
// à lancer tout seul la recherche par titre (TMDB, RAWG, BnF). Sinon, l'appli propose la recherche par titre.

const throttle = new Throttle(500)

/** Le nom du produit (ex. « Harry Potter and the Philosopher's Stone DVD »), ou rien s'il est inconnu. */
export async function productName(code: string, priority: Priority = 'normal'): Promise<string | undefined> {
  const data = await throttledJson<{
    status?: number
    product?: { product_name?: string; product_name_en?: string; product_name_fr?: string }
  }>(
    throttle,
    `https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_en,product_name_fr`,
    {},
    priority,
    0,
  ).catch(() => undefined)
  const p = data?.status === 1 ? data.product : undefined
  const name = p?.product_name || p?.product_name_en || p?.product_name_fr
  return name?.trim() || undefined
}

// Mots de format, d'édition ou de console, inutiles (voire gênants) pour chercher un titre.
const FILM_NOISE =
  /\b(dvd|blu[\s-]?ray|bd|4k|ultra\s*hd|uhd|hd\s*dvd|steelbook|widescreen|full\s*screen|digital\s*copy|region\s*\d|pal|ntsc|import|box\s*set|coffret|[ée]dition|edition|special|collector'?s?|limited|deluxe|ultimate|extended|director'?s\s*cut|anniversary|\d+[\s-]?discs?|zone\s*\d)\b/gi
const GAME_NOISE =
  /\b(ps[1-5]|ps\s?vita|psp|playstation\s*\d?|xbox(\s*(one|360|series\s*[xs]))?|nintendo|switch|wii\s*u?|gamecube|3ds|ds|game\s*boy(\s*(advance|color))?|gba|pc|dvd[\s-]?rom|cd[\s-]?rom|mac|sega|dreamcast|saturn|mega\s*drive|genesis|pal|ntsc|import|[ée]dition|edition|game\s*of\s*the\s*year|goty|complete|collector'?s?|limited|deluxe|ultimate|standard|video\s*game|jeu\s*vid[ée]o)\b/gi

// (fin de mot écrite à la main : « \b » ne reconnaît pas une lettre accentuée comme le « é » de « société »)
const BOARD_NOISE =
  /(?<![\p{L}\d])(jeu\s*de\s*soci[ée]t[ée]|board\s*game|version\s*fran[cç]aise|vf|[ée]dition|nouvelle\s*[ée]dition)(?![\p{L}\d])/giu

/** Le titre seul, sans le format, l'édition ni la console : « Halo 3 (Xbox 360) - Limited Edition » → « Halo 3 ». */
export function titleFromProductName(name: string, media: MediaKind): string {
  return name
    .replace(/[([{][^)\]}]*[)\]}]/g, ' ')
    .replace(media === 'jeu' ? GAME_NOISE : media === 'societe' ? BOARD_NOISE : FILM_NOISE, ' ')
    .replace(/\s+[-–:|/]\s*$/, ' ')
    .replace(/\s*[-–|/]\s*(?=[-–|/]|$)/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/[\s,:;–-]+$/, '')
}
