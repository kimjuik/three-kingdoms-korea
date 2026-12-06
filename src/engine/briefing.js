// 모사의 아뢸. 매달 첫날 임금 곁에서 나라의 형편을 가장 잘 아는 신하가 드리는 요점 몇 가지.
// 새로운 정보를 만들지 않는다 — 사람이 이미 볼 수 있는 것(내 성·내 장수·국경·대업·계절) 가운데 급한 것을 골라 말할 뿐이다.
// 그래서 전쟁 안개를 어기지 않는다: 남의 성의 병력은 밀정 보고가 있을 때만 말한다.
// 비슷한 일은 성마다 따로 늘어 놓지 않고 한 줄로 묶는다 — 급한 말 한두 가지가 국경 알림에 밀려나서는 안 된다.
import {
  getOfficer, stat, officersOfFaction, citiesOf, neighborsOf, atWar, allied, idleOfficers, FACTIONS, CITIES,
} from './state.js';
import { currentObjective } from './objectives.js';
import { supplyOf } from './supply.js';
import { cityIntel } from './intel.js';
import { houseList, FAVOR_LOW, FAVOR_HIGH } from './houses.js';
import { FOOD_PER_TROOP, HARVEST_MONTH } from '../data/constants.js';
import { isMonsoon, isWinter, TYPHOON_MONTHS } from './season.js';
import { josa, withJosa } from '../core/util.js';

const ko = (n) => Math.round(n).toLocaleString('ko-KR');
/** 말의 급함: 적의 위협과 식량·보급(나쁨) → 충성·국경(주의) → 놀고 있는 장수·계절·대업(알림) → 좋은 소식 */
const TONE_ORDER = { bad: 0, warn: 1, info: 2, good: 3 };
const MAX_LINES = 5;

/** 모사: 임금을 뺀 신하 가운데 지력이 가장 높은 이 */
export function adviserOf(state) {
  const fid = state.player;
  if (!fid || !state.factions[fid]?.alive) return null;
  const ruler = state.factions[fid].ruler;
  let best = null;
  for (const o of officersOfFaction(state, fid)) {
    if (o.status !== 'active' || o.id === ruler) continue;
    if (!best || stat(state, o, 'int') > stat(state, best, 'int')) best = o;
  }
  return best;
}

/**
 * 이달의 요점. 급한 것부터 최대 다섯 가지.
 * @returns {{ adviser: string | null, lines: { tone: 'bad' | 'warn' | 'info' | 'good', text: string, cityId?: string }[] }}
 */
