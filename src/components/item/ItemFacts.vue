<script setup lang="ts">
import { computed } from 'vue'
import type { Cd } from '../../db/types'
import { fmtDate, lang, shown, t } from '../../i18n'
import { BOARD_CONDITION_LABELS, boardInfoText, boardSearchLink } from '../../lib/boardGames'
import { gameCopyText } from '../../lib/gameInfo'
import { mediaOf } from '../../lib/media'
import { estimatedValue, money } from '../../services/prices'
import EnjoyButton from '../EnjoyButton.vue'
import Icon from '../Icon.vue'
import ScoreChips from '../ScoreChips.vue'

// Fiche, sous le titre : achat, exemplaire, prêt, notes et valeur.

const props = defineProps<{
  /** La fiche lue en direct dans la base. */
  live: Cd
  /** La fiche affichée (avec la modification en cours). */
  shownCd: Cd
}>()

/** Jeu de société : « 2 à 4 joueurs · dès 10 ans · Complet · Extension de Catan ». */
function boardDetails(cd: Cd): string {
  return [
    // (la durée est déjà sous le titre)
    boardInfoText({ ...cd, durationMin: undefined }),
    cd.boardCondition && BOARD_CONDITION_LABELS[cd.boardCondition],
    cd.isExpansion && (cd.series ? t('Extension de {name}', { name: cd.series }) : t('Extension')),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** « Brocante · le 05/12/2026 » (le prix est au-dessus). */
const purchaseText = (p: NonNullable<Cd['purchase']>) =>
  [p.place && shown(p.place), p.date && t('le {date}', { date: fmtDate(p.date) })].filter(Boolean).join(' · ')

/** Valeur retenue (la mienne, sinon l'estimation Discogs), lue en direct. */
const estimate = computed(() => estimatedValue(props.live))
</script>

<template>
  <div class="facts">
    <!-- Ma note et l'achat : deux tuiles côte à côte, lisibles d'un coup d'œil. -->
    <div v-if="shownCd.rating !== undefined || live.purchase" class="tiles2">
      <div v-if="shownCd.rating !== undefined" class="fact">
        <span class="small muted">{{ t('Ma note') }}</span>
        <span class="big"
          ><strong>{{ shownCd.rating }}</strong
          >/100</span
        >
      </div>
      <div v-if="live.purchase" class="fact">
        <span class="small muted">{{ t('Acheté') }}</span>
        <span v-if="live.purchase.price != null" class="big"
          ><strong>{{ money(live.purchase.price) }}</strong></span
        >
        <span v-if="purchaseText(live.purchase)" class="small">{{ purchaseText(live.purchase) }}</span>
      </div>
    </div>
    <p v-if="mediaOf(live) === 'jeu' && gameCopyText(live)" class="small"><Icon name="game" /> {{ gameCopyText(live) }}</p>
    <p v-if="mediaOf(live) === 'societe' && boardDetails(live)" class="small"><Icon name="dice" /> {{ boardDetails(live) }}</p>
    <p v-if="live.bggId" class="small">
      <a :href="`https://boardgamegeek.com/boardgame/${encodeURIComponent(live.bggId)}`" target="_blank" rel="noopener">{{
        t('Voir sur BoardGameGeek')
      }}</a>
    </p>
    <p v-if="mediaOf(live) === 'societe' && !(live.bggId && lang.current === 'en')" class="small">
      <a :href="boardSearchLink(live.title).url" target="_blank" rel="noopener">{{ boardSearchLink(live.title).label }}</a>
    </p>
    <p v-if="live.missingPieces" class="small">{{ t('Manque : {what}', { what: live.missingPieces }) }}</p>
    <p v-if="live.loan" class="small loan">
      {{ t('Prêté à {name} depuis le {date}', { name: live.loan.to, date: fmtDate(live.loan.at) }) }}
    </p>
    <p v-if="live.forTrade" class="small">
      <span class="badge badge-info">{{ t('à échanger / à vendre') }}</span>
    </p>
    <ScoreChips :cd="shownCd" links />
    <EnjoyButton :cd="live" part="log" />
    <p v-if="live.myValue != null || live.market" class="value small">
      <Icon name="euro" />
      <template v-if="estimate">
        <strong>{{ money(estimate.value, estimate.currency) }}</strong>
        <span class="muted">
          ({{
            estimate.source === 'moi'
              ? t('ma valeur')
              : estimate.source === 'conseille'
                ? t('prix conseillé Discogs, état {condition}', { condition: estimate.condition ?? '' })
                : t('le moins cher sur Discogs')
          }})</span
        >
      </template>
      <template v-else>{{ t('Pas de prix sur Discogs') }}</template>
      <template v-if="live.market?.lowest != null && estimate?.source !== 'plus-bas'">
        · {{ t('le moins cher {price}', { price: money(live.market.lowest, live.market.lowestCurrency ?? 'EUR') }) }}</template
      >
      <template v-if="live.market?.forSale != null"> · {{ t('{n} en vente', { n: live.market.forSale }) }}</template>
      <template v-if="live.market?.at"> · {{ t('le {date}', { date: fmtDate(live.market.at) }) }}</template>
      <a
        v-if="live.discogsReleaseId"
        :href="`https://www.discogs.com/sell/release/${live.discogsReleaseId}`"
        target="_blank"
        rel="noopener"
      >
        · {{ t('voir sur Discogs ↗') }}</a
      >
    </p>
  </div>
</template>

<style scoped>
.loan {
  color: var(--warn);
  font-weight: 700;
}
.tiles2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 6px 0 12px;
}
.fact {
  display: flex;
  flex-direction: column;
  padding: 11px 14px;
  border-radius: 16px;
  background: var(--surface);
}
.fact:only-child {
  grid-column: 1 / -1;
}
.big strong {
  font-size: 1.45rem;
  letter-spacing: -0.02em;
}
.facts p {
  margin: 4px 0 8px;
}
</style>
