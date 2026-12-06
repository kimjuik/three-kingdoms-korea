// 전술 전투 엔진. 격자 지도 위에서 양쪽이 번갈아 부대를 움직인다.
// 전투 상태는 평범한 데이터뿐이라 저장·불러오기가 되고, 사람 없이도 똑같이 시뮬레이션된다.
// 전투는 세 종류다 — 공방전(성문을 부수고 본진을 점령), 야전(수비군이 성문을 열고 나온 들판 싸움), 해전(바다에서 함선끼리).
// 진형·공성 병기·장수 고유 전법·지원군·성벽의 야간 수비가 승패를 갈라 적은 병력도 뒤집을 수 있다 (규칙은 engine/battlekit.js).
import {
  BATTLE_W, BATTLE_H, BATTLE_DAYS, TERRAIN, TROOP_TYPES, TYPE_MATCHUP, CASTLE_DEF_PER_100,
  PROVISIONS_PER_TROOP_PER_DAY, ELITE_TYPES, HARVEST_MONTH, HARVEST_FACTOR,
} from '../data/constants.js';
import { UNIQUE_MAP, uniqueOf } from '../data/tactics.js';
import { FORMATIONS, FORMATION_IDS } from '../data/formations.js';
import { GEAR, GEAR_STOCK_MAX, POSEOK_RANGE } from '../data/gear.js';
import {
  BATTLE_KINDS, WALL_TIERS, wallTier, campaignModifiers, unitPowerMul, formationMul, beatsFormation,
  pickFormation, aiSorties, navalDefence, poseokTargets, climbTargets, assignGear, reliefTonight, armyPower,
} from './battlekit.js';
import { policyMul, policyBonus } from './policy.js';
import { onCityCaptured } from './events.js';
import { checkObjectives } from './objectives.js';
import { tieAttackMul, onTieDeath } from './ties.js';
import { clamp } from '../core/util.js';
import { rankList } from '../data/ranks.js';
import {
  rnd, rndInt, rndRange, rndChance, rndShuffle, log,
  getCity, getOfficer, stat, hasTrait, servingOfficers, officersInCity, citiesOf, officersOfFaction,
  adjustRelation, FACTIONS, CITIES, commandCap, canFormType, syncRuler,
} from './state.js';

const W = BATTLE_W;
const H = BATTLE_H;
const DMG_SCALE = 0.09;
const WALL_X = W - 5; // 성벽 열
const GATE_YS = [4, 8];
const HQ = { x: W - 2, y: Math.floor(H / 2) };

const idx = (x, y) => y * W + x;
const inB = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
/** 공격·접촉 거리: 대각선도 옆으로 본다 (이동은 네 방향) */
const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const enemyOf = (side) => (side === 'attacker' ? 'defender' : 'attacker');
const onField = (u) => u.troops > 0 && !u.gone;
const cityLabel = (id) => CITIES[id].def.name;
const ko = (n) => Math.round(n).toLocaleString('ko-KR');
/** 아군 전체를 북돋거나 적 전체를 흔드는 고유 전법. 저격·결정타와 달리 제자리에서 쓴다 */
const TEAM_KINDS = ['army', 'debuff', 'heal', 'wall'];
const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export const unitById = (b, uid) => b.units.find((u) => u.uid === uid);
export const sideUnits = (b, side) => b.units.filter((u) => onField(u) && u.side === side);
export const unitAt = (b, x, y) => b.units.find((u) => onField(u) && u.x === x && u.y === y);
export const tile = (b, x, y) => b.tiles[idx(x, y)];
export const factionOf = (b, side) => b[side];
export const structureAt = (b, x, y) => b.walls[idx(x, y)] || b.gates[idx(x, y)] || null;

// ───────────────────────── 전투 시작 ─────────────────────────
function pickType(state, o, cityId, preferElite) {
  if (preferElite) {
    for (const e of ELITE_TYPES) if (canFormType(state, o, e, cityId).ok) return e;
  }
  const tr = (t) => hasTrait(state, o, t);
  // 고유 전법이 활을 요구하는 장수는 활을 든다 (src/data/tactics.js)
  if (uniqueOf(o.id)?.req === 'ranged') return 'archer';
  if (tr('cavalry')) return 'cavalry';
  if (tr('archer')) return 'archer';
  if (tr('spear')) return 'spear';
  if (stat(state, o, 'lead') >= 75 && stat(state, o, 'war') > stat(state, o, 'int') + 10 && !tr('defend')) return rndChance(state, 0.5) ? 'cavalry' : 'infantry';
  return 'infantry';
}

function makeUnit(state, side, officerId, type, troops, city, x, y, n) {
  const o = getOfficer(state, officerId);
  return {
    uid: `${side === 'attacker' ? 'a' : 'd'}${n}`,
    side, officerId, name: o.name, type,
    troops, max: troops,
    morale: clamp(Math.round(city.morale), 10, 100),
    training: clamp(Math.round(city.training), 0, 100),
    x, y, acted: false, confused: 0, cd: 0, holding: false, kills: 0, gone: false,
    lastDuelDay: 0, // 부대는 하루에 한 번만 일기토를 벌인다
    // buff: 고유 전법이나 계략으로 생기는 일시적인 강화·약화 (days가 0이면 없다). gear: 실고 온 공성 병기
    buff: { atk: 0, def: 0, move: 0, days: 0 }, gear: [], gearUses: {},
  };
}

/** 들판에 숲·언덕을 흩뿌린다 (가로 범위 안에서) */
function scatterTerrain(state, set, xMax) {
  const blobs = rndInt(state, 7, 10);
  for (let k = 0; k < blobs; k++) {
    const t = rndChance(state, 0.5) ? 'forest' : 'hill';
    let cx = rndInt(state, 0, xMax - 1);
    let cy = rndInt(state, 0, H - 1);
    for (let j = 0; j < rndInt(state, 2, 5); j++) {
      if (inB(cx, cy) && cx < xMax) set(cx, cy, t);
      cx += rndInt(state, -1, 1);
      cy += rndInt(state, -1, 1);
    }
  }
  // 시냇물과 건널목
  if (rndChance(state, 0.55)) {
    const rx = rndInt(state, xMax >= W ? 5 : 4, xMax >= W ? 8 : 6);
    for (let y = 0; y < H; y++) set(rx, y, 'water');
    for (const y of rndShuffle(state, [1, 4, 7, 11]).slice(0, rndInt(state, 2, 3))) set(rx, y, 'bridge');
  }
}

/** 공성전 판: 왼쪽 들판과 오른쪽 성곽. 성문은 둘, 본진은 성 안쪽 한가운데 */
function genSiegeMap(state, b) {
  const T = new Array(W * H).fill('plain');
  const set = (x, y, t) => { T[idx(x, y)] = t; };
  scatterTerrain(state, set, WALL_X - 1);
  // 성곽: 왼쪽 벽과 위아래 벽. 성문은 둘, 본진은 성 안쪽 한가운데
  for (let x = WALL_X; x < W; x++) {
    set(x, 2, 'wall');
    set(x, H - 3, 'wall');
  }
  for (let y = 3; y < H - 3; y++) set(WALL_X, y, 'wall');
  for (let x = WALL_X + 1; x < W; x++) for (let y = 3; y < H - 3; y++) set(x, y, 'castle');
  for (const y of GATE_YS) set(WALL_X, y, 'gate');
  set(HQ.x, HQ.y, 'hq');
  b.tiles = T;
  // 성벽의 튼튼함은 방어치와 등급을 따른다 (철벽의 산성은 토성의 두 배 남짓 단단하다)
  const ti = WALL_TIERS[b.wallTier || wallTier(b.city.defense)];
  const wallMax = Math.round((400 + b.city.defense * 0.35) * ti.hp);
  const gateMax = Math.round((300 + b.city.defense * 0.5) * (b.gateBroken ? 0.5 : 1) * ti.hp);
  for (let i = 0; i < T.length; i++) {
    if (T[i] === 'wall') b.walls[i] = { hp: wallMax, max: wallMax };
    if (T[i] === 'gate') b.gates[i] = { hp: gateMax, max: gateMax };
  }
}

/** 야전 판: 성이 없는 들판. 가운데 시냇물이 흐르기도 한다 */
function genFieldMap(state, b) {
  const T = new Array(W * H).fill('plain');
  const set = (x, y, t) => { T[idx(x, y)] = t; };
  scatterTerrain(state, set, W);
  b.tiles = T;
}

/** 해전 판: 모두 바다. 오른쪽 두 열은 치르는 쪽의 해안(배가 못 들어간다), 가운데 암초가 흩어져 있다 */
function genNavalMap(state, b) {
  const T = new Array(W * H).fill('water');
  const set = (x, y, t) => { T[idx(x, y)] = t; };
  for (let y = 0; y < H; y++) {
    set(W - 1, y, rndChance(state, 0.5) ? 'hill' : 'forest');
    set(W - 2, y, 'plain');
  }
  for (let k = 0; k < rndInt(state, 2, 4); k++) {
    const cx = rndInt(state, 4, W - 5);
    const cy = rndInt(state, 1, H - 2);
    set(cx, cy, 'hill');
    if (rndChance(state, 0.6)) set(cx + (rndChance(state, 0.5) ? 1 : -1), cy, 'hill');
  }
  b.tiles = T;
}

/** 부대를 시작 자리에 놓는다. 공격군은 왼쪽, 수비군은 오른쪽. 병력이 많은 부대가 가운데로 */
function placeUnits(b) {
  const line = (units, xOf) => {
    const list = units.slice().sort((x, y) => y.troops - x.troops);
    const mid = (list.length - 1) / 2;
    list.forEach((u, i) => {
      u.x = xOf(i);
      u.y = clamp(Math.floor(H / 2) + (i - mid) * 2, 1, H - 2);
    });
  };
  if (b.kind === 'siege') {
    line(b.units.filter((u) => u.side === 'attacker'), (i) => 2 - (i % 2));
    const spots = [[WALL_X + 2, 5], [WALL_X + 2, 7], [WALL_X + 3, 5], [WALL_X + 3, 7], [WALL_X + 2, 6]];
    b.units.filter((u) => u.side === 'defender').forEach((u, i) => {
      const [x, y] = spots[Math.min(i, spots.length - 1)];
      u.x = x; u.y = y;
    });
  } else {
    // 해전의 함선은 두 칸 반이나 폭이라 첫 열에 세우면 판 밖으로 걸린다. 한 칸 안쪽부터 세운다
    line(b.units.filter((u) => u.side === 'attacker'), (i) => b.kind === 'naval' ? 1 + (i % 2) : 2 - (i % 2));
    line(b.units.filter((u) => u.side === 'defender'), (i) => (b.kind === 'naval' ? W - 4 : W - 2) - (i % 2));
  }
}

/** 전투의 종류가 정해지거나 바뀌면 판을 그에 맞춰 다시 그린다 */
export function setupBattle(state, b) {
  b.walls = {};
  b.gates = {};
  if (b.kind === 'field') genFieldMap(state, b);
  else if (b.kind === 'naval') genNavalMap(state, b);
  else genSiegeMap(state, b);
  b.maxDay = BATTLE_KINDS[b.kind].days;
  placeUnits(b);
  return b;
}

function rollWeather(state) {
  const m = state.turn.month;
  const winter = m === 11 || m === 12 || m <= 2;
  const summer = m >= 6 && m <= 8;
  const r = rnd(state);
  if (winter) return r < 0.35 ? 'snow' : r < 0.45 ? 'rain' : 'clear';
  if (summer) return r < 0.4 ? 'rain' : 'clear';
  return r < 0.25 ? 'rain' : 'clear';
}

/**
 * 전투를 만든다. 수비군은 도시의 장수 가운데 통솔·무력이 높은 다섯까지 자동 편성된다.
 * 해로 침공에 수군이 막서면 해전이, 수비군이 성문을 열고 나오면 야전이 먼저 벌어진다. 사람이 수비군이면 시작 화면에서 고른다(sortie 'ask').
 * @param {object} opts {from, to, units:[{officerId,type,troops}], provisions, bySea, gear?:string[], form?:{attacker,defender}, momentum?:boolean, carry?:object[]}
 */
