// 전투의 종류와 시작 조건, 성벽·지원군·병기의 규칙. 격자 위에서 벌어지는 일 자체는 engine/war.js가 맡는다.
// 전투의 종류는 셋이다.
//   siege 공방전 — 성문을 부수고 본진을 점령한다 (15×13, 20일)
//   field 야전   — 수비군이 성문을 열고 나와 들판에서 먼저 맨붙는다 (10일). 수비군이 이기면 공성전은 일어나지 않는다
//   naval 해전   — 해로로 쳐들어가는 군을 수군이 바다에서 막는다 (10일). 뚫으면 곧바로 공성전이 이어진다
import { CITIES, FACTIONS, getOfficer, hasTrait, rndChance, servingOfficers, neighborsOf } from './state.js';
import { policyMul, policyFlag } from './policy.js';
import { winterPenalty, archerSeasonMul } from './season.js';
import { supplyOf, supplyMorale } from './supply.js';
import { GEAR, POSEOK_RANGE } from '../data/gear.js';
import { FORMATIONS, formationEdge } from '../data/formations.js';
import { clamp } from '../core/util.js';

export const BATTLE_KINDS = {
  siege: { id: 'siege', name: '공방전', hanja: '攻防', days: 20, atkGoal: '성문·성벽을 부수고 本陣을 점령하면 승리', defGoal: '본진을 지켜 내면 승리' },
  field: { id: 'field', name: '야전', hanja: '野戰', days: 10, atkGoal: '출격한 적군을 무찌르면 승리', defGoal: '원정군을 물리치면 성벽은 무사하다' },
  naval: { id: 'naval', name: '해전', hanja: '海戰', days: 10, atkGoal: '적 함선을 모두 침몰시키면 상륙한다', defGoal: '바다에서 막으면 원정은 물러간다' },
};

// ───────────────────────── 성벽 ─────────────────────────
/** 방어치로 정하는 성벽의 등급 (1 토성 ~ 4 철벽) */
//   hp 성문·성벽 체력 배율 · def 성안 수비군의 방어 배율 · repair 밤마다 아무는 비율 · resist 공성 피해를 나누는 값
export const WALL_TIERS = [null,
  { tier: 1, name: '토성', hanja: '土', hp: 0.7, def: 0.7, repair: 0.02, resist: 0.8, desc: '흙과 나무로 쌓은 성' },
  { tier: 2, name: '석축', hanja: '石', hp: 1.0, def: 1.0, repair: 0.04, resist: 1.0, desc: '돌로 쌓은 성곽' },
  { tier: 3, name: '견성', hanja: '堅', hp: 1.3, def: 1.3, repair: 0.06, resist: 1.2, desc: '높고 두꺼운 요새' },
  { tier: 4, name: '철벽', hanja: '鐵', hp: 1.6, def: 1.6, repair: 0.08, resist: 1.45, desc: '안시성 같은 난공불락의 산성' },
];
export const wallTier = (defense) => (defense < 250 ? 1 : defense < 500 ? 2 : defense < 750 ? 3 : 4);
export const wallInfo = (defense) => WALL_TIERS[wallTier(defense)];

// ───────────────────────── 시작 조건 ─────────────────────────
/**
 * 원정군의 시작 조건: 겨울 추위와 먼 보급선이 사기·이동·군량에 스며든다 (engine/season.js, engine/supply.js).
 * 돌아오는 모든 배율·보정은 공격군에게만 적용된다
 */
export function campaignModifiers(state, attackerFid, fromCityId, month) {
  const winter = winterPenalty(state, attackerFid, month);
  const sup = supplyOf(state, fromCityId);
  return {
    morale: (winter?.morale || 0) + supplyMorale(sup),
    move: winter?.move || 0,
    prov: (winter?.prov || 1) * policyMul(state, attackerFid, 'provUse'),
    winter: !!winter,
    supply: supplyMorale(sup),
  };
}

