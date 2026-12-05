// 원맵(전략 지도 일체형) 야전 부대 이동·교전·공성·책략·일기토·보급 엔진.
// 별도의 전장 화면 없이 동아시아 전략 지도 위 도로·해로 거점에서 직접 부대를 움직이고 싸운다.
import { CITIES, CITY_IDS, project } from '../data/cities.js';
import { ROUTES, SEA_ROUTES } from '../data/routes.js';
import { MOUNTAINS } from '../data/geo.js';
import { FACTIONS, FACTION_IDS } from '../data/factions.js';
import { TROOP_TYPES, TYPE_MATCHUP, PROVISIONS_PER_TROOP_PER_DAY } from '../data/constants.js';
import { rankList } from '../data/ranks.js';
import { clamp } from '../core/util.js';
import {
  rnd, rndInt, rndChance, log, getCity, getOfficer, stat, hasTrait,
  officersInCity, citiesOf, officersOfFaction, atWar, allied, declareWar, breakAlliance,
  adjustRelation, syncRuler, commandCap, readers,
} from './state.js';
import { eliminateFaction, checkVictory, aiResolvePrisoners } from './war.js';

const cityName = (id) => CITIES[id]?.def.name || id;
const ko = (n) => Math.round(n).toLocaleString('ko-KR');

/** 지도 위의 정적 이동 그래프: 41개 도시 노드 + 육로/해로 중간 거점 노드 */
export const MAP_GRAPH = (() => {
  /** @type {Record<string, {id:string, x:number, y:number, isCity:boolean, cityId?:string, sea?:boolean, terrain:string, label:string, neighbors:string[], route?:[string,string]}>} */
  const nodes = {};
  /** @type {Array<{from:string, to:string, sea:boolean}>} */
  const edges = [];

  for (const id of CITY_IDS) {
    const c = CITIES[id];
    nodes[`city:${id}`] = {
      id: `city:${id}`,
      x: c.x,
      y: c.y,
      isCity: true,
      cityId: id,
      sea: false,
      terrain: 'city',
      label: c.def.name,
      neighbors: [],
    };
  }

  const mtnPts = MOUNTAINS.map((m) => project(m.lon, m.lat));

  function terrainAt(x, y, isSea) {
    if (isSea) return 'sea';
    for (const m of mtnPts) {
      if (Math.hypot(x - m.x, y - m.y) < 42) return 'hill';
    }
    return ((Math.round(x) + Math.round(y)) % 3 === 0) ? 'forest' : 'plain';
  }

  function link(a, b, sea) {
    if (!nodes[a].neighbors.includes(b)) nodes[a].neighbors.push(b);
    if (!nodes[b].neighbors.includes(a)) nodes[b].neighbors.push(a);
    edges.push({ from: a, to: b, sea });
  }

  function addRoute(aId, bId, sea) {
    const pa = CITIES[aId];
    const pb = CITIES[bId];
    const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    // 짧은 구간은 1개, 긴 구간은 2개의 도로/해로 중간 거점을 둔다
    const steps = dist > 165 ? 2 : 1;
    const mx = (pa.x + pb.x) / 2;
    const my = (pa.y + pb.y) / 2 + (sea ? 16 : 0);
    let prev = `city:${aId}`;
    for (let s = 1; s <= steps; s++) {
      const t = s / (steps + 1);
      let x;
      let y;
      if (sea) {
        // map.js의 해로 2차 베지어 곡선과 같은 선 위에 놓는다
        const u = 1 - t;
        x = u * u * pa.x + 2 * u * t * mx + t * t * pb.x;
        y = u * u * pa.y + 2 * u * t * my + t * t * pb.y;
      } else {
        x = pa.x + (pb.x - pa.x) * t;
        y = pa.y + (pb.y - pa.y) * t;
      }
      const wid = `wp:${sea ? 's' : 'l'}:${aId}_${bId}_${s}`;
      const terr = terrainAt(x, y, sea);
      nodes[wid] = {
        id: wid,
        x,
        y,
        isCity: false,
        sea,
        terrain: terr,
        label: sea ? '해로' : terr === 'hill' ? '고개' : terr === 'forest' ? '숲길' : '가도',
        neighbors: [],
        route: [aId, bId],
      };
      link(prev, wid, sea);
      prev = wid;
    }
    link(prev, `city:${bId}`, sea);
  }

  for (const [a, b] of ROUTES) addRoute(a, b, false);
  for (const [a, b] of SEA_ROUTES) addRoute(a, b, true);

  return { nodes, edges };
})();

export const FIELD_TERRAIN_DEF = {
  plain: 1.0,
  forest: 1.18,
  hill: 1.28,
  sea: 0.95,
  city: 1.25,
};

export const FIELD_TACTICS = {
  charge: { id: 'charge', name: '돌격', hanja: '突', melee: true, desc: '피해 1.45배. 받는 반격도 커진다.' },
  volley: { id: 'volley', name: '일제사격', hanja: '矢', rangedOnly: true, desc: '궁병 원거리 피해 1.35배, 반격 없음.' },
  confuse: { id: 'confuse', name: '계략·혼란', hanja: '計', maxRange: 2, desc: '적 부대를 혼란시켜 1턴 행동 불가.' },
  heal: { id: 'heal', name: '군세 회복', hanja: '醫', self: true, desc: '아군 병력 10%와 사기 +14 회복.' },
  hold: { id: 'hold', name: '방어 태세', hanja: '守', self: true, desc: '받는 피해 -25%, 사기 +8.' },
};

/** state.armies / state.fieldEffects 보장 */
export function ensureField(state) {
  if (!state.armies) state.armies = {};
  if (!state.flags) state.flags = {};
  if (!state.flags.armySeq) state.flags.armySeq = 0;
  return state.armies;
}

export function allArmies(state) {
  ensureField(state);
  return Object.values(state.armies).filter((a) => a && a.troops > 0 && !a.removed);
}

export function armiesOfFaction(state, fid) {
  return allArmies(state).filter((a) => a.faction === fid);
}

export function armiesAtNode(state, nodeId) {
  return allArmies(state).filter((a) => a.node === nodeId);
}

export function enemyArmiesAtNode(state, nodeId, fid) {
  return armiesAtNode(state, nodeId).filter((a) => a.faction !== fid);
}

/** 병종별 지도 위 이동력 (거점 칸 수) */
export function armyMovePoints(state, army) {
  const t = TROOP_TYPES[army.type] || TROOP_TYPES.infantry;
  let mp = t.move >= 6 ? 4 : t.move >= 4 ? 3 : 2;
  const o = getOfficer(state, army.officerId);
  if (o && t.cls === 'cav' && hasTrait(state, o, 'cavalry')) mp += 1;
  return mp;
}

/** 병종별 지도 위 공격 사거리 (거점 칸 수) */
export function armyAttackRange(army) {
  const t = TROOP_TYPES[army.type] || TROOP_TYPES.infantry;
  return t.range > 1 ? 2 : 1;
}