export function launchAttack(state, opts) {
  const from = getCity(state, opts.from);
  const to = getCity(state, opts.to);
  state.flags.battleSeq = (state.flags.battleSeq || 0) + 1;
  const b = {
    id: state.flags.battleSeq, from: opts.from, to: opts.to,
    attacker: from.owner, defender: to.owner, bySea: !!opts.bySea,
    kind: 'siege', sortie: 'none', // sortie: none | ask | yes | no | declined
    w: W, h: H, tiles: [], walls: {}, gates: {},
    day: 1, maxDay: BATTLE_DAYS, weather: rollWeather(state),
    units: [], active: 'attacker', phase: 'active', result: null, finished: false,
    provisions: opts.provisions || 0,
    city: { defense: to.defense, training: to.training, morale: to.morale },
    gateBroken: !!to.gateBroken,
    wallTier: wallTier(to.defense),
    form: { attacker: null, defender: null },
    // 원정군의 시작 조건: 겨울 추위와 먼 보급선 (engine/battlekit.js campaignModifiers)
    campaign: campaignModifiers(state, from.owner, from.id, state.turn.month),
    // 야전·해전에서 이기고 곧바로 이어지는 공성전에서는 승기(사기 +10)를 안고 시작한다
    momentum: !!opts.momentum,
    reliefDone: false,
    prisoners: [], prisonersDone: false,
    events: [], messages: [],
  };
  // 해로 침공을 수군이 바다에서 막을 수 있는가는 수비 병력을 부대로 빼기 전에 따진다
  const intercepted = b.bySea && navalDefence(state, to);

  const atk = opts.units.slice().sort((x, y) => y.troops - x.troops);
  // carry: 야전·해전에서 이겨 그대로 진군하는 부대. 사기·훈련·남은 병기와 강화는 전투 중의 것을 그대로 가져간다
  const carried = opts.carry || [];
  atk.forEach((u, i) => {
    const unit = makeUnit(state, 'attacker', u.officerId, u.type, u.troops, from, 0, 0, i);
    const prev = carried.find((x) => x.officerId === u.officerId);
    if (prev) {
      Object.assign(unit, { max: prev.max, morale: prev.morale, training: prev.training, kills: prev.kills, buff: { ...prev.buff }, gear: [...(prev.gear || [])], gearUses: { ...(prev.gearUses || {}) } });
      if (b.momentum) unit.morale = clamp(unit.morale + 10, 5, 100);
    } else {
      // 추위와 긴 보급선은 원정군의 사기를 떨어뜨리고, 야전에서 거둔 승기는 올린다
      const adj = b.campaign.morale + (b.momentum ? 10 : 0);
      if (adj) unit.morale = clamp(unit.morale + adj, 5, 100);
    }
    b.units.push(unit);
  });
  const atkUnits = b.units.slice();
  if (!carried.length && b.campaign.morale < 0) b.messages.push(`원정군은 ${b.campaign.winter && b.campaign.supply ? '추위와 먼 보급선에' : b.campaign.winter ? '추위에' : '긴 보급선에'} 지쳐 사기가 ${-b.campaign.morale} 낮다.`);
  if (!carried.length) assignGear(atkUnits, opts.gear);

  const dOff = servingOfficers(state, to.id).filter((o) => o.injury <= 0)
    .sort((x, y) => stat(state, y, 'lead') + stat(state, y, 'war') - stat(state, x, 'lead') - stat(state, x, 'war'))
    .slice(0, 5);
  let pool = to.troops;
  let count = Math.min(dOff.length, Math.max(0, Math.floor(pool / 1500)));
  if (pool > 0 && count === 0) count = 1;
  const defs = dOff.slice(0, count);
  const caps = defs.map((o) => commandCap(state, o));
  const share = defs.length ? Math.floor(pool / defs.length) : 0;
  const amt = caps.map((c) => Math.min(c, share));
  pool -= amt.reduce((s, x) => s + x, 0);
  for (let guard = 0; pool > 0 && guard < 400; guard++) {
    let placed = false;
    for (let i = 0; i < amt.length && pool > 0; i++) {
      if (amt[i] >= caps[i]) continue;
      const add = Math.min(500, caps[i] - amt[i], pool);
      amt[i] += add;
      pool -= add;
      placed = true;
    }
    if (!placed) break;
  }
  to.troops = pool;
  const defUnits = [];
  defs.forEach((o, i) => {
    if (amt[i] <= 0) return;
    const unit = makeUnit(state, 'defender', o.id, pickType(state, o, to.id, true), amt[i], to, 0, 0, i);
    defUnits.push(unit);
    b.units.push(unit);
  });

  // 어느 싸움을 먼저 벌일까. 바다를 건너 침공했는데 수군이 막서면 해전, 수비군이 나오기로 하면 야전
  if (!carried.length && intercepted && defUnits.length) {
    b.kind = 'naval';
  } else if (!carried.length && atkUnits.length && defUnits.length) {
    const mine = armyPower(defUnits);
    const theirs = armyPower(atkUnits);
    if (b.defender === state.player) b.sortie = 'ask';
    else if (aiSorties(state, b, mine, theirs)) {
      b.kind = 'field';
      b.sortie = 'yes';
    }
  }
  b.form = opts.form && FORMATIONS[opts.form.attacker] && FORMATIONS[opts.form.defender]
    ? { attacker: opts.form.attacker, defender: opts.form.defender }
    : { attacker: pickFormation(atkUnits, 'attacker', b.kind), defender: pickFormation(defUnits, 'defender', b.kind) };
  if (b.kind === 'field') b.messages.push('수비군이 성문을 열고 쳐나왔다. 들판에서 먼저 맞붙는다.');
  if (b.kind === 'naval') b.messages.push('적 수군이 바다를 막아선다. 상륙하려면 함선을 뚫어야 한다.');
  if (carried.length) b.messages.push(b.bySea ? '해전에서 이긴 원정군이 상륙해 성을 에워쌌다.' : '야전에서 이겼다. 기세를 몰아 성을 에워싼다.');
  return setupBattle(state, b);
}

/** 사람이 수비군일 때 시작 화면에서 고른다: 성문을 열고 출격해 야전을 벌일까, 성벽을 지킬까 */
export function chooseSortie(state, b, sortie) {
  if (b.sortie !== 'ask' || b.phase !== 'active') return { ok: false, reason: '지금은 고를 수 없습니다.' };
  b.sortie = sortie ? 'yes' : 'no';
  b.kind = sortie ? 'field' : 'siege';
  b.form.defender = pickFormation(b.units.filter((u) => u.side === 'defender'), 'defender', b.kind);
  if (sortie) b.messages.push('아군이 성문을 열고 출격했다. 야전이다!');
  setupBattle(state, b);
  return { ok: true };
}

/** 원정군(사람)이 출격한 적군과의 야전을 피해 곧장 포위한다. 적이 기세를 얻어 아군 사기 −10, 적 +10 */
export function declineField(state, b) {
  if (b.kind !== 'field' || b.sortie !== 'yes' || b.phase !== 'active') return { ok: false, reason: '지금은 바꿀 수 없습니다.' };
  b.kind = 'siege';
  b.sortie = 'declined';
  for (const u of b.units) {
    if (u.side === 'attacker') u.morale = clamp(u.morale - 10, 5, 100);
    else u.morale = clamp(u.morale + 10, 5, 100);
  }
  b.form.attacker = pickFormation(b.units.filter((u) => u.side === 'attacker'), 'attacker', 'siege');
  b.form.defender = pickFormation(b.units.filter((u) => u.side === 'defender'), 'defender', 'siege');
  b.messages.push('아군은 야전을 피해 성을 에워쌌다. 적은 승기를 얻었다.');
  setupBattle(state, b);
  return { ok: true };
}

/** 진형을 고른다 (시작 화면). 없는 진형이면 바꾸지 않는다 */
export function setFormation(state, b, side, id) {
  if (!b || (side !== 'attacker' && side !== 'defender') || !FORMATION_IDS.includes(id)) return { ok: false, reason: '고를 수 없는 진형입니다.' };
  if (b.phase !== 'active') return { ok: false, reason: '이미 시작한 전투입니다.' };
  b.form[side] = id;
  return { ok: true };
}

/** 원정군(사람)이 전투를 시작하지 않고 물러난다. 이미 실어 나른 군량은 돌아오지 않는다 */
export function abortAttack(state, b) {
  if (b.phase !== 'active' || b.attacker !== state.player) return { ok: false, reason: '물러날 수 없습니다.' };
  weightedMerge(getCity(state, b.from), b.units.filter((u) => u.side === 'attacker'));
  weightedMerge(getCity(state, b.to), b.units.filter((u) => u.side === 'defender'));
  for (const u of b.units) {
    if (u.side !== 'attacker') continue;
    const o = getOfficer(state, u.officerId);
    if (o && o.status === 'active') {
      o.mission = null;
      o.city = b.from;
    }
  }
  b.phase = 'aborted';
  b.finished = true;
  state.pending.battles = state.pending.battles.filter((x) => x !== b);
  log(state, `${FACTIONS[b.attacker].name}군은 ${cityLabel(b.to)} 앞에서 싸우지 않고 물러났다.`, 'info', b.attacker === state.player ? state.player : null);
  return { ok: true };
}

// ───────────────────────── 이동 ─────────────────────────
function movePoints(state, b, u) {
  const t = TROOP_TYPES[u.type];
  let mp = t.move;
  const o = getOfficer(state, u.officerId);
  if (o && t.cls === 'cav' && hasTrait(state, o, 'cavalry')) mp += 1;
  if (b.weather === 'snow' && t.cls === 'cav') mp -= 1;
  // 겨울 원정은 길이 얼어붙고(engine/season.js), 고유 전법의 독려는 발을 가볍게 하고, 진형은 저마다 빠르거나 느리다
  if (u.side === 'attacker') mp += b.campaign?.move || 0;
  mp += u.buff?.move || 0;
  mp += FORMATIONS[b.form?.[u.side]]?.mod.move || 0;
  return Math.max(1, mp);
}
function stepCost(b, u, x, y) {
  const t = tile(b, x, y);
  // 해전: 배는 바다 위로만 다닌다. 암초와 해안은 막혀 있다
  if (b.kind === 'naval') return t === 'water' ? 1 : Infinity;
  const cav = TROOP_TYPES[u.type].cls === 'cav';
  if (t === 'wall') return Infinity;
  if (t === 'water') return b.weather === 'rain' ? 3 : Infinity;
  // 닫힌 성문은 수비군만 드나들 수 있다. 공격군은 성문이 무너져야 성 안으로 들어간다
  if (t === 'gate') return b.gates[idx(x, y)].hp > 0 && u.side === 'attacker' ? Infinity : 1;
  if (t === 'forest' || t === 'hill') return cav ? 3 : 2;
  return 1;
}

/** 부대가 이번에 갈 수 있는 칸 → Map(칸 번호 → {cost, prev}) */
export function reachable(state, b, u) {
  const max = movePoints(state, b, u);
  const best = new Map([[idx(u.x, u.y), { cost: 0, prev: -1 }]]);
  const open = [idx(u.x, u.y)];
  while (open.length) {
    open.sort((a, c) => best.get(a).cost - best.get(c).cost);
    const cur = open.shift();
    const cx = cur % W;
    const cy = (cur - cx) / W;
    const cc = best.get(cur).cost;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inB(nx, ny) || unitAt(b, nx, ny)) continue;
      const c = stepCost(b, u, nx, ny);
      if (!Number.isFinite(c)) continue;
      const nc = cc + c;
      if (nc > max) continue;
      const ni = idx(nx, ny);
      if (!best.has(ni) || best.get(ni).cost > nc) {
        best.set(ni, { cost: nc, prev: cur });
        open.push(ni);
      }
    }
  }
  return best;
}
export function pathOf(reach, i) {
  const p = [];
  for (let c = i; c !== -1 && c != null; c = reach.get(c)?.prev ?? -1) p.unshift(c);
  return p.map((v) => ({ x: v % W, y: Math.floor(v / W) }));
}
/** 목적지까지의 거리. 실제 이동 비용으로 재고 부대와 날씨는 무시한다 (길을 정한 뒤 흔들리지 않게) */
function terrainDist(b, u, tx, ty) {
  const dry = { ...b, weather: 'clear' };
  const d = new Map([[idx(tx, ty), 0]]);
  const open = [idx(tx, ty)];
  while (open.length) {
    open.sort((a, c) => d.get(a) - d.get(c));
    const cur = open.shift();
    const cx = cur % W;
    const cy = (cur - cx) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inB(nx, ny)) continue;
      const c = stepCost(dry, u, nx, ny);
      if (!Number.isFinite(c)) continue;
      const ni = idx(nx, ny);
      const nc = d.get(cur) + c;
      if (!d.has(ni) || d.get(ni) > nc) {
        d.set(ni, nc);
        open.push(ni);
      }
    }
  }
  return d;
}

