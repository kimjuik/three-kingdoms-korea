// 보급선. 병사와 군량은 수도에서 길을 따라 나라의 성들을 거쳐 간다. 멀수록 느려지고(수준 하락), 아군 성으로 이어진 길이
// 끊기면 그 성은 고립되어 매달 병사가 흩어진다. 해로는 육로보다 비용이 크다 (바다에 익숙한 나라와 해로에 강한 국책은 제외).
// 재야 세력은 저희끼리 나뉘어 있으니 제 자리가 곧 보급원이다.
import { CITIES, citiesOf, FACTIONS, getOfficer } from './state.js';
import { policyFlag } from './policy.js';

/** 보급이 시작되는 성: 수도 → 군주가 있는 성 → 가장 큰 성 */
export function supplyOrigin(state, fid) {
  const cs = citiesOf(state, fid);
  if (!cs.length) return null;
  const cap = FACTIONS[fid]?.capital;
  if (cap && state.cities[cap]?.owner === fid) return cap;
  const ruler = state.factions[fid]?.ruler;
  const home = ruler ? getOfficer(state, ruler)?.city : null;
  if (home && state.cities[home]?.owner === fid) return home;
  return cs.slice().sort((a, b) => (b.pop + b.troops) - (a.pop + a.troops))[0].id;
}

/** 해로 한 구간의 보급 비용 */
function seaCost(state, fid) {
  return policyFlag(state, fid, 'seaSupply') || FACTIONS[fid]?.bonus?.seaLossFree ? 1 : 2;
}

/**
 * 나라의 모든 성까지의 보급 거리. own cities only. 돌아오는 값은 { 성 id: 거리 }이고 이어지지 않은 성은 없다
 * @returns {Record<string, number>}
 */
export function supplyDist(state, fid) {
  const origin = supplyOrigin(state, fid);
  /** @type {Record<string, number>} */
  const dist = {};
  if (!origin) return dist;
  const sea = seaCost(state, fid);
  dist[origin] = 0;
  // 그래프가 작으니 간단한 다익스트라로 충분하다
  const open = [origin];
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[bi]]) bi = i;
    const [cur] = open.splice(bi, 1);
    const info = CITIES[cur];
    /** @type {Array<[string, number]>} */
    const steps = [];
    for (const n of info.adjacent) steps.push([n, 1]);
    if (info.def.port) for (const n of info.sea) steps.push([n, sea]);
    for (const [n, cost] of steps) {
      if (state.cities[n].owner !== fid) continue;
      const d = dist[cur] + cost;
      if (dist[n] == null || d < dist[n]) {
        dist[n] = d;
        open.push(n);
      }
    }
  }
  return dist;
}

/**
 * 한 성의 보급 상태.
 *  level 35~100 (수도와 그 이웃 100, 멀수록 낮다. 바닥은 35) · cut 보급선이 끊겼다 · dist 수도부터의 거리 (끊기면 -1)
 * @param {Record<string, Record<string, number>>} [cache] 같은 달에 여러 성을 볼 때 나라별 거리표를 다시 계산하지 않는다
 */
export function supplyOf(state, cityId, /** @type {Record<string, Record<string, number>>} */ cache) {
  const c = state.cities[cityId];
  if (!c) return { level: 100, cut: false, dist: 0, origin: null };
  if (c.owner === 'neutral') return { level: 100, cut: false, dist: 0, origin: cityId };
  const box = cache || {};
  if (!box[c.owner]) box[c.owner] = supplyDist(state, c.owner);
  const origin = supplyOrigin(state, c.owner);
  const d = box[c.owner][c.id];
  if (d == null) return { level: 0, cut: true, dist: -1, origin };
  // 수도와 그 이웃은 100. 한 칸 멀어질 때마다 12씩 낮아지고 35에서 멈춘다
  return { level: d <= 1 ? 100 : Math.max(35, 100 - 12 * (d - 1)), cut: false, dist: d, origin };
}

/** 보급이 내정·징병에 미치는 배율 (수도 1.0, 바닥 0.675, 끊기면 0.5) */
export const supplyMul = (sup) => (sup.cut ? 0.5 : 0.5 + sup.level / 200);

/** 보급이 원정군의 사기에 미치는 감소 (끊긴 성은 출진할 수 없으니 0) */
export const supplyMorale = (sup) => (sup.cut ? 0 : 0 - Math.round((100 - sup.level) / 4));

/** 화면에 쓰는 보급 상태 이름 */
export function supplyLabel(sup) {
  if (sup.cut) return { name: '보급 끊김', cls: 'bad', desc: '수도와 이어진 아군 성의 길이 끊겼습니다. 매달 병사의 5%가 흩어지고 사기·치안이 떨어집니다.' };
  if (sup.dist <= 1) return { name: '보급 원활', cls: 'good', desc: '수도에서 가까워 병력과 군량이 곧바로 이어집니다.' };
  if (sup.level >= 76) return { name: '보급 원활', cls: 'good', desc: `수도에서 ${sup.dist}칸. 원정군의 사기가 ${-supplyMorale(sup)} 낮아집니다.` };
  if (sup.level >= 52) return { name: '보급 느림', cls: 'warn', desc: `수도에서 ${sup.dist}칸 떨어져 있습니다. 수입과 훈련 효과가 떨어지고 원정군의 사기가 ${-supplyMorale(sup)} 낮아집니다.` };
  return { name: '보급 멀다', cls: 'bad', desc: `수도에서 ${sup.dist}칸이나 떨어져 있습니다. 수입과 훈련 효과가 크게 떨어지고 원정군의 사기가 ${-supplyMorale(sup)} 낮아집니다.` };
}