/** 두 거점 사이의 그래프 최단 거리 */
export function nodeDistance(aId, bId) {
  if (aId === bId) return 0;
  const q = [[aId, 0]];
  const seen = new Set([aId]);
  while (q.length) {
    const [cur, d] = q.shift();
    for (const nb of MAP_GRAPH.nodes[cur]?.neighbors || []) {
      if (nb === bId) return d + 1;
      if (!seen.has(nb)) {
        seen.add(nb);
        q.push([nb, d + 1]);
      }
    }
  }
  return 999;
}

/**
 * 부대가 이번 턴에 이동할 수 있는 지도 거점 목록 → Map(nodeId → {cost, prev})
 * 적 부대가 점거한 길목은 뚫고 지나갈 수 없고(붙어서 물리쳐야 한다), 적 도시는 이동으로 들어가지 못한다.
 * 아군 부대끼리는 같은 거점에 겹쳐 둘 수 있다.
 */
export function fieldReachable(state, army) {
  const max = armyMovePoints(state, army);
  const start = army.node;
  const best = new Map([[start, { cost: 0, prev: null }]]);
  const open = [start];

  while (open.length) {
    open.sort((a, b) => best.get(a).cost - best.get(b).cost);
    const cur = open.shift();
    const cc = best.get(cur).cost;
    for (const nbId of MAP_GRAPH.nodes[cur]?.neighbors || []) {
      const nb = MAP_GRAPH.nodes[nbId];
      if (!nb) continue;
      // 적 도시는 이동으로 바로 못 들어간다 (인접 칸에서 공성)
      if (nb.isCity && state.cities[nb.cityId]?.owner !== army.faction) continue;
      // 적 부대가 막고 있는 거점은 진입 불가
      if (armiesAtNode(state, nbId).some((x) => x.faction !== army.faction)) continue;

      const nc = cc + 1;
      if (nc > max) continue;
      if (!best.has(nbId) || best.get(nbId).cost > nc) {
        best.set(nbId, { cost: nc, prev: cur });
        open.push(nbId);
      }
    }
  }
  return best;
}

/**
 * 출진 명령: 도시에서 부대(1~5개)를 지도 위 야전군으로 즉시 출진시킨다
 * @param {any} state
 * @param {{
 *   fromCityId: string, targetCityId?: string|null,
 *   units: Array<{officerId: string, type: string, troops: number}>,
 *   provisions?: number, breakAlliance?: boolean,
 *   stance?: 'attack'|'defend', auto?: boolean,
 * }} opts
 */
export function deployFieldArmies(state, { fromCityId, targetCityId = null, units, provisions = 0, breakAlliance: doBreak = true, stance = 'attack', auto = false }) {
  ensureField(state);
  const c = getCity(state, fromCityId);
  const t = targetCityId ? getCity(state, targetCityId) : null;
  if (!c) return { ok: false, reason: '출발 도시가 없습니다.' };
  if (!units || !units.length) return { ok: false, reason: '출전 부대를 편성해 주십시오.' };
  if (c.owner === 'neutral' && t && t.owner === 'neutral') return { ok: false, reason: '재야 세력끼리는 칠 수 없습니다.' };

  if (t && c.owner !== 'neutral' && t.owner !== 'neutral' && t.owner !== c.owner) {
    if (allied(state, c.owner, t.owner)) {
      if (!doBreak) return { ok: false, reason: '동맹 세력입니다.' };
      breakAlliance(state, c.owner, t.owner);
    }
    if (!atWar(state, c.owner, t.owner)) declareWar(state, c.owner, t.owner, '출진');
  }

  const totalTroops = units.reduce((s, u) => s + u.troops, 0);
  c.troops = Math.max(0, c.troops - totalTroops);
  const totalProv = Math.min(c.food, Math.max(0, Math.round(provisions || 0)));
  c.food -= totalProv;

  // 목표 쪽 첫 길목이 비어 있으면 부대 전체가 그 길목에 진을 친다(지도에서 바로 눈에 띄고 한 칸 앞으로 나간 셈이다)
  const startNode = `city:${fromCityId}`;
  const pathToTarget = t ? shortestPathNodes(startNode, `city:${t.id}`) : [startNode];
  let stageNode = startNode;
  if (pathToTarget.length >= 2) {
    const firstStep = pathToTarget[1];
    const n = MAP_GRAPH.nodes[firstStep];
    if (n && !n.isCity && !armiesAtNode(state, firstStep).some((x) => x.faction !== c.owner)) stageNode = firstStep;
  }
  const created = [];

  units.forEach((u) => {
    const o = getOfficer(state, u.officerId);
    if (!o) return;
    o.acted = true;
    o.mission = { type: 'field', from: fromCityId, target: targetCityId || null, stance };

    const shareProv = totalTroops > 0 ? Math.round(totalProv * (u.troops / totalTroops)) : 0;
    const id = `army_${++state.flags.armySeq}`;
    const army = {
      id,
      faction: c.owner,
      officerId: o.id,
      name: o.name,
      type: u.type,
      troops: u.troops,
      max: u.troops,
      morale: clamp(Math.round(c.morale + (u.type === 'hwarang' ? 20 : 0)), 15, 100),
      training: clamp(Math.round(c.training), 0, 100),
      provisions: shareProv,
      fromCity: fromCityId,
      node: stageNode,
      targetCity: targetCityId || null,
      // attack: 목표를 향해 진군한다 / defend: 성 밖의 적을 막고 돌아온다
      stance,
      homeCity: fromCityId,
      acted: false,
      moved: false,
      confused: 0,
      cd: 0,
      holding: false,
      kills: 0,
      auto,
      lastDuelTurn: -1,
    };
    o.mission.armyId = id;
    state.armies[id] = army;
    created.push(army);
  });

  const targetText = t ? `${cityName(t.id)} 방면으로 ` : '';
  const msg = `${FACTIONS[c.owner].name}군이 ${cityName(fromCityId)}에서 ${targetText}${created.length}개 부대(${ko(totalTroops)}명)를 출진시켰습니다.`;
  log(state, msg, 'battle', readers(state, c.owner));
  return { ok: true, armies: created, msgs: [msg] };
}

/** 그래프 최단 경로(노드 ID 배열) */
export function shortestPathNodes(fromNode, toNode) {
  if (fromNode === toNode) return [fromNode];
  const q = [fromNode];
  const prev = new Map([[fromNode, null]]);
  while (q.length) {
    const cur = q.shift();
    for (const nb of MAP_GRAPH.nodes[cur]?.neighbors || []) {
      if (prev.has(nb)) continue;
      prev.set(nb, cur);
      if (nb === toNode) {
        const path = [];
        for (let p = nb; p; p = prev.get(p)) path.unshift(p);
        return path;
      }
      q.push(nb);
    }
  }
  return [fromNode];
}

