// 게임 상태 생성과 공용 접근자. UI와 엔진 어디서든 쓰는 순수 함수들이다.
import { CITIES, CITY_DEFS } from '../data/cities.js';
import { OFFICERS, OFFICER_DEFS, SUCCESSION, SCENARIO_OFFICER_OVERRIDES, HIDDEN_OFFICERS, BATTLE_DEATHS, DEATH_MONTHS, OFFICER_TAGS } from '../data/officers.js';
import { FACTIONS, FACTION_IDS, ALL_FACTION_IDS } from '../data/factions.js';
import { getScenario } from '../data/scenarios.js';
import { ITEMS, ITEM_IDS, INITIAL_ITEMS } from '../data/items.js';
import { RANKS, rankList, rankMinBone, boneById } from '../data/ranks.js';
import { GAME_VERSION, DIFFICULTIES, MAX_STAT, TROOP_CAP_RATIO, TROOP_TYPES, ELITE_TRAINING } from '../data/constants.js';
import { hashString } from '../core/rng.js';

export { CITIES, FACTIONS, ITEMS, FACTION_IDS };

/** @typedef {'lead'|'war'|'int'|'pol'|'cha'} StatKey */

// ───────────────────────── 난수 ─────────────────────────
/** 상태에 저장된 시드에서 다음 난수를 뽑는다(0 이상 1 미만). 호출할 때마다 상태가 갱신된다. */
export function rnd(state) {
  const t0 = (state.rngState + 0x6d2b79f5) >>> 0;
  state.rngState = t0;
  let t = t0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const rndInt = (state, min, max) => Math.floor(rnd(state) * (max - min + 1)) + min;
export const rndRange = (state, min, max) => rnd(state) * (max - min) + min;
export const rndChance = (state, p) => rnd(state) < p;
export function rndPick(state, arr) {
  return arr[Math.floor(rnd(state) * arr.length)];
}
export function rndShuffle(state, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(state) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ───────────────────────── 로그 ─────────────────────────
export const LOG_TYPES = ['info', 'battle', 'good', 'bad', 'event', 'diplomacy', 'system'];
export function log(state, text, type = 'info', faction = null, extra = {}) {
  state.logSeq = (state.logSeq || 0) + 1;
  state.log.push({ id: state.logSeq, year: state.turn.year, month: state.turn.month, type, text, faction, ...extra });
  if (state.log.length > 600) state.log.splice(0, state.log.length - 600);
}
/**
 * 기록을 읽을 나라. 플레이어가 관련 나라이면 플레이어, 아니면 관련 나라 가운데 하나라서
 * 남의 나라의 일은 그 나라 기록에만 남는다. null이 되면 누구나 볼 수 있는 공개 소식이다.
 */
export const readers = (state, ...fids) => (fids.includes(state.player) ? state.player : fids.find((f) => f && f !== 'neutral') || null);

// ───────────────────────── 접근자 ─────────────────────────
export const getCity = (state, id) => state.cities[id];
export const getOfficer = (state, id) => state.officers[id];
export const getFaction = (state, id) => state.factions[id];
export const rulerOf = (state, fid) => state.factions[fid].ruler;
export const isPlayer = (state, fid) => fid === state.player;
export const isAlive = (o) => o && o.status === 'active';
export const isRuler = (state, o) => o && state.factions[o.faction] && state.factions[o.faction].ruler === o.id;

export function citiesOf(state, fid) {
  return Object.values(state.cities).filter((c) => c.owner === fid);
}
export function officersOfFaction(state, fid) {
  return Object.values(state.officers).filter((o) => o.status === 'active' && o.faction === fid);
}
/** 도시에 있는 활동 중인 장수(소속 무관). 숨겨진 인재는 제외. */
export function officersInCity(state, cityId) {
  return Object.values(state.officers).filter((o) => o.status === 'active' && o.city === cityId);
}
/** 그 도시 세력에 소속되어 실제로 일할 수 있는 장수 */
export function servingOfficers(state, cityId) {
  const city = state.cities[cityId];
  return officersInCity(state, cityId).filter((o) => o.faction === city.owner);
}
/** 이번 달 아직 행동하지 않은 장수 */
export function idleOfficers(state, cityId) {
  return servingOfficers(state, cityId).filter((o) => !o.acted && o.injury <= 0 && o.mission?.type !== 'field');
}
/** 그 도시의 재야 인재(발견된 것만) */
export function roninInCity(state, cityId) {
  return officersInCity(state, cityId).filter((o) => o.faction === null);
}
export function hiddenInCity(state, cityId) {
  return Object.values(state.officers).filter((o) => o.status === 'hidden' && o.city === cityId);
}

export function isLandNeighbor(a, b) {
  return CITIES[a].adjacent.includes(b);
}
export function isSeaNeighbor(a, b) {
  return CITIES[a].sea.includes(b);
}
/** a에서 b로 군사를 보낼 수 있는가 */
export function canReach(state, a, b) {
  if (a === b) return { ok: false, reason: '같은 도시입니다.' };
  if (isLandNeighbor(a, b)) return { ok: true, sea: false };
  if (isSeaNeighbor(a, b) && CITIES[a].def.port && CITIES[b].def.port) return { ok: true, sea: true };
  return { ok: false, reason: '연결된 경로가 없습니다.' };
}
export function neighborsOf(state, cityId, { sea = true } = {}) {
  const c = CITIES[cityId];
  return sea ? [...c.adjacent, ...c.sea] : [...c.adjacent];
}
export function friendlyNeighbors(state, cityId) {
  const owner = state.cities[cityId].owner;
  return neighborsOf(state, cityId).filter((id) => state.cities[id].owner === owner);
}
export function enemyNeighbors(state, cityId) {
  const owner = state.cities[cityId].owner;
  return neighborsOf(state, cityId).filter((id) => state.cities[id].owner !== owner);
}

// ───────────────────────── 외교 ─────────────────────────
export const relation = (state, a, b) => state.factions[a].relations[b] ?? 0;
export function setRelation(state, a, b, v) {
  const val = Math.max(0, Math.min(100, Math.round(v)));
  state.factions[a].relations[b] = val;
  state.factions[b].relations[a] = val;
}
export function adjustRelation(state, a, b, delta) {
  setRelation(state, a, b, relation(state, a, b) + delta);
}
export const atWar = (state, a, b) => a !== b && !!state.factions[a].war[b];
export const allied = (state, a, b) => a !== b && (state.factions[a].alliance[b] || 0) > 0;
export function declareWar(state, a, b, reason = '') {
  if (a === b) return;
  if (state.factions[a].war[b]) return;
  state.factions[a].war[b] = true;
  state.factions[b].war[a] = true;
  state.factions[a].alliance[b] = 0;
  state.factions[b].alliance[a] = 0;
  if (state.factions[a].overlord === b) state.factions[a].overlord = null;
  if (state.factions[b].overlord === a) state.factions[b].overlord = null;
  setRelation(state, a, b, Math.min(relation(state, a, b), 10));
  log(state, `${FACTIONS[a].name}과(와) ${FACTIONS[b].name}이(가) 전쟁에 돌입했습니다.${reason ? ` (${reason})` : ''}`, 'diplomacy', state.player === a || state.player === b ? state.player : null);
  // 동맹국에게 참전을 요청한다. 플레이어의 동맹이면 결정을 맡기고, 컴퓨터면 우호도에 따라 따라 나선다
  if (reason === '동맹 참전') return;
  for (const ally of FACTION_IDS) {
    if (ally === a || ally === b || !state.factions[ally].alive) continue;
    if (!(state.factions[b].alliance[ally] > 0) || state.factions[ally].war[a]) continue;
    if (ally === state.player) {
      if (!state.pending.decisions.some((d) => d.type === 'callToArms' && d.aggressor === a)) {
        state.pending.decisions.push({ type: 'callToArms', ally: b, aggressor: a });
      }
    } else if (rndChance(state, 0.35 + relation(state, b, ally) / 250)) {
      log(state, `${FACTIONS[ally].name}이(가) 동맹 ${FACTIONS[b].name}을(를) 도와 ${FACTIONS[a].name}에 선전포고했다.`, 'diplomacy', state.player === a ? state.player : null);
      declareWar(state, ally, a, '동맹 참전');
    }
  }
}
export function makePeace(state, a, b, why = '') {
  if (!state.factions[a].war[b]) return;
  state.factions[a].war[b] = false;
  state.factions[b].war[a] = false;
  log(state, `${FACTIONS[a].name}과(와) ${FACTIONS[b].name}이(가) 화친했습니다.${why ? ` (${why})` : ''}`, 'diplomacy');
}
export function makeAlliance(state, a, b, months = 60) {
  makePeace(state, a, b);
  state.factions[a].alliance[b] = months;
  state.factions[b].alliance[a] = months;
  setRelation(state, a, b, Math.max(relation(state, a, b), 70));
  log(state, `${FACTIONS[a].name}과(와) ${FACTIONS[b].name}이(가) 동맹을 맺었습니다.`, 'diplomacy');
}
export function breakAlliance(state, a, b) {
  if (!allied(state, a, b)) return;
  state.factions[a].alliance[b] = 0;
  state.factions[b].alliance[a] = 0;
  adjustRelation(state, a, b, -30);
  log(state, `${FACTIONS[a].name}과(와) ${FACTIONS[b].name}의 동맹이 깨졌습니다.`, 'diplomacy');
}

// ───────────────────────── 능력치 ─────────────────────────
export function hasTrait(state, officer, trait) {
  if (officer.traits.includes(trait)) return true;
  for (const itemId of officer.items || []) {
    const it = ITEMS[itemId];
    if (it && it.effect && it.effect.trait === trait) return true;
  }
  return false;
}
/** 아이템 보너스를 포함한 능력치 */
export function stat(state, officer, key) {
  let v = officer[key];
  for (const itemId of officer.items || []) {
    const it = ITEMS[itemId];
    if (it && it.effect && it.effect[key]) v += it.effect[key];
  }
  return Math.min(MAX_STAT, v);
}

// ───────────────────────── 파워 평가 ─────────────────────────
/** 도시 하나의 방어 전력(대략적) */
export function cityPower(state, cityId) {
  const c = state.cities[cityId];
  const os = servingOfficers(state, cityId);
  const best = os.slice().sort((a, b) => stat(state, b, 'lead') + stat(state, b, 'war') - (stat(state, a, 'lead') + stat(state, a, 'war'))).slice(0, 5);
  const lead = best.reduce((s, o) => s + stat(state, o, 'lead') + stat(state, o, 'war'), 0) / Math.max(1, best.length);
  const officerFactor = best.length ? 0.7 + lead / 200 : 0.5;
  return c.troops * (0.5 + c.training / 100) * (0.5 + c.morale / 100) * officerFactor * (1 + c.defense / 1500);
}
export function factionPower(state, fid) {
  return citiesOf(state, fid).reduce((s, c) => s + cityPower(state, c.id), 0);
}

// ───────────────────────── 생성 ─────────────────────────
function placeOfficer(state, def, startYear) {
  const o = {
    id: def.id,
    name: def.name,
    hanja: def.hanja,
    birth: def.birth,
    death: def.death,
    lead: def.lead,
    war: def.war,
    int: def.int,
    pol: def.pol,
    cha: def.cha,
    traits: [...def.traits],
    lore: def.lore,
    fiction: def.fiction,
    isRulerDef: !!def.ruler,
    faction: def.faction,
    city: def.city,
    loyalty: def.loyalty ?? (def.ruler ? 100 : def.faction === 'neutral' ? 70 : 88),
    acted: false,
    status: 'active',
    injury: 0,
    exp: 0,
    items: [...(INITIAL_ITEMS[def.id] || [])],
    joined: startYear,
    // 신분: 관등(ranks.js 순번), 출신, 신라의 골품
    rank: null,
    origin: OFFICER_TAGS[def.id]?.origin || null,
    bone: OFFICER_TAGS[def.id]?.bone || (def.faction === 'silla' ? 'jingol' : null),
    deathYear: null,
  };
  return o;
}

// ───────────────────────── 관등·골품 ─────────────────────────
/** 장수의 관등 (ranks.js의 Rank). 재야는 null */
export function rankOf(state, o) {
  if (!o || !o.faction || o.rank == null) return null;
  const list = rankList(o.faction);
  return list[o.rank] || null;
}
export function rankHolders(state, fid, rankIdx) {
  return Object.values(state.officers).filter((o) => o.status === 'active' && o.faction === fid && o.rank === rankIdx);
}
/** 이 장수가 이 관등에 임명될 수 있는가 */
export function canAppoint(state, officer, rankIdx) {
  const fid = officer.faction;
  if (!fid || officer.status !== 'active') return { ok: false, reason: '소속 세력이 없습니다.' };
  const list = rankList(fid);
  const rank = list[rankIdx];
  if (!rank) return { ok: false, reason: '잘못된 관등입니다.' };
  if (rankIdx === 0) return { ok: false, reason: '군주의 자리입니다.' };
  if (officer.rank === rankIdx) return { ok: false, reason: '이미 그 자리에 있습니다.' };
  if (fid === 'silla') {
    let need = rankMinBone(fid, rank, state.turn.year);
    // 국책 「골품 완화」가 선 계절에는 한 단계 아래 골품까지 오를 수 있다 (data/policies.js. 이 파일에서는 policy.js를 부를 수 없어 계절 번호를 같은 식으로 센다)
    const pol = state.policy?.[fid];
    if (need > 0 && pol?.ids?.includes('golpum_relax') && pol.season === state.turn.year * 4 + Math.floor((state.turn.month - 1) / 3)) need = Math.min(6, need + 1);
    const mine = boneById(officer.bone).id;
    if (mine > need) return { ok: false, reason: `골품이 부족합니다. ${BONE_NAME[need]} 이상만 오를 수 있는 자리입니다.` };
  }
  if (rank.slots > 0 && rankHolders(state, fid, rankIdx).length >= rank.slots) {
    return { ok: false, reason: `정원(${rank.slots}명)이 찼습니다.` };
  }
  return { ok: true };
}
export const BONE_NAME = { 1: '성골', 2: '진골', 3: '육두품', 4: '오두품', 5: '사두품', 6: '평민' };

/** 나라마다 높은 자리에 요구하는 그릇이 다르다. 고구려는 군사·외교의 무관 귀족, 백제·당·왜는 문관이 으뜸이다. */
const RANK_WEIGHTS = {
  goguryeo: (o) => o.lead * 2 + o.war * 2 + o.int + o.pol * 0.5 + o.cha * 0.5,
  baekje: (o) => o.pol + o.int + o.lead * 0.6 + o.war * 0.4 + o.cha * 0.5,
  silla: (o) => o.pol + o.int + o.cha + (o.lead + o.war) * 0.5,
  tang: (o) => o.pol + o.int + o.cha * 0.5 + (o.lead + o.war) * 0.5,
  wa: (o) => o.pol + o.int + o.cha * 0.5 + (o.lead + o.war) * 0.6,
  neutral: (o) => o.war + o.lead,
};

/** 시작 관등을 정한다. 태그가 있는 장수는 그 자리에, 나머지는 나라의 그릇 기준으로 정원을 채운다. */
function assignRanks(state, tags) {
  for (const fid of ALL_FACTION_IDS) {
    const list = rankList(fid);
    const pool = Object.values(state.officers).filter((o) => o.status === 'active' && o.faction === fid);
    for (const o of pool) o.rank = list.length - 1;
    const ruler = state.factions[fid].ruler;
    const rulerRank = list.findIndex((r) => r.id.endsWith('_king') || r.id.endsWith('_emperor') || r.id === 'neu_chief');
    if (ruler && rulerRank >= 0) state.officers[ruler].rank = rulerRank;
    const used = new Set([ruler]);
    const free = (o, r) => canAppoint(state, { ...o, rank: -1 }, r).ok;
    // 태그로 지정된 관등: 정원·골품이 맞지 않으면 비워 두고 자동 배정으로 넘긴다
    for (const o of pool) {
      const r = tags[o.id]?.rank;
      if (o.id === ruler || r == null) continue;
      if (free(o, r)) {
        o.rank = r;
        used.add(o.id);
      }
    }
    const weight = RANK_WEIGHTS[fid] || RANK_WEIGHTS.neutral;
    for (let r = 1; r < list.length; r++) {
      const rank = list[r];
      if (rank.slots <= 0) continue;
      let count = rankHolders(state, fid, r).length;
      const cands = pool.filter((o) => !used.has(o.id) && free(o, r)).sort((a, b) => weight(b) - weight(a));
      for (const o of cands) {
        if (count >= rank.slots) break;
        o.rank = r;
        used.add(o.id);
        count++;
      }
    }
    // 남은 장수는 골품이 허락하는 가장 높은 무제한 자리로
    for (const o of pool) {
      if (used.has(o.id)) continue;
      for (let r = 1; r < list.length; r++) {
        if (list[r].slots > 0) continue;
        if (free(o, r)) {
          o.rank = r;
          used.add(o.id);
          break;
        }
      }
    }
  }
}

/** 지휘할 수 있는 병력 한도. 통솔과 관등으로 정해진다. */
export function commandCap(state, officer) {
  if (!officer) return 0;
  const rank = rankOf(state, officer);
  return Math.round(2200 + stat(state, officer, 'lead') * 45 + (rank ? rank.cmd : 0));
}

/** 특수 병과를 이끌 수 있는가 (일반 병종은 누구나 가능) */
export function canFormType(state, officer, typeId, cityId) {
  const t = TROOP_TYPES[typeId];
  if (!t) return { ok: false, reason: '없는 병종입니다.' };
  if (!t.elite) return { ok: true };
  if (officer.faction !== t.elite) return { ok: false, reason: `${FACTIONS[t.elite].name}의 병과입니다.` };
  const c = getCity(state, cityId);
  if (c && c.training < ELITE_TRAINING) return { ok: false, reason: `훈련도 ${ELITE_TRAINING} 이상의 도시에서만 편성할 수 있습니다.` };
  const tr = (id) => hasTrait(state, officer, id);
  let ok = false;
  if (typeId === 'gaema') ok = tr('cavalry') || stat(state, officer, 'lead') >= 70;
  else if (typeId === 'saulabi') ok = c && c.id === FACTIONS[officer.faction].capital && officer.loyalty >= 80;
  else if (typeId === 'hwarang') ok = ageOf(state, officer) <= 45;
  else if (typeId === 'hyeongab') ok = tr('cavalry') && officer.rank != null && officer.rank <= 2;
  else if (typeId === 'musha') ok = ['duel', 'valor', 'charge'].some(tr);
  return ok ? { ok: true } : { ok: false, reason: `조건: ${t.req}` };
}

function syncRuler(state) {
  for (const fid of ALL_FACTION_IDS) {
    const f = state.factions[fid];
    const cur = f.ruler && state.officers[f.ruler];
    if (cur && cur.status === 'active' && cur.faction === fid) continue;
    const pool = officersOfFaction(state, fid);
    if (!pool.length) {
      f.ruler = null;
      continue;
    }
    const order = SUCCESSION[fid] || [];
    let next = order.map((id) => state.officers[id]).find((o) => o && o.status === 'active' && o.faction === fid);
    if (!next) next = pool.slice().sort((a, b) => stat(state, b, 'cha') + stat(state, b, 'pol') - (stat(state, a, 'cha') + stat(state, a, 'pol')))[0];
    f.ruler = next.id;
    next.loyalty = 100;
  }
}

/**
 * 새 게임 상태를 만든다.
 * @param {{scenarioId?:string, faction?:string, difficulty?:string, seed?:number|string, observer?:boolean, onMapBattle?:boolean}} [opts]
 */
export function createGame(opts = {}) {
  const scenario = getScenario(opts.scenarioId);
  const startYear = scenario.year;
  const seedNum = typeof opts.seed === 'number' ? opts.seed : hashString(String(opts.seed ?? `${Date.now()}-${Math.random()}`));
  const state = {
    version: GAME_VERSION,
    seed: seedNum >>> 0,
    rngState: (seedNum >>> 0) || 1,
    scenarioId: scenario.id,
    difficulty: opts.difficulty || 'normal',
    turn: { year: scenario.year, month: scenario.month, no: 0 },
    player: opts.observer ? null : opts.faction || 'goguryeo',
    cities: {},
    officers: {},
    factions: {},
    armies: {},
    armySeq: 0,
    flags: {},
    // 인물 관계: 데이터에 정해진 인연 외에 사람의 선택으로 맺은 것 (engine/ties.js)
    ties: [],
    // 가문의 신뢰: houses[나라][가문] = { favor } (engine/houses.js)
    houses: {},
    log: [],
    // 밀정 보고: intel[세력][도시] = { no, by, city }. 아군이 아닌 나라의 사정은 여기 적힌 것만 보인다 (engine/intel.js)
    intel: {},
    // 국책 (engine/policy.js): 나라별로 { season, ids, open }. 계절마다 두 가지까지 고른다
    policy: {},
    // orders: 사람이 접수한 이번 달 명령 (engine/orders.js). results: 턴 종료에 실행한 명령의 결과, 팝업으로 보여 준다
    pending: { stage: 'idle', battles: [], decisions: [], queue: [], report: [], news: [], orders: [], results: [] },
    stats: { battlesWon: 0, battlesLost: 0, citiesTaken: 0, citiesLost: 0, officersRecruited: 0, officersLost: 0, troopsLost: 0, troopsKilled: 0, months: 0 },
    settings: { events: true, autosave: true, onMapBattle: !!opts.onMapBattle },
    ending: null,
  };

  for (const fid of ALL_FACTION_IDS) {
    state.factions[fid] = {
      id: fid,
      ruler: null,
      relations: {},
      war: {},
      alliance: {},
      overlord: null,
      alive: fid !== 'neutral',
      aggressionMod: 0,
    };
    for (const other of ALL_FACTION_IDS) {
      if (other === fid) continue;
      state.factions[fid].relations[other] = 40;
      state.factions[fid].war[other] = false;
      state.factions[fid].alliance[other] = 0;
    }
  }

  for (const def of CITY_DEFS) {
    state.cities[def.id] = {
      id: def.id,
      owner: scenario.owners[def.id] || def.owner,
      pop: def.base.pop,
      troops: def.base.troops,
      training: def.base.training,
      morale: def.base.morale,
      agri: def.base.agri,
      trade: def.base.trade,
      defense: def.base.defense,
      order: def.base.order,
      gold: def.base.gold,
      food: def.base.food,
      governor: null,
      items: [],
      gateBroken: false,
      gear: { chukcha: 0, unje: 0, poseok: 0 }, // 성에 쌓아 둔 공성 병기 (src/data/gear.js)
      originalOwner: def.owner,
      capturedMonth: null,
    };
  }

  const ov = SCENARIO_OFFICER_OVERRIDES[scenario.id] || {};
  for (const def of OFFICER_DEFS) {
    const o = placeOfficer(state, def, startYear);
    const override = ov[def.id];
    // 사망 시점: 기본은 사망연의 무작위 달. 전사한 인물은 수명이 늘어난다.
    o.deathMonth = DEATH_MONTHS[def.id] || rndInt(state, 1, 12);
    if (BATTLE_DEATHS.includes(def.id) && !DEATH_MONTHS[def.id]) o.death += rndInt(state, 5, 14);
    const deadByOverride = override === null;
    const tooYoung = def.birth + 15 > startYear;
    if (deadByOverride || o.death < startYear || (o.death === startYear && o.deathMonth <= scenario.month)) {
      o.status = 'dead';
      o.city = null;
      o.faction = null;
    } else if (tooYoung) {
      o.status = 'unborn';
      o.city = null;
      o.faction = null;
    } else {
      if (override && override.city) o.city = override.city;
      if (HIDDEN_OFFICERS.includes(def.id)) {
        o.status = 'hidden';
        o.faction = null;
        o.city = def.city;
      } else if (def.faction === 'neutral') {
        // 재야 세력 도시의 토호
        if (state.cities[o.city].owner !== 'neutral') {
          o.status = 'hidden';
          o.faction = null;
        }
      } else if (state.cities[o.city] && state.cities[o.city].owner !== def.faction) {
        // 시나리오상 도시가 바뀌었다면 소속 세력의 본거지로 이동
        const own = citiesOf(state, def.faction).sort((a, b) => distCity(a.id, o.city) - distCity(b.id, o.city));
        if (own.length) o.city = own[0].id;
        else {
          o.status = 'hidden';
          o.faction = null;
        }
      }
      if (o.status === 'active' && !state.cities[o.city]) o.status = 'dead';
    }
    state.officers[o.id] = o;
  }

  for (const [a, b, v] of scenario.relations) setRelation(state, a, b, v);
  for (const [a, b] of scenario.wars) {
    state.factions[a].war[b] = true;
    state.factions[b].war[a] = true;
  }
  for (const [a, b] of scenario.alliances) {
    state.factions[a].alliance[b] = 60;
    state.factions[b].alliance[a] = 60;
  }

  // 태수 자동 임명(각 도시에서 정치 최고)
  for (const c of Object.values(state.cities)) {
    const os = servingOfficers(state, c.id);
    if (os.length) {
      const gov = os.slice().sort((a, b) => stat(state, b, 'pol') - stat(state, a, 'pol'))[0];
      c.governor = gov.id;
    }
  }

  syncRuler(state);

  // 관등: 태그 + 시나리오 오버라이드. 보물은 처음부터 지닌 것을 빼고 수색 목록에 넣는다.
  const tags = { ...OFFICER_TAGS };
  for (const [id, override] of Object.entries(ov)) {
    if (override && override.rank != null) tags[id] = { ...(tags[id] || {}), rank: override.rank };
  }
  assignRanks(state, tags);
  const held = new Set(Object.values(state.officers).flatMap((o) => o.items));
  state.flags.itemPool = ITEM_IDS.filter((id) => !held.has(id));

  state.factions.neutral.alive = citiesOf(state, 'neutral').length > 0;

  // 시작 이벤트 플래그
  state.flags.startYear = startYear;
  if (scenario.id === 's645') {
    state.flags.tangInvasion = true;
    state.factions.tang.aggressionMod = 3; // 침공 의지 (월 수)
    state.flags.tangAggroMonths = 12;
  } else if (scenario.id === 's660') {
    state.flags.nadangPact = true;
    state.flags.tangAggroMonths = 18;
  }

  // 사람은 첫 계절의 국책을 고르는 일부터 시작한다
  if (state.player) state.policy[state.player] = { season: -1, ids: [], open: true };
  if (state.player) log(state, `${scenario.year}년 ${scenario.month}월. ${scenario.name} — ${FACTIONS[state.player].name}의 군주가 되었습니다.`, 'system', state.player);
  return state;
}

function distCity(a, b) {
  return Math.hypot(CITIES[a].x - CITIES[b].x, CITIES[a].y - CITIES[b].y);
}

/** 장수 나이 */
export function ageOf(state, o) {
  return state.turn.year - o.birth;
}

/** 병력 상한 */
export function troopCap(state, city) {
  return Math.floor((city.pop + city.troops) * TROOP_CAP_RATIO);
}

/** 시나리오 난이도 설정 */
export function difficultyOf(state) {
  return DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;
}

/** 모든 장수(사망·미출생 포함)를 기준으로 이 달에 새로 등장할 장수를 처리한다 */
export function officersComingOfAge(state) {
  const out = [];
  for (const def of OFFICER_DEFS) {
    const o = state.officers[def.id];
    if (o.status !== 'unborn') continue;
    if (state.turn.year < def.birth + 15) continue;
    if (def.death <= state.turn.year) {
      o.status = 'dead';
      continue;
    }
    // 본국이 아직 서 있으면 그 나라의 신하로 들어가고, 아니면 재야로 남는다
    const home = state.cities[def.city];
    if (def.faction !== 'neutral' && home && home.owner === def.faction) {
      o.status = 'active';
      o.city = def.city;
      o.faction = def.faction;
      o.rank = rankList(def.faction).length - 1;
      o.loyalty = 80;
      log(state, `${o.name}(${o.hanja})이(가) 성년이 되어 ${FACTIONS[def.faction].name}에 들었다.`, 'good', def.faction === state.player ? state.player : null);
    } else {
      o.status = 'hidden';
      o.city = def.city;
      o.faction = null;
    }
    out.push(o);
  }
  return out;
}

/** 검증: 테스트에서 상태 불변식을 확인한다 */
export function validateState(state) {
  const problems = [];
  const push = (m) => problems.push(m);
  for (const o of Object.values(state.officers)) {
    if (o.status === 'active' || o.status === 'hidden') {
      if (!o.city || !state.cities[o.city]) push(`장수 ${o.id}: 잘못된 도시 ${o.city}`);
    }
    if (o.status === 'active' && o.faction && !state.factions[o.faction]) push(`장수 ${o.id}: 잘못된 세력 ${o.faction}`);
    if (o.status === 'active' && o.faction && o.city && state.cities[o.city] && state.cities[o.city].owner !== o.faction) {
      push(`장수 ${o.id}: 소속 세력이 아닌 도시(${o.city})에 active 상태로 있음`);
    }
  }
  for (const c of Object.values(state.cities)) {
    if (!state.factions[c.owner]) push(`도시 ${c.id}: 잘못된 소유자 ${c.owner}`);
    for (const k of ['pop', 'troops', 'gold', 'food', 'training', 'morale', 'agri', 'trade', 'defense', 'order']) {
      if (!Number.isFinite(c[k])) push(`도시 ${c.id}.${k}: 숫자가 아님`);
      if (c[k] < 0) push(`도시 ${c.id}.${k}: 음수`);
    }
    if (c.training > 100 || c.morale > 100 || c.order > 100 || c.agri > 999 || c.trade > 999 || c.defense > 999) push(`도시 ${c.id}: 상한 초과`);
  }
  for (const fid of ALL_FACTION_IDS) {
    const list = rankList(fid);
    for (let r = 1; r < list.length; r++) {
      if (list[r].slots > 0 && rankHolders(state, fid, r).length > list[r].slots) push(`세력 ${fid}: ${list[r].name} 정원 초과`);
    }
    for (const o of officersOfFaction(state, fid)) {
      if (o.rank == null || o.rank < 0 || o.rank >= list.length) push(`장수 ${o.id}: 관등이 잘못됨`);
      // 국책 「골품 완화」로 열린 자리에 오른 장수(boneWaived)는 국책이 끝나도 그 자리에 있다
      if (o.faction === 'silla' && o.rank > 0 && !o.boneWaived) {
        const need = rankMinBone(fid, list[o.rank], state.turn.year);
        if (boneById(o.bone).id > need) push(`장수 ${o.id}: 골품(${o.bone})이 ${list[o.rank].name}에 못 미침`);
      }
    }
    const holders = Object.values(state.officers).filter((o) => o.status === 'active' && o.faction === fid && o.rank === 0);
    if (holders.length > 1) push(`세력 ${fid}: 군주 자리를 둘이 차지함`);
  }
  for (const [fid, ids] of Object.entries(INITIAL_ITEMS)) {
    for (const itemId of ids) {
      const owner = Object.values(state.officers).find((o) => o.items.includes(itemId));
      if (state.flags.itemPool?.includes(itemId) && owner) push(`보물 ${itemId}: 중복 보유`);
    }
  }
  {
    const seen = new Map();
    const pools = state.flags.itemPool || [];
    for (const it of pools) {
      if (seen.has(it)) push(`보물 ${it}: 수색 목록 중복`);
      seen.set(it, true);
    }
    for (const o of Object.values(state.officers)) {
      for (const it of o.items) {
        if (!ITEMS[it]) push(`보물 ${it}: 없는 보물`);
        if (seen.has(it)) push(`보물 ${it}: 두 곳에 있음`);
        seen.set(it, true);
      }
    }
    for (const c of Object.values(state.cities)) {
      for (const it of c.items) {
        if (!ITEMS[it]) push(`보물 ${it}: 없는 보물`);
        if (seen.has(it)) push(`보물 ${it}: 두 곳에 있음`);
        seen.set(it, true);
      }
    }
  }
  for (const fid of FACTION_IDS) {
    const f = state.factions[fid];
    const cities = citiesOf(state, fid);
    if (cities.length && !f.ruler) push(`세력 ${fid}: 도시가 있는데 군주가 없음`);
    if (cities.length && f.ruler && state.officers[f.ruler]?.status !== 'active') push(`세력 ${fid}: 군주가 활동 중이 아님`);
  }
  return problems;
}

export { SUCCESSION, syncRuler, distCity };
