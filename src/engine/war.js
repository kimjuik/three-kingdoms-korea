// 전술 전투 엔진. 격자 지도 위에서 양쪽이 번갈아 부대를 움직인다.
// 전투 상태는 평범한 데이터뿐이라 저장·불러오기가 되고, 사람 없이도 똑같이 시뮬레이션된다.
import {
  BATTLE_W, BATTLE_H, BATTLE_DAYS, TERRAIN, TROOP_TYPES, TYPE_MATCHUP, CASTLE_DEF_PER_100,
  PROVISIONS_PER_TROOP_PER_DAY, ELITE_TYPES,
} from '../data/constants.js';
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
  };
}

function genMap(state, b) {
  const T = new Array(W * H).fill('plain');
  const set = (x, y, t) => { T[idx(x, y)] = t; };
  const blobs = rndInt(state, 7, 10);
  for (let k = 0; k < blobs; k++) {
    const t = rndChance(state, 0.5) ? 'forest' : 'hill';
    let cx = rndInt(state, 0, WALL_X - 2);
    let cy = rndInt(state, 0, H - 1);
    for (let j = 0; j < rndInt(state, 2, 5); j++) {
      if (inB(cx, cy) && cx < WALL_X) set(cx, cy, t);
      cx += rndInt(state, -1, 1);
      cy += rndInt(state, -1, 1);
    }
  }
  if (rndChance(state, 0.6)) {
    const rx = rndInt(state, 4, 6);
    for (let y = 0; y < H; y++) set(rx, y, 'water');
    for (const y of rndShuffle(state, [1, 4, 7, 11]).slice(0, rndInt(state, 2, 3))) set(rx, y, 'bridge');
  }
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
  const wallMax = Math.round(400 + b.city.defense * 0.35);
  const gateMax = Math.round((300 + b.city.defense * 0.5) * (b.gateBroken ? 0.5 : 1));
  for (let i = 0; i < T.length; i++) {
    if (T[i] === 'wall') b.walls[i] = { hp: wallMax, max: wallMax };
    if (T[i] === 'gate') b.gates[i] = { hp: gateMax, max: gateMax };
  }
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
 * @param {object} opts {from, to, units:[{officerId,type,troops}], provisions, bySea}
 */
export function launchAttack(state, opts) {
  const from = getCity(state, opts.from);
  const to = getCity(state, opts.to);
  state.flags.battleSeq = (state.flags.battleSeq || 0) + 1;
  const b = {
    id: state.flags.battleSeq, from: opts.from, to: opts.to,
    attacker: from.owner, defender: to.owner, bySea: !!opts.bySea,
    w: W, h: H, tiles: [], walls: {}, gates: {},
    day: 1, maxDay: BATTLE_DAYS, weather: rollWeather(state),
    units: [], active: 'attacker', phase: 'active', result: null, finished: false,
    provisions: opts.provisions || 0,
    city: { defense: to.defense, training: to.training, morale: to.morale },
    gateBroken: !!to.gateBroken,
    prisoners: [], prisonersDone: false,
    events: [], messages: [],
  };
  genMap(state, b);

  const atk = opts.units.slice().sort((x, y) => y.troops - x.troops);
  const mid = (atk.length - 1) / 2;
  atk.forEach((u, i) => {
    b.units.push(makeUnit(state, 'attacker', u.officerId, u.type, u.troops, from, 2 - (i % 2), clamp(Math.floor(H / 2) + (i - mid) * 2, 1, H - 2), i));
  });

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
  const spots = [[WALL_X + 2, 5], [WALL_X + 2, 7], [WALL_X + 3, 5], [WALL_X + 3, 7], [WALL_X + 2, 6]];
  defs.forEach((o, i) => {
    if (amt[i] <= 0) return;
    const [x, y] = spots[i];
    b.units.push(makeUnit(state, 'defender', o.id, pickType(state, o, to.id, true), amt[i], to, x, y, i));
  });
  return b;
}

// ───────────────────────── 이동 ─────────────────────────
function movePoints(state, b, u) {
  const t = TROOP_TYPES[u.type];
  let mp = t.move;
  const o = getOfficer(state, u.officerId);
  if (o && t.cls === 'cav' && hasTrait(state, o, 'cavalry')) mp += 1;
  if (b.weather === 'snow' && t.cls === 'cav') mp -= 1;
  return Math.max(1, mp);
}
function stepCost(b, u, x, y) {
  const t = tile(b, x, y);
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
  let m = 1;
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
  // 포위: 적을 둘러싼 아군이 많을수록 피해가 커진다 (한 명 초과마다 12%, 최대 36%)
  const o2 = getOfficer(state, a.officerId);
  if (o2) {
    let surround = -1;
    for (const n of b.units) if (onField(n) && n.side === a.side && dist(n, d) <= 1) surround++;
    if (surround > 0) m *= 1 + Math.min(3, surround) * 0.12;
  }
  return m;
}
export function defenseMult(state, b, d) {
  const t = tile(b, d.x, d.y);
  const fb = FACTIONS[b[d.side]]?.bonus || {};
  const o = getOfficer(state, d.officerId);
  let m = TERRAIN[t].def;
  if (t === 'castle' || t === 'hq') {
    m *= 1 + (b.city.defense * CASTLE_DEF_PER_100) / 100;
    m *= 1 + (fb.castleDef || 0);
    if (d.type === 'saulabi') m *= 1.3;
  }
  if (t === 'hill') m *= 1 + (fb.hillDef || 0);
  if (o && hasTrait(state, o, 'defend')) m *= 1.15;
  if (d.holding) m *= 1.3;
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
  const v = a.troops * 0.03 * (0.6 + (o ? stat(state, o, 'war') : 50) / 250) * typeMod
    * (1 + (o && hasTrait(state, o, 'siege') ? 0.6 : 0) + (fb.siegeBonus || 0)) * (noRandom ? 1 : rndRange(state, 0.85, 1.15));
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
};
export function availableTactics(state, b, u) {
  const t = TROOP_TYPES[u.type];
  return Object.values(TACTICS).map((tac) => {
    let usable = true;
    let reason = '';
    if (tac.melee && t.range > 1) { usable = false; reason = '근접 부대만'; }
    if (tac.rangedOnly && t.range === 1) { usable = false; reason = '궁병만'; }
    if (tac.needMorale && u.morale < tac.needMorale) { usable = false; reason = `사기 ${tac.needMorale} 이상`; }
    if (!tac.self && !tac.friendly && u.cd > 0) { usable = false; reason = '다음 날까지'; }
    return { ...tac, usable, reason };
  });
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

function doAttack(state, b, a, d, tactic) {
  let mult = 1;
  let noCounter = false;
  if (tactic === 'charge') mult = TROOP_TYPES[a.type].cls === 'cav' ? 1.6 : 1.5;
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
  b.events.push({ type: 'attack', uid: a.uid, target: d.uid, dmg, tactic: tactic || null });
  if (d.troops <= 0) {
    destroyUnit(state, b, d, 'battle');
    return;
  }
  const D = dist(a, d);
  if (D <= 1 && TROOP_TYPES[a.type].range === 1 && !noCounter && d.confused <= 0) {
    let cm = counterMult(a, d);
    if (tactic === 'charge') cm *= TROOP_TYPES[d.type].cls === 'spear' && TROOP_TYPES[a.type].cls === 'cav' ? 1.5 : 1.25;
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

function doStructure(state, b, a, x, y) {
  const s = structureAt(b, x, y);
  if (!s || s.hp <= 0) return;
  const dmg = siegeDamage(state, b, a);
  s.hp = Math.max(0, s.hp - dmg);
  const isGate = !!b.gates[idx(x, y)];
  b.events.push({ type: 'structure', uid: a.uid, x, y, dmg, broken: s.hp <= 0 });
  if (s.hp <= 0) b.messages.push(`${isGate ? '성문' : '성벽'}이(가) 무너졌다!`);
}

function checkEnd(b) {
  const atk = sideUnits(b, 'attacker');
  const def = sideUnits(b, 'defender');
  let result = null;
  if (atk.some((u) => tile(b, u.x, u.y) === 'hq')) result = { winner: 'attacker', how: 'hq' };
  else if (!atk.length) result = { winner: 'defender', how: 'rout' };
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

function endDay(state, b) {
  for (const u of b.units) {
    if (!onField(u)) continue;
    u.acted = false;
    u.holding = false;
    if (u.confused > 0) u.confused--;
    if (u.cd > 0) u.cd--;
  }
  const atk = sideUnits(b, 'attacker');
  const need = atk.reduce((s, u) => s + u.troops, 0) * PROVISIONS_PER_TROOP_PER_DAY;
  if (atk.length) {
    if (b.provisions >= need) b.provisions -= need;
    else {
      b.provisions = 0;
      for (const u of atk) u.morale = clamp(u.morale - 8, 0, 100);
      b.messages.push('군량이 떨어져 병사들의 사기가 떨어졌다.');
    }
  }
  // 성안의 수비군은 사기가 오르고, 화랑과 의술가는 옆 아군을 북돈다
  for (const u of b.units) {
    if (!onField(u)) continue;
    const t = tile(b, u.x, u.y);
    let gain = u.side === 'defender' && (t === 'castle' || t === 'hq') ? 3 : 1;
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
    b.result = { winner: 'defender', how: 'timeout' };
    b.phase = 'done';
    b.events.push({ type: 'end', result: b.result });
    return;
  }
  b.weather = rollWeather(state);
  b.active = 'attacker';
  b.events.push({ type: 'day', day: b.day, weather: b.weather });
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
  const reach = reachable(state, b, u);
  const start = b.events.length;
  if (action.to && (action.to.x !== u.x || action.to.y !== u.y)) {
    const i = idx(action.to.x, action.to.y);
    if (!reach.has(i)) return fail('이동할 수 없는 곳입니다.');
    const path = pathOf(reach, i);
    u.x = action.to.x;
    u.y = action.to.y;
    b.events.push({ type: 'move', uid: u.uid, path });
  }
  u.holding = false;
  const kind = action.kind || 'move';
  if (kind === 'retreat') {
    if (u.side !== 'attacker') return fail('수비군은 물러날 곳이 없습니다.');
    u.gone = true;
    u.acted = true;
    b.events.push({ type: 'retreat', uid: u.uid });
    b.messages.push(`${u.name}의 부대가 물러났다.`);
    mark();
    return { ok: true };
  }
  if (kind === 'attack' || kind === 'tactic') {
    const d = action.target ? unitById(b, action.target) : null;
    const tac = action.tactic && action.tactic !== 'none' ? action.tactic : null;
    if (tac === 'hold') {
      u.holding = true;
      u.morale = clamp(u.morale + 6, 0, 100);
      u.acted = true;
      b.events.push({ type: 'hold', uid: u.uid });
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
    const range = TROOP_TYPES[u.type].range;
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
    if (D > range) return fail('사거리 밖입니다.');
    if (tac) u.cd = 2;
    u.acted = true;
    doAttack(state, b, u, d, tac);
    mark();
    return { ok: true };
  }
  if (kind === 'siege') {
    const tt = action.targetTile;
    if (!tt || Math.abs(tt.x - u.x) + Math.abs(tt.y - u.y) !== 1) return fail('바로 옆의 성문·성벽만 공격할 수 있습니다.');
    const s = structureAt(b, tt.x, tt.y);
    if (!s || s.hp <= 0) return fail('부술 것이 없습니다.');
    u.acted = true;
    doStructure(state, b, u, tt.x, tt.y);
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
  const friends = sideUnits(b, u.side);
  const friendTroops = friends.reduce((s, x) => s + x.troops, 0);
  const enemyTroops = enemies.reduce((s, x) => s + x.troops, 0);
  const losing = friendTroops < enemyTroops * 0.45;
  if (isAtk && (u.troops < u.max * 0.08 || (losing && u.troops < u.max * 0.2 && u.morale < 30))) return { uid: u.uid, kind: 'retreat' };

  // 본진에 갈 수 있으면 곧장 돌진한다
  if (isAtk && reach.has(idx(HQ.x, HQ.y))) return { uid: u.uid, to: { x: HQ.x, y: HQ.y }, kind: 'move' };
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
  if (isAtk && intactGates.length) {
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
      if (D > t.range) continue;
      const dmg = calcDamage(state, b, { ...u, x, y }, e, 1, true);
      const counter = D <= 1 && TROOP_TYPES[e.type].range === 1 ? calcDamage(state, b, e, { ...u, x, y }, counterMult(u, e), true) : 0;
      const kill = dmg >= e.troops ? e.troops * 0.6 : 0;
      add(dmg - counter * 0.9 + kill + tileBonus(i) - cost, { uid: u.uid, to: pos, kind: 'attack', target: e.uid });
      if (u.cd > 0) continue;
      if (t.range > 1 && D >= 2) add(dmg * 1.35 + kill - cost + tileBonus(i) + 6, { uid: u.uid, to: pos, kind: 'tactic', tactic: 'volley', target: e.uid });
      else if (t.range === 1 && u.morale >= 50) add(dmg * (t.cls === 'cav' ? 1.6 : 1.5) - counter * 1.2 + kill * 1.2 - cost, { uid: u.uid, to: pos, kind: 'tactic', tactic: 'charge', target: e.uid });
      if (!e.acted && D <= t.range) add(dmg * 1.3 + 10 - counter * 0.9 - cost + tileBonus(i), { uid: u.uid, to: pos, kind: 'tactic', tactic: 'surprise', target: e.uid });
      if (D <= 2) {
        const oa = getOfficer(state, u.officerId);
        const od = getOfficer(state, e.officerId);
        const p = clamp(0.3 + ((oa ? stat(state, oa, 'int') : 50) - (od ? stat(state, od, 'int') : 50)) / 200, 0.05, 0.9);
        add(p * (e.troops * 0.08 + 30) - cost, { uid: u.uid, to: pos, kind: 'tactic', tactic: 'confuse', target: e.uid });
      }
    }
    // 기병은 보통 성문을 부수지 않는다. 다만 모두 기병인 군대라면 말에서 내려서라도 쳐야 한다 (안 그러면 영영 못 들어간다)
    if (isAtk && (t.cls !== 'cav' || !friends.some((f) => TROOP_TYPES[f.type].cls !== 'cav'))) {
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
        const dmg = siegeDamage(state, b, { ...u, x, y }, true);
        add(dmg * 1.1 + 45 + (dmg >= s.hp ? 80 : 0) - cost, { uid: u.uid, to: pos, kind: 'siege', targetTile: { x: sx, y: sy } });
      }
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
  // 일기토: 무력이 크게 앞서면 걸어 본다
  for (const e of enemies) {
    if (dist(e, u) > 1 || !getOfficer(state, u.officerId) || u.lastDuelDay === b.day || e.lastDuelDay === b.day) continue;
    if (duelPower(state, u) - duelPower(state, e) >= 18 && rndChance(state, 0.35)) return { uid: u.uid, kind: 'duel', target: e.uid };
  }

  // 목적지: 공격군은 성문(열리면 본진)으로, 수비군은 성안을 지키다가 우세하면 쳐나간다
  const broken = brokenGates;
  const intact = intactGates;
  let tx;
  let ty;
  if (isAtk) {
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
    const s = -d * 10 + tileBonus(i) + (d === 0 ? 12 : 0) - (u.side === 'defender' && tile(b, i % W, Math.floor(i / W)) === 'gate' ? 30 : 0);
    if (!best || s > best.s) best = { s, i };
  }
  // 이득이 큰 교전이거나 적이 성곽에 닿았다면 싸우고, 아니면 목적지로 간다
  cands.sort((a, c) => c.score - a.score);
  const top = cands[0];
  const threatened = enemies.some((e) => e.x >= WALL_X - 1);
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

  for (const u of atkUnits) {
    const o = getOfficer(state, u.officerId);
    if (o && o.status === 'active') o.mission = null;
  }
  to.gateBroken = false;
  to.defense = Math.max(60, Math.round(to.defense - 35 - brokenWalls(b) * 25));

  if (win) {
    // 물러난 부대는 출발 도시로, 남은 부대는 점령 도시의 수비군이 된다
    weightedMerge(from, atkUnits.filter((u) => u.gone));
    const stay = atkUnits.filter((u) => !u.gone && u.troops > 0);
    to.troops = 0;
    weightedMerge(to, stay);
    to.owner = atkFac;
    to.governor = null;
    to.pop = Math.round(to.pop * 0.96);
    to.order = Math.max(6, Math.round(to.order * 0.55));
    to.gold = Math.round(to.gold * 0.9);
    to.food = Math.round(to.food * 0.9);
    for (const u of atkUnits) {
      const o = getOfficer(state, u.officerId);
      if (o && o.status === 'active') o.city = to.id;
    }
    // 수비군 장수: 도망치거나 포로가 된다
    for (const o of officersInCity(state, to.id).filter((x) => x.status === 'active' && x.faction === defFac)) {
      const rest = citiesOf(state, defFac).filter((c) => c.id !== to.id);
      const isRuler = state.factions[defFac].ruler === o.id;
      const pEsc = clamp(0.18 + o.war / 500 + (hasTrait(state, o, 'scout') ? 0.1 : 0) - (o.injury > 0 ? 0.1 : 0) - (isRuler ? 0.08 : 0), 0.05, 0.5);
      if (rest.length && rndChance(state, pEsc)) {
        o.city = rest.sort((x, y) => distCity(x.id, to.id) - distCity(y.id, to.id))[0].id;
      } else {
        // 포로가 된 동안에도 본래 관등은 남겨 둔다 (석방되면 그 자리로 돌아간다)
        o.status = 'captured';
        o.city = null;
        b.prisoners.push({ id: o.id, by: atkFac, done: false });
      }
    }
    // 전투 중 수비군에게 잡혔던 공격군 장수는 풀려난다
    for (const p of b.prisoners) {
      if (p.by === defFac) { p.done = true; const o = state.officers[p.id]; if (o && o.status === 'captured') { o.status = 'active'; o.city = to.id; } }
    }
    if (playerIn) state.stats[playerIn === 'attacker' ? 'battlesWon' : 'battlesLost']++;
    if (atkFac === state.player) state.stats.citiesTaken++;
    if (defFac === state.player) state.stats.citiesLost++;
    state.stats.troopsLost += playerIn === 'attacker' ? atkLoss : defLoss;
    state.stats.troopsKilled += playerIn === 'attacker' ? defLoss : atkLoss;
    // 어느 쪽이 이겼는지는 천하가 다 아는 일이지만, 피해 숫자는 싸운 두 나라만 안다
    log(state, `${FACTIONS[atkFac].name}군이 ${cityLabel(to.id)}을(를) 함락했다.${playerIn ? ` (공격군 피해 ${ko(atkLoss)}, 수비군 피해 ${ko(defLoss)})` : ''}`, 'battle', playerIn ? state.player : null);
    if (!citiesOf(state, defFac).length && defFac !== 'neutral') eliminateFaction(state, defFac, atkFac);
    else if (defFac !== 'neutral' && citiesOf(state, defFac).length && state.factions[defFac].ruler && getOfficer(state, state.factions[defFac].ruler).status !== 'active') syncRuler(state);
    if (b.prisoners.some((p) => !p.done && p.by === atkFac)) {
      if (atkFac === state.player) state.pending.decisions.push({ type: 'prisoners', battle: b.id });
      else aiResolvePrisoners(state, b, 'attacker');
    }
    checkVictory(state);
  } else {
    weightedMerge(from, atkUnits);
    weightedMerge(to, defUnits.filter((u) => !u.gone));
    for (const u of atkUnits) {
      const o = getOfficer(state, u.officerId);
      if (o && o.status === 'active') o.city = from.id;
    }
    if (playerIn) state.stats[playerIn === 'attacker' ? 'battlesLost' : 'battlesWon']++;
    state.stats.troopsLost += playerIn === 'attacker' ? atkLoss : defLoss;
    state.stats.troopsKilled += playerIn === 'attacker' ? defLoss : atkLoss;
    log(state, `${FACTIONS[defFac].name}군이 ${cityLabel(to.id)}을(를) 지켜냈다.${playerIn ? ` (공격군 피해 ${ko(atkLoss)}, 수비군 피해 ${ko(defLoss)})` : ''}`, 'battle', playerIn ? state.player : null);
    if (b.prisoners.some((p) => !p.done && p.by === defFac)) {
      if (defFac === state.player) state.pending.decisions.push({ type: 'prisoners', battle: b.id });
      else aiResolvePrisoners(state, b, 'defender');
    }
    if (atkFac !== 'neutral' && citiesOf(state, atkFac).length && state.factions[atkFac].ruler && getOfficer(state, state.factions[atkFac].ruler)?.status !== 'active') syncRuler(state);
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

/** 천하통일 판정: 다른 나라가 모두 없거나 복속했다 */
export function checkVictory(state) {
  if (state.ending || !state.player) return;
  const mine = citiesOf(state, state.player).length;
  if (!mine) {
    state.ending = { type: 'defeat', year: state.turn.year, month: state.turn.month, text: `${FACTIONS[state.player].name}은(는) 잃을 땅을 모두 잃었다.` };
    return;
  }
  const others = ['goguryeo', 'baekje', 'silla', 'tang', 'wa'].filter((f) => f !== state.player && state.factions[f].alive);
  const total = Object.keys(state.cities).length;
  if (!others.length && citiesOf(state, 'neutral').length === 0 && mine === total) {
    state.ending = { type: 'victory', year: state.turn.year, month: state.turn.month, text: `${state.turn.year}년, ${FACTIONS[state.player].name}이(가) 삼한과 요동·왜에 이르는 모든 땅을 손에 넣었다.` };
  }
}

export { W as BATTLE_WIDTH, H as BATTLE_HEIGHT, HQ as BATTLE_HQ };