/** 지도 위 부대 이동 */
export function moveFieldArmy(state, armyId, destNodeId) {
  const a = state.armies?.[armyId];
  if (!a || a.troops <= 0) return { ok: false, reason: '존재하지 않는 부대입니다.' };
  if (a.acted) return { ok: false, reason: '이미 행동을 마친 부대입니다.' };
  if (a.moved) return { ok: false, reason: '이번 달에 이미 이동했습니다.' };
  if (a.confused > 0) return { ok: false, reason: '혼란 상태라 이동할 수 없습니다.' };
  const reach = fieldReachable(state, a);
  if (!reach.has(destNodeId) || destNodeId === a.node) return { ok: false, reason: '이동할 수 없는 위치입니다.' };

  const dest = MAP_GRAPH.nodes[destNodeId];
  // 해로 이동 시 풍랑 소모 (수군·왜 면제)
  let stormLoss = 0;
  const o = getOfficer(state, a.officerId);
  if (dest.sea && !(o && hasTrait(state, o, 'navy')) && !FACTIONS[a.faction]?.bonus?.seaLossFree) {
    stormLoss = Math.round(a.troops * 0.04);
    a.troops = Math.max(1, a.troops - stormLoss);
  }
  a.node = destNodeId;
  a.moved = true;
  a.holding = false;
  // 장수의 소속 도시는 본거지가 아군 소유일 때만 따라간다 (함락된 성을 가리키면 안 된다)
  const from = getCity(state, a.fromCity);
  if (o && o.status === 'active' && from && from.owner === a.faction) o.city = dest.isCity ? dest.cityId : a.fromCity;

  return {
    ok: true,
    node: destNodeId,
    stormLoss,
    msg: stormLoss > 0 ? `${a.name} 부대가 ${dest.label}(을)를 지나 진군했습니다. (해로 풍랑 -${ko(stormLoss)})` : `${a.name} 부대가 ${dest.isCity ? `${dest.label} 앞` : dest.label}(으로)로 진군했습니다.`,
  };
}

/** 아군 도시에 입성(귀환 또는 증원 합류) */
export function enterFriendlyCity(state, armyId, targetCityId) {
  const a = state.armies?.[armyId];
  if (!a || a.troops <= 0) return { ok: false, reason: '존재하지 않는 부대입니다.' };
  const cid = targetCityId || (MAP_GRAPH.nodes[a.node]?.isCity ? MAP_GRAPH.nodes[a.node].cityId : null);
  const c = cid ? getCity(state, cid) : null;
  if (!c || c.owner !== a.faction) return { ok: false, reason: '아군 도시가 아닙니다.' };
  if (nodeDistance(a.node, `city:${cid}`) > 1) return { ok: false, reason: '인접한 아군 도시에만 입성할 수 있습니다.' };

  const prevT = c.troops;
  c.training = Math.round((c.training * prevT + a.training * a.troops) / Math.max(1, prevT + a.troops));
  c.morale = Math.round((c.morale * prevT + a.morale * a.troops) / Math.max(1, prevT + a.troops));
  c.troops += a.troops;
  c.food += a.provisions || 0;

  const o = getOfficer(state, a.officerId);
  if (o && o.status === 'active') {
    o.city = cid;
    o.mission = null;
    o.acted = true;
  }
  delete state.armies[armyId];
  log(state, `${a.name} 부대(${ko(a.troops)}명)가 ${cityName(cid)}에 입성했습니다.`, 'info', readers(state, a.faction));
  return { ok: true, msg: `${a.name} 부대가 ${cityName(cid)}에 입성했습니다.` };
}

function fieldDamage(state, a, d, mult = 1) {
  const oa = getOfficer(state, a.officerId);
  const od = getOfficer(state, d.officerId);
  const atkLead = oa ? stat(state, oa, 'lead') : 55;
  const atkWar = oa ? stat(state, oa, 'war') : 55;
  const defLead = od ? stat(state, od, 'lead') : 55;
  const ta = TROOP_TYPES[a.type] || TROOP_TYPES.infantry;
  const td = TROOP_TYPES[d.type] || TROOP_TYPES.infantry;
  const match = TYPE_MATCHUP[a.type]?.[d.type] ?? 1;

  let m = mult * match;
  const dTerr = MAP_GRAPH.nodes[d.node]?.terrain || 'plain';
  const terrDef = FIELD_TERRAIN_DEF[dTerr] || 1;
  const fbA = FACTIONS[a.faction]?.bonus || {};
  const fbD = FACTIONS[d.faction]?.bonus || {};

  if (ta.range > 1 && fbA.archerBonus) m *= 1 + fbA.archerBonus;
  if (dTerr === 'hill' && fbD.hillDef) m /= 1 + fbD.hillDef;
  if (d.type === 'gaema' && ta.range > 1) m *= 0.55;
  if (a.type === 'hwarang' && (dTerr === 'forest' || dTerr === 'hill')) m *= 1.2;
  if (a.type === 'hyeongab' && a.morale > d.morale) m *= 1.2;
  if (d.holding) m *= 0.75;
  if (oa && hasTrait(state, oa, 'fierce')) m *= 1.12;
  if (od && hasTrait(state, od, 'guard')) m *= 0.88;

  const base = Math.sqrt(Math.max(200, a.troops)) * 22 * (0.65 + (atkLead * 0.55 + atkWar * 0.45) / 140) * (0.55 + a.training / 180) * (0.6 + a.morale / 200);
  const defFactor = (0.75 + defLead / 220) * terrDef;
  const rand = 0.9 + rnd(state) * 0.2;
  return Math.max(80, Math.round((base / defFactor) * m * rand));
}

/**
 * 야전 부대를 해산해 병력·군량을 세력의 도시로 돌려보낸다.
 * 지휘관이 죽거나 포로가 되거나 세력을 떠나 부대가 주인을 잃었을 때 쓴다.
 */
export function disbandFieldArmy(state, army) {
  if (!army || !state.armies?.[army.id]) return false;
  const homes = citiesOf(state, army.faction);
  const from = homes.find((c) => c.id === army.fromCity);
  const home = from || homes.slice().sort((x, y) => nodeDistance(army.node, `city:${x.id}`) - nodeDistance(army.node, `city:${y.id}`))[0];
  if (home) {
    const prevT = home.troops;
    home.training = Math.round((home.training * prevT + army.training * army.troops) / Math.max(1, prevT + army.troops));
    home.troops += army.troops;
    home.food += army.provisions || 0;
    log(state, `${army.name} 부대의 병력 ${ko(army.troops)}명이 흩어져 ${cityName(home.id)}(으)로 돌아갔습니다.`, 'info', readers(state, army.faction));
  }
  // 지휘관의 소속 도시가 함락 성을 가리키고 있다면 아직 아군이 가진 성으로 돌려놓는다
  const o = getOfficer(state, army.officerId);
  if (o && o.status === 'active') {
    const own = citiesOf(state, o.faction);
    if (own.length && (!o.city || state.cities[o.city]?.owner !== o.faction)) {
      o.city = (own.find((c) => c.id === army.fromCity) || own[0]).id;
    }
  }
  delete state.armies[army.id];
  return true;
}

/**
 * 지도 위의 모든 야전 부대를 본국으로 귀환시키고 지휘관의 출전 임무를 지운다.
 * 전용 전장(격자 전투) 방식으로 저장본을 옮길 때 쓴다.
 * @returns {number} 귀환시킨 부대 수
 */