// ───────────────────────── 피해 ─────────────────────────
function power(state, u) {
  const o = getOfficer(state, u.officerId);
  if (!o) return 0.5;
  return 0.35 + ((stat(state, o, 'lead') + stat(state, o, 'war')) / 200) * 0.75;
}
function attackMult(state, b, a, d) {
  const o = getOfficer(state, a.officerId);
  const fb = FACTIONS[b[a.side]]?.bonus || {};
  // 병과·계절·바다·국책(engine/battlekit.js unitPowerMul)과 고유 전법의 강화가 먼저 깔린다
  let m = unitPowerMul(state, b, a, true) * (1 + (a.buff?.atk || 0));
  if (TROOP_TYPES[a.type].range > 1) {
    m *= 1 + (fb.archerBonus || 0);
    if (b.weather === 'rain') m *= 0.7;
  }
  if (b.weather === 'snow') m *= 0.9;
  if (o && hasTrait(state, o, 'awe') && a.morale > d.morale) m *= 1.15;
  if (o && hasTrait(state, o, 'valor') && a.troops <= a.max * 0.3) m *= 1.4;
  if (a.type === 'hwarang' && ['forest', 'hill'].includes(tile(b, d.x, d.y))) m *= 1.2;
  if (a.type === 'hyeongab' && a.morale > d.morale) m *= 1.2;
  if (a.type === 'saulabi') m *= 1.1;
  // 진형의 상성: 학익진 > 봉시진 > 장사진 > 학익진. 상성을 이기면 15% 유리하고 지면 12% 불리하다
  const edge = beatsFormation(b, a, d);
  if (edge > 0) m *= 1.15;
  else if (edge < 0) m *= 0.88;
  // 포위: 적을 둘러싼 아군이 많을수록 피해가 커진다 (한 명 초과마다 12%, 최대 36%). 학익진은 포위 보너스가 두 배
  if (o) {
    let surround = -1;
    for (const n of b.units) if (onField(n) && n.side === a.side && dist(n, d) <= 1) surround++;
    if (surround > 0) m *= 1 + Math.min(3, surround) * 0.12 * formationMul(b, a.side, 'surround');
  }
  // 인연: 맺은 이가 이끄는 부대가 곁에 있으면 세게 치고, 틀어진 이가 이끄는 부대를 칠 때 더 세게 친다 (engine/ties.js)
  m *= tieAttackMul(state, b, a, d);
  return m;
}
export function defenseMult(state, b, d) {
  const t = tile(b, d.x, d.y);
  const fb = FACTIONS[b[d.side]]?.bonus || {};
  const o = getOfficer(state, d.officerId);
  let m = TERRAIN[t].def;
  if (t === 'castle' || t === 'hq') {
    // 성벽의 등급(토성 ~ 철벽)·방어치·세력의 성벽 보너스와 국책 축성이 겹친다
    m *= WALL_TIERS[b.wallTier || wallTier(b.city.defense)].def;
    m *= 1 + (b.city.defense * CASTLE_DEF_PER_100) / 100;
    m *= 1 + (fb.castleDef || 0) + policyBonus(state, b[d.side], 'castleDef');
    if (d.type === 'saulabi') m *= 1.3;
  }
  if (t === 'hill') m *= 1 + (fb.hillDef || 0);
  if (o && hasTrait(state, o, 'defend')) m *= 1.15;
  if (d.holding) m *= 1.3;
  m /= 1 + (d.buff?.def || 0); // 받는 피해를 줄이는 고유 전법
  m /= formationMul(b, d.side, 'taken'); // 장사진은 받는 피해 +10%, 방원진은 −20%
  if (b.kind === 'naval' && TROOP_TYPES[d.type].cls === 'cav') m *= 0.9; // 말을 실은 배는 잘 흔들린다
  return m;
}
/** 예상 피해 (mult: 전법 배율, noRandom: 기댓값) */
export function calcDamage(state, b, a, d, mult = 1, noRandom = false) {
  const raw = a.troops * power(state, a) * (0.5 + a.training / 200) * (0.5 + a.morale / 200) * TYPE_MATCHUP[a.type][d.type] * mult * attackMult(state, b, a, d);
  const v = (raw / defenseMult(state, b, d)) * DMG_SCALE * (noRandom ? 1 : rndRange(state, 0.85, 1.15));
  return Math.max(1, Math.round(v));
}
function counterMult(a, d) {
  let m = 0.5;
  if (d.type === 'musha') m *= 1.8;
  if (d.type === 'saulabi') m *= 1.6;
  if (a.type === 'gaema') m *= 0.5;
  if (a.holding) m *= 0.7;
  return m;
}
export function siegeDamage(state, b, a, noRandom = false) {
  const o = getOfficer(state, a.officerId);
  const t = TROOP_TYPES[a.type];
  const fb = FACTIONS[b[a.side]]?.bonus || {};
  const typeMod = t.cls === 'cav' ? 0.5 : t.range > 1 ? 0.4 : a.type === 'spear' ? 0.8 : 1;
  // 성벽 등급은 공성 피해를 막는다(resist). 공성 특기·세력 보너스·국책 원정은 뚫는 힘을 더한다
  const v = a.troops * 0.03 * (0.6 + (o ? stat(state, o, 'war') : 50) / 250) * typeMod
    * (1 + (o && hasTrait(state, o, 'siege') ? 0.6 : 0) + (fb.siegeBonus || 0) + policyBonus(state, b[a.side], 'siege'))
    / WALL_TIERS[b.wallTier || wallTier(b.city.defense)].resist * (noRandom ? 1 : rndRange(state, 0.85, 1.15));
  return Math.max(1, Math.round(v));
}

// ───────────────────────── 전법 ─────────────────────────
export const TACTICS = {
  charge: { id: 'charge', name: '돌격', hanja: '突', melee: true, needMorale: 50, desc: '피해 1.5배. 받는 반격도 커진다.' },
  volley: { id: 'volley', name: '일제사격', hanja: '矢', rangedOnly: true, minRange: 2, desc: '거리 2 이상에서 피해 1.35배. 반격을 받지 않는다.' },
  surprise: { id: 'surprise', name: '급습', hanja: '奇', desc: '아직 움직이지 않은 적에게 피해 1.3배, 사기 -12.' },
  awe: { id: 'awe', name: '위압', hanja: '威', desc: '피해는 0.6배이지만 적 사기 -18.' },
  confuse: { id: 'confuse', name: '계략', hanja: '計', maxRange: 2, desc: '지력으로 적을 혼란에 빠뜨린다. 2일간 움직이지 못한다.' },
  heal: { id: 'heal', name: '치료', hanja: '醫', friendly: true, desc: '옆 아군의 병력과 사기를 회복한다.' },
  hold: { id: 'hold', name: '방어', hanja: '守', self: true, desc: '움직이지 않고 버튼다. 받는 피해 -25%, 사기 +6.' },
  fire: { id: 'fire', name: '불화살', hanja: '火', rangedOnly: true, minRange: 1, maxRange: 3, naval: true, desc: '해전에서만. 거리 3 안의 적선과 그 주변에 불을 놓는다. 비 오는 날에는 절반.' },
};
/** 무너졌거나 상한에서 깎인 성벽·성문이 있는가 (성벽 수리 전법의 조건) */
const damagedStructures = (b) => [...Object.values(b.walls), ...Object.values(b.gates)].some((s) => s.hp < s.max);
/** 이 전법을 이 부대가 지금 쓸 수 있는가와 못 쓰는 이유 */
function tacticState(state, b, u, tac) {
  const t = TROOP_TYPES[u.type];
  let usable = true;
  let reason = '';
  if (tac.naval && b.kind !== 'naval') { usable = false; reason = '해전에서만'; }
  if (tac.melee && t.range > 1) { usable = false; reason = '근접 부대만'; }
  if (tac.rangedOnly && t.range === 1) { usable = false; reason = '궁병만'; }
  if (tac.req === 'melee' && t.range > 1) { usable = false; reason = '근접 부대만'; }
  if (tac.req === 'ranged' && t.range === 1) { usable = false; reason = '궁병만'; }
  if (tac.needMorale && u.morale < tac.needMorale) { usable = false; reason = `사기 ${tac.needMorale} 이상`; }
  if (!tac.self && !tac.friendly && u.cd > 0) { usable = false; reason = u.cd > 1 ? `${u.cd}일 뒤` : '내일부터'; }
  return { usable, reason };
}
/** 부대가 쓸 수 있는 전법과 지금 쓸 수 있는지. unique는 장수 고유 전법, gear는 실고 온 공성 병기 */
export function availableTactics(state, b, u) {
  /** @type {any[]} */
  const out = Object.values(TACTICS).map((tac) => ({ ...tac, ...tacticState(state, b, u, tac) }));
  const gear = u.gear || [];
  if (b.kind === 'siege' && u.side === 'attacker') {
    if (gear.includes('unje')) {
      const ok = climbTargets(b, u).length > 0;
      out.push({ id: 'climb', name: '운제', hanja: '梯', desc: GEAR.unje.desc, usable: ok, reason: ok ? '' : '서 있는 성벽 바로 옆으로 붙어야 한다', gear: true });
    }
    if (gear.includes('poseok')) {
      const ok = u.cd <= 0 && poseokTargets(b, u).length > 0;
      out.push({ id: 'poseok', name: '포석', hanja: '砲', desc: GEAR.poseok.desc, usable: ok, reason: u.cd > 0 ? (u.cd > 1 ? `${u.cd}일 뒤` : '내일부터') : '', gear: true });
    }
  }
  const ut = uniqueOf(u.officerId);
  if (ut && !(ut.side && ut.side !== u.side)) {
    const base = tacticState(state, b, u, ut);
    let usable = base.usable;
    let reason = base.reason;
    if (usable) {
      if (ut.battle === 'naval' && b.kind !== 'naval') { usable = false; reason = '해전에서만'; }
      else if (ut.battle === 'siege' && b.kind !== 'siege') { usable = false; reason = '공방전에서만'; }
      else if (ut.battle === 'land' && b.kind === 'naval') { usable = false; reason = '육상 전투에서만'; }
      else if (ut.kind === 'wall' && !damagedStructures(b)) { usable = false; reason = '무너진 성벽이 없다'; }
    }
    out.push({ ...ut, usable, reason, unique: true });
  }
  return out;
}
/** 컴퓨터의 판단: 고유 전법을 지금 쓸 수 있는가 */
function tacticUsable(ut, b, u) {
  if (!ut || u.cd > 0) return false;
  if (ut.battle === 'naval' && b.kind !== 'naval') return false;
  if (ut.battle === 'siege' && b.kind !== 'siege') return false;
  if (ut.battle === 'land' && b.kind === 'naval') return false;
  if (ut.side && ut.side !== u.side) return false;
  const t = TROOP_TYPES[u.type];
  if (ut.req === 'melee' && t.range > 1) return false;
  if (ut.req === 'ranged' && t.range === 1) return false;
  if (ut.needMorale && u.morale < ut.needMorale) return false;
  if (ut.kind === 'wall' && !damagedStructures(b)) return false;
  return true;
}
/** 공성 병기를 한 번 쓴다. 다 닳으면 부서진다 */
function useGear(state, b, u, id) {
  const left = (u.gearUses = u.gearUses || {});
  left[id] = (left[id] ?? GEAR[id].uses) - 1;
  if (left[id] > 0) return false;
  u.gear = (u.gear || []).filter((g) => g !== id);
  delete left[id];
  b.messages.push(`${u.name}의 부대의 ${GEAR[id].name}이(가) 부서졌다.`);
  return true;
}

// ───────────────────────── 일기토 ─────────────────────────
function duelPower(state, u) {
  const o = getOfficer(state, u.officerId);
  if (!o) return 50;
  let v = stat(state, o, 'war') + (hasTrait(state, o, 'duel') ? 15 : 0) + (u.type === 'musha' ? 10 : 0);
  const age = state.turn.year - o.birth;
  if (age >= 65) v -= 12;
  else if (age < 18) v -= 6;
  return v;
}
/** 일기토를 푼다.回合별 기록을 돌려주어 화면에서 재생한다. */
export function resolveDuel(state, b, a, d) {
  const pa = duelPower(state, a);
  const pd = duelPower(state, d);
  let hpA = 100;
  let hpB = 100;
  const rounds = [];
  let winner = null;
  for (let r = 1; r <= 12; r++) {
    const ra = pa + rndInt(state, 0, 45);
    const rb = pd + rndInt(state, 0, 45);
    let text;
    if (Math.abs(ra - rb) <= 3) text = '두 병기가 맞부딪혀 불똥이 튀었다.';
    else if (ra > rb) {
      const dmg = Math.round(5 + (ra - rb) * 0.55);
      hpB = Math.max(0, hpB - dmg);
      text = `${a.name}이(가) ${d.name}을(를) 베었다! (${dmg})`;
    } else {
      const dmg = Math.round(5 + (rb - ra) * 0.55);
      hpA = Math.max(0, hpA - dmg);
      text = `${d.name}이(가) ${a.name}을(를) 찔렀다! (${dmg})`;
    }
    rounds.push({ r, text, hpA, hpB });
    if (hpA <= 0) { winner = 'd'; break; }
    if (hpB <= 0) { winner = 'a'; break; }
  }
  const loser = winner === 'a' ? d : winner === 'd' ? a : null;
  const victor = winner === 'a' ? a : winner === 'd' ? d : null;
  if (loser) {
    loser.troops = Math.max(0, Math.round(loser.troops * 0.72));
    loser.morale = Math.max(1, loser.morale - 28);
    victor.morale = Math.min(100, victor.morale + 18);
    const lo = getOfficer(state, loser.officerId);
    const isRuler = state.factions[lo.faction]?.ruler === lo.id;
    if (!isRuler && rndChance(state, 0.12)) {
      killOfficer(state, lo, 'duel', victor);
    } else {
      lo.injury = Math.max(lo.injury, rndInt(state, 15, 35));
    }
    if (loser.troops <= 0) destroyUnit(state, b, loser, 'duel');
    b.events.push({ type: 'duel', a: a.uid, d: d.uid, rounds, winner, loserDead: lo.status === 'dead' });
    b.messages.push(`${a.name}과(와) ${d.name}의 일기토! ${victor.name}이(가) 이겼다.`);
  } else {
    b.events.push({ type: 'duel', a: a.uid, d: d.uid, rounds, winner: null });
    b.messages.push(`${a.name}과(와) ${d.name}의 일기토는 무승부로 끝났다.`);
  }
  return { rounds, winner };
}

function killOfficer(state, o, cause, by) {
  onTieDeath(state, o);
  o.status = 'dead';
  o.city = null;
  o.deathYear = state.turn.year;
  o.mission = null;
  const byName = by ? getOfficer(state, by.officerId)?.name : null;
  log(state, `${o.name}(${o.hanja})이(가) ${cause === 'duel' && byName ? `일기토에서 ${byName}의 손에 쓰러져` : '전장에서'} 전사했다.`, 'bad', o.faction === state.player ? state.player : null);
}

