// 인물마다 다른 초상화: 모든 인물이 저마다 assets/web/portraits/<아이디>.webp 를 쓴다 (tools/gen_portrait_prompts.mjs 참고).
// 초상화 위의 가는 색 띠만 관등의 옷색을 따른다 (data/ranks.js dress)
import { rankOf } from '../engine/state.js';
import { RANKS } from '../data/ranks.js';
import { INDIVIDUAL_PORTRAITS } from '../data/portraits.js';

/** 여성 인물 */
const FEMALE_IDS = new Set([
  'seondeok', 'jindeok', 'kogyoku', 'myunghwa', 'munhui', 'okchun', 'seolhwa', 'yeongrang',
]);

const portraitPath = (id) => `assets/web/portraits/${id}.webp`;

/** 목록에 없는 인물의 뒷받침 — 세력·계급·문무 아키타입 초상화 */
export function portraitImageFor(state, officer, factionOverride) {
  if (officer && INDIVIDUAL_PORTRAITS.has(officer.id)) return portraitPath(officer.id);
  const fid = factionOverride || (officer && officer.faction) || 'neutral';
  const isFemale = officer ? FEMALE_IDS.has(officer.id) : false;
  const isRuler = officer && state?.factions?.[fid]?.ruler === officer.id;
  const isWarrior = officer ? (officer.war + officer.lead >= officer.int + officer.pol) : true;
  const age = officer && state ? Math.max(15, state.turn.year - officer.birth) : 32;

  if (fid === 'goguryeo') {
    if (isRuler) return 'assets/web/portraits/bojang.webp';
    return isWarrior ? 'assets/web/portraits/yang_manchun.webp' : 'assets/web/portraits/yeon_gaesomun.webp';
  }
  if (fid === 'baekje') {
    if (isRuler) return 'assets/web/portraits/uija.webp';
    return isWarrior ? 'assets/web/portraits/gyebaek.webp' : 'assets/web/portraits/uija.webp';
  }
  if (fid === 'silla') {
    if (isFemale) return 'assets/web/portraits/seondeok.webp';
    if (age <= 28 && isWarrior) return 'assets/web/portraits/hwarang_youth.webp';
    return isWarrior ? 'assets/web/portraits/kim_yusin.webp' : 'assets/web/portraits/kim_chunchu.webp';
  }
  if (fid === 'tang') {
    if (isRuler) return 'assets/web/portraits/taizong.webp';
    return isWarrior ? 'assets/web/portraits/su_dingfang.webp' : 'assets/web/portraits/taizong.webp';
  }
  if (fid === 'wa') {
    if (isFemale) return 'assets/web/portraits/kogyoku.webp';
    return 'assets/web/portraits/nakanooe.webp';
  }
  return 'assets/web/portraits/neutral_chief.webp';
}

/**
 * 장수의 수묵·금박 초상화 HTML을 만든다. 그림은 제것을 그대로 다 보이고, 그 위 가는 색 띠가 관등의 옷색을 나타낸다
 * @param {any} state
 * @param {any} officer
 * @param {{factionOverride?: string, size?: number}} [opts] size는 옛 호출 부분과 맞추기 위해 남겨 둔 것일 뿐이다 — 초상화의 크기는 CSS가 정한다
 */
export function renderPortrait(state, officer, opts = {}) {
  const fid = opts.factionOverride || (officer && officer.faction) || 'neutral';
  const rank = officer && state ? rankOf(state, officer) : null;
  const fallbackRank = (RANKS[fid] && RANKS[fid][RANKS[fid].length - 1]) || RANKS.neutral[3];
  const robeColor = (rank && rank.dress?.robe) || fallbackRank.dress?.robe || '#d4af64';
  const imgSrc = portraitImageFor(state, officer, opts.factionOverride);
  const alt = officer ? `${officer.name} 초상화` : '장수 초상화';
  return `<span class="portrait-wrap">
    <img class="portrait-img" src="${imgSrc}" alt="${alt}" loading="lazy" />
    <span class="portrait-rank-stripe" style="background:${robeColor};"></span>
  </span>`;
}
