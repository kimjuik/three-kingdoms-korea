// 성의 숫자가 한 달 사이에 어떻게 움직였는지. 턴 종료 직전의 숫자를 적어 두었다가 새 달에 비교한다 —
// 결과 팝업은 지나가지만 이 변화는 성 패널과 지난달 결산에 남는다
/** 한 달 사이에 성에서 움직이는 것 (지난달 변화로 적는 차례) */
export const DELTA_KEYS = /** @type {[string, string][]} */ ([
  ['agri', '농업'], ['trade', '상업'], ['defense', '방어'], ['training', '훈련'], ['morale', '사기'], ['order', '치안'],
  ['troops', '병력'], ['pop', '인구'], ['food', '식량'], ['gold', '금'],
]);
/** 명령으로 움직이는 것. 한 달마다 저절로 움직이는 금·식량·인구와 갈라서 지도 연출은 이것만 띄운다 */
export const WORK_KEYS = ['agri', 'trade', 'defense', 'training', 'morale'];

/** 턴 종료 직전의 성의 숫자를 적어 둔다 */
export function snapshotCities(state) {
  const out = {};
  for (const c of Object.values(state.cities)) out[c.id] = Object.fromEntries(DELTA_KEYS.map(([k]) => [k, c[k] || 0]));
  return out;
}

/** 한 달 사이에 움직인 숫자 { 성: { agri: 12, … } } */
export function cityDeltas(before, state) {
  const out = {};
  if (!before) return out;
  for (const c of Object.values(state.cities)) {
    const b = before[c.id];
    if (!b) continue;
    const d = {};
    for (const [k] of DELTA_KEYS) {
      const v = Math.round((c[k] || 0) - b[k]);
      if (v) d[k] = v;
    }
    if (Object.keys(d).length) out[c.id] = d;
  }
  return out;
}

/** 그달 안에 내 성이 아니게 된 성 (함락되거나 넘어간 성). 그 성에서 마친 일의 보고에는 숫자보다 성을 잃은 일을 먼저 알린다 */
export const lostCity = (state, cityId) => !!(state.player && cityId && state.cities[cityId] && state.cities[cityId].owner !== state.player);

/** 저절로는 움직이지 않는 것 — 1이라도 적는다 (나머지는 달마다 ±1쯤 저절로 움직리니 2부터 적는다) */
const EXACT = ['agri', 'trade', 'defense'];

/** 움직인 숫자를 보이는 차례로: [['농업', 12], …] */
export const deltaList = (d, keys = null) => (d
  ? DELTA_KEYS.filter(([k]) => d[k] && (!keys || keys.includes(k)) && (EXACT.includes(k) || Math.abs(d[k]) >= 2)).map(([k, name]) => [name, d[k]])
  : []);