function destroyUnit(state, b, u, cause) {
  const o = getOfficer(state, u.officerId);
  u.troops = 0;
  b.events.push({ type: 'destroy', uid: u.uid });
  b.messages.push(`${u.name}의 부대가 궤멸했다.`);
  if (!o || o.status !== 'active') return;
  if (cause !== 'duel' && !rndChance(state, 0.95)) {
    killOfficer(state, o, 'battle');
    return;
  }
  o.injury = Math.max(o.injury, rndInt(state, 15, 40));
  // 무너진 공격군 장수는 사로잡힐 수 있다
  if (u.side === 'attacker' && rndChance(state, 0.2) && b.defender !== 'neutral') {
    o.status = 'captured';
    o.mission = null;
    b.prisoners.push({ id: o.id, by: b.defender, done: false });
    b.messages.push(`${o.name}은(는) 포로가 되었다.`);
  }
}

// ───────────────────────── 행동 실행 ─────────────────────────
function moraleHit(d, dmg) {
  d.morale = clamp(d.morale - clamp(2 + (dmg / Math.max(1, d.max)) * 120, 2, 14), 0, 100);
}

/** 불화살: 목표와 그 주변(8방향)의 적선을 태운다. 비가 오면 절반. ut는 고유 전법(더 아프다) */
function fireStrike(state, b, a, d, ut) {
  const rain = b.weather === 'rain' ? 0.5 : 1;
  const hits = sideUnits(b, enemyOf(a.side)).filter((e) => dist(e, d) <= 1);
  for (const e of hits) {
    const main = e === d;
    const dmg = Math.round(calcDamage(state, b, a, e, (ut ? ut.mult : 1.15) * (main ? 1 : 0.6) * rain));
    e.troops = Math.max(0, e.troops - dmg);
    a.kills += dmg;
    e.morale = clamp(e.morale - (ut ? (main ? 20 : 10) : (main ? 8 : 4)) * rain, 0, 100);
    b.events.push({ type: 'fire', uid: a.uid, target: e.uid, dmg, x: e.x, y: e.y });
    if (e.troops <= 0) destroyUnit(state, b, e, 'battle');
  }
  a.morale = clamp(a.morale + 2, 0, 100);
  b.messages.push(`${a.name}의 부대가 불화살을 쏟아 적선 ${hits.length}척에 불을 붙였다.${rain < 1 ? ' 비가 와서 불은 금방 잡아졌다.' : ''}`);
}

/** 포석: 거리 3 안의 한 지점에 돌을 던진다. 그 칸과 주변의 적이 맞고(성벽 뒤도 피하지 못한다) 성벽·성문은 두 배로 깨진다 */
function poseokStrike(state, b, u, x, y) {
  const o = getOfficer(state, u.officerId);
  const at = { x, y };
  for (const e of sideUnits(b, enemyOf(u.side))) {
    const D = dist(e, at);
    if (D > 1) continue;
    const inside = ['castle', 'hq'].includes(tile(b, e.x, e.y));
    const cover = inside ? 1 + 0.2 * (WALL_TIERS[b.wallTier].tier - 1) : TERRAIN[tile(b, e.x, e.y)].def;
    const dmg = Math.max(1, Math.round(u.troops * 0.035 * (0.6 + (o ? stat(state, o, 'war') : 50) / 250) * (0.5 + u.training / 200) * (D === 0 ? 1 : 0.6) / cover * rndRange(state, 0.85, 1.15)));
    e.troops = Math.max(0, e.troops - dmg);
    u.kills += dmg;
    e.morale = clamp(e.morale - 6, 0, 100);
    b.events.push({ type: 'fire', uid: u.uid, target: e.uid, dmg, x: e.x, y: e.y, stone: true });
    if (e.troops <= 0) destroyUnit(state, b, e, 'battle');
  }
  let broke = false;
  for (const [dx, dy] of [[0, 0], ...DIRS8]) {
    const s = structureAt(b, x + dx, y + dy);
    if (!s || s.hp <= 0) continue;
    const dmg = Math.round(siegeDamage(state, b, u) * 2);
    s.hp = Math.max(0, s.hp - dmg);
    broke = broke || s.hp <= 0;
    b.events.push({ type: 'structure', uid: u.uid, x: x + dx, y: y + dy, dmg, broken: s.hp <= 0 });
  }
  b.events.push({ type: 'poseok', uid: u.uid, x, y });
  b.messages.push(`${u.name}의 부대가 포석으로 돌을 던졌다.${broke ? ' 성벽이 무너졌다!' : ''}`);
  useGear(state, b, u, 'poseok');
}

/** 아군 모두를 북돋거나 적 모두를 흔드는 고유 전법. 효과는 부대의 buff에 남아 days일 뒤 풀린다 */
function applyTeamTactic(state, b, u, ut) {
  const friends = sideUnits(b, u.side);
  const foes = sideUnits(b, enemyOf(u.side));
  const days = ut.days || 2;
  const targets = [];
  const buffOf = (x) => (x.buff = x.buff || { atk: 0, def: 0, move: 0, days: 0 });
  b.messages.push(`${u.name}의 '${ut.name}'!`);
  if (ut.kind === 'army') {
    for (const f of friends) {
      const bf = buffOf(f);
      if (ut.atk) bf.atk = Math.max(bf.atk, ut.atk);
      if (ut.def) bf.def = Math.max(bf.def, ut.def);
      if (ut.move) bf.move = Math.max(bf.move, ut.move);
      bf.days = Math.max(bf.days, days);
      if (ut.morale) f.morale = clamp(f.morale + ut.morale, 0, 100);
      targets.push(f.uid);
    }
  } else if (ut.kind === 'debuff') {
    for (const e of foes) {
      const bf = buffOf(e);
      if (ut.atk) bf.atk = Math.min(bf.atk, ut.atk);
      if (ut.def) bf.def = Math.min(bf.def, -ut.def);
      bf.days = Math.max(bf.days, days);
      if (ut.morale) e.morale = clamp(e.morale + ut.morale, 0, 100);
      if (ut.confuse && rndChance(state, ut.confuse)) e.confused = Math.max(e.confused, 2);
      targets.push(e.uid);
    }
  } else if (ut.kind === 'heal') {
    let total = 0;
    for (const f of friends) {
      const heal = Math.round(f.max * (ut.troops || 0));
      total += Math.min(heal, f.max - f.troops);
      f.troops = Math.min(f.max, f.troops + heal);
      f.morale = clamp(f.morale + (ut.morale || 0), 0, 100);
      f.confused = 0;
      targets.push(f.uid);
    }
    b.events.push({ type: 'heal', uid: u.uid, target: u.uid, heal: total, targets });
    return true;
  } else if (ut.kind === 'wall') {
    let n = 0;
    for (const [i, s] of [...Object.entries(b.walls), ...Object.entries(b.gates)]) {
      if (s.hp >= s.max) continue;
      if (s.hp <= 0 && unitAt(b, Number(i) % W, Math.floor(Number(i) / W))) continue; // 적이 몸으로 막은 곳은 못 메운다
      s.hp = s.hp <= 0 ? Math.round(s.max * ut.restore) : Math.min(s.max, s.hp + Math.round(s.max * ut.restore));
      n++;
    }
    if (!n) return false;
    b.events.push({ type: 'repair', uid: u.uid });
    b.messages.push('무너진 성벽이 다시 쌓였다.');
  }
  b.events.push({ type: 'buff', uid: u.uid, targets, good: ut.kind === 'army', label: ut.hanja });
  return true;
}

function doAttack(state, b, a, d, tactic) {
  const ut = tactic ? UNIQUE_MAP[tactic] : null;
  let mult = 1;
  let noCounter = false;
  let label = null;
  if (ut) {
    // 고유 전법의 결정타·저격(src/data/tactics.js). 잃은 병력이 많을수록 세지는 것도 있다
    mult = ut.mult || 1;
    if (ut.byLoss) mult *= 1 + Math.min(1, 1 - a.troops / Math.max(1, a.max)) * ut.byLoss;
    noCounter = !!ut.noCounter || ut.kind === 'snipe';
    label = ut.hanja;
  }
  if (tactic === 'charge') mult = (TROOP_TYPES[a.type].cls === 'cav' ? 1.6 : 1.5) * formationMul(b, a.side, 'charge');
  if (tactic === 'volley') { mult = 1.35; noCounter = true; }
  if (tactic === 'surprise') mult = d.acted ? 1 : 1.3;
  if (tactic === 'awe') mult = 0.6;
  const dmg = calcDamage(state, b, a, d, mult);
  d.troops = Math.max(0, d.troops - dmg);
  a.kills += dmg;
  moraleHit(d, dmg);
  a.morale = clamp(a.morale + 1, 0, 100);
  if (tactic === 'surprise' && !d.acted) d.morale = clamp(d.morale - 12, 0, 100);
  if (tactic === 'awe') d.morale = clamp(d.morale - 18, 0, 100);
  if (ut) {
    b.messages.push(`${a.name}의 '${ut.name}'!`);
    if (ut.morale) a.morale = clamp(a.morale + ut.morale, 0, 100);
    if (ut.selfLoss) a.troops = Math.max(1, a.troops - Math.max(1, Math.round(a.troops * ut.selfLoss)));
    if (ut.enemyMorale) d.morale = clamp(d.morale + ut.enemyMorale, 0, 100);
  }
  b.events.push({ type: 'attack', uid: a.uid, target: d.uid, dmg, tactic: tactic || null, label });
  if (d.troops <= 0) {
    destroyUnit(state, b, d, 'battle');
    return;
  }
  const D = dist(a, d);
  if (D <= 1 && TROOP_TYPES[a.type].range === 1 && !noCounter && d.confused <= 0) {
    let cm = counterMult(a, d);
    if (tactic === 'charge') cm *= TROOP_TYPES[d.type].cls === 'spear' && TROOP_TYPES[a.type].cls === 'cav' ? 1.5 : 1.25;
    cm *= formationMul(b, a.side, 'counterTaken'); // 봉시진은 받는 반격이 크다
    const c = calcDamage(state, b, d, a, cm);
    a.troops = Math.max(0, a.troops - c);
    d.kills += c;
    moraleHit(a, c);
    b.events.push({ type: 'counter', uid: d.uid, target: a.uid, dmg: c });
    if (a.troops <= 0) {
      destroyUnit(state, b, a, 'battle');
      return;
    }
  }
  // 가까이서 맞붙으면 일기토가 저절로 벌어지기도 한다
  if (D <= 1 && onField(a) && onField(d) && TROOP_TYPES[a.type].range === 1) {
    const p = 0.06 + (hasTrait(state, getOfficer(state, a.officerId), 'duel') ? 0.08 : 0) + (hasTrait(state, getOfficer(state, d.officerId), 'duel') ? 0.08 : 0);
    if (rndChance(state, p)) resolveDuel(state, b, a, d);
  }
}

/** 성문·성벽을 친다. 축차를 실었으면 2.5배(세 번 쓰면 부서진다), 공성 고유 전법은 그 배율만큼 */
function doStructure(state, b, a, x, y, ut) {
  const s = structureAt(b, x, y);
  if (!s || s.hp <= 0) return;
  let mult = ut ? ut.mult : 1;
  if ((a.gear || []).includes('chukcha')) {
    mult *= 2.5;
    useGear(state, b, a, 'chukcha');
  }
  const dmg = Math.round(siegeDamage(state, b, a) * mult);
  s.hp = Math.max(0, s.hp - dmg);
  const isGate = !!b.gates[idx(x, y)];
  if (ut) b.messages.push(`${a.name}의 '${ut.name}'!`);
  b.events.push({ type: 'structure', uid: a.uid, x, y, dmg, broken: s.hp <= 0, label: ut ? ut.hanja : null });
  if (s.hp <= 0) b.messages.push(`${isGate ? '성문' : '성벽'}이(가) 무너졌다!`);
}

export function checkEnd(b) {
  const atk = sideUnits(b, 'attacker');
  const def = sideUnits(b, 'defender');
  let result = null;
  if (b.kind === 'siege') {
    if (atk.some((u) => tile(b, u.x, u.y) === 'hq')) result = { winner: 'attacker', how: 'hq' };
    // 수비군이 모두 무너진 성은 본진까지 걸어갈 필요 없이 성 안에 들어선 순간 함락한다
    else if (!def.length && atk.some((u) => tile(b, u.x, u.y) === 'castle')) result = { winner: 'attacker', how: 'storm' };
    else if (!atk.length) result = { winner: 'defender', how: 'rout' };
  } else {
    // 야전·해전: 한쪽 부대가 모두 사라지면(궤멸하거나 물러나면) 끝난다
    if (!def.length) result = { winner: 'attacker', how: 'rout' };
    else if (!atk.length) result = { winner: 'defender', how: 'rout' };
  }
  if (result) {
    b.result = result;
    b.phase = 'done';
    b.events.push({ type: 'end', result });
  }
  return result;
}

function nextTurn(state, b) {
  if (checkEnd(b)) return;
  const other = enemyOf(b.active);
  if (sideUnits(b, other).some((u) => !u.acted)) b.active = other;
  else if (sideUnits(b, b.active).some((u) => !u.acted)) b.active = b.active;
  else endDay(state, b);
}

/**
 * 성벽의 야간 수비. 수비군이 남아 있는 동안 상한에서 깎였지만 서 있는 성벽·성문은 밤마다 등급의 repair%만큼 아문다.
 * 조금씩 치면 밤새 다시 아물기에 한 번에 집중해서 부숴야 한다. 무너진 성벽은 저절로 다시 서지 않는다
 * (다시 세우는 것은 양만춘의 고유 전법 '안시의 성벽'만 할 수 있다)
 */