export function recallAllFieldArmies(state) {
  let count = 0;
  for (const a of Object.values(state.armies || {})) {
    if (disbandFieldArmy(state, a)) count++;
  }
  for (const o of Object.values(state.officers || {})) {
    if (o.mission?.type === 'field') o.mission = null;
  }
  return count;
}

/** 지휘관을 잃은 야전 부대(주인 없는 부대)를 걷어낸다 */
export function pruneOrphanArmies(state) {
  ensureField(state);
  for (const a of allArmies(state)) {
    const o = getOfficer(state, a.officerId);
    const lost = !state.factions[a.faction]?.alive;
    const masterless = !o || o.status !== 'active' || o.faction !== a.faction;
    if (lost) {
      delete state.armies[a.id];
      log(state, `${a.name} 부대가 주인을 잃고 흩어졌습니다.`, 'bad', readers(state, a.faction));
    } else if (masterless) {
      disbandFieldArmy(state, a);
    }
  }
}

function destroyFieldArmy(state, loser, victorFaction, captureCityId) {
  const o = getOfficer(state, loser.officerId);
  const fromCity = getCity(state, loser.fromCity);
  delete state.armies[loser.id];
  if (!o || o.status !== 'active') return { captured: false };

  o.mission = null;
  o.injury = Math.max(o.injury || 0, rndInt(state, 1, 3));
  // 포로 판정 (22%)
  if (victorFaction && victorFaction !== 'neutral' && rndChance(state, 0.22)) {
    // 포로가 된 장수의 전투 기록: 등용되면 포로를 잡은 쪽 도시로 간다
    const victorCities = citiesOf(state, victorFaction);
    const victorHome = victorCities.find((c) => c.id === captureCityId) || victorCities[0];
    o.status = 'captured';
    o.city = null;
    state.flags.battleSeq = (state.flags.battleSeq || 0) + 1;
    const bid = state.flags.battleSeq;
    const bStub = {
      id: bid, from: loser.fromCity, to: victorHome ? victorHome.id : loser.fromCity,
      attacker: victorFaction, defender: loser.faction, phase: 'done', finished: true,
      prisoners: [{ id: o.id, by: victorFaction, done: false }], prisonersDone: false,
    };
    state.pending.battles.push(bStub);
    if (victorFaction === state.player) {
      state.pending.decisions.push({ type: 'prisoners', battle: bid });
    } else {
      aiResolvePrisoners(state, bStub, 'attacker');
    }
    return { captured: victorFaction === state.player, officer: o };
  }
  // 본국으로 패주
  const home = fromCity && fromCity.owner === loser.faction ? fromCity : citiesOf(state, loser.faction)[0];
  o.city = home ? home.id : null;
  if (!home) {
    o.status = 'hidden';
    o.faction = null;
    o.rank = null;
  }
  return { captured: false };
}

/** 지도 위 부대 vs 부대 교전 (및 공격 책략) */
export function attackFieldArmy(state, attackerId, defenderId, tactic = null) {
  const a = state.armies?.[attackerId];
  const d = state.armies?.[defenderId];
  if (!a || !d || a.troops <= 0 || d.troops <= 0) return { ok: false, reason: '교전 대상이 없습니다.' };
  if (a.acted) return { ok: false, reason: '이미 행동을 마친 부대입니다.' };
  if (a.confused > 0) return { ok: false, reason: '혼란 상태입니다.' };
  if (a.faction === d.faction) return { ok: false, reason: '아군 부대는 공격할 수 없습니다.' };
  if (tactic && a.cd > 0) return { ok: false, reason: '책략 재사용 대기 중입니다.' };
  if (tactic === 'volley' && !(TROOP_TYPES[a.type]?.range > 1)) return { ok: false, reason: '일제사격은 궁병 계열만 쓸 수 있습니다.' };
  if (tactic === 'charge' && a.morale < 40) return { ok: false, reason: '사기가 낮아 돌격할 수 없습니다. (사기 40 이상)' };

  const dist = nodeDistance(a.node, d.node);
  const range = tactic === 'confuse' ? 2 : armyAttackRange(a);
  if (dist > range) return { ok: false, reason: '사거리 밖입니다.' };

  if (!atWar(state, a.faction, d.faction) && a.faction !== 'neutral' && d.faction !== 'neutral') {
    if (allied(state, a.faction, d.faction)) breakAlliance(state, a.faction, d.faction);
    declareWar(state, a.faction, d.faction, '야전 교전');
  }

  a.acted = true;
  a.holding = false;

  // 혼란 계략
  if (tactic === 'confuse') {
    const oa = getOfficer(state, a.officerId);
    const od = getOfficer(state, d.officerId);
    let p = 0.35 + ((oa ? stat(state, oa, 'int') : 50) - (od ? stat(state, od, 'int') : 50)) / 200;
    if (oa && hasTrait(state, oa, 'scheme')) p += 0.22;
    if (d.type === 'hwarang') p *= 0.35;
    p = clamp(p, 0.08, 0.9);
    a.cd = 2;
    if (rndChance(state, p)) {
      d.confused = 1;
      d.morale = clamp(d.morale - 14, 5, 100);
      const msg = `${a.name}의 계략으로 ${d.name} 부대가 혼란에 빠졌습니다!`;
      log(state, msg, 'battle', readers(state, a.faction, d.faction));
      return { ok: true, kind: 'confuse', success: true, dmg: 0, counter: 0, targetNode: d.node, targetId: d.id, defender: d.faction, msg };
    }
    return { ok: true, kind: 'confuse', success: false, dmg: 0, counter: 0, targetNode: d.node, targetId: d.id, defender: d.faction, msg: `${a.name}의 계략이 ${d.name}에게 간파되었습니다.` };
  }

  let mult = 1;
  let noCounter = dist > 1;
  if (tactic === 'charge') {
    mult = TROOP_TYPES[a.type]?.cls === 'cav' ? 1.55 : 1.45;
    a.cd = 2;
  } else if (tactic === 'volley') {
    mult = 1.35;
    noCounter = true;
    a.cd = 2;
  }

  const dmg = fieldDamage(state, a, d, mult);
  d.troops = Math.max(0, d.troops - dmg);
  a.kills += dmg;
  d.morale = clamp(d.morale - clamp(Math.round((dmg / Math.max(1, d.max)) * 45), 3, 18), 0, 100);
  a.morale = clamp(a.morale + 2, 0, 100);

  if (a.faction === state.player) state.stats.troopsKilled += dmg;
  if (d.faction === state.player) state.stats.troopsLost += dmg;

  let counter = 0;
  let routedDef = false;
  let routedAtk = false;

  if (d.troops <= 0 || d.morale <= 0) {
    routedDef = true;
    destroyFieldArmy(state, d, a.faction, a.fromCity);
    if (a.faction === state.player) state.stats.battlesWon++;
    if (d.faction === state.player) state.stats.battlesLost++;
  } else if (!noCounter && d.confused <= 0) {
    let cMult = tactic === 'charge' ? 0.72 : 0.55;
    if (a.type === 'gaema') cMult *= 0.5;
    if (d.type === 'musha') cMult *= 1.5;
    if (d.type === 'saulabi') cMult *= 1.35;
    counter = fieldDamage(state, d, a, cMult);
    a.troops = Math.max(0, a.troops - counter);
    d.kills += counter;
    if (a.faction === state.player) state.stats.troopsLost += counter;
    if (d.faction === state.player) state.stats.troopsKilled += counter;
    if (a.troops <= 0) {
      routedAtk = true;
      destroyFieldArmy(state, a, d.faction, d.fromCity);
      if (d.faction === state.player) state.stats.battlesWon++;
      if (a.faction === state.player) state.stats.battlesLost++;
    }
  }

  const tacLabel = tactic ? ` [${FIELD_TACTICS[tactic]?.name}]` : '';
  const msg = routedDef
    ? `${a.name}${tacLabel} 공격(-${ko(dmg)})으로 ${d.name} 부대를 격파했습니다!`
    : `${a.name}${tacLabel} → ${d.name} -${ko(dmg)}${counter > 0 ? ` (반격 -${ko(counter)})` : ''}`;
  log(state, msg, 'battle', readers(state, a.faction, d.faction));
  return { ok: true, kind: 'attack', dmg, counter, routedDef, routedAtk, targetNode: d.node, attackerNode: a.node, targetId: d.id, defender: d.faction, msg };
}

