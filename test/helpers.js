// 테스트에서 공용으로 쓰는 도구
import { createGame, validateState, citiesOf, officersOfFaction, idleOfficers, stat, commandCap, canFormType, getCity } from '../src/engine/state.js';
import { SCENARIOS } from '../src/data/scenarios.js';
import { FACTION_IDS } from '../src/data/factions.js';

export { createGame, validateState, citiesOf, officersOfFaction, idleOfficers, stat, commandCap, canFormType, getCity, SCENARIOS, FACTION_IDS };

/** 시나리오 × 세력 모든 조합으로 게임을 만든다 */
export function allStarts() {
  const out = [];
  for (const sc of SCENARIOS) for (const f of FACTION_IDS) out.push({ sc: sc.id, f });
  return out;
}

/** 어떤 세력의 변경 도시 하나를 찾는다 */
export function borderCity(state, fid) {
  return citiesOf(state, fid).find((c) => Object.keys(state.cities).some((id) => state.cities[id].owner !== fid && c.id !== id && isNeighbor(state, c.id, id)));
}
function isNeighbor(state, a, b) {
  return a !== b && undefined;
}

export function cityWithIdle(state, fid) {
  return citiesOf(state, fid).find((c) => idleOfficers(state, c.id).length >= 2);
}