function nightRepair(state, b) {
  if (b.kind !== 'siege' || !sideUnits(b, 'defender').length) return;
  const tier = WALL_TIERS[b.wallTier || wallTier(b.city.defense)];
  for (const s of [...Object.values(b.walls), ...Object.values(b.gates)]) {
    if (s.hp <= 0 || s.hp >= s.max) continue;
    s.hp = Math.min(s.max, s.hp + Math.round(s.max * tier.repair));
  }
}

/** 이웃 성에서 온 지원군. 그 성의 장수 둘까지 이끄는 병력(2,000은 남긴다)이 포위선 뒤으로 닥친다 */
function arriveRelief(state, b, src) {
  b.reliefDone = true;
  const take = Math.min(Math.max(0, src.troops - 2000), Math.round(src.troops * 0.5));
  const officers = servingOfficers(state, src.id).filter((o) => o.injury <= 0 && o.status === 'active')
    .sort((x, y) => stat(state, y, 'lead') + stat(state, y, 'war') - stat(state, x, 'lead') - stat(state, x, 'war')).slice(0, 2);
  if (take < 800 || !officers.length) return false;
  const per = Math.floor(take / officers.length);
  src.troops -= per * officers.length;
  const n0 = b.units.filter((x) => x.side === 'defender').length;
  const spots = [[0, 6], [1, 6], [0, 4], [0, 8], [1, 4], [1, 8], [0, 2], [0, 10], [2, 6], [1, 2], [1, 10]];
  officers.forEach((o, i) => {
    const unit = makeUnit(state, 'defender', o.id, pickType(state, o, b.to, true), per, src, 0, 0, n0 + i);
    const spot = spots.find(([x, y]) => !unitAt(b, x, y)) || [0, 6];
    unit.x = spot[0];
    unit.y = spot[1];
    unit.morale = clamp(unit.morale + 10, 10, 100);
    o.city = b.to;
    b.units.push(unit);
    b.events.push({ type: 'relief', uid: unit.uid });
  });
  b.messages.push(`${cityLabel(src.id)}의 지원군 ${officers.map((o) => o.name).join(', ')}이(가) ${ko(per * officers.length)}명을 이끌고 포위선 뒤에 닥쳤다!`);
  log(state, `${cityLabel(src.id)}에서 ${cityLabel(b.to)}(으)로 지원군 ${ko(per * officers.length)}명이 들어갔다.`, 'event', b.defender === state.player || b.attacker === state.player ? state.player : null);
  return true;
}

function endDay(state, b) {
  for (const u of b.units) {
    if (!onField(u)) continue;
    u.acted = false;
    u.holding = false;
    if (u.confused > 0) u.confused--;
    if (u.cd > 0) u.cd--;
    // 고유 전법의 강화·약화는 날이 지나면 풀린다
    if (u.buff?.days > 0 && --u.buff.days <= 0) {
      const had = u.buff.atk || u.buff.def || u.buff.move;
      u.buff = { atk: 0, def: 0, move: 0, days: 0 };
      if (had) b.events.push({ type: 'buffEnd', uid: u.uid });
    }
  }
  const atk = sideUnits(b, 'attacker');
  // 군량: 겨울 원정은 더 많이 들고(1.3배), 원정에 뜻을 둔 나라는 아끼한다(국책)
  const need = atk.reduce((s, u) => s + u.troops, 0) * PROVISIONS_PER_TROOP_PER_DAY * (b.campaign?.prov || 1);
  if (atk.length) {
    if (b.provisions >= need) b.provisions -= need;
    else {
      b.provisions = 0;
      for (const u of atk) u.morale = clamp(u.morale - 8, 0, 100);
      b.messages.push('군량이 떨어져 병사들의 사기가 떨어졌다.');
    }
  }
  nightRepair(state, b);
  // 성안의 수비군은 사기가 오르고, 화랑과 의술가는 옆 아군을 북돈다. 야외에서 겨울을 나는 포위군은 지친다
  for (const u of b.units) {
    if (!onField(u)) continue;
    const t = tile(b, u.x, u.y);
    let gain = u.side === 'defender' && (t === 'castle' || t === 'hq') ? 3 : 1;
    if (u.side === 'attacker' && b.weather === 'snow' && b.campaign?.winter) gain -= 3;
    if (u.side === 'attacker' && b.weather === 'rain') gain -= 2;
    for (const n of b.units) {
      if (n === u || !onField(n) || n.side !== u.side || dist(n, u) > 1) continue;
      if (n.type === 'hwarang') gain += 4;
      const no = getOfficer(state, n.officerId);
      if (no && hasTrait(state, no, 'heal')) {
        gain += 2;
        u.troops = Math.min(u.max, u.troops + Math.round(u.max * 0.03));
      }
    }
    if (u.side === 'defender' && u.type === 'saulabi') gain += 1;
    u.morale = clamp(u.morale + gain, 0, 100);
    if (u.side === 'defender' && u.type === 'saulabi') u.morale = Math.max(u.morale, 40);
    if (u.morale <= 0) {
      u.gone = true;
      b.events.push({ type: 'rout', uid: u.uid });
      b.messages.push(`${u.name}의 부대가 사기가 꺾여 흩어졌다.`);
    }
  }
  b.day++;
  if (b.day > b.maxDay) {
    // 공방전·해전: 날짜가 다 되면 치른 쪽이 물러난다. 야전: 수비군이 들판에서 원정군을 꺾지 못하면 성으로 물러나고 포위가 시작된다
    b.result = { winner: b.kind === 'field' ? 'attacker' : 'defender', how: 'timeout' };
    b.phase = 'done';
    b.events.push({ type: 'end', result: b.result });
    return;
  }
  b.weather = rollWeather(state);
  b.active = 'attacker';
  b.events.push({ type: 'day', day: b.day, weather: b.weather });
  // 이웃 성의 지원군: 넷째 날부터 밤마다 올 수 있다 (engine/battlekit.js reliefTonight)
  const src = reliefTonight(state, b);
  if (src) arriveRelief(state, b, src);
}

/**
 * 부대 하나를 움직인다.
 * action: { uid, to:{x,y}, kind:'move'|'attack'|'tactic'|'siege'|'duel'|'hold'|'retreat', target?:uid, tactic?:string, targetTile?:{x,y}, accept?:boolean }
 */
export function act(state, b, action) {
  const fail = (reason) => ({ ok: false, reason });
  if (b.phase !== 'active') return fail('이미 끝난 전투입니다.');
  const u = unitById(b, action.uid);
  if (!u || !onField(u)) return fail('없는 부대입니다.');
  if (u.side !== b.active) return fail('차례가 아닙니다.');
  if (u.acted) return fail('이미 움직인 부대입니다.');
  const mark = () => {
    if (checkEnd(b)) return;
    nextTurn(state, b);
  };
  if (u.confused > 0) {
    u.acted = true;
    b.events.push({ type: 'message', uid: u.uid, text: `${u.name}의 부대는 혼란에 빠져 움직이지 못한다.` });
    mark();
    return { ok: true, confused: true };
  }
  const kind = action.kind || 'move';
  const tac = action.tactic && action.tactic !== 'none' ? action.tactic : null;
  const ut = tac ? UNIQUE_MAP[tac] : null;
  // 성벽을 넘는 운제, 멀리 쏘는 포석, 아군·적 전체를 향한 고유 전법은 제자리에서 쓴다
  const inPlace = tac === 'climb' || tac === 'poseok' || !!(ut && TEAM_KINDS.includes(ut.kind));
  const reach = reachable(state, b, u);
  const start = b.events.length;
  if (action.to && (action.to.x !== u.x || action.to.y !== u.y)) {
    if (inPlace) return fail('제자리에서 쓰는 전법입니다.');
    const i = idx(action.to.x, action.to.y);
    if (!reach.has(i)) return fail('이동할 수 없는 곳입니다.');
    const path = pathOf(reach, i);
    u.x = action.to.x;
    u.y = action.to.y;
    b.events.push({ type: 'move', uid: u.uid, path });
  }
  u.holding = false;
  // 전법은 쓸 수 있는 것인지 먼저 따진다 (못 쓰면 그 이유를 알린다)
  if (tac && tac !== 'hold' && tac !== 'heal') {
    const st = availableTactics(state, b, u).find((t) => t.id === tac);
    if (!st) return fail('없는 전법입니다.');
    if (!st.usable) return fail(st.reason || '지금은 쓸 수 없습니다.');
  }
  if (kind === 'retreat') {
    // 공방전의 수비군은 물러날 곳이 없다. 야전·해전의 수비군은 성·항구로 물러난다
    if (u.side !== 'attacker' && b.kind === 'siege') return fail('수비군은 물러날 곳이 없습니다.');
    u.gone = true;
    u.acted = true;
    b.events.push({ type: 'retreat', uid: u.uid });
    b.messages.push(`${u.name}의 부대가 물러났다.`);
    mark();
    return { ok: true };
  }
  if (kind === 'attack' || kind === 'tactic') {
    const d = action.target ? unitById(b, action.target) : null;
    if (tac === 'hold') {
      u.holding = true;
      u.morale = clamp(u.morale + 6, 0, 100);
      u.acted = true;
      b.events.push({ type: 'hold', uid: u.uid });
      mark();
      return { ok: true };
    }
    if (tac === 'climb') {
      const tt = action.targetTile;
      if (!tt || !climbTargets(b, u).some((p) => p.x === tt.x && p.y === tt.y)) return fail('서 있는 성벽 바로 옆에서, 그 너머가 비어 있어야 합니다.');
      b.events.push({ type: 'climb', uid: u.uid, path: [{ x: u.x, y: u.y }, { x: tt.x, y: tt.y }] });
      u.x = tt.x;
      u.y = tt.y;
      useGear(state, b, u, 'unje');
      u.acted = true;
      b.messages.push(`${u.name}의 부대가 운제를 걸고 성벽을 넘었다!`);
      mark();
      return { ok: true };
    }
    if (tac === 'poseok') {
      const tt = action.targetTile;
      if (!tt || !poseokTargets(b, u).some((p) => p.x === tt.x && p.y === tt.y)) return fail('포석으로 때릴 수 있는 곳이 아닙니다. 거리 1~3 안의 칸을 고르십시오.');
      u.cd = 2;
      u.acted = true;
      poseokStrike(state, b, u, tt.x, tt.y);
      mark();
      return { ok: true };
    }
    if (ut && TEAM_KINDS.includes(ut.kind)) {
      u.cd = ut.cd;
      u.acted = true;
      applyTeamTactic(state, b, u, ut);
      mark();
      return { ok: true };
    }
    if (tac === 'heal') {
      const t = action.target ? unitById(b, action.target) : u;
      if (!t || t.side !== u.side || (t !== u && dist(t, u) > 1)) return fail('옆에 있는 아군만 치료할 수 있습니다.');
      const o = getOfficer(state, u.officerId);
      const heal = Math.round(t.max * (o && hasTrait(state, o, 'heal') ? 0.15 : 0.1));
      t.troops = Math.min(t.max, t.troops + heal);
      t.morale = clamp(t.morale + 12, 0, 100);
      u.cd = 2;
      u.acted = true;
      b.events.push({ type: 'heal', uid: u.uid, target: t.uid, heal });
      mark();
      return { ok: true };
    }
    if (!d || !onField(d) || d.side === u.side) return fail('적 부대를 선택해 주십시오.');
    const D = dist(u, d);
    const fire = tac === 'fire' || ut?.kind === 'fire';
    if (tac === 'confuse') {
      if (D > 2) return fail('거리 2 안에 있는 적에게만 쓸 수 있습니다.');
      const oa = getOfficer(state, u.officerId);
      const od = getOfficer(state, d.officerId);
      let p = 0.3 + ((oa ? stat(state, oa, 'int') : 50) - (od ? stat(state, od, 'int') : 50)) / 200 + (oa && hasTrait(state, oa, 'scheme') ? 0.25 : 0);
      if (d.type === 'hwarang') p *= 0.4;
      if (od && hasTrait(state, od, 'scout')) p -= 0.1;
      p = clamp(p, 0.05, 0.9);
      u.cd = 2;
      u.acted = true;
      if (rndChance(state, p)) {
        d.confused = 2;
        d.morale = clamp(d.morale - 15, 0, 100);
        b.events.push({ type: 'confuse', uid: u.uid, target: d.uid, success: true });
        b.messages.push(`${u.name}의 계략으로 ${d.name}의 부대가 혼란에 빠졌다!`);
      } else {
        b.events.push({ type: 'confuse', uid: u.uid, target: d.uid, success: false });
        b.messages.push(`${u.name}의 계략은 ${d.name}에게 간파되었다.`);
      }
      mark();
      return { ok: true };
    }
    if (tac === 'volley' && D < 2) return fail('거리 2 이상에서만 쓸 수 있습니다.');
    if (fire && b.kind !== 'naval') return fail('해전에서만 쓸 수 있습니다.');
    if (D > (ut?.range || TROOP_TYPES[u.type].range)) return fail('사거리 밖입니다.');
    if (tac) u.cd = ut ? ut.cd : 2;
    u.acted = true;
    if (fire) fireStrike(state, b, u, d, ut);
    else doAttack(state, b, u, d, tac);
    mark();
    return { ok: true };
  }
  if (kind === 'siege') {
    const tt = action.targetTile;
    if (!tt || Math.abs(tt.x - u.x) + Math.abs(tt.y - u.y) !== 1) return fail('바로 옆의 성문·성벽만 공격할 수 있습니다.');
    const s = structureAt(b, tt.x, tt.y);
    if (!s || s.hp <= 0) return fail('부술 것이 없습니다.');
    if (tac) u.cd = ut.cd;
    u.acted = true;
    doStructure(state, b, u, tt.x, tt.y, ut);
    mark();
    return { ok: true };
  }
  if (kind === 'duel') {
    const d = action.target ? unitById(b, action.target) : null;
    if (!d || !onField(d) || dist(u, d) > 1) return fail('바로 옆의 적 장수에게만 신청할 수 있습니다.');
    if (u.lastDuelDay === b.day || d.lastDuelDay === b.day) return fail('오늘 이미 일기토를 벌인 부대입니다.');
    u.lastDuelDay = b.day;
    d.lastDuelDay = b.day;
    u.acted = true;
    const targetIsPlayer = d.side === playerSide(state, b);
    const accept = targetIsPlayer ? !!action.accept : duelPower(state, d) + rndInt(state, -15, 20) >= duelPower(state, u);
    if (!accept) {
      d.morale = clamp(d.morale - 6, 0, 100);
      u.morale = clamp(u.morale + 4, 0, 100);
      d.duelRefused = true; // 한 번 거절한 장수는 끝까지 응하지 않는다
      b.events.push({ type: 'duelRefused', uid: u.uid, target: d.uid });
      b.messages.push(`${d.name}은(는) ${u.name}의 일기토 신청을 거절했다.`);
    } else {
      resolveDuel(state, b, u, d);
    }
    mark();
    return { ok: true };
  }
  // 그냥 이동
  u.acted = true;
  mark();
  return { ok: true, events: b.events.slice(start) };
}