/** 지도 위 부대의 자가 책략 (치료 / 방어 태세) */
export function selfFieldTactic(state, armyId, tactic) {
  const a = state.armies?.[armyId];
  if (!a || a.troops <= 0) return { ok: false, reason: '존재하지 않는 부대입니다.' };
  if (a.acted) return { ok: false, reason: '이미 행동을 마친 부대입니다.' };
  if (a.confused > 0) return { ok: false, reason: '혼란 상태입니다.' };
  if (tactic === 'heal' && a.cd > 0) return { ok: false, reason: '책략 재사용 대기 중입니다.' };
  a.acted = true;
  if (tactic === 'heal') {
    const gain = Math.round(a.max * 0.1);
    a.troops = Math.min(a.max, a.troops + gain);
    a.morale = clamp(a.morale + 14, 0, 100);
    a.cd = 2;
    return { ok: true, msg: `${a.name} 부대가 정비하여 병력 +${ko(gain)}, 사기 +14 회복했습니다.` };
  }
  a.holding = true;
  a.morale = clamp(a.morale + 8, 0, 100);
  return { ok: true, msg: `${a.name} 부대가 방어 태세를 갖췄습니다. (받는 피해 -25%, 사기 +8)` };
}

/** 지도 위 일기토 */
export function fieldDuel(state, attackerId, defenderId) {
  const a = state.armies?.[attackerId];
  const d = state.armies?.[defenderId];
  if (!a || !d || a.troops <= 0 || d.troops <= 0) return { ok: false, reason: '대상이 없습니다.' };
  if (a.acted) return { ok: false, reason: '이미 행동을 마친 부대입니다.' };
  if (nodeDistance(a.node, d.node) > 1) return { ok: false, reason: '인접한 적 부대에만 일기토를 신청할 수 있습니다.' };
  if (a.lastDuelTurn === state.turn.no || d.lastDuelTurn === state.turn.no) return { ok: false, reason: '이번 달에 이미 일기토를 벌였습니다.' };

  const oa = getOfficer(state, a.officerId);
  const od = getOfficer(state, d.officerId);
  const pa = (oa ? stat(state, oa, 'war') : 50) + (oa && hasTrait(state, oa, 'duel') ? 15 : 0) + (a.type === 'musha' ? 10 : 0);
  const pd = (od ? stat(state, od, 'war') : 50) + (od && hasTrait(state, od, 'duel') ? 15 : 0) + (d.type === 'musha' ? 10 : 0);

  a.acted = true;
  a.lastDuelTurn = state.turn.no;
  d.lastDuelTurn = state.turn.no;

  let hpA = 100;
  let hpB = 100;
  const rounds = [];
  let winner = null;
  for (let r = 1; r <= 10; r++) {
    const ra = pa + rndInt(state, 0, 42);
    const rb = pd + rndInt(state, 0, 42);
    let text;
    if (Math.abs(ra - rb) <= 3) text = '두 장수의 병기가 격돌해 불꽃이 튀었다.';
    else if (ra > rb) {
      const dm = Math.round(7 + (ra - rb) * 0.55);
      hpB = Math.max(0, hpB - dm);
      text = `${a.name}이(가) ${d.name}을(를) 강하게 베었다! (-${dm})`;
    } else {
      const dm = Math.round(7 + (rb - ra) * 0.55);
      hpA = Math.max(0, hpA - dm);
      text = `${d.name}이(가) ${a.name}을(를) 반격했다! (-${dm})`;
    }
    rounds.push({ r, text, hpA, hpB });
    if (hpA <= 0) { winner = 'd'; break; }
    if (hpB <= 0) { winner = 'a'; break; }
  }

  let msg = `${a.name}과(와) ${d.name}의 일기토는 무승부로 끝났다.`;
  if (winner === 'a') {
    const loss = Math.round(d.troops * 0.28);
    d.troops = Math.max(0, d.troops - loss);
    d.morale = clamp(d.morale - 25, 1, 100);
    a.morale = clamp(a.morale + 18, 0, 100);
    if (d.troops <= 0) destroyFieldArmy(state, d, a.faction, a.fromCity);
    msg = `${a.name}이(가) ${d.name}과의 일기토에서 승리! 적 병력 -${ko(loss)}, 사기 급락!`;
  } else if (winner === 'd') {
    const loss = Math.round(a.troops * 0.28);
    a.troops = Math.max(0, a.troops - loss);
    a.morale = clamp(a.morale - 25, 1, 100);
    d.morale = clamp(d.morale + 18, 0, 100);
    if (a.troops <= 0) destroyFieldArmy(state, a, d.faction, d.fromCity);
    msg = `${d.name}이(가) ${a.name}과의 일기토에서 승리! 아군 병력 -${ko(loss)}.`;
  }
  log(state, msg, 'battle', readers(state, a.faction, d.faction));
  return { ok: true, duel: { aName: a.name, dName: d.name, aId: a.officerId, dId: d.officerId, rounds, winner }, msg };
}

/** 야전에 나가 있는 장수인가 (성안의 수비 장수로 세지 않는다) */
export const isOnField = (o) => !!o && o.mission?.type === 'field';

/**
 * 지도 위 사거리 안의 적 도시 공성.
 * 성벽은 방어치만큼 수비를 돕고, 수비군의 출격 반격은 한 달에 한 번 가장 먼저 달려든 부대에게 집중된다.
 * 그 뒤에 들이닥치는 부대는 성벽 위 화살만 조금 맞는다.
 */
