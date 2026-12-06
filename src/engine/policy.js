// 국책. 계절(세 달)마다 두 가지까지 고르고 계절이 지나면 효력이 끝난다. 저마다 얻는 것과 잃는 것이 있어
// 한쪽을 고르면 다른 쪽을 포기하게 된다. 컴퓨터 세력도 사정에 맞게 고른다.
import { POLICIES, POLICY_MAP, POLICY_SLOTS } from '../data/policies.js';
import {
  log, citiesOf, FACTIONS, FACTION_IDS, getCity, neighborsOf, allied, atWar,
} from './state.js';
import { hashUnit } from '../core/rng.js';

export { POLICIES, POLICY_MAP, POLICY_SLOTS };

export const SEASON_NAMES = ['봄', '여름', '가을', '겨울'];
export const seasonIndexOf = (month) => Math.floor((month - 1) / 3);
export const seasonName = (state) => SEASON_NAMES[seasonIndexOf(state.turn.month)];
/** 계절을 구분하는 번호. 해가 바뀌어도 겹치지 않는다 */
export const seasonKey = (state) => state.turn.year * 4 + seasonIndexOf(state.turn.month);
export const isSeasonStart = (month) => month === 1 || month === 4 || month === 7 || month === 10;

const fail = (reason) => ({ ok: false, reason });
const ok = (msgs, tone = 'neutral', data) => ({ ok: true, msgs: Array.isArray(msgs) ? msgs : [msgs], tone, data });

/** 이 세력이 고를 수 있는 국책 (모든 나라 공통 + 그 나라 고유) */
export const availablePolicies = (fid) => POLICIES.filter((p) => !p.faction || p.faction === fid);

export function policyOf(state, fid) {
  if (!state.policy) state.policy = {};
  if (!state.policy[fid]) state.policy[fid] = { season: -1, ids: [], open: false };
  return state.policy[fid];
}

/** 이번 계절에 효력이 있는 국책. 계절이 바뀌면 지난 계절의 국책은 효력을 잃는다 */
export function activePolicies(state, fid) {
  const p = state.policy?.[fid];
  if (!p || !p.ids?.length || p.season !== seasonKey(state)) return [];
  return p.ids.map((id) => POLICY_MAP[id]).filter(Boolean);
}

/** 국책이 어떤 분야에 더하고 빼는 비율의 합 */
export function policyBonus(state, fid, key) {
  let v = 0;
  for (const p of activePolicies(state, fid)) v += p.mod[key] || 0;
  return v;
}
/** 국책을 반영한 배율 (1 + 합). min으로 바닥을 둔다 */
export function policyMul(state, fid, key, min = 0) {
  return Math.max(min, 1 + policyBonus(state, fid, key));
}
export function policyFlag(state, fid, flag) {
  return activePolicies(state, fid).some((p) => p.flags?.includes(flag));
}

const clash = (a, b) => a !== b && ((POLICY_MAP[a].conflict || []).includes(b) || (POLICY_MAP[b].conflict || []).includes(a));

/** 국책을 고를 수 있는지 따진다 */
export function canChoosePolicies(state, fid, ids) {
  const list = [...new Set(ids || [])];
  if (list.length > POLICY_SLOTS) return fail(`국책은 계절마다 ${POLICY_SLOTS}가지까지입니다.`);
  const avail = availablePolicies(fid);
  for (const id of list) {
    const p = POLICY_MAP[id];
    if (!p || !avail.includes(p)) return fail('고를 수 없는 국책입니다.');
    const other = list.find((x) => clash(id, x));
    if (other) return fail(`${p.name}은(는) ${POLICY_MAP[other].name}과(와) 함께 세울 수 없습니다.`);
  }
  return ok([]);
}

/** 국책을 정한다 (UI 진입점). 계절 안에서는 다시 정할 수 있고 계절이 지나면 저절로 끝난다 */
export function choosePolicies(state, fid, ids) {
  const chk = canChoosePolicies(state, fid, ids);
  if (!chk.ok) return chk;
  if (fid === 'neutral' || !FACTIONS[fid]) return fail('재야 세력은 국책을 세우지 않습니다.');
  const p = policyOf(state, fid);
  const names = ids.map((id) => POLICY_MAP[id].name);
  p.season = seasonKey(state);
  p.ids = [...new Set(ids)];
  p.open = false;
  const text = names.length
    ? `${FACTIONS[fid].name}이(가) 이번 계절의 국책으로 ${names.join(', ')}을(를) 세웠다.`
    : `${FACTIONS[fid].name}은(는) 이번 계절에 국책을 세우지 않았다.`;
  log(state, text, 'system', fid === state.player ? state.player : null);
  return ok([text], 'good', { ids: p.ids });
}