export function playerSide(state, b) {
  if (b.attacker === state.player) return 'attacker';
  if (b.defender === state.player) return 'defender';
  return null;
}

// ───────────────────────── 컴퓨터의 판단 ─────────────────────────
/** 이 부대가 지금 할 수 있는 최선의 수를 고른다 */
export function chooseAction(state, b, u) {
  const reach = reachable(state, b, u);
  const enemies = sideUnits(b, enemyOf(u.side));
  const t = TROOP_TYPES[u.type];
  const isAtk = u.side === 'attacker';
  const siege = b.kind === 'siege';
  const friends = sideUnits(b, u.side);
  const friendTroops = friends.reduce((s, x) => s + x.troops, 0);
  const enemyTroops = enemies.reduce((s, x) => s + x.troops, 0);
  const losing = friendTroops < enemyTroops * 0.45;
  if (isAtk && (u.troops < u.max * 0.08 || (losing && u.troops < u.max * 0.2 && u.morale < 30))) return { uid: u.uid, kind: 'retreat' };
  // 출격했다가 밀리는 수비군은 성·항구로 물러나 성벽에 의지한다
  if (!isAtk && !siege && b.day >= 2 && friendTroops < enemyTroops * 0.5 && rndChance(state, 0.4)) return { uid: u.uid, kind: 'retreat' };

  // 고유 전법(src/data/tactics.js). 지금 쓸 수 있을 때만 후보가 된다
  const myUt = uniqueOf(u.officerId);
  const canUt = tacticUsable(myUt, b, u) ? myUt : null;
  const strike = canUt && ['strike', 'snipe', 'fire'].includes(canUt.kind) ? canUt : null;
  const utRange = strike?.range || t.range;

  // 본진에 갈 수 있으면 곧장 돌진한다
  if (siege && isAtk && reach.has(idx(HQ.x, HQ.y))) return { uid: u.uid, to: { x: HQ.x, y: HQ.y }, kind: 'move' };
  const cands = [];
  const tileBonus = (i) => (TERRAIN[b.tiles[i]].def - 1) * 25;
  // 아군 전체가 노릴 성문. 한번 정하면 그 성문이 무너질 때까지 바꾸지 않는다
  const intactGates = Object.keys(b.gates).map(Number).filter((i) => b.gates[i].hp > 0);
  const brokenGates = Object.keys(b.gates).map(Number).filter((i) => b.gates[i].hp <= 0);
  let focus = null;
  // 뚫린 성문마다 적이 몸으로 막고 있고 아군 셋이 이미 붙었는가
  let gatesPlugged = brokenGates.length > 0;
  for (const gi of brokenGates) {
    const gx = gi % W;
    const gy = Math.floor(gi / W);
    const blocker = unitAt(b, gx, gy);
    if (!blocker || blocker.side === u.side) { gatesPlugged = false; break; }
    let near = 0;
    for (const f of sideUnits(b, u.side)) if (dist(f, blocker) <= 1) near++;
    if (near < 3) { gatesPlugged = false; break; }
  }
  if (siege && isAtk && intactGates.length) {
    if (b.focusGate == null || !intactGates.includes(b.focusGate)) {
      const army = sideUnits(b, 'attacker');
      const cx = army.reduce((s, x) => s + x.x, 0) / army.length;
      const cy = army.reduce((s, x) => s + x.y, 0) / army.length;
      b.focusGate = intactGates.slice().sort((p, q) => (Math.abs((p % W) - cx) + Math.abs(Math.floor(p / W) - cy)) - (Math.abs((q % W) - cx) + Math.abs(Math.floor(q / W) - cy)))[0];
    }
    focus = { x: b.focusGate % W, y: Math.floor(b.focusGate / W) };
  }
  const add = (score, action) => cands.push({ score, action });
  for (const [i, info] of reach) {
    const x = i % W;
    const y = (i - x) / W;
    const cost = info.cost * 4;
    const pos = { x, y };
    for (const e of enemies) {
      const D = Math.max(Math.abs(e.x - x), Math.abs(e.y - y));
      const byUt = !!strike && D <= utRange && (strike.kind !== 'fire' || D >= 1);
      if (D > t.range && !byUt) continue;
      const dmg = calcDamage(state, b, { ...u, x, y }, e, 1, true);
      const counter = D <= 1 && TROOP_TYPES[e.type].range === 1 ? calcDamage(state, b, e, { ...u, x, y }, counterMult(u, e), true) : 0;
      const kill = dmg >= e.troops ? e.troops * 0.6 : 0;
      if (D <= t.range) {
        add(dmg - counter * 0.9 + kill + tileBonus(i) - cost, { uid: u.uid, to: pos, kind: 'attack', target: e.uid });
        // 해전에서 궁병은 불화살을 쏠 수 있다
        if (u.cd <= 0 && t.range > 1 && b.kind === 'naval' && D >= 1) add(dmg * 1.15 * 1.7 - cost + tileBonus(i) + 10, { uid: u.uid, to: pos, kind: 'tactic', tactic: 'fire', target: e.uid });
      }
      if (u.cd > 0) continue;
      if (D <= t.range && t.range > 1 && D >= 2) add(dmg * 1.35 + kill - cost + tileBonus(i) + 6, { uid: u.uid, to: pos, kind: 'tactic', tactic: 'volley', target: e.uid });
      else if (D <= t.range && t.range === 1 && u.morale >= 50) add(dmg * (t.cls === 'cav' ? 1.6 : 1.5) - counter * 1.2 + kill * 1.2 - cost, { uid: u.uid, to: pos, kind: 'tactic', tactic: 'charge', target: e.uid });
      if (D <= t.range && !e.acted) add(dmg * 1.3 + 10 - counter * 0.9 - cost + tileBonus(i), { uid: u.uid, to: pos, kind: 'tactic', tactic: 'surprise', target: e.uid });
      if (D <= t.range && D <= 2) {
        const oa = getOfficer(state, u.officerId);
        const od = getOfficer(state, e.officerId);
        const p = clamp(0.3 + ((oa ? stat(state, oa, 'int') : 50) - (od ? stat(state, od, 'int') : 50)) / 200, 0.05, 0.9);
        add(p * (e.troops * 0.08 + 30) - cost, { uid: u.uid, to: pos, kind: 'tactic', tactic: 'confuse', target: e.uid });
      }
      // 고유 전법의 결정타·저격·화공: 배율만큼 아프고 반격을 받지 않는다. 잃은 병력이 많을수록 세지는 것도 있다
      if (byUt) {
        const m = strike.mult * (strike.byLoss ? 1 + Math.min(1, 1 - u.troops / Math.max(1, u.max)) * strike.byLoss : 1);
        const payoff = strike.kind === 'fire' ? 1.7 : 1;
        const own = strike.selfLoss ? u.troops * strike.selfLoss * 0.6 : 0;
        const back = strike.noCounter || strike.kind !== 'strike' ? 0 : counter * 0.9;
        add(dmg * m * payoff + (strike.morale || 0) * 1.5 - (strike.enemyMorale || 0) * 1.5 - own - back + kill * 1.5 - cost + tileBonus(i) + 20,
          { uid: u.uid, to: pos, kind: 'tactic', tactic: strike.id, target: e.uid });
      }
    }
    // 기병은 보통 성문을 부수지 않는다. 다만 모두 기병인 군대라면 말에서 내려서라도 쳐야 한다 (안 그러면 영영 못 들어간다)
    if (siege && isAtk && (t.cls !== 'cav' || !friends.some((f) => TROOP_TYPES[f.type].cls !== 'cav'))) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const sx = x + dx;
        const sy = y + dy;
        if (!inB(sx, sy)) continue;
        const s = structureAt(b, sx, sy);
        if (!s || s.hp <= 0) continue;
        const isGateTile = !!b.gates[idx(sx, sy)];
        // 성문이 남아 있으면 오직 그 성문만 친다. 성문이 모두 뚫렸으면 막힌 길을 뚫기 위해 성벽도 친다
        if (intactGates.length && (!focus || sx !== focus.x || sy !== focus.y)) continue;
        if (!intactGates.length && (isGateTile || !gatesPlugged)) continue;
        if (t.range > 1 && enemies.length) continue; // 활 부대는 적이 없을 때만 구조물을 쏜다
        let dmg = siegeDamage(state, b, { ...u, x, y }, true);
        const action = { uid: u.uid, to: pos, kind: 'siege', targetTile: { x: sx, y: sy } };
        // 축차를 실었으면 2.5배, 공성 고유 전법은 그 배율만큼
        if (canUt?.kind === 'ram') { dmg *= canUt.mult; action.tactic = canUt.id; }
        else if ((u.gear || []).includes('chukcha')) dmg *= 2.5;
        add(dmg * 1.1 + 45 + (dmg >= s.hp ? 80 : 0) - cost, action);
      }
    }
  }
  // 포석: 거리 3 안의 한 지점. 그 주변의 적이 맞고(성벽 뒤도) 성벽·성문은 두 배로 깨진다
  if (siege && isAtk && (u.gear || []).includes('poseok') && u.cd <= 0) {
    const shot = siegeDamage(state, b, u, true) * 2;
    let best = null;
    for (const p of poseokTargets(b, u)) {
      let score = 0;
      for (const e of enemies) {
        const D = dist(e, p);
        if (D === 0) score += e.troops * 0.05;
        else if (D <= 1) score += e.troops * 0.03;
      }
      for (const [dx, dy] of DIRS8) {
        const s = structureAt(b, p.x + dx, p.y + dy);
        if (!s || s.hp <= 0) continue;
        // 성문이 남아 있으면 성문을 노린다
        if (b.gates[idx(p.x + dx, p.y + dy)] || !intactGates.length) score += shot * (shot * 2 >= s.hp ? 2 : 1);
      }
      if (!best || score > best.score) best = { score, p };
    }
    if (best && best.score > 25) add(best.score, { uid: u.uid, kind: 'tactic', tactic: 'poseok', targetTile: best.p });
  }
  // 운제: 서 있는 성벽 바로 옆이면 본진에서 가장 가까운 자리로 넘어간다. 성문이 이미 뚫렸으면 쓸 필요가 없다
  if (siege && isAtk && (u.gear || []).includes('unje')) {
    const spots = climbTargets(b, u);
    if (spots.length) {
      const toHq = (p) => Math.max(Math.abs(p.x - HQ.x), Math.abs(p.y - HQ.y));
      const spot = spots.slice().sort((a, c) => toHq(a) - toHq(c))[0];
      add(intactGates.length ? 260 : 30, { uid: u.uid, kind: 'tactic', tactic: 'climb', targetTile: spot });
    }
  }
  // 고유 전법: 아군을 독려하거나 적을 흔드는 것은 적이 보일 때, 성벽 수리는 무너진 데가 있을 때, 회복은 다친 아군이 둘 이상일 때
  if (canUt) {
    const act0 = { uid: u.uid, kind: 'tactic', tactic: canUt.id };
    if (canUt.kind === 'army' && enemies.length && b.day <= b.maxDay - (canUt.days || 2)) add(420, act0);
    if (canUt.kind === 'debuff' && enemies.length) add(400, act0);
    if (canUt.kind === 'wall' && damagedStructures(b)) add(450, act0);
    if (canUt.kind === 'heal') {
      const hurt = friends.filter((f) => f.troops < f.max * 0.75 || f.confused > 0);
      if (hurt.length >= 2 || (hurt.length === 1 && hurt[0].troops < hurt[0].max * 0.5)) add(380, act0);
    }
  }
  // 치료: 옆의 다친 아군
  if (u.cd <= 0) {
    for (const f of friends) {
      if (f !== u && dist(f, u) <= 1 && f.troops < f.max * 0.6 && enemies.length === 0) {
        return { uid: u.uid, kind: 'tactic', tactic: 'heal', target: f.uid };
      }
    }
  }
  // 일기토: 무력이 크게 앞서면 걸어 본다. 이미 거절한 장수에게 거는 것은 하루를 버리는 일이므로 다시 걸지 않는다
  for (const e of enemies) {
    if (dist(e, u) > 1 || e.duelRefused || !getOfficer(state, u.officerId) || u.lastDuelDay === b.day || e.lastDuelDay === b.day) continue;
    if (duelPower(state, u) - duelPower(state, e) >= 18 && rndChance(state, 0.35)) return { uid: u.uid, kind: 'duel', target: e.uid };
  }

  // 목적지: 야전·해전은 가장 가까운 적. 공방전은 공격군이 성문(열리면 본진)으로, 수비군은 성안을 지키다가 우세하면 쳐나간다
  const broken = brokenGates;
  let tx;
  let ty;
  if (!siege) {
    if (!enemies.length) return { uid: u.uid, kind: 'tactic', tactic: 'hold' };
    const near = enemies.slice().sort((a, c) => dist(a, u) - dist(c, u))[0];
    tx = near.x;
    ty = near.y;
  } else if (isAtk) {
    if (broken.length) { tx = HQ.x; ty = HQ.y; }
    else if (focus) { tx = focus.x; ty = focus.y; }
    else { tx = HQ.x; ty = HQ.y; }
  } else {
    const sortied = friendTroops > enemyTroops * 1.25 || b.city.defense < 200;
    if (sortied && enemies.length) {
      const near = enemies.slice().sort((a, c) => dist(a, u) - dist(c, u))[0];
      tx = near.x; ty = near.y;
    } else if (enemies.length) {
      // 침입로 앞을 막는다
      const threat = enemies.slice().sort((a, c) => dist(a, u) - dist(c, u))[0];
      tx = threat.x <= WALL_X ? WALL_X + 1 : threat.x;
      ty = clamp(threat.y, 3, H - 4);
    } else { tx = u.x; ty = u.y; }
  }
  const dm = terrainDist(b, u, tx, ty);
  let best = null;
  for (const [i] of reach) {
    const d = dm.get(i) ?? 999;
    const s = -d * 10 + tileBonus(i) + (d === 0 ? 12 : 0) - (siege && u.side === 'defender' && tile(b, i % W, Math.floor(i / W)) === 'gate' ? 30 : 0);
    if (!best || s > best.s) best = { s, i };
  }
  // 이득이 큰 교전이거나 적이 성곽에 닿았다면 싸우고, 아니면 목적지로 간다
  cands.sort((a, c) => c.score - a.score);
  const top = cands[0];
  const threatened = !siege || enemies.some((e) => e.x >= WALL_X - 1);
  if (top && (top.score > 15 || (threatened && top.score > 4))) return top.action;
  if (!best) return { uid: u.uid, kind: 'tactic', tactic: 'hold' };
  if (best.i === idx(u.x, u.y)) return { uid: u.uid, kind: 'tactic', tactic: 'hold' };
  return { uid: u.uid, to: { x: best.i % W, y: Math.floor(best.i / W) }, kind: 'move' };
}