export function siegeCityOnMap(state, armyId, targetCityId) {
  const a = state.armies?.[armyId];
  const tc = getCity(state, targetCityId);
  if (!a || !tc || a.troops <= 0) return { ok: false, reason: '공성 대상이 없습니다.' };
  if (a.acted) return { ok: false, reason: '이미 행동을 마친 부대입니다.' };
  if (a.confused > 0) return { ok: false, reason: '혼란 상태입니다.' };
  if (tc.owner === a.faction) return { ok: false, reason: '아군 도시는 공성할 수 없습니다.' };
  if (nodeDistance(a.node, `city:${targetCityId}`) > armyAttackRange(a)) return { ok: false, reason: '도시와 인접해야 공성할 수 있습니다.' };

  if (tc.owner !== 'neutral' && a.faction !== 'neutral' && !atWar(state, a.faction, tc.owner)) {
    if (allied(state, a.faction, tc.owner)) breakAlliance(state, a.faction, tc.owner);
    declareWar(state, a.faction, tc.owner, '공성');
  }

  a.acted = true;
  a.holding = false;
  const defenderFac = tc.owner;
  const oa = getOfficer(state, a.officerId);
  // 야전에 나가 있는 장수는 성안의 수비 장수가 아니다
  const defenders = officersInCity(state, targetCityId).filter((o) => o.faction === tc.owner && o.status === 'active' && !isOnField(o));
  const bestDef = defenders.slice().sort((x, y) => stat(state, y, 'lead') + stat(state, y, 'war') - (stat(state, x, 'lead') + stat(state, x, 'war')))[0];

  const siegeBonus = (oa && hasTrait(state, oa, 'siege') ? 1.35 : 1) * (1 + (FACTIONS[a.faction]?.bonus?.siegeBonus || 0)) * (tc.gateBroken ? 1.45 : 1);
  const castleDefMult = (1 + tc.defense / 500) * (1 + (FACTIONS[tc.owner]?.bonus?.castleDef || 0));
  const ranged = TROOP_TYPES[a.type]?.range > 1;
  const dist = nodeDistance(a.node, `city:${targetCityId}`);

  // 성벽: 백병이 붙어 칠수록 잘 무너지고, 원거리 사격은 성벽을 거의 부수지 못한다
  const wallDmg = Math.max(8, Math.round(Math.sqrt(a.troops) * (ranged ? 0.5 : 1.3) * siegeBonus));
  tc.defense = Math.max(60, tc.defense - wallDmg);
  // 계략으로 뚫린 성문은 이번 공성 한 번에만 쓸모 있다
  if (tc.gateBroken) tc.gateBroken = false;

  const atkPower = Math.sqrt(Math.max(200, a.troops)) * 24 * (0.65 + (oa ? (stat(state, oa, 'lead') + stat(state, oa, 'war')) / 240 : 0.45)) * siegeBonus * (ranged ? 0.8 : 1);
  const garrisonDmg = tc.troops > 0 ? Math.max(80, Math.round((atkPower / castleDefMult) * (0.9 + rnd(state) * 0.2))) : 0;
  tc.troops = Math.max(0, tc.troops - garrisonDmg);
  tc.morale = clamp(tc.morale - 6, 5, 100);

  // 수비군 반격: 붙어 온 부대에게 성문을 열고 쳐나간다(한 달 한 번). 개마무사는 출격을 잘 막아낸다
  let counter = 0;
  let sallied = false;
  if (tc.troops > 0 && dist <= 1) {
    const defLead = bestDef ? (stat(state, bestDef, 'lead') + stat(state, bestDef, 'war')) / 2 : 45;
    sallied = tc.sortieTurn !== state.turn.no;
    const rawC = Math.sqrt(Math.max(100, Math.min(tc.troops, 15000))) * 19 * (0.65 + defLead / 180) * (1 + tc.defense / 900);
    counter = Math.max(20, Math.round(rawC * (sallied ? 1 : 0.15) * (a.type === 'gaema' ? 0.6 : 1) * (0.85 + rnd(state) * 0.25)));
    if (sallied) tc.sortieTurn = state.turn.no;
    a.troops = Math.max(0, a.troops - counter);
  }

  if (a.faction === state.player) {
    state.stats.troopsKilled += garrisonDmg;
    state.stats.troopsLost += counter;
  } else if (tc.owner === state.player) {
    state.stats.troopsLost += garrisonDmg;
    state.stats.troopsKilled += counter;
  }

  // 공격군 궤멸
  if (a.troops <= 0) {
    destroyFieldArmy(state, a, tc.owner, tc.id);
    if (a.faction === state.player) state.stats.battlesLost++;
    if (tc.owner === state.player) state.stats.battlesWon++;
    const msg = sallied
      ? `${a.name} 부대가 ${cityName(tc.id)} 성문의 수비군 출격에 공성 중 전멸했습니다.`
      : `${a.name} 부대가 ${cityName(tc.id)} 공성 중 전멸했습니다.`;
    log(state, msg, 'battle', readers(state, a.faction, tc.owner));
    return { ok: true, captured: false, wallDmg, garrisonDmg, counter, sallied, cityId: tc.id, defender: defenderFac, msg };
  }

  // 성 함락!
  if (tc.troops <= 0) {
    const prevOwner = tc.owner;
    tc.owner = a.faction;
    tc.governor = null;
    tc.gateBroken = false;
    tc.troops = a.troops;
    tc.training = a.training;
    tc.morale = a.morale;
    tc.food += a.provisions || 0;
    tc.order = Math.max(12, Math.round(tc.order * 0.6));
    tc.defense = Math.max(80, tc.defense);

    const o = getOfficer(state, a.officerId);
    if (o && o.status === 'active') {
      o.city = tc.id;
      o.mission = null;
    }
    delete state.armies[armyId];

    // 수비 장수 탈출 또는 포로 처리
    state.flags.battleSeq = (state.flags.battleSeq || 0) + 1;
    const bid = state.flags.battleSeq;
    const prisoners = [];
    const restCities = citiesOf(state, prevOwner).filter((x) => x.id !== tc.id);
    for (const dOff of defenders) {
      const isRuler = state.factions[prevOwner]?.ruler === dOff.id;
      const pEsc = clamp(0.18 + dOff.war / 500 + (hasTrait(state, dOff, 'scout') ? 0.1 : 0) - (dOff.injury > 0 ? 0.1 : 0) - (isRuler ? 0.08 : 0), 0.05, 0.5);
      if (restCities.length && rndChance(state, pEsc)) {
        dOff.city = restCities.sort((x, y) => nodeDistance(`city:${tc.id}`, `city:${x.id}`) - nodeDistance(`city:${tc.id}`, `city:${y.id}`))[0].id;
      } else if (a.faction !== 'neutral') {
        dOff.status = 'captured';
        dOff.city = null;
        prisoners.push({ id: dOff.id, by: a.faction, done: false });
      } else {
        // 재야 세력이 점령한 성: 재야로 내려앉는다
        dOff.status = 'hidden';
        dOff.faction = null;
        dOff.rank = null;
        dOff.mission = null;
        dOff.city = tc.id;
      }
    }
    if (prisoners.length) {
      const bStub = {
        id: bid, from: a.fromCity, to: tc.id, attacker: a.faction, defender: prevOwner,
        phase: 'done', finished: true, prisoners, prisonersDone: false,
      };
      state.pending.battles.push(bStub);
      if (a.faction === state.player) {
        state.pending.decisions.push({ type: 'prisoners', battle: bid });
      } else {
        aiResolvePrisoners(state, bStub, 'attacker');
      }
    }

    // 이 성을 본거지로 삼고 야전에 나가 있던 패전국 장수는 남은 성으로 본거지를 옮긴다
    for (const fo of officersOfFaction(state, prevOwner)) {
      if (fo.city !== tc.id || fo.status !== 'active') continue;
      if (restCities.length) fo.city = restCities[0].id;
    }
    for (const fa of allArmies(state)) {
      if (fa.faction !== prevOwner || fa.fromCity !== tc.id) continue;
      if (restCities.length) fa.fromCity = restCities.sort((x, y) => nodeDistance(fa.node, `city:${x.id}`) - nodeDistance(fa.node, `city:${y.id}`))[0].id;
    }

    if (a.faction === state.player) { state.stats.battlesWon++; state.stats.citiesTaken++; }
    if (prevOwner === state.player) { state.stats.battlesLost++; state.stats.citiesLost++; }

    const msg = `${FACTIONS[a.faction].name}의 ${a.name} 부대가 ${cityName(tc.id)}을(를) 함락했습니다!`;
    log(state, msg, 'battle', a.faction === state.player || prevOwner === state.player ? state.player : null);

    if (prevOwner !== 'neutral') {
      if (!citiesOf(state, prevOwner).length) eliminateFaction(state, prevOwner, a.faction);
      else syncRuler(state);
    }
    checkVictory(state);
    return { ok: true, captured: true, wallDmg, garrisonDmg, counter, sallied, cityId: tc.id, defender: defenderFac, msg };
  }

  const counterText = !counter ? '반격 없음' : sallied ? `수비군 출격 반격 -${ko(counter)}` : `성벽 화살 -${ko(counter)}`;
  const msg = `${a.name} 부대가 ${cityName(tc.id)}을(를) 공성! 수비병 -${ko(garrisonDmg)}, 방어 -${wallDmg} (${counterText})`;
  log(state, msg, 'battle', readers(state, a.faction, tc.owner));
  return { ok: true, captured: false, wallDmg, garrisonDmg, counter, sallied, cityId: tc.id, defender: defenderFac, msg };
}