/** 새 계절이 시작된다. 모든 나라의 지난 계절 국책은 끝나고, 사람에게는 새로 고르라고 알린다 */
export function startSeason(state) {
  for (const fid of FACTION_IDS) {
    const p = policyOf(state, fid);
    if (p.season !== seasonKey(state)) p.ids = [];
    p.open = fid === state.player;
  }
}

/** 두 국책이 서로 어긋나는가 (한쪽의 conflict에 다른 쪽이 적혀 있다) */
const conflicts = (a, b) => a !== b && clash(a, b);

/** 컴퓨터의 국책: 사정(식량·전쟁·국경)과 그 나라의 성격으로 가중치를 두어 고른다. 이미 이번 계절을 정했으면 그대로 돌려준다 */
export function planPolicy(state, fid) {
  const p = policyOf(state, fid);
  if (p.season === seasonKey(state)) return p.ids;
  const ai = FACTIONS[fid]?.ai || { aggression: 0.3, develop: 0.5, diplomacy: 0.3 };
  const cs = citiesOf(state, fid);
  p.season = seasonKey(state);
  p.open = false;
  if (!cs.length) {
    p.ids = [];
    return p.ids;
  }
  const troops = cs.reduce((a, c) => a + c.troops, 0);
  const food = cs.reduce((a, c) => a + c.food, 0);
  const gold = cs.reduce((a, c) => a + c.gold, 0);
  const foodShort = food < troops * 0.02 * 8;
  const border = cs.some((c) => neighborsOf(state, c.id).some((id) => getCity(state, id).owner !== fid));
  const atWarAny = FACTION_IDS.some((x) => atWar(state, fid, x));
  // 친구가 없는 나라는 외교가 절실하다
  const friendless = !FACTION_IDS.some((x) => x !== fid && !atWar(state, fid, x) && allied(state, fid, x));
  const weight = {
    nongbon: (foodShort ? 12 : 0.6) + ai.develop,
    sangup: (foodShort ? 1.5 : 0.6) + ai.develop,
    gunbi: 0.5 + ai.aggression * (atWarAny ? 2.5 : 0.8),
    jingbyeong: border && gold > 800 ? 0.4 + ai.aggression * 2 : 0.2,
    chuksung: border ? 0.4 + (1 - ai.aggression) * 1.4 : 0.2,
    gujae: 0.35 + ai.develop * 0.5,
    gyeongma: fid === 'goguryeo' || fid === 'tang' ? 0.9 : 0.25,
    sugun: fid === 'wa' || fid === 'baekje' || fid === 'tang' ? 1.1 : 0.2,
    oegyo: 0.3 + ai.diplomacy * (friendless ? 2.2 : 1.1),
    geungeom: foodShort ? 5 : 0.25,
  };
  // 골품 국책은 사정이 있을 때만 고른다: 낮은 가문이 서운하면 완화, 높은 가문이 서운하면 엄수 (가문의 신뢰는 engine/houses.js)
  const favor = (id) => state.houses?.[fid]?.[id]?.favor ?? 50;
  if (fid === 'silla') {
    weight.golpum_relax = favor('low') < 45 ? 6 : 0.15;
    weight.golpum_strict = Math.min(favor('seonggol'), favor('jingol_kim'), favor('jingol_other')) < 45 ? 6 : 0.15;
  }
  const pool = availablePolicies(fid);
  const picked = [];
  for (let n = 0; n < POLICY_SLOTS; n++) {
    const cands = pool.filter((x) => !picked.includes(x.id) && !picked.some((id) => conflicts(id, x.id)));
    if (!cands.length) break;
    // 고유 국책은 그 나라의 성격이 드러나도록 자주 고른다
    const ws = cands.map((x) => (x.faction && !x.rare ? 3.5 : weight[x.id] ?? 0.3));
    const total = ws.reduce((a, b) => a + b, 0);
    // 추첨은 공용 난수를 쓰지 않는다: 같은 시드면 나라·계절마다 정해진 판단이 나오고 다른 사건의 판은 흔들리지 않는다
    let r = total * hashUnit(`${state.seed}:${fid}:${seasonKey(state)}:${n}`);
    let chosen = cands[cands.length - 1];
    for (let i = 0; i < cands.length; i++) {
      r -= ws[i];
      if (r < 0) { chosen = cands[i]; break; }
    }
    picked.push(chosen.id);
  }
  p.ids = picked;
  return p.ids;
}