/** 컴퓨터가 한 번 둔다. 사람의 부대에 일기토를 걸 때는 응할지를 묻기 위해 실행하지 않고 needsAccept를 붙여 돌려준다 */
export function aiStep(state, b) {
  if (b.phase !== 'active') return null;
  const units = sideUnits(b, b.active).filter((u) => !u.acted);
  if (!units.length) return null;
  // 궁병과 특수 부대를 뒤에 두어 전투력 순으로 움직인다
  const u = units.slice().sort((a, c) => a.morale - c.morale || a.troops - c.troops)[0];
  const action = chooseAction(state, b, u);
  if (action.kind === 'duel' && action.accept === undefined) {
    const target = unitById(b, action.target);
    if (target && target.side === playerSide(state, b)) return { ...action, needsAccept: true };
  }
  const res = act(state, b, action);
  if (!res.ok && !u.acted) act(state, b, { uid: u.uid, kind: 'tactic', tactic: 'hold' });
  return action;
}

/** 전투가 끝날 때까지 컴퓨터끼리 진행한다 */
export function autoResolve(state, b) {
  let guard = 0;
  while (b.phase === 'active' && guard++ < 1500) {
    const r = aiStep(state, b);
    if (!r) break;
    if (r.needsAccept) act(state, b, { ...r, accept: true });
  }
  if (b.phase === 'active') {
    b.result = { winner: 'defender', how: 'timeout' };
    b.phase = 'done';
    b.events.push({ type: 'end', result: b.result });
  }
  return b.result;
}

// ───────────────────────── 전투 결과 ─────────────────────────
function weightedMerge(city, list) {
  const n = list.reduce((s, u) => s + u.troops, 0);
  if (n <= 0) return 0;
  const tr = list.reduce((s, u) => s + u.training * u.troops, 0) / n;
  const mo = list.reduce((s, u) => s + u.morale * u.troops, 0) / n;
  city.training = Math.round((city.training * city.troops + tr * n) / (city.troops + n));
  city.morale = Math.round((city.morale * city.troops + mo * n) / (city.troops + n));
  city.troops += n;
  return n;
}
function brokenWalls(b) {
  return Object.values(b.walls).filter((w) => w.hp <= 0).length;
}

/** 포로 신세가 된 장수의 처우를 정한다 (recruit | release | execute) */
export function resolvePrisoner(state, battleId, officerId, choice) {
  const b = state.pending.battles.find((x) => x.id === battleId);
  const entry = b?.prisoners.find((p) => p.id === officerId && !p.done);
  const o = getOfficer(state, officerId);
  if (!entry || !o || o.status !== 'captured') return { ok: false, reason: '포로가 아닙니다.' };
  const captor = entry.by;
  const home = o.faction && state.factions[o.faction]?.alive ? o.faction : null;
  if (choice === 'recruit') {
    // 등용은 한 번만 설 수 있다. 거절당한 장수는 석방하거나 처형해야 한다
    if (entry.tried) return { ok: false, reason: `${o.name}은(는) 이미 등용을 거절했습니다. 석방하거나 처형하십시오.` };
    const ruler = getOfficer(state, state.factions[captor].ruler);
    const isRuler = home && state.factions[home].ruler === o.id;
    let p = 0.3 + (100 - o.loyalty) / 150 + (ruler ? stat(state, ruler, 'cha') / 400 : 0) + (FACTIONS[captor].bonus.recruitChance || 0);
    if (o.loyalty >= 95) p -= 0.25;
    if (isRuler) p -= 0.6;
    if (home && FACTIONS[home].id === 'neutral') p += 0.2;
    p = clamp(p, 0.02, 0.9);
    entry.tried = true;
    if (rndChance(state, p)) {
      o.faction = captor;
      o.status = 'active';
      o.city = b.to;
      o.rank = rankList(captor).length - 1;
      o.loyalty = 55 + rndInt(state, 0, 15);
      o.mission = null;
      entry.done = true;
      if (captor === state.player) state.stats.officersRecruited++;
      log(state, `${o.name}(${o.hanja})이(가) ${FACTIONS[captor].name}에 귀부했다.`, 'good', captor === state.player ? state.player : null);
      prunePrisoners(state, b);
      return { ok: true, joined: true, chance: p };
    }
    return { ok: true, joined: false, chance: p };
  }
  entry.done = true;
  if (choice === 'release') {
    const cities = home ? citiesOf(state, home) : [];
    if (home && cities.length) {
      o.status = 'active';
      o.city = (state.cities[FACTIONS[home].capital]?.owner === home ? FACTIONS[home].capital : cities[0].id);
      o.loyalty = Math.min(100, o.loyalty + 5);
      adjustRelation(state, captor, home, 5);
    } else {
      o.status = 'hidden';
      o.faction = null;
      o.rank = null;
      const anywhere = Object.values(state.cities);
      o.city = (state.cities[b.to] || anywhere[0]).id;
    }
    log(state, `${o.name}(${o.hanja})을(를) 석방했다.`, 'info', captor === state.player ? state.player : home === state.player ? state.player : null);
  } else {
    const homeFaction = home;
    onTieDeath(state, o);
    o.status = 'dead';
    o.city = null;
    o.deathYear = state.turn.year;
    o.rank = null;
    if (homeFaction) adjustRelation(state, captor, homeFaction, -12);
    log(state, `${o.name}(${o.hanja})이(가) 포로가 된 채 처형되었다.`, 'bad', homeFaction === state.player ? state.player : captor === state.player ? state.player : null);
    if (homeFaction) syncRuler(state);
  }
  prunePrisoners(state, b);
  return { ok: true };
}
function prunePrisoners(state, b) {
  if (b.prisoners.every((p) => p.done)) {
    b.prisonersDone = true;
    b.phase = 'done';
    state.pending.decisions = (state.pending.decisions || []).filter((d) => !(d.type === 'prisoners' && d.battle === b.id));
    state.pending.battles = state.pending.battles.filter((x) => x !== b);
  }
}

/** 컴퓨터가 포로를 처리한다 */
export function aiResolvePrisoners(state, b, side) {
  const fid = b[side];
  for (const p of b.prisoners) {
    if (p.done || p.by !== fid) continue;
    const o = state.officers[p.id];
    if (!o || o.status !== 'captured') { p.done = true; continue; }
    const home = o.faction && state.factions[o.faction]?.alive ? o.faction : null;
    const isRuler = home && state.factions[home].ruler === o.id;
    const talent = o.lead + o.war + o.int + o.pol + o.cha;
    if (isRuler) {
      resolvePrisoner(state, b.id, o.id, rndChance(state, 0.55) ? 'execute' : 'release');
    } else if (talent >= 330 && o.loyalty < 92) {
      const res = resolvePrisoner(state, b.id, o.id, 'recruit');
      if (res.ok && !res.joined) resolvePrisoner(state, b.id, o.id, rndChance(state, 0.7) ? 'release' : 'execute');
    } else {
      resolvePrisoner(state, b.id, o.id, o.loyalty >= 95 && talent >= 300 && rndChance(state, 0.35) ? 'execute' : 'release');
    }
  }
}