/** 그 나라의 병과 위력에 스며는 국책·계절·바다의 배율 */
export function unitPowerMul(state, b, u, attacking) {
  const fid = b[u.side];
  const t = u.type;
  const cls = t === 'cavalry' || t === 'gaema' || t === 'hyeongab' ? 'cav' : t === 'archer' ? 'archer' : 'inf';
  const o = getOfficer(state, u.officerId);
  let m = 1;
  if (cls === 'cav') m *= policyMul(state, fid, 'cavAtk');
  if (cls === 'archer') m *= policyMul(state, fid, 'archerAtk') * (attacking ? archerSeasonMul(state.turn.month) : 1);
  if (b.kind === 'naval') {
    m *= policyMul(state, fid, 'navalAtk');
    if (attacking) {
      // 배 위에서는 말이 무용지물이고 활이 강하다. 수군 장수가 이끄는 배가 잘 싸운다
      if (cls === 'cav') m *= 0.7;
      if (cls === 'archer') m *= 1.15;
      if (o && hasTrait(state, o, 'navy')) m *= 1.25;
      else m *= 0.9;
    } else if (o && hasTrait(state, o, 'navy')) m *= 1.1;
  }
  return m;
}

/** 진형의 배율 (1 + mod) */
export const formationMul = (b, side, key) => 1 + (FORMATIONS[b.form?.[side]]?.mod[key] || 0);
/** 공격하는 쪽의 진형이 맞는 쪽을 이기는가 */
export const beatsFormation = (b, a, d) => formationEdge(b.form?.[a.side], b.form?.[d.side]);

/** 병종 구성으로 알맞은 진형을 고른다 (컴퓨터의 판단과 사람의 기본값) */
export function pickFormation(units, side, kind) {
  const n = units.reduce((s, u) => s + u.troops, 0) || 1;
  const share = (pred) => units.filter(pred).reduce((s, u) => s + u.troops, 0) / n;
  const cav = (u) => ['cavalry', 'gaema', 'hyeongab'].includes(u.type);
  const arch = (u) => u.type === 'archer';
  const c = share(cav);
  const a = share(arch);
  if (kind === 'naval') return a >= 0.3 ? 'hakik' : 'jangsa';
  if (kind === 'field') return c >= 0.5 ? 'bongsi' : a >= 0.35 ? 'hakik' : 'jangsa';
  if (side === 'defender') return a >= 0.5 ? 'hakik' : 'bangwon';
  return c >= 0.5 ? 'bongsi' : 'hakik';
}

// ───────────────────────── 야전·해전이 일어나는 조건 ─────────────────────────
/**
 * 수비군(컴퓨터)이 성문을 열고 나와 야전을 벌이겠는가.
 * my·theirs은 병력에 훈련·사기를 곱한 군사력. 절반에 못 미치는 싸움을 들판에서 할 이유가 없으니 우세할수록, 성이 낮을수록,
 * 기병·맹장이 있을수록, 추위에 지친 원정군일수록 나온다 (세계 시뮬레이션에서 전투의 약 1할이 야전이 되도록 맞춘 값)
 */
export function aiSorties(state, b, my, theirs) {
  if (my < theirs * 0.55 || !my) return false;
  const to = state.cities[b.to];
  const officers = b.units.filter((u) => u.side === 'defender').map((u) => getOfficer(state, u.officerId)).filter(Boolean);
  let p = 0.12 + (my / Math.max(1, theirs) - 0.55) * 0.5;
  if (to.defense < 300) p += 0.3;
  if (officers.some((o) => hasTrait(state, o, 'cavalry') || hasTrait(state, o, 'valor'))) p += 0.15;
  if (b.campaign?.winter) p += 0.2;
  return rndChance(state, clamp(p, 0.03, 0.7));
}

/** 해로 침공을 바다에서 막을 수 있는가: 항구 성에 수군 장수(또는 바다에 익숙한 나라)와 병력이 있다 */
export function navalDefence(state, to) {
  if (!CITIES[to.id]?.def.port) return false;
  const fleet = FACTIONS[to.owner]?.bonus?.seaLossFree || policyFlag(state, to.owner, 'noSeaLoss')
    || servingOfficers(state, to.id).some((o) => hasTrait(state, o, 'navy'));
  return !!fleet && to.troops >= 3000 && servingOfficers(state, to.id).some((o) => o.injury <= 0);
}