export function briefingOf(state) {
  const fid = state.player;
  const lines = [];
  if (!fid || !state.factions[fid]?.alive) return { adviser: null, lines };
  const mine = citiesOf(state, fid);
  const name = (id) => CITIES[id].def.name;
  const foeOf = (id) => state.cities[id].owner;
  const push = (tone, text, cityId) => lines.push(cityId ? { tone, text, cityId } : { tone, text });
  /** 성이 하나뿐이면 그 성을 가리키게, 더 많으면 한 줄에 나란히 묶는다 */
  const speak = (tone, ids, one, many) => {
    if (ids.length === 1) push(tone, one(ids[0]), ids[0]);
    else if (ids.length > 1) push(tone, many(ids));
  };

  // 1) 국경: 전쟁 중인 나라와 맞닿은 성. 밀정 보고가 있고 그 병력이 내 성의 배가 넘으면 급한 일로 따로 말한다
  const threats = [];
  const edge = [];
  let blind = false;
  for (const c of mine) {
    let worst = null;
    let atEdge = false;
    for (const id of neighborsOf(state, c.id)) {
      if (!state.cities[id]) continue;
      const owner = foeOf(id);
      if (owner === fid || allied(state, fid, owner) || !atWar(state, fid, owner)) continue;
      atEdge = true;
      const k = cityIntel(state, id);
      if (k.intel === 'unknown') blind = true;
      if (k.intel === 'report' && (k.troops || 0) > c.troops * 1.5 && (!worst || (k.troops || 0) > worst.troops)) worst = { id, troops: k.troops };
    }
    if (worst) threats.push({ c, worst });
    if (atEdge) edge.push(c.id);
  }
  // 더 위태로운 성 둘까지만
  for (const { c, worst } of threats.sort((a, b) => b.worst.troops / b.c.troops - a.worst.troops / a.c.troops).slice(0, 2)) {
    push('bad', `${name(c.id)} — 옆 ${name(worst.id)}의 ${FACTIONS[foeOf(worst.id)].name}군 ${ko(worst.troops)}이 내 병력 ${ko(c.troops)}의 배가 넘습니다.`, c.id);
  }
  speak('warn', edge,
    (id) => `${withJosa(name(id), '은는')} 적과 맞닿아 있습니다. 병력 ${ko(state.cities[id].troops)} · 방어 ${Math.round(state.cities[id].defense)}${blind ? ' — 밀정을 보내 살피는 것이 좋겠습니다' : ''}.`,
    (ids) => `적과 맞닿은 성 — ${ids.map(name).join(' · ')}${blind ? '. 밀정을 보내 살피는 것이 좋겠습니다' : ''}.`);

  // 2) 식량이 두 달치를 밑도는 성, 보급이 끊긴 성
  const months = (c) => c.troops * FOOD_PER_TROOP * 2;
  speak('bad', mine.filter((c) => months(c) > 0 && c.food < months(c)).map((c) => c.id),
    (id) => `${name(id)}의 식량이 두 달치(${ko(months(state.cities[id]))})를 밑돕니다 — 남은 식량 ${ko(state.cities[id].food)}.`,
    (ids) => `식량이 두 달치를 밑도는 성 — ${ids.map((id) => `${name(id)}(${ko(state.cities[id].food)})`).join(' · ')}.`);
  speak('bad', mine.filter((c) => supplyOf(state, c.id).cut).map((c) => c.id),
    (id) => `${withJosa(name(id), '이가')} 보급이 끊겨 수입이 줄고 병사가 흩어집니다.`,
    (ids) => `보급이 끊긴 성 — ${ids.map(name).join(' · ')}. 수입이 줄고 병사가 흩어집니다.`);

  // 3) 충성이 낮은 장수, 소외된 가문
  const ruler = state.factions[fid].ruler;
  const low = officersOfFaction(state, fid).filter((o) => o.status === 'active' && o.id !== ruler && o.loyalty < 40).sort((a, b) => a.loyalty - b.loyalty);
  if (low.length) push('warn', `${low[0].name}의 충성이 낮습니다(${low[0].loyalty}). 포상이나 관등이 필요합니다.`);
  const houses = houseList(state, fid);
  const sour = houses.find((h) => h.members.length && h.favor < FAVOR_LOW);
  if (sour) push('warn', `${withJosa(sour.name, '이가')} 조정에서 소외되어 불만입니다.`);

  // 4) 놀고 있는 장수 (세 명 이상)
  const lazy = mine.map((c) => ({ id: c.id, n: idleOfficers(state, c.id).length })).filter((x) => x.n >= 3);
  speak('info', lazy.map((x) => x.id),
    (id) => `${name(id)}에 행동할 장수가 ${lazy.find((x) => x.id === id).n}명 남아 있습니다.`,
    () => `행동할 장수가 남은 성 — ${lazy.map((x) => `${name(x.id)}(${x.n})`).join(' · ')}.`);

  // 5) 다음 달의 계절
  const next = state.turn.month === 12 ? 1 : state.turn.month + 1;
  if (isMonsoon(next)) push('info', '다음 달은 장마입니다. 해로로 출진하기 어렵고 보급이 끊기기 쉽습니다.');
  else if (next === HARVEST_MONTH) push('info', '다음 달은 수확월입니다. 그달 안에 빼앗은 성의 수확은 우리의 것입니다.');
  else if (isWinter(next) && !isWinter(state.turn.month)) push('info', '겨울이 옵니다. 남의 땅에서 싸우는 원정군은 지칩니다.');
  else if (TYPHOON_MONTHS.includes(next)) push('info', '다음 달은 태풍이 잦습니다. 수군 장수 없이 바다를 건너지 마십시오.');

  // 6) 대업 (상단에도 늘 적혀 있으니 맨 뒤), 임금을 믿는 가문
  const cur = currentObjective(state);
  if (cur && cur.max) push('info', `대업 「${cur.def.title}」 — ${cur.cur} / ${cur.max}${cur.unit || ''}.`);
  const fond = houses.find((h) => h.members.length && h.favor >= FAVOR_HIGH);
  if (fond) push('good', `${fond.name}${josa(fond.name, '은는')} 임금을 깊이 믿고 따릅니다.`);

  if (!lines.length) push('good', '평온합니다. 드릴 말씀이 없습니다.');
  const sorted = lines.map((l, i) => ({ l, i })).sort((a, b) => TONE_ORDER[a.l.tone] - TONE_ORDER[b.l.tone] || a.i - b.i).map((x) => x.l);
  return { adviser: adviserOf(state)?.id || null, lines: sorted.slice(0, MAX_LINES) };
}