/** 전투 결과를 나라 상태에 반영한다 */
export function finishBattle(state, b) {
  if (b.finished) return;
  b.finished = true;
  const from = getCity(state, b.from);
  const to = getCity(state, b.to);
  const atkFac = b.attacker;
  const defFac = b.defender;
  const atkUnits = b.units.filter((u) => u.side === 'attacker');
  const defUnits = b.units.filter((u) => u.side === 'defender');
  const atkLoss = atkUnits.reduce((s, u) => s + (u.gone ? 0 : u.max - u.troops), 0);
  const defLoss = defUnits.reduce((s, u) => s + (u.gone ? 0 : u.max - u.troops), 0);
  const win = b.result.winner === 'attacker';
  const playerIn = atkFac === state.player ? 'attacker' : defFac === state.player ? 'defender' : null;
  const tally = () => {
    if (!playerIn) return;
    const won = playerIn === 'attacker' ? win : !win;
    if (won) state.stats.battlesWon++;
    else state.stats.battlesLost++;
    state.stats.troopsLost += playerIn === 'attacker' ? atkLoss : defLoss;
    state.stats.troopsKilled += playerIn === 'attacker' ? defLoss : atkLoss;
  };
  // 전투 중에 군주가 쓰러졌으면 이긴 쪽이든 진 쪽이든 뒤를 잇는다
  const succession = () => {
    for (const fid of [atkFac, defFac]) {
      if (fid === 'neutral' || !state.factions[fid]?.alive) continue;
      if (state.factions[fid].ruler && getOfficer(state, state.factions[fid].ruler)?.status !== 'active') syncRuler(state);
    }
  };
  // 포로의 처우: 사람이 잡은 쪽이면 묻고, 컴퓨터면 바로 정한다
  const settle = (side) => {
    const fid = b[side];
    if (!b.prisoners.some((p) => !p.done && p.by === fid)) return;
    if (fid === state.player) state.pending.decisions.push({ type: 'prisoners', battle: b.id });
    else aiResolvePrisoners(state, b, side);
  };
  const hurt = playerIn ? ` (아군 피해 ${ko(playerIn === 'attacker' ? atkLoss : defLoss)}, 적군 피해 ${ko(playerIn === 'attacker' ? defLoss : atkLoss)})` : '';

  // ── 야전·해전: 성벽은 무사하다. 싸운 병력은 그대로 각자의 성으로 돌아가고, 이긴 원정군은 곧바로 성을 에워싼다
  if (b.kind !== 'siege') {
    const kindName = BATTLE_KINDS[b.kind].name;
    const survivors = win ? atkUnits.filter((u) => !u.gone && u.troops > 0) : [];
    const goOn = survivors.length > 0;
    const back = atkUnits.filter((u) => !survivors.includes(u));
    if (back.length) weightedMerge(from, back);
    weightedMerge(to, defUnits);
    for (const u of atkUnits) {
      const o = getOfficer(state, u.officerId);
      if (!o || o.status !== 'active') continue;
      if (goOn && survivors.includes(u)) o.mission = { type: 'attack', target: b.to, from: b.from };
      else {
        o.mission = null;
        o.city = from.id;
      }
    }
    for (const u of defUnits) {
      const o = getOfficer(state, u.officerId);
      if (o && o.status === 'active') o.mission = null;
    }
    tally();
    log(state, win
      ? `${FACTIONS[atkFac].name}군이 ${cityLabel(to.id)} 앞 ${kindName}에서 이겼다.${hurt}`
      : `${FACTIONS[defFac].name}군이 ${cityLabel(to.id)} 앞 ${kindName}에서 원정군을 물리쳤다.${hurt}`, 'battle', playerIn ? state.player : null);
    if (goOn) {
      // 적이 모두 무너졌을 때만 승기(사기 +10)를 안고 시작한다. 스스로 물러난 적이라면 평범하게 포위한다
      const momentum = b.result.how === 'rout' && !defUnits.some((u) => u.gone && u.troops > 0);
      state.pending.battles.push(launchAttack(state, {
        from: b.from, to: b.to, bySea: b.bySea, provisions: b.provisions, form: b.form, momentum, carry: survivors,
        units: survivors.map((u) => ({ officerId: u.officerId, type: u.type, troops: u.troops })),
      }));
    }
    settle('defender');
    succession();
    prunePrisoners(state, b);
    return;
  }

  for (const u of atkUnits) {
    const o = getOfficer(state, u.officerId);
    if (o && o.status === 'active') o.mission = null;
  }
  to.gateBroken = false;
  to.defense = Math.max(60, Math.round(to.defense - 35 - brokenWalls(b) * 25));

  if (win) {
    // 함락한 성의 창고가 전리품이 된다. 약탈로 잃은 몫을 적어 두었다가 결과 창이 보여 준다
    const stock = { gold: to.gold, food: to.food, items: [...to.items] };
    // 물러난 부대는 출발 도시로, 남은 부대는 점령 도시의 수비군이 된다
    weightedMerge(from, atkUnits.filter((u) => u.gone));
    const stay = atkUnits.filter((u) => !u.gone && u.troops > 0);
    // 쓰고 남은 공성 병기는 함락한 성의 병기고로 옮긴다. 물러가는 부대의 것은 도망치느라 버리고 간다
    const salvage = {};
    to.gear = to.gear || { chukcha: 0, unje: 0, poseok: 0 };
    for (const u of stay) {
      for (const id of u.gear || []) {
        if ((u.gearUses?.[id] ?? 0) <= 0 || (salvage[id] || 0) + (to.gear[id] || 0) >= GEAR_STOCK_MAX) continue;
        salvage[id] = (salvage[id] || 0) + 1;
      }
    }
    for (const [id, n] of Object.entries(salvage)) to.gear[id] = (to.gear[id] || 0) + n;
    // 수확월에 빼앗은 성에는 아 거두지 못한 곡식이 들판에 그대로 남아 있다
    const loot = state.turn.month === HARVEST_MONTH ? Math.round(to.agri * HARVEST_FACTOR * 0.5 * (to.order / 100)) : 0;
    to.troops = 0;
    weightedMerge(to, stay);
    to.owner = atkFac;
    to.governor = null;
    delete to.delegate;
    to.pop = Math.round(to.pop * 0.96);
    to.order = Math.max(6, Math.round(to.order * 0.55));
    to.gold = Math.round(to.gold * 0.9);
    to.food = Math.round(to.food * 0.9) + loot;
    for (const u of atkUnits) {
      const o = getOfficer(state, u.officerId);
      if (o && o.status === 'active') o.city = to.id;
    }
    // 수비군 장수: 도망치거나 포로가 된다
    const caught = [];
    const fled = [];
    for (const o of officersInCity(state, to.id).filter((x) => x.status === 'active' && x.faction === defFac)) {
      const rest = citiesOf(state, defFac).filter((c) => c.id !== to.id);
      const isRuler = state.factions[defFac].ruler === o.id;
      const pEsc = clamp(0.18 + o.war / 500 + (hasTrait(state, o, 'scout') ? 0.1 : 0) - (o.injury > 0 ? 0.1 : 0) - (isRuler ? 0.08 : 0), 0.05, 0.5);
      if (rest.length && rndChance(state, pEsc)) {
        o.city = rest.sort((x, y) => distCity(x.id, to.id) - distCity(y.id, to.id))[0].id;
        fled.push(o.id);
      } else {
        // 포로가 된 동안에도 본래 관등은 남겨 둔다 (석방되면 그 자리로 돌아간다)
        o.status = 'captured';
        o.city = null;
        b.prisoners.push({ id: o.id, by: atkFac, done: false });
        caught.push(o.id);
      }
    }
    // 전투 중 수비군에게 잡혔던 공격군 장수는 풀려난다
    for (const p of b.prisoners) {
      if (p.by === defFac) { p.done = true; const o = state.officers[p.id]; if (o && o.status === 'captured') { o.status = 'active'; o.city = to.id; } }
    }
    // 전리품: 창고의 금·식량(약탈로 10%를 잃고 남은 것), 보물, 옮긴 병기, 포로. 모두 함락한 성에 그대로 남는다.
    // 전투 화면이 끝난 뒤 결과 창이 이것을 보여 준다
    b.spoils = {
      city: to.id, from: defFac, by: atkFac, gold: to.gold, food: to.food, loot,
      lostGold: stock.gold - Math.round(stock.gold * 0.9),
      lostFood: stock.food - Math.round(stock.food * 0.9),
      items: stock.items, gear: { ...salvage }, prisoners: caught, fled,
    };
    if (atkFac === state.player) {
      const goods = [];
      if (stock.items.length) goods.push(`보물 ${stock.items.length}건`);
      if (caught.length) goods.push(`포로 ${caught.length}명`);
      log(state, `${cityLabel(to.id)}의 창고를 확보했다 — 금 ${ko(to.gold)} · 식량 ${ko(to.food)}${goods.length ? ` · ${goods.join(' · ')}` : ''}. 전리품은 ${cityLabel(to.id)}에 보관된다.`, 'good', state.player);
    }
    // 지키던 쪽 사람에게는 무엇을 잃었는지 알린다 (처우가 끝난 포로의 행방은 결과 창이 적는다)
    if (defFac === state.player) {
      const goods = [];
      if (stock.items.length) goods.push(`보물 ${stock.items.length}건`);
      if (caught.length) goods.push(`붙잡힌 장수 ${caught.length}명`);
      log(state, `${cityLabel(to.id)}의 창고를 빼앗겼다 — 금 ${ko(to.gold)} · 식량 ${ko(to.food)}${goods.length ? ` · ${goods.join(' · ')}` : ''}이 ${FACTIONS[atkFac].name}의 손에 들어갔다.`, 'bad', state.player);
    }
    tally();
    if (atkFac === state.player) state.stats.citiesTaken++;
    if (defFac === state.player) state.stats.citiesLost++;
    // 어느 쪽이 이겼는지는 천하가 다 아는 일이지만, 피해 숫자는 싸운 두 나라만 안다
    log(state, `${FACTIONS[atkFac].name}군이 ${cityLabel(to.id)}을(를) 함락했다.${hurt}`, 'battle', playerIn ? state.player : null);
    if (loot > 0) log(state, `${cityLabel(to.id)}의 들판에 남아 있던 곡식 ${ko(loot)}을(를) 거두었다.`, 'good', atkFac === state.player ? state.player : null);
    const kept = Object.entries(salvage).map(([id, n]) => `${GEAR[id].name} ${n}`).join(' · ');
    if (kept) log(state, `${cityLabel(to.id)}의 병기고로 옮긴 병기 — ${kept}`, 'good', atkFac === state.player ? state.player : null);
    if (!citiesOf(state, defFac).length && defFac !== 'neutral') eliminateFaction(state, defFac, atkFac);
    succession();
    onCityCaptured(state, b);
    settle('attacker');
    // 성을 뺏어 곧바로 이루어지는 대업은 그 자리에서 보상한다
    checkObjectives(state);
    checkVictory(state);
  } else {
    weightedMerge(from, atkUnits);
    weightedMerge(to, defUnits.filter((u) => !u.gone));
    for (const u of atkUnits) {
      const o = getOfficer(state, u.officerId);
      if (o && o.status === 'active') o.city = from.id;
    }
    tally();
    log(state, `${FACTIONS[defFac].name}군이 ${cityLabel(to.id)}을(를) 지켜냈다.${hurt}`, 'battle', playerIn ? state.player : null);
    settle('defender');
    succession();
  }
  prunePrisoners(state, b);
  state.pending.battles = state.pending.battles.filter((x) => x !== b || !x.prisonersDone);
}

function distCity(a, b) {
  return Math.hypot(CITIES[a].x - CITIES[b].x, CITIES[a].y - CITIES[b].y);
}

/** 세력이 마지막 도시를 잃었다 */
export function eliminateFaction(state, fid, victor) {
  const f = state.factions[fid];
  if (!f || !f.alive) return;
  f.alive = false;
  if (state.armies) {
    for (const [aid, a] of Object.entries(state.armies)) {
      if (a.faction === fid) delete state.armies[aid];
    }
  }
  for (const other of Object.keys(state.factions)) {
    if (other === fid) continue;
    delete state.factions[other].war[fid];
    delete state.factions[other].alliance[fid];
    if (state.factions[other].overlord === fid) state.factions[other].overlord = null;
  }
  f.war = {};
  f.alliance = {};
  f.overlord = null;
  f.ruler = null;
  const anywhere = Object.values(state.cities);
  for (const o of Object.values(state.officers)) {
    if (o.faction === fid && o.status === 'active') {
      o.status = 'hidden';
      o.faction = null;
      o.rank = null;
      o.mission = null;
      o.city = anywhere[rndInt(state, 0, anywhere.length - 1)].id;
    }
  }
  log(state, `${FACTIONS[fid].name}이(가) 멸망했다.`, 'event', fid === state.player || victor === state.player ? state.player : null);
  if (fid === state.player) {
    state.ending = { type: 'defeat', year: state.turn.year, month: state.turn.month, text: `${FACTIONS[fid].name}의 마지막 성이 무너졌다.` };
  }
  checkVictory(state);
}

/** 당의 본토 여섯 성. 동방 평정은 이 땅을 빼고 모든 성을 손에 넣는 것이다 */
const TANG_HOME = ['yuju', 'pyeongju', 'yeongju', 'deungju', 'jejusa', 'milju'];
/** 삼한의 땅: 대동강부터 낙동강, 탐라까지 열여덟 성 */
const SAMHAN = ['pyongyang', 'saebi', 'ungjin', 'songak', 'garim', 'mujin', 'geuyeol', 'daeya', 'geumseong', 'hanju', 'guwon', 'sakju', 'hasulla', 'bisabeol', 'geumgwan', 'daegaya', 'usan', 'tamra'];
/**
 * 땅의 이룸은 세 단계다. 낮은 단계에서 엔딩을 보고 계속하면(flags.victoryTier) 다음 단계를 노린다.
 *   1 삼한 통일 — 삼한의 열여덟 성 · 2 동방 평정 — 당의 본토를 뺀 모든 성 · 3 천하 통일 — 모든 성 (마지막)
 */
export const VICTORY_TIERS = [
  { tier: 1, name: '삼한 통일', hanja: '三韓一統', cities: SAMHAN, text: '대동강에서 낙동강, 탐라까지 삼한의 땅이 하나로 모였다.' },
  { tier: 2, name: '동방 평정', hanja: '東方平定', cities: Object.keys(CITIES).filter((id) => !TANG_HOME.includes(id)), text: '당군을 바다 건너로 물리치고 동쪽의 모든 땅이 손안에 들어왔다.' },
  { tier: 3, name: '천하 통일', hanja: '天下統一', cities: Object.keys(CITIES), text: '요동에서 왜에 이르는 모든 땅이 하나의 깃발 아래 모였다.' },
];
export function checkVictory(state) {
  if (state.ending || !state.player) return;
  const mine = citiesOf(state, state.player).length;
  if (!mine) {
    state.ending = { type: 'defeat', year: state.turn.year, month: state.turn.month, text: `${FACTIONS[state.player].name}은(는) 잃을 땅을 모두 잃었다.` };
    return;
  }
  const done = state.flags.victoryTier || 0;
  for (let i = done; i < VICTORY_TIERS.length; i++) {
    const t = VICTORY_TIERS[i];
    if (!t.cities.every((id) => state.cities[id].owner === state.player)) break;
    const final = i === VICTORY_TIERS.length - 1;
    state.ending = {
      type: 'victory', tier: i + 1, final, name: t.name, year: state.turn.year, month: state.turn.month,
      text: final ? `${state.turn.year}년, ${FACTIONS[state.player].name}이(가) 삼한과 요동·왜에 이르는 모든 땅을 손에 넣었다.` : `${state.turn.year}년, ${FACTIONS[state.player].name}이(가) ${t.text}`,
    };
    return;
  }
}

/**
 * 단계별 승리 뒤 플레이어가 계속하기로 했다. 이미 이룬 단계는 다시 묻지 않고, 남은 단계를 노린다
 * @returns {boolean} 이어갔는가 (마지막 단계나 패배라서 못 이으면 false)
 */
export function continueCampaign(state) {
  const e = state.ending;
  if (!e || e.type !== 'victory' || e.final) return false;
  state.flags.victoryTier = e.tier;
  state.ending = null;
  const next = VICTORY_TIERS[e.tier];
  if (next) log(state, `${e.name} 대업을 이루었다. 다음 대업은 ${next.name} — ${next.cities.length}성을 모두 손에 넣는 것이다.`, 'event', state.player);
  return true;
}

export { W as BATTLE_WIDTH, H as BATTLE_HEIGHT, HQ as BATTLE_HQ };