/** 포석으로 때릴 수 있는 곳인가 (거리 1~3, 빈 곳이나 적이 있는 곳) */
export function poseokTargets(b, u) {
  const out = [];
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const d = Math.max(Math.abs(x - u.x), Math.abs(y - u.y));
      if (d >= 1 && d <= POSEOK_RANGE) out.push({ x, y });
    }
  }
  return out;
}

/** 운제로 넘어갈 수 있는 칸: 바로 옆이 서 있는 성벽이고 그 너머가 비어 있는 성 안쪽이다 */
export function climbTargets(b, u) {
  const out = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const wx = u.x + dx;
    const wy = u.y + dy;
    const tx = u.x + dx * 2;
    const ty = u.y + dy * 2;
    if (tx < 0 || ty < 0 || tx >= b.w || ty >= b.h) continue;
    const wall = b.walls[(wy * b.w) + wx];
    if (!wall || wall.hp <= 0) continue;
    const t = b.tiles[ty * b.w + tx];
    if (!['castle', 'hq'].includes(t)) continue;
    if (b.units.some((x) => x.troops > 0 && !x.gone && x.x === tx && x.y === ty)) continue; // 이미 누가 서 있다
    out.push({ x: tx, y: ty });
  }
  return out;
}

/** 출전 부대에 병기를 나눠 준다. 축차는 보병·창병, 운제는 근접 부대, 포석은 원거리 부대(없으면 첫 부대)에 실는다 */
export function assignGear(units, gear) {
  const left = [...(gear || [])];
  const byType = (id, pred) => {
    const u = units.find((x) => pred(x.type) && !(x.gear || []).length);
    if (u) { u.gear = [...(u.gear || []), id]; u.gearUses = { ...(u.gearUses || {}), [id]: GEAR[id].uses }; return true; }
    return false;
  };
  const melee = (t) => ['infantry', 'spear'].includes(t);
  const ranged = (t) => ['archer'].includes(t);
  for (const id of left) {
    if (id === 'chukcha') { if (!byType(id, melee)) byType(id, (t) => t !== 'archer'); }
    else if (id === 'unje') { if (!byType(id, (t) => t !== 'archer')) byType(id, () => true); }
    else if (id === 'poseok') { if (!byType(id, ranged)) byType(id, () => true); }
  }
}

// ───────────────────────── 지원군 ─────────────────────────
/** 포위당한 성을 도울 수 있는 아군 성: 육로로 이어진 같은 나라의 성으로 병력이 4,000 넘는 곳 */
export function reliefSources(state, b) {
  if (b.kind !== 'siege') return [];
  const fid = b.defender;
  if (fid === 'neutral') return [];
  return neighborsOf(state, b.to, { sea: false })
    .map((id) => state.cities[id])
    .filter((c) => c && c.owner === fid && c.id !== b.from && c.troops >= 4000);
}

/**
 * 그날 밤 지원군이 도착했는가. 넷째 날부터 매 밤 확률로(병력이 많으면 더 자주) 이웃 성에서 온다.
 * 도착하면 그 이웃 성을 돌려주고, 안 왔거나 이미 왔다면 null
 */
export function reliefTonight(state, b) {
  if (b.day < 4 || b.reliefDone) return null;
  const sources = reliefSources(state, b);
  if (!sources.length) return null;
  const src = sources.slice().sort((x, y) => y.troops - x.troops)[0];
  const p = 0.08 + (src.troops > 12000 ? 0.06 : 0);
  return rndChance(state, p) ? src : null;
}

/** 병력·훈련·사기를 곱한 군사력 */
export const armyPower = (units) => units.reduce((s, u) => s + u.troops * (0.5 + u.training / 100) * (0.5 + u.morale / 100), 0);