/** 지도 위에서 이 세력이 쳐도 되는 상대인가 (재야 세력은 누구와도 적이 될 수 있다) */
export function isFieldEnemy(state, fid, other) {
  if (other.faction === fid) return false;
  return fid === 'neutral' || other.faction === 'neutral' || !!atWar(state, fid, other.faction);
}

/** fromNode에서 range 칸 안에 있는 적 부대 (약한 부대부터) */
function fieldEnemiesInRange(state, fid, fromNode, range) {
  return allArmies(state)
    .filter((e) => isFieldEnemy(state, fid, e) && nodeDistance(fromNode, e.node) <= range)
    .sort((x, y) => x.troops - y.troops);
}

/** 이번 턴에 갈 수 있는 거점 중 목표 거점에 가장 가까워지는 곳으로 한 칸 진군한다 */
function stepToward(state, army, targetNode) {
  if (army.moved) return false;
  let bestN = army.node;
  let bestD = nodeDistance(army.node, targetNode);
  for (const [nid] of fieldReachable(state, army)) {
    const d = nodeDistance(nid, targetNode);
    if (d < bestD) { bestD = d; bestN = nid; }
  }
  if (bestN === army.node) return false;
  return moveFieldArmy(state, army.id, bestN).ok;
}

/** 사거리 안의 적 부대를 상대로 책략을 골라 공격한다. 없으면 null */
function engageEnemies(state, army) {
  const enemies = fieldEnemiesInRange(state, army.faction, army.node, armyAttackRange(army));
  if (!enemies.length) return null;
  const target = enemies[0];
  const ranged = TROOP_TYPES[army.type]?.range > 1;
  const adjacent = nodeDistance(army.node, target.node) <= 1;
  const tac = army.cd <= 0 && ranged ? 'volley'
    : army.cd <= 0 && !ranged && army.morale >= 60 && adjacent ? 'charge' : null;
  const res = attackFieldArmy(state, army.id, target.id, tac);
  // 책략이 막히면 평범한 공격이라도 한다
  if (res.ok || !tac) return res;
  return state.armies[army.id] && state.armies[target.id] ? attackFieldArmy(state, army.id, target.id, null) : res;
}

/**
 * 컴퓨터 부대 1개의 원맵 행동.
 * attack 태세: 사거리 안의 적을 먼저 치고, 없으면 목표 도시 쪽으로 진군해 공성한다.
 * defend 태세: 본거지 성 근처의 적을 막고, 위협이 사라지면 성으로 돌아간다.
 */
export function stepAiFieldArmy(state, army) {
  if (!army || army.troops <= 0 || army.acted) return null;
  if (army.confused > 0) {
    army.acted = true;
    return { type: 'confused', armyId: army.id };
  }
  const fid = army.faction;
  // 이미 적이 사거리 안에 붙어 있으면 진군보다 교전이 먼저다
  const first = engageEnemies(state, army);
  if (first) return first;

  // 보급이 바닥났거나 병력이 너무 적으면 가장 가까운 아군 도시로 귀환
  const myCities = citiesOf(state, fid);
  if (!myCities.length) {
    disbandFieldArmy(state, army);
    return null;
  }
  const nearestHome = myCities.slice().sort((x, y) => nodeDistance(army.node, `city:${x.id}`) - nodeDistance(army.node, `city:${y.id}`))[0];
  const low = army.troops < army.max * 0.18 || army.provisions <= 0;
  if (low) {
    if (nodeDistance(army.node, `city:${nearestHome.id}`) <= 1) {
      enterFriendlyCity(state, army.id, nearestHome.id);
      return { type: 'return', city: nearestHome.id };
    }
    stepToward(state, army, `city:${nearestHome.id}`);
    army.acted = true;
    return { type: 'retreatMove' };
  }

  // 방어 태세: 본거지 성 둘레의 적을 막는다
  if (army.stance === 'defend') {
    const home = myCities.find((c) => c.id === army.homeCity) || nearestHome;
    const homeNode = `city:${home.id}`;
    const threats = allArmies(state)
      .filter((e) => isFieldEnemy(state, fid, e) && nodeDistance(e.node, homeNode) <= 2)
      .sort((x, y) => nodeDistance(army.node, x.node) - nodeDistance(army.node, y.node));
    if (!threats.length) {
      if (nodeDistance(army.node, homeNode) <= 1) {
        enterFriendlyCity(state, army.id, home.id);
        return { type: 'return', city: home.id };
      }
      stepToward(state, army, homeNode);
      army.acted = true;
      return { type: 'retreatMove' };
    }
    if (stepToward(state, army, threats[0].node)) {
      const res = engageEnemies(state, army);
      if (res) return res;
    }
    // 적이 너무 강하면 성 앞에서 방어 태세로 버틴다
    const threatTroops = threats.reduce((s, e) => s + e.troops, 0);
    if (threatTroops > army.troops * 1.6) return selfFieldTactic(state, army.id, 'hold');
    army.acted = true;
    return { type: 'march' };
  }

  // 목표 도시 재확인 (이미 점령됐거나 평화가 됐으면 새 적 도시 선택)
  let tgt = army.targetCity ? getCity(state, army.targetCity) : null;
  if (!tgt || !isFieldEnemy(state, fid, { faction: tgt.owner })) {
    tgt = Object.values(state.cities)
      .filter((c) => isFieldEnemy(state, fid, { faction: c.owner }))
      .sort((x, y) => nodeDistance(army.node, `city:${x.id}`) - nodeDistance(army.node, `city:${y.id}`))[0] || null;
    army.targetCity = tgt ? tgt.id : null;
  }

  // 1) 목표 도시 쪽으로 진군
  if (tgt) stepToward(state, army, `city:${tgt.id}`);

  // 2) 진군한 자리에서 사거리 안의 적 부대가 있으면 교전
  const res = engageEnemies(state, army);
  if (res) return res;

  // 3) 사거리 안의 적 도시가 있으면 공성
  const range = armyAttackRange(army);
  const nearEnemyCities = Object.values(state.cities)
    .filter((c) => isFieldEnemy(state, fid, { faction: c.owner }) && nodeDistance(army.node, `city:${c.id}`) <= range)
    .sort((x, y) => x.troops - y.troops);
  if (nearEnemyCities.length) {
    return siegeCityOnMap(state, army.id, nearEnemyCities[0].id);
  }

  // 4) 칠 곳이 없다면 본국으로 돌아간다
  if (!tgt) {
    if (nodeDistance(army.node, `city:${nearestHome.id}`) <= 1) {
      enterFriendlyCity(state, army.id, nearestHome.id);
      return { type: 'return', city: nearestHome.id };
    }
    stepToward(state, army, `city:${nearestHome.id}`);
  }
  army.acted = true;
  return { type: 'march' };
}

