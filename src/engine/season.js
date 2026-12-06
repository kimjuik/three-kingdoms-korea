// 계절과 날씨. 7월은 수확월, 6~7월은 장마, 10~12월은 겨울이다.
// 계절은 곧 기회이자 위험이다 — 수확 직전의 성을 빼앗으면 그 해 수확을 얻고, 장마에는 배가 뜨기 어렵고,
// 겨울에는 남의 땅에서 싸우는 원정군이 지친다.
import { FACTIONS } from './state.js';
import { policyFlag } from './policy.js';

export const MONSOON_MONTHS = [6, 7];
export const TYPHOON_MONTHS = [8, 9];
export const isWinter = (month) => month >= 10;
export const isMonsoon = (month) => month === 6 || month === 7;

/** 이 달에 플레이어가 알아 두어야 할 계절의 사정 (화면 표시용) */
export function seasonNotes(state) {
  const m = state.turn.month;
  const out = [];
  if (m === 7) {
    out.push({ id: 'harvest', text: '수확월', tone: 'good', desc: '이 달이 끝날 때 수확이 들어옵니다. 이달 안에 빼앗은 성의 수확은 새 주인의 것입니다.' });
  }
  if (isMonsoon(m)) {
    out.push({ id: 'monsoon', text: '장마', tone: 'warn', desc: '비가 잦아 배가 뜨기 어렵습니다. 수군 장수 없이는 해로로 출진할 수 없고, 활 시위가 늘어져 궁병의 위력이 20% 떨어집니다.' });
  }
  if (isWinter(m)) {
    out.push({ id: 'winter', text: '겨울', tone: 'warn', desc: '남의 땅에서 싸우는 원정군은 사기 −12 · 이동 −1 · 군량 소모 +30%입니다. 고구려는 국책 ‘산성 방비’를 세우면 받지 않습니다.' });
  }
  if (TYPHOON_MONTHS.includes(m)) {
    out.push({ id: 'typhoon', text: '태풍', tone: 'warn', desc: '태풍이 잦아 해로의 풍랑으로 병력의 25%를 잃을 수 있습니다. 수군 장수와 함께라면 무사합니다.' });
  }
  return out;
}

/**
 * 해로를 건널 수 있는가, 건넌다면 풍랑으로 잃는 비율.
 * 수군 특기가 있는 장수가 이끌거나 바다에 익숙한 나라(왜), 해로에 강한 국책을 세운 나라는 아무 잃는 것이 없다
 */
export function seaCrossing(state, fid, month, hasNavy) {
  const safe = hasNavy || policyFlag(state, fid, 'noSeaLoss') || !!FACTIONS[fid]?.bonus?.seaLossFree;
  if (safe) return { ok: true, loss: 0, safe: true };
  if (isMonsoon(month)) return { ok: false, loss: 0, safe: false, reason: '장마철이라 배가 뜨기 어렵습니다. 수군 특기가 있는 장수를 편성하면 출진할 수 있습니다.' };
  return { ok: true, loss: TYPHOON_MONTHS.includes(month) ? 0.25 : 0.1, safe: false };
}

/** 겨울 원정의 불이익. 없으면 null */
export function winterPenalty(state, attackerFid, month) {
  if (!isWinter(month) || policyFlag(state, attackerFid, 'noWinter')) return null;
  return { morale: -12, move: -1, prov: 1.3 };
}

/** 이 달의 궁병 위력 배율 (장마에는 활 시위가 늘어진다) */
export const archerSeasonMul = (month) => (isMonsoon(month) ? 0.8 : 1);