/** 턴 종료 후 모든 야전군의 월말 보급·사기·행동력 회복 */
export function postTurnFieldArmies(state) {
  ensureField(state);
  pruneOrphanArmies(state);
  const list = allArmies(state);
  for (const a of list) {
    if (!state.armies[a.id]) continue;
    a.acted = false;
    a.moved = false;
    a.holding = false;
    if (a.confused > 0) a.confused--;
    if (a.cd > 0) a.cd--;

    // 아군 도시 위 또는 바로 옆이면 자동 보급
    const myNear = citiesOf(state, a.faction).find((c) => nodeDistance(a.node, `city:${c.id}`) <= 1);
    const need = Math.round(a.troops * PROVISIONS_PER_TROOP_PER_DAY * 8);
    if (myNear && a.provisions < need * 2 && myNear.food > 500) {
      const supply = Math.min(myNear.food - 300, need * 2 - a.provisions);
      if (supply > 0) {
        myNear.food -= supply;
        a.provisions += supply;
      }
    }

    // 월간 식량 소비
    const use = Math.round(a.troops * 0.03);
    if (a.provisions >= use) {
      a.provisions -= use;
    } else {
      a.provisions = 0;
      const desert = Math.round(a.troops * 0.07);
      a.troops = Math.max(0, a.troops - desert);
      a.morale = clamp(a.morale - 10, 0, 100);
      log(state, `${a.name} 부대의 군량이 떨어져 병사 ${ko(desert)}명이 흩어졌습니다.`, 'bad', readers(state, a.faction));
    }

    // 사기는 달마다 조금씩 회복되고, 아군 성 곁에서 쉬면 더 빨리 오른다
    a.morale = clamp(a.morale + (myNear ? 12 : 5), 0, 100);

    // 인접 화랑의 사기 회복 효과
    for (const nb of list) {
      if (nb.id !== a.id && nb.faction === a.faction && nb.type === 'hwarang' && nodeDistance(a.node, nb.node) <= 1) {
        a.morale = clamp(a.morale + 5, 0, 100);
      }
    }

    if (a.troops <= 0 || !state.factions[a.faction]?.alive) {
      destroyFieldArmy(state, a, null, null);
      continue;
    }
    // 지휘관의 본거지(패주·귀환처)가 함락됐으면 남은 아군 성으로 바꾼다
    const o = getOfficer(state, a.officerId);
    if (o && o.status === 'active' && o.faction === a.faction) {
      if (!o.city || state.cities[o.city]?.owner !== a.faction) {
        const my = citiesOf(state, a.faction);
        if (my.length) {
          o.city = my[0].id;
          a.fromCity = my[0].id;
        }
      }
    }
  }
  // 부대는 사라졌는데 출진 임무만 남은 장수를 풀어준다
  for (const off of Object.values(state.officers)) {
    if (off.status === 'active' && off.mission?.type === 'field' && !state.armies[off.mission.armyId]) off.mission = null;
  }
}

/**
 * 턴 진행 중 컴퓨터(및 위임된 아군) 야전 부대를 한 달치 움직인다.
 * 지도 연출과 천하 전보를 위해 부대·거점 정보를 함께 돌려준다.
 */
export function runAiFieldArmies(state) {
  ensureField(state);
  pruneOrphanArmies(state);
  const reports = [];
  for (const a of allArmies(state)) {
    if (a.faction === state.player && !a.auto) continue;
    // 앞선 부대의 공격으로 이미 궤멸한 부대는 건너뛴다
    if (!state.armies[a.id]) continue;
    // 지휘관이 포로가 되거나 세력을 잃은 부대는 흩어져 본국으로 돌아간다
    const cmd = getOfficer(state, a.officerId);
    if (!state.factions[a.faction]?.alive) { delete state.armies[a.id]; continue; }
    if (!cmd || cmd.status !== 'active' || cmd.faction !== a.faction) { disbandFieldArmy(state, a); continue; }
    const fromNode = a.node;
    const res = stepAiFieldArmy(state, a);
    if (!res) continue;
    const alive = state.armies[a.id];
    const base = { armyId: a.id, armyName: a.name, faction: a.faction, fromNode, node: alive ? alive.node : fromNode };
    if (res.msg) {
      reports.push({
        ...base,
        kind: res.kind || (res.captured ? 'capture' : 'siege'),
        text: res.msg,
        targetNode: res.targetNode || (res.cityId ? `city:${res.cityId}` : null),
        captured: !!res.captured,
        routed: !!(res.routedDef || res.routedAtk),
        attacker: a.faction,
        defender: res.defender || null,
        dmg: res.dmg || 0,
        garrisonDmg: res.garrisonDmg || 0,
        counter: res.counter || 0,
        sallied: !!res.sallied,
      });
    } else if (res.type === 'return') {
      reports.push({ ...base, kind: 'return', targetNode: `city:${res.city}` });
    } else if (res.type === 'retreatMove') {
      reports.push({ ...base, kind: 'retreat' });
    }
  }
  return reports;
}
