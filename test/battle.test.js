import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, getCity, getOfficer, idleOfficers, servingOfficers, citiesOf } from '../src/engine/state.js';
import { runCommand } from '../src/engine/commands.js';
import { planFaction } from '../src/engine/ai.js';
import { endTurn, stepTurn } from '../src/engine/turn.js';
import { choosePolicies } from '../src/engine/policy.js';
import { supplyOf, supplyMorale } from '../src/engine/supply.js';
import {
  launchAttack, act, autoResolve, finishBattle, sideUnits, reachable, availableTactics, setupBattle, resolvePrisoner,
  siegeDamage, calcDamage, defenseMult, checkVictory, checkEnd, playerSide, chooseSortie, declineField, setFormation, abortAttack,
  VICTORY_TIERS,
} from '../src/engine/war.js';
import { BATTLE_KINDS, WALL_TIERS, wallTier, campaignModifiers, unitPowerMul, reliefTonight, climbTargets, poseokTargets } from '../src/engine/battlekit.js';
import { formationEdge, FORMATION_IDS } from '../src/data/formations.js';
import { GEAR } from '../src/data/gear.js';
import { UNIQUE_TACTICS, uniqueOf } from '../src/data/tactics.js';
import { OFFICERS } from '../src/data/officers.js';
import { BATTLE_W, HARVEST_FACTOR } from '../src/data/constants.js';

const TANG_ARMY = ['taizong', 'li_shiji', 'xue_rengui', 'li_daozong', 'qibi_heli'];
const army = (ids, troops, archerIds = []) => ids.map((id) => ({ officerId: id, type: archerIds.includes(id) ? 'archer' : 'infantry', troops }));
/** 출진: 전쟁 명령처럼 출발 성에서 병력·군량을 빼고 전투를 만든다 */
function launch(s, opts) {
  const from = getCity(s, opts.from);
  from.troops -= opts.units.reduce((n, u) => n + u.troops, 0);
  from.food -= opts.provisions || 0;
  const b = launchAttack(s, opts);
  s.pending.battles.push(b);
  return b;
}
/** 수비군이 나오지 않은 공방전 */
function siegeOf(s, opts) {
  const b = launch(s, opts);
  if (b.kind !== 'siege') {
    b.kind = 'siege';
    b.messages = b.messages.filter((m) => !m.includes('쳐나왔다') && !m.includes('바다를 막아선다'));
    setupBattle(s, b);
  }
  return b;
}
/** 수비군이 성문을 연 야전 판 */
function fieldOf(s, opts) {
  const b = launch(s, opts);
  b.kind = 'field';
  b.sortie = 'yes';
  b.messages = b.messages.filter((m) => !m.includes('바다를 막아선다'));
  return setupBattle(s, b);
}
/** 해로 원정을 수군이 막선 해전 판 */
function navalOf(s, opts) {
  const b = launch(s, { ...opts, bySea: true });
  b.kind = 'naval';
  b.messages = b.messages.filter((m) => !m.includes('쳐나왔다'));
  return setupBattle(s, b);
}
const tileOf = (b, u) => b.tiles[u.y * BATTLE_W + u.x];
const inCastle = (b, u) => ['castle', 'hq'].includes(tileOf(b, u));
const wallDefender = (b) => sideUnits(b, 'defender').find((u) => inCastle(b, u));
const gateAt = (b, k = 0) => {
  const [i, g] = Object.entries(b.gates)[k];
  const n = Number(i);
  return { g, x: n % BATTLE_W, y: Math.floor(n / BATTLE_W) };
};
/** 전투 하루를 넘긴다: 모든 부대가 이미 움직였다고 치고 남은 한 부대가 방어한다 */
function nextDay(state, b) {
  for (const u of b.units) if (u.troops > 0 && !u.gone) u.acted = true;
  const u = sideUnits(b, b.active)[0] || sideUnits(b, 'attacker')[0];
  assert.ok(u, '아직 싸우는 부대가 있다');
  u.acted = false;
  b.active = u.side;
  const r = act(state, b, { uid: u.uid, kind: 'tactic', tactic: 'hold' });
  assert.ok(r.ok, r.reason);
}
/** 사람 앞에 놓인 포로 결정을 모두 석방으로 정리한다 */
function clearPrisoners(s, b) {
  for (const p of b.prisoners || []) if (!p.done) resolvePrisoner(s, b.id, p.id, 'release');
  s.pending.decisions = (s.pending.decisions || []).filter((d) => !(d.type === 'prisoners' && d.battle === b.id));
}

// ───────────────────────── 전투의 종류 ─────────────────────────
test('전투의 종류: 공방전 20일, 야전·해전 10일이고 저마다 이기는 조건이 적혀 있다', () => {
  assert.deepEqual(Object.keys(BATTLE_KINDS), ['siege', 'field', 'naval']);
  assert.deepEqual([BATTLE_KINDS.siege.days, BATTLE_KINDS.field.days, BATTLE_KINDS.naval.days], [20, 10, 10]);
  for (const k of Object.values(BATTLE_KINDS)) assert.ok(k.name && k.hanja && k.atkGoal && k.defGoal, k.id);
});

test('야전: 수비군(사람)은 성문을 열고 나갈지 고른다. 원정군이 이기면 살아남은 병력·사기 그대로 곧바로 포위한다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 11 });
  const ansi = getCity(s, 'ansi');
  const def0 = ansi.defense;
  getCity(s, 'yeongju').troops += 80000;
  getCity(s, 'yeongju').food += 60000;
  const b = launch(s, { from: 'yeongju', to: 'ansi', units: army(TANG_ARMY, 12000, ['xue_rengui']), provisions: 40000 });
  assert.equal(b.defender, 'goguryeo');
  assert.equal(playerSide(s, b), 'defender');
  assert.equal(b.sortie, 'ask', '사람이 수비군이면 시작 화면에서 고른다');
  assert.equal(b.kind, 'siege');
  assert.ok(sideUnits(b, 'defender').length > 0, '수비군은 편성되어 있다');
  assert.ok(chooseSortie(s, b, true).ok);
  assert.equal(b.kind, 'field');
  assert.equal(b.sortie, 'yes');
  assert.equal(b.maxDay, 10);
  assert.equal(Object.keys(b.gates).length + Object.keys(b.walls).length, 0, '들판에는 성벽이 없다');
  assert.equal(chooseSortie(s, b, true).ok, false, '두 번 고르지 않는다');

  autoResolve(s, b);
  assert.equal(b.result.winner, 'attacker', '압도적인 당군이 들판에서 이긴다');
  const survivors = sideUnits(b, 'attacker');
  const carried = survivors.map((u) => ({ id: u.officerId, troops: u.troops, morale: u.morale, training: u.training }));
  const rout = b.result.how === 'rout' && !b.units.some((u) => u.side === 'defender' && u.gone && u.troops > 0);
  finishBattle(s, b);
  assert.equal(ansi.owner, 'goguryeo', '야전만으로 성이 함락되지는 않는다');
  assert.equal(ansi.defense, def0, '야전에서는 성벽이 무사하다');
  assert.equal(s.pending.battles.length, 1, '곧바로 공방전이 이어진다');
  const next = s.pending.battles[0];
  assert.equal(next.kind, 'siege');
  assert.equal(next.phase, 'active');
  assert.equal(next.from, 'yeongju');
  assert.equal(next.to, 'ansi');
  assert.equal(next.momentum, rout, '적이 모두 무너졌을 때만 승기를 안고 시작한다');
  assert.equal(next.provisions, b.provisions, '남은 군량은 그대로 가져간다');
  assert.equal(sideUnits(next, 'attacker').length, carried.length);
  for (const c of carried) {
    const u = next.units.find((x) => x.side === 'attacker' && x.officerId === c.id);
    assert.ok(u, `${c.id}은(는) 그대로 싸운다`);
    assert.equal(u.troops, c.troops);
    assert.equal(u.training, c.training);
    assert.equal(u.morale, next.momentum ? Math.min(100, c.morale + 10) : c.morale, '사기도 그대로다 (승기는 +10)');
    assert.equal(getOfficer(s, c.id).mission?.type, 'attack');
  }
  assert.deepEqual(validateState(s), []);
  autoResolve(s, next);
  finishBattle(s, next);
  clearPrisoners(s, next);
  assert.equal(s.pending.battles.filter((x) => x.phase === 'active').length, 0);
  assert.equal(ansi.owner, next.result.winner === 'attacker' ? 'tang' : 'goguryeo');
  assert.deepEqual(validateState(s), []);
});

test('야전: 지키기로 하면 공방전이고, 수비군이 이기면 원정군은 출발 성으로 돌아간다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 12 });
  const ansi = getCity(s, 'ansi');
  getCity(s, 'yeongju').food += 5000;
  const b = launch(s, { from: 'yeongju', to: 'ansi', units: army(['li_shiji'], 4000), provisions: 6000 });
  assert.ok(chooseSortie(s, b, false).ok);
  assert.equal(b.kind, 'siege');
  assert.equal(b.sortie, 'no');
  assert.equal(b.maxDay, 20);
  const troops0 = ansi.troops;
  autoResolve(s, b);
  assert.equal(b.result.winner, 'defender', '안시성의 수비군이 4천의 원정군을 막는다');
  finishBattle(s, b);
  assert.equal(s.pending.battles.length, 0, '진 것이 수비군이라 이어지는 전투가 없다');
  assert.equal(ansi.owner, 'goguryeo');
  assert.ok(ansi.troops > troops0, '수비군 살아남은 병력은 성으로 돌아간다');
  assert.equal(getOfficer(s, 'li_shiji').mission, null);
  assert.equal(getOfficer(s, 'li_shiji').city, 'yeongju');
  assert.deepEqual(validateState(s), []);
});

test('수비군(컴퓨터)은 우세할 때만 성문을 열고 나온다', () => {
  const count = (strong, troops) => {
    let n = 0;
    for (let seed = 1; seed <= 14; seed++) {
      const s = createGame({ scenarioId: 's645', observer: true, seed });
      if (strong) getCity(s, 'ansi').troops = 60000;
      getCity(s, 'yeongju').troops += 120000;
      const b = launchAttack(s, { from: 'yeongju', to: 'ansi', units: army(TANG_ARMY.slice(0, strong ? 1 : 5), troops), provisions: 60000 });
      if (b.kind === 'field') n++;
      assert.ok(b.sortie === 'none' || b.sortie === 'yes');
    }
    return n;
  };
  const brave = count(true, 5000);
  assert.ok(brave >= 6, `우세한 수비군은 자주 나온다 (${brave}/14)`);
  assert.equal(count(false, 20000), 0, '밀리는 싸움을 들판에서 하지 않는다');
});

test('야전을 피한다: 원정군(사람)이 포위를 택하면 적은 승기를 얻는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 13 });
  getCity(s, 'yeongju').troops += 60000;
  getCity(s, 'yeongju').food += 60000;
  const b = siegeOf(s, { from: 'yeongju', to: 'ansi', units: army(TANG_ARMY, 8000, ['xue_rengui']), provisions: 40000 });
  b.kind = 'field';
  b.sortie = 'yes';
  setupBattle(s, b);
  const before = sideUnits(b, 'attacker').map((u) => u.morale);
  const defBefore = sideUnits(b, 'defender').map((u) => u.morale);
  assert.ok(declineField(s, b).ok);
  assert.equal(b.kind, 'siege');
  assert.equal(b.sortie, 'declined');
  assert.equal(b.maxDay, 20);
  sideUnits(b, 'attacker').forEach((u, i) => assert.equal(u.morale, Math.max(5, before[i] - 10)));
  sideUnits(b, 'defender').forEach((u, i) => assert.equal(u.morale, Math.min(100, defBefore[i] + 10)));
  assert.equal(declineField(s, b).ok, false);
  assert.deepEqual(validateState(s), []);
});

test('회군: 전투를 시작하지 않고 물러나면 양쪽 병력이 제자리로 돌아간다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 14 });
  getCity(s, 'yeongju').troops += 20000;
  const from = getCity(s, 'yeongju');
  const to = getCity(s, 'sinseong');
  const b = siegeOf(s, { from: 'yeongju', to: 'sinseong', units: army(['li_shiji', 'xue_rengui'], 4000, ['xue_rengui']), provisions: 3000 });
  const f0 = from.troops;
  const t0 = to.troops;
  assert.ok(sideUnits(b, 'defender').length > 0 && to.troops < 9000, '수비군이 편성되어 성의 병력이 빠졌다');
  const g0 = from.gold;
  assert.ok(abortAttack(s, b).ok);
  assert.equal(b.phase, 'aborted');
  assert.equal(s.pending.battles.length, 0);
  assert.equal(from.troops, f0 + 8000, '원정군 병력은 출발 성으로');
  assert.equal(to.troops, t0 + sideUnits(b, 'defender').reduce((n, u) => n + u.troops, 0), '수비군 병력은 성으로');
  assert.equal(from.gold, g0);
  assert.equal(getOfficer(s, 'li_shiji').mission, null);
  assert.equal(getOfficer(s, 'li_shiji').city, 'yeongju');
  assert.deepEqual(validateState(s), []);
});

test('해전: 해로로 쳐들어가는 군을 수군이 바다에서 막는다. 배는 바다 위로만 다닌다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 15 });
  const hanju = getCity(s, 'hanju');
  const garim = getCity(s, 'garim');
  const def0 = garim.defense;
  assert.ok(servingOfficers(s, 'garim').some((o) => o.traits.includes('navy')), '가림에는 수군 장수가 있다');
  const kim = idleOfficers(s, 'hanju').find((o) => o.id === 'kim_seohyeon');
  const r = runCommand(s, 'attack', { cityId: 'hanju', officerIds: [kim.id], targetCityId: 'garim', units: [{ officerId: kim.id, type: 'cavalry', troops: 7000 }], provisions: 5000 });
  assert.ok(r.ok, r.reason);
  const b = s.pending.battles[0];
  assert.equal(b.kind, 'naval');
  assert.equal(b.bySea, true);
  assert.equal(b.maxDay, 10);
  assert.equal(Object.keys(b.gates).length + Object.keys(b.walls).length, 0);
  for (const u of sideUnits(b, 'attacker')) {
    for (const i of reachable(s, b, u).keys()) assert.equal(b.tiles[i], 'water', `(${i % BATTLE_W},${Math.floor(i / BATTLE_W)})은 바다`);
  }
  // 오른쪽 두 열은 해안, 그 밖에 바다가 아닌 칸은 암초(언덕)뿐이다
  assert.ok(b.tiles.filter((t) => t !== 'water').length > 26, '해안과 암초가 있다');
  b.tiles.forEach((t, i) => { if (t !== 'water' && i % BATTLE_W < BATTLE_W - 2) assert.equal(t, 'hill', `암초가 아닌 육지가 있다 (${i % BATTLE_W},${Math.floor(i / BATTLE_W)}): ${t}`); });
  assert.ok(b.tiles.some((t, i) => i % BATTLE_W === BATTLE_W - 1 && t !== 'water'), '오른쪽 가장자리는 해안이다');
  assert.ok(sideUnits(b, 'defender').length > 0, '수군이 막아선다');
  assert.ok(b.messages.some((m) => m.includes('바다를 막아선다')));
  // 궁병은 해전에서 불화살을 쓸 수 있다
  const u = sideUnits(b, 'attacker')[0];
  assert.equal(availableTactics(s, b, { ...u, type: 'archer' }).find((t) => t.id === 'fire').usable, true);
  assert.equal(availableTactics(s, b, u).find((t) => t.id === 'fire').usable, false, '기병은 못 쓴다');
  autoResolve(s, b);
  finishBattle(s, b);
  if (b.result.winner === 'attacker') {
    assert.equal(s.pending.battles.length, 1, '함선을 뚫으면 상륙해 곧바로 공방전');
    assert.equal(s.pending.battles[0].kind, 'siege');
    autoResolve(s, s.pending.battles[0]);
    finishBattle(s, s.pending.battles[0]);
    clearPrisoners(s, s.pending.battles[0]);
  } else {
    assert.equal(s.pending.battles.length, 0, '바다에서 막히면 원정은 물러간다');
    assert.equal(garim.owner, 'baekje');
    assert.equal(garim.defense, def0, '해전에서는 성벽이 무사하다');
  }
  assert.equal(s.pending.battles.filter((x) => x.phase === 'active').length, 0);
  assert.equal(hanju.owner, 'silla');
  assert.deepEqual(validateState(s), []);
});

test('해전의 화공(유인궤)은 목표와 주변의 적선을 태우고 육상에서는 못 쓴다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 16 });
  getCity(s, 'deungju').troops += 8000;
  getCity(s, 'deungju').food += 5000;
  getOfficer(s, 'liu_rengui').city = 'deungju';
  getOfficer(s, 'liu_rengui').acted = false;
  const r = runCommand(s, 'attack', { cityId: 'deungju', officerIds: ['liu_rengui'], targetCityId: 'garim', units: [{ officerId: 'liu_rengui', type: 'archer', troops: 6000 }], provisions: 3000 });
  assert.ok(r.ok, r.reason);
  const b = r.data.battle;
  assert.equal(b.kind, 'naval', '등주에서 가림으로 가는 해로는 수군이 막는다');
  const a = sideUnits(b, 'attacker')[0];
  const foes = sideUnits(b, 'defender');
  foes.forEach((e, i) => { e.x = 4; e.y = 4 + (i % 5); e.acted = true; });
  foes[foes.length - 1].acted = false; // 하루가 아직 끝나지 않게 한 부대는 남긴다
  a.x = 2; a.y = 6; a.acted = false;
  b.active = 'attacker';
  assert.equal(availableTactics(s, b, a).find((t) => t.id === 'ut_rengui').usable, true);
  const res = act(s, b, { uid: a.uid, kind: 'tactic', tactic: 'ut_rengui', target: foes[0].uid });
  assert.ok(res.ok, res.reason);
  assert.ok(b.events.some((e) => e.type === 'fire' && e.uid === a.uid && e.target === foes[0].uid), '불화살 이벤트');
  assert.ok(foes[0].troops < foes[0].max, '목표가 맞는다');
  assert.equal(a.troops, 6000, '화공은 반격을 받지 않는다');
  assert.equal(a.cd, 3);
  assert.ok(b.messages.some((m) => m.includes('불화살')));
  // 육상에서는 못 쓴다
  const g = createGame({ scenarioId: 's645', faction: 'tang', seed: 16 });
  getCity(g, 'yeongju').troops += 20000;
  const sb = launch(g, { from: 'yeongju', to: 'sinseong', units: [{ officerId: 'liu_rengui', type: 'archer', troops: 6000 }], provisions: 5000 });
  const su = sideUnits(sb, 'attacker')[0];
  const st = availableTactics(g, sb, su).find((t) => t.id === 'ut_rengui');
  assert.equal(st.usable, false);
  assert.match(st.reason, /해전/);
  assert.equal(availableTactics(g, sb, su).find((t) => t.id === 'fire').usable, false);
});

// ───────────────────────── 진형 ─────────────────────────
test('진형: 시작 전에 고르고, 상성은 학익진 > 봉시진 > 장사진 > 학익진, 장사진은 빠르고 방원진은 단단하다', () => {
  assert.equal(formationEdge('hakik', 'bongsi'), 1);
  assert.equal(formationEdge('bongsi', 'jangsa'), 1);
  assert.equal(formationEdge('jangsa', 'hakik'), 1);
  assert.equal(formationEdge('bongsi', 'hakik'), -1);
  assert.equal(formationEdge('hakik', 'jangsa'), -1);
  assert.equal(formationEdge('bangwon', 'hakik'), 0);
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 17 });
  getCity(s, 'yeongju').troops += 20000;
  const b = fieldOf(s, { from: 'yeongju', to: 'sinseong', units: army(['li_shiji', 'li_daozong', 'qibi_heli'], 5000), provisions: 8000 });
  assert.ok(b.form.attacker && b.form.defender, '진형은 시작할 때 정해진다');
  for (const id of FORMATION_IDS) assert.ok(setFormation(s, b, 'attacker', id).ok, id);
  assert.equal(setFormation(s, b, 'attacker', 'nope').ok, false);
  assert.equal(setFormation(s, b, 'mine', 'hakik').ok, false);
  const a = sideUnits(b, 'attacker')[0];
  const d = sideUnits(b, 'defender')[0];
  d.x = 6; d.y = 6; d.type = 'infantry'; d.troops = 3000;
  a.x = 5; a.y = 6; a.type = 'infantry'; a.troops = 3000;
  setFormation(s, b, 'defender', 'bongsi');
  setFormation(s, b, 'attacker', 'hakik');
  const win = calcDamage(s, b, a, d, 1, true);
  setFormation(s, b, 'attacker', 'jangsa');
  const lose = calcDamage(s, b, a, d, 1, true);
  assert.ok(win > lose, `상성을 이기면 아프다 ${win} > ${lose}`);
  assert.ok(Math.abs(win / lose - 1.15 / 0.88) < 0.01, '상성을 이기면 15% 유리하고 지면 12% 불리하다');
  setFormation(s, b, 'defender', 'hakik');
  setFormation(s, b, 'attacker', 'bangwon');
  const neutral = calcDamage(s, b, a, d, 1, true);
  assert.ok(Math.abs(win / neutral - 1.15) < 0.01);
  // 학익진은 포위 보너스가 두 배
  setFormation(s, b, 'attacker', 'hakik');
  const extra = sideUnits(b, 'attacker')[1];
  extra.x = 6; extra.y = 5;
  const surroundHakik = calcDamage(s, b, a, d, 1, true);
  setFormation(s, b, 'attacker', 'bangwon');
  const surroundPlain = calcDamage(s, b, a, d, 1, true);
  assert.ok(Math.abs(surroundPlain / neutral - 1.12) < 0.01 && Math.abs(surroundHakik / neutral - 1.24) < 0.01, '한 명을 더 에워싸면 보통은 +12%, 학익진은 +24%');
  extra.x = 1; extra.y = 1;
  // 장사진은 이동 +1, 방원진은 −1
  const reachOf = (id) => { setFormation(s, b, 'attacker', id); return reachable(s, b, { ...a, x: 2, y: 6 }).size; };
  assert.ok(reachOf('jangsa') > reachOf('hakik') && reachOf('hakik') > reachOf('bangwon'));
  // 방원진은 받는 피해가 20% 적다
  setFormation(s, b, 'defender', 'hakik');
  setFormation(s, b, 'attacker', 'bangwon');
  const plain = calcDamage(s, b, a, d, 1, true);
  setFormation(s, b, 'defender', 'bangwon');
  assert.ok(Math.abs(calcDamage(s, b, a, d, 1, true) / plain - 0.8) < 0.01);
  // 시작한 전투에서는 바꾸지 못한다
  b.phase = 'done';
  assert.equal(setFormation(s, b, 'attacker', 'jangsa').ok, false);
});

// ───────────────────────── 성벽 등급 · 야간 수비 ─────────────────────────
test('성벽 등급: 방어치로 토성·석축·견성·철벽이 정해지고 등급이 높을수록 단단하고 공성 피해를 막는다', () => {
  assert.deepEqual([wallTier(120), wallTier(260), wallTier(600), wallTier(850)], [1, 2, 3, 4]);
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 18 });
  getCity(s, 'yeongju').troops += 30000;
  getCity(s, 'yeongju').food += 20000;
  const units = army(['li_shiji', 'xue_rengui'], 6000, ['xue_rengui']);
  const low = siegeOf(s, { from: 'yeongju', to: 'hanju', units, provisions: 8000 }); // 방어 480 석축
  const high = siegeOf(s, { from: 'yeongju', to: 'ansi', units, provisions: 8000 }); // 방어 850 철벽
  assert.equal(low.wallTier, 2);
  assert.equal(high.wallTier, 4);
  assert.equal(WALL_TIERS[low.wallTier].name, '석축');
  assert.equal(WALL_TIERS[high.wallTier].name, '철벽');
  const gateLow = gateAt(low).g;
  const gateHigh = gateAt(high).g;
  assert.equal(gateLow.max, Math.round((300 + 480 * 0.5) * 1.0));
  assert.equal(gateHigh.max, Math.round((300 + 850 * 0.5) * 1.6));
  const dl = wallDefender(low);
  const dh = wallDefender(high);
  assert.ok(dl && dh, '수비군은 성안에 있다');
  assert.ok(defenseMult(s, high, dh) / defenseMult(s, low, dl) > 1.5, '철벽 성안은 석축 성안보다 훨씬 단단하다');
  const al = sideUnits(low, 'attacker')[0];
  const ah = sideUnits(high, 'attacker')[0];
  const ratio = siegeDamage(s, high, ah, true) / siegeDamage(s, low, al, true);
  assert.ok(Math.abs(ratio - WALL_TIERS[2].resist / WALL_TIERS[4].resist) < 0.01, `철벽에는 공성 피해가 ${WALL_TIERS[4].resist}분의 1로 닿는다 (${ratio})`);
  assert.ok(WALL_TIERS[4].resist > WALL_TIERS[1].resist, '등급이 높을수록 공성을 잘 막는다');
  for (let i = 1; i < WALL_TIERS.length; i++) {
    const t = WALL_TIERS[i];
    const prev = WALL_TIERS[i - 1];
    assert.ok(t.name && t.hanja && t.desc, t.name);
    if (prev) for (const k of ['hp', 'def', 'repair', 'resist']) assert.ok(t[k] > prev[k], `${t.name}의 ${k}은(는) ${prev.name}보다 크다`);
  }
  assert.equal(WALL_TIERS[2].resist, 1, '석축이 기준이다');
});

test('야간 수비: 상한에서 깎인 성벽은 밤마다 조금 아물고, 무너진 성벽은 저절로 다시 서지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 19 });
  getCity(s, 'yeongju').troops += 20000;
  getCity(s, 'yeongju').food += 10000;
  const b = siegeOf(s, { from: 'yeongju', to: 'hanju', units: army(['li_shiji', 'li_daozong'], 6000), provisions: 8000 });
  const { g: gate } = gateAt(b, 0);
  const { g: other } = gateAt(b, 1);
  gate.hp = Math.round(gate.max * 0.5);
  other.hp = 0;
  nextDay(s, b);
  assert.equal(b.day, 2);
  assert.equal(gate.hp, Math.round(gate.max * 0.5) + Math.round(gate.max * WALL_TIERS[2].repair), '석축은 밤마다 4% 아문다');
  assert.equal(other.hp, 0, '무너진 성문은 그대로다');
  // 수비군이 없으면 아물지 않는다
  for (const u of b.units) if (u.side === 'defender') u.gone = true;
  gate.hp = Math.round(gate.max * 0.5);
  if (b.phase === 'active') {
    nextDay(s, b);
    assert.equal(gate.hp, Math.round(gate.max * 0.5));
  }
});

// ───────────────────────── 공성 병기 ─────────────────────────
test('병기: [병기]로 만들어 두었다가 전쟁 때 실고 간다. 같은 병기는 세 개까지, 포석은 공성에 밝은 장수가 만든다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 20 });
  const yeongju = getCity(s, 'yeongju');
  yeongju.troops += 30000;
  yeongju.gold += 4000;
  const maker = idleOfficers(s, 'yeongju').find((o) => o.traits.includes('siege'));
  assert.ok(maker, '영주에는 공성 특기 장수(이적)가 있다');
  assert.deepEqual(yeongju.gear, { chukcha: 0, unje: 0, poseok: 0 });
  const g0 = yeongju.gold;
  const r = runCommand(s, 'gear', { cityId: 'yeongju', officerIds: [maker.id], sub: 'chukcha' });
  assert.ok(r.ok, r.reason);
  assert.equal(yeongju.gold, g0 - GEAR.chukcha.cost, '금은 접수할 때 걷는다');
  assert.equal(yeongju.gear.chukcha, 1);
  assert.match(r.msgs[0], /축차/);
  assert.equal(maker.acted, true);
  // 행운: 장인이 손이 풀려 하나를 더 만든다
  maker.acted = false;
  const lucky = runCommand(s, 'gear', { cityId: 'yeongju', officerIds: [maker.id], sub: 'unje', luck: true });
  assert.ok(lucky.ok, lucky.reason);
  assert.equal(yeongju.gear.unje, 2);
  // 포석은 공성에 밝은 장수가 만든다
  const weak = idleOfficers(s, 'yeongju').find((o) => o.id !== maker.id && !o.traits.includes('siege'));
  assert.ok(weak, '다른 장수가 있다');
  weak.int = 50;
  const no = runCommand(s, 'gear', { cityId: 'yeongju', officerIds: [weak.id], sub: 'poseok' });
  assert.equal(no.ok, false);
  assert.match(no.reason, /포석/);
  maker.acted = false;
  assert.ok(runCommand(s, 'gear', { cityId: 'yeongju', officerIds: [maker.id], sub: 'poseok' }).ok);
  assert.equal(yeongju.gear.poseok, 1);
  for (let i = 0; i < 2; i++) {
    maker.acted = false;
    assert.ok(runCommand(s, 'gear', { cityId: 'yeongju', officerIds: [maker.id], sub: 'chukcha' }).ok);
  }
  assert.equal(yeongju.gear.chukcha, 3);
  maker.acted = false;
  const full = runCommand(s, 'gear', { cityId: 'yeongju', officerIds: [maker.id], sub: 'chukcha' });
  assert.equal(full.ok, false);
  assert.match(full.reason, /3개까지/);
  assert.equal(runCommand(s, 'gear', { cityId: 'yeongju', officerIds: [maker.id], sub: 'catapult' }).ok, false);
  const broke = createGame({ scenarioId: 's645', faction: 'tang', seed: 20 });
  broke.cities.yeongju.gold = 100;
  broke.cities.yeongju.troops += 30000;
  assert.equal(runCommand(broke, 'gear', { cityId: 'yeongju', officerIds: [idleOfficers(broke, 'yeongju')[0].id], sub: 'chukcha' }).ok, false, '금이 모자라면 못 만든다');
  assert.deepEqual(validateState(s), []);
});

test('전쟁 때 병기를 싣으면 병기고에서 빠지고 부대에 나뉘어 실린다. 없는 병기는 못 실는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 21 });
  const yeongju = getCity(s, 'yeongju');
  yeongju.troops += 30000;
  yeongju.food += 10000;
  yeongju.gear = { chukcha: 2, unje: 1, poseok: 1 };
  for (const o of idleOfficers(s, 'yeongju')) o.acted = false;
  const ids = idleOfficers(s, 'yeongju').map((o) => o.id).slice(0, 4);
  const ctx = { cityId: 'yeongju', targetCityId: 'sinseong', units: army(ids, 4000, [ids[1]]), provisions: 5000 };
  const g0 = { ...yeongju.gear };
  assert.match(runCommand(s, 'attack', { ...ctx, officerIds: ids, gear: ['chukcha', 'chukcha'] }).reason, /두 번/);
  assert.match(runCommand(s, 'attack', { ...ctx, officerIds: ids, gear: ['poseok', 'poseok'] }).reason, /두 번/);
  assert.match(runCommand(s, 'attack', { ...ctx, officerIds: ids, gear: ['catapult'] }).reason, /없는 병기/);
  assert.deepEqual(yeongju.gear, g0, '거절된 명령은 병기를 가져가지 않는다');
  yeongju.gear.poseok = 0;
  assert.match(runCommand(s, 'attack', { ...ctx, officerIds: ids, gear: ['poseok'] }).reason, /포석이\(가\) 없습니다/);
  yeongju.gear.poseok = 1;
  const r = runCommand(s, 'attack', { ...ctx, officerIds: ids, gear: ['chukcha', 'unje', 'poseok'] });
  assert.ok(r.ok, r.reason);
  assert.deepEqual(yeongju.gear, { chukcha: 1, unje: 0, poseok: 0 });
  const carriers = sideUnits(r.data.battle, 'attacker').filter((u) => u.gear.length);
  assert.equal(carriers.length, 3, '병기는 세 부대에 나뉘어 실린다');
  assert.ok(carriers.some((u) => u.gear.includes('poseok') && u.type === 'archer'), '포석은 궁병 부대에 실린다');
  assert.deepEqual(validateState(s), []);
});

test('축차는 성문·성벽 피해를 2.5배로, 세 번 쓰면 부서진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 22 });
  getCity(s, 'yeongju').troops += 30000;
  getCity(s, 'yeongju').food += 20000;
  const b = siegeOf(s, { from: 'yeongju', to: 'ansi', units: [{ officerId: 'li_shiji', type: 'infantry', troops: 1000 }], provisions: 15000, gear: ['chukcha'] });
  const u = sideUnits(b, 'attacker')[0];
  assert.deepEqual(u.gear, ['chukcha']);
  assert.equal(u.gearUses.chukcha, 3);
  const { x: gx, y: gy, g: gate } = gateAt(b);
  for (let hit = 0; hit < 3; hit++) {
    u.x = gx - 1; u.y = gy; u.acted = false;
    for (const x of b.units) if (x !== u) x.acted = true;
    b.active = 'attacker';
    const expected = siegeDamage(s, b, u, true) * 2.5;
    const ev0 = b.events.length;
    const res = act(s, b, { uid: u.uid, kind: 'siege', targetTile: { x: gx, y: gy } });
    assert.ok(res.ok, res.reason);
    const ev = b.events.slice(ev0).find((e) => e.type === 'structure');
    assert.ok(ev.dmg >= expected * 0.8 && ev.dmg <= expected * 1.2, `${hit + 1}번째 축차 피해 ${ev.dmg} (예상 ${expected})`);
    assert.equal(u.gearUses.chukcha ?? 0, 2 - hit);
  }
  assert.deepEqual(u.gear, [], '세 번 쓰면 부서진다');
  assert.ok(b.messages.some((m) => m.includes('축차') && m.includes('부서졌다')));
  assert.ok(gate.hp > 0, '철벽 성문은 세 번에 안 부서진다');
  assert.equal(availableTactics(s, b, u).some((t) => t.id === 'poseok'), false, '축차는 전법칸에 나오지 않는다');
});

test('운제: 서 있는 성벽 바로 옆에서 성 안으로 넘어간다 (한 번). 누가 서 있는 곳으로는 못 넘는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 23 });
  getCity(s, 'yeongju').troops += 30000;
  getCity(s, 'yeongju').food += 20000;
  const b = siegeOf(s, { from: 'yeongju', to: 'ansi', units: [{ officerId: 'li_daozong', type: 'infantry', troops: 3000 }], provisions: 15000, gear: ['unje'] });
  const u = sideUnits(b, 'attacker')[0];
  assert.deepEqual(u.gear, ['unje']);
  // 위쪽 성벽(12, 2) 앞마당
  assert.equal(b.tiles[2 * BATTLE_W + 12], 'wall');
  assert.equal(b.tiles[3 * BATTLE_W + 12], 'castle');
  u.x = 12; u.y = 1; u.acted = false;
  for (const x of b.units) if (x !== u) x.acted = true;
  b.active = 'attacker';
  assert.ok(climbTargets(b, u).some((p) => p.x === 12 && p.y === 3));
  assert.equal(availableTactics(s, b, u).find((t) => t.id === 'climb').usable, true);
  const res = act(s, b, { uid: u.uid, kind: 'tactic', tactic: 'climb', targetTile: { x: 12, y: 3 } });
  assert.ok(res.ok, res.reason);
  assert.equal(u.x, 12);
  assert.equal(u.y, 3);
  assert.deepEqual(u.gear, [], '운제는 한 번 쓰면 끝');
  assert.ok(b.events.some((e) => e.type === 'climb'));
  assert.equal(availableTactics(s, b, u).some((t) => t.id === 'climb'), false);
  // 성벽에서 떨어지면 쓸 수 없고, 목표 자리에 누가 서 있으면 그 자리는 못 넘는다
  u.x = 4; u.y = 1;
  u.gear = ['unje'];
  assert.equal(climbTargets(b, u).length, 0);
  assert.equal(availableTactics(s, b, u).find((t) => t.id === 'climb').usable, false);
  const s2 = createGame({ scenarioId: 's645', faction: 'tang', seed: 23 });
  getCity(s2, 'yeongju').troops += 20000;
  getCity(s2, 'yeongju').food += 20000;
  const v = siegeOf(s2, { from: 'yeongju', to: 'ansi', units: [{ officerId: 'li_shiji', type: 'infantry', troops: 3000 }], provisions: 15000, gear: ['unje'] });
  const w = sideUnits(v, 'attacker')[0];
  w.x = 12; w.y = 1;
  const blocker = sideUnits(v, 'defender')[0];
  blocker.x = 12; blocker.y = 3;
  assert.ok(!climbTargets(v, w).some((p) => p.x === 12 && p.y === 3), '누가 서 있는 곳은 못 넘는다');
  assert.equal(climbTargets(v, w).length, 0, '그 자리밖에 넘을 곳이 없다');
  w.x = 11;
  assert.ok(climbTargets(v, w).some((p) => p.x === 11 && p.y === 3), '다른 자리는 있다');
  assert.equal(availableTactics(s2, v, w).find((t) => t.id === 'climb').usable, true);
  w.x = 12;
  w.acted = false;
  v.active = 'attacker';
  assert.equal(act(s2, v, { uid: w.uid, kind: 'tactic', tactic: 'climb', targetTile: { x: 12, y: 3 } }).ok, false, '서 있는 자리로는 넘지 못한다');
  assert.deepEqual(w.gear, ['unje'], '거절된 행동은 병기를 쓰지 않는다');
});

test('포석: 거리 3 안의 한 지점과 주변을 때린다. 성벽 뒤의 적도 맞고 성벽·성문은 두 배로 깨진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 24 });
  getCity(s, 'yeongju').troops += 30000;
  getCity(s, 'yeongju').food += 20000;
  const b = siegeOf(s, { from: 'yeongju', to: 'ansi', units: [{ officerId: 'xue_rengui', type: 'archer', troops: 6000 }], provisions: 15000, gear: ['poseok'] });
  const u = sideUnits(b, 'attacker')[0];
  assert.deepEqual(u.gear, ['poseok']);
  assert.equal(u.gearUses.poseok, 99);
  u.x = 8; u.y = 4; u.acted = false;
  for (const x of b.units) if (x !== u) x.acted = x.side === 'attacker';
  b.active = 'attacker';
  const targets = poseokTargets(b, u);
  assert.equal(targets.length, 48, '여덟 방향으로 거리 1~3 안의 48칸');
  assert.ok(targets.some((p) => p.x === 11 && p.y === 4));
  // 성문(10,4) 뒤 성안(11,4)에 적이 있다
  assert.equal(b.tiles[4 * BATTLE_W + 10], 'gate');
  assert.equal(b.tiles[4 * BATTLE_W + 11], 'castle');
  const d = sideUnits(b, 'defender')[0];
  d.x = 11; d.y = 4; d.troops = 5000; d.morale = 80;
  const gate = b.gates[4 * BATTLE_W + 10];
  const g0 = gate.hp;
  const expected = siegeDamage(s, b, u, true) * 2;
  const m0 = d.morale;
  assert.equal(availableTactics(s, b, u).find((t) => t.id === 'poseok').usable, true);
  const res = act(s, b, { uid: u.uid, kind: 'tactic', tactic: 'poseok', targetTile: { x: 11, y: 4 } });
  assert.ok(res.ok, res.reason);
  assert.ok(d.troops < 5000, '성벽 뒤의 적이 맞는다');
  assert.equal(d.morale, m0 - 6);
  assert.ok(g0 - gate.hp >= expected * 0.8 && g0 - gate.hp <= expected * 1.2, `성문 피해 ${g0 - gate.hp} (예상 ${expected})`);
  assert.equal(u.cd, 2, '쓴 뒤 이틀 기다린다');
  assert.equal(u.gearUses.poseok, 98);
  assert.ok(b.events.some((e) => e.type === 'poseok'));
  assert.equal(availableTactics(s, b, u).find((t) => t.id === 'poseok').usable, false);
  // 거리 4는 못 때린다
  u.x = 7; u.cd = 0; u.acted = false;
  b.active = 'attacker';
  assert.equal(act(s, b, { uid: u.uid, kind: 'tactic', tactic: 'poseok', targetTile: { x: 11, y: 4 } }).ok, false);
});

// ───────────────────────── 장수 고유 전법 ─────────────────────────
test('함락하면 쓰고 남은 병기는 그 성의 병기고로 옮겨지고, 지켜내면 그대로 사라진다', () => {
  const win = createGame({ scenarioId: 's645', faction: 'tang', seed: 24 });
  getCity(win, 'yeongju').troops += 60000;
  getCity(win, 'yeongju').food += 40000;
  const wb = siegeOf(win, { from: 'yeongju', to: 'sinseong', units: [{ officerId: 'li_shiji', type: 'infantry', troops: 30000 }, { officerId: 'xue_rengui', type: 'archer', troops: 10000 }], provisions: 40000, gear: ['chukcha', 'poseok'] });
  autoResolve(win, wb);
  finishBattle(win, wb);
  assert.equal(wb.result.winner, 'attacker');
  const to = getCity(win, 'sinseong');
  assert.equal(to.owner, 'tang');
  const left = sideUnits(wb, 'attacker').filter((u) => !u.gone && u.troops > 0);
  assert.equal(to.gear.poseok, left.filter((u) => (u.gear || []).includes('poseok')).length, '포석은 남아 있으니 함락한 성으로 옮겨진다');
  assert.equal(to.gear.chukcha, left.filter((u) => (u.gear || []).includes('chukcha')).length, '축차는 부서지지 않았다면 옮겨진다');
  assert.ok(win.log.some((l) => l.text.includes('병기고로 옮긴 병기')), JSON.stringify(win.log.slice(-4).map((l) => l.text)));

  const lose = createGame({ scenarioId: 's645', faction: 'tang', seed: 24 });
  getCity(lose, 'yeongju').troops += 5000;
  getCity(lose, 'yeongju').food += 20000;
  const lb = siegeOf(lose, { from: 'yeongju', to: 'ansi', units: [{ officerId: 'li_shiji', type: 'infantry', troops: 4000 }], provisions: 30000, gear: ['chukcha', 'poseok'] });
  autoResolve(lose, lb);
  finishBattle(lose, lb);
  assert.notEqual(lb.result.winner, 'attacker', '안시성은 소수의 병력으로 함락되지 않는다');
  assert.deepEqual(getCity(lose, 'ansi').gear, { chukcha: 0, unje: 0, poseok: 0 }, '패하면 병기는 버려진다');
});

test('수비군이 모두 무너진 성은 본진이 아니라 성 안 어디에든 들어서면 함락한다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 31 });
  getCity(s, 'yeongju').troops += 40000;
  getCity(s, 'yeongju').food += 30000;
  const b = siegeOf(s, { from: 'yeongju', to: 'sinseong', units: [{ officerId: 'li_shiji', type: 'infantry', troops: 20000 }], provisions: 30000 });
  const a = sideUnits(b, 'attacker')[0];
  // 수비군이 모두 사라졌고 공격군 한 부대가 뚫린 성문을 지나 성 안에 서 있다
  for (const d of sideUnits(b, 'defender')) { d.troops = 0; d.gone = true; }
  a.x = 11; a.y = 5;
  assert.equal(tileOf(b, a), 'castle');
  assert.deepEqual(checkEnd(b), { winner: 'attacker', how: 'storm' }, '본진(한가운데)이 아니어도 함락');
  // 수비군이 남아 있으면 성 안에 들어와도 본진을 눌러야 한다
  const g = createGame({ scenarioId: 's645', faction: 'tang', seed: 31 });
  getCity(g, 'yeongju').troops += 40000;
  getCity(g, 'yeongju').food += 30000;
  const b2 = siegeOf(g, { from: 'yeongju', to: 'sinseong', units: [{ officerId: 'li_shiji', type: 'infantry', troops: 20000 }], provisions: 30000 });
  const a2 = sideUnits(b2, 'attacker')[0];
  a2.x = 11; a2.y = 5;
  assert.equal(checkEnd(b2), null);
});

test('고유 전법: 이름 있는 장수마다 하나씩, 모두 실존 장수의 것이고 필요한 글이 있다', () => {
  assert.ok(UNIQUE_TACTICS.length >= 20);
  const ids = new Set();
  const officers = new Set();
  for (const t of UNIQUE_TACTICS) {
    assert.ok(!ids.has(t.id) && !officers.has(t.officer), `${t.id} / ${t.officer}`);
    ids.add(t.id);
    officers.add(t.officer);
    assert.equal(uniqueOf(t.officer), t);
    assert.ok(t.name && t.hanja && t.desc && t.cd >= 2, t.id);
    assert.ok(['strike', 'ram', 'snipe', 'fire', 'army', 'debuff', 'heal', 'wall'].includes(t.kind), t.id);
    assert.ok(['any', 'naval', 'siege', 'land'].includes(t.battle), t.id);
    assert.ok(Object.values(OFFICERS).some((o) => o.id === t.officer), `${t.officer}은(는) 실존 장수다`);
  }
  // 다섯 나라 모두 고유 전법을 가진 장수가 있다 (660년 시나리오 기준)
  const world = createGame({ scenarioId: 's660', observer: true, seed: 1 });
  for (const f of ['goguryeo', 'baekje', 'silla', 'tang', 'wa']) {
    const mine = Object.values(world.officers).filter((o) => o.status === 'active' && o.faction === f).map((o) => o.id);
    assert.ok(UNIQUE_TACTICS.some((t) => mine.includes(t.officer)), `${f}에도 고유 전법이 있는 장수가 있다`);
  }
});

test('비호격(김유신): 피해 1.9배, 반격을 받지 않고 적 사기 -15. 쓴 뒤에는 사흘 기다린다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 25 });
  const b = fieldOf(s, { from: 'geumseong', to: 'daeya', units: [{ officerId: 'kim_yusin', type: 'cavalry', troops: 8000 }], provisions: 3000 });
  const u = sideUnits(b, 'attacker')[0];
  const d = sideUnits(b, 'defender')[0];
  d.x = u.x + 1; d.y = u.y; d.type = 'infantry'; d.troops = 4000; d.morale = 80; d.acted = true;
  u.morale = 90; u.acted = false;
  b.active = 'attacker';
  const st = availableTactics(s, b, u).find((t) => t.id === 'ut_yusin');
  assert.equal(st.unique, true);
  assert.equal(st.usable, true);
  const normal = calcDamage(s, b, u, d, 1, true);
  assert.ok(act(s, b, { uid: u.uid, kind: 'tactic', tactic: 'ut_yusin', target: d.uid }).ok);
  const ev = b.events.filter((e) => e.type === 'attack').pop();
  assert.ok(ev.dmg >= normal * 1.9 * 0.8 && ev.dmg <= normal * 1.9 * 1.2, `비호격 ${ev.dmg} (보통 ${normal})`);
  assert.equal(ev.label, '飛');
  assert.equal(u.troops, 8000, '반격을 받지 않는다');
  assert.ok(d.morale <= 80 - 15 - 2);
  assert.equal(u.cd, 3);
  assert.ok(b.messages.some((m) => m.includes('비호격')));
  assert.equal(availableTactics(s, b, u).find((t) => t.id === 'ut_yusin').usable, false);
  nextDay(s, b);
  assert.equal(u.cd, 2);
  // 사기가 50 아래면 못 쓴다
  u.morale = 40; u.cd = 0;
  const low = availableTactics(s, b, u).find((t) => t.id === 'ut_yusin');
  assert.equal(low.usable, false);
  assert.match(low.reason, /사기 50/);
});

test('철기 돌진(연개소문)·현갑 돌진(당 태종): 모든 아군이 며칠간 강해지고 그 뒤 풀린다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 26 });
  const b = fieldOf(s, { from: 'pyongyang', to: 'hanju', units: [{ officerId: 'yeon_gaesomun', type: 'gaema', troops: 8000 }, { officerId: 'yeon_namsaeng', type: 'infantry', troops: 6000 }], provisions: 4000 });
  const a = sideUnits(b, 'attacker').find((u) => u.officerId === 'yeon_gaesomun');
  const mate = sideUnits(b, 'attacker').find((u) => u.officerId === 'yeon_namsaeng');
  const d = sideUnits(b, 'defender')[0];
  d.x = a.x + 1; d.y = a.y; d.type = 'infantry'; d.troops = 6000; d.acted = true;
  a.acted = false;
  b.active = 'attacker';
  const before = calcDamage(s, b, mate, d, 1, true);
  assert.ok(act(s, b, { uid: a.uid, kind: 'tactic', tactic: 'ut_yeon' }).ok);
  for (const x of sideUnits(b, 'attacker')) {
    assert.equal(x.buff.atk, 0.35);
    assert.equal(x.buff.days, 3);
  }
  assert.ok(Math.abs(calcDamage(s, b, mate, d, 1, true) / before - 1.35) < 0.01, '모든 아군의 공격 +35%');
  assert.ok(b.events.some((e) => e.type === 'buff' && e.good && e.label === '鐵'));
  assert.equal(a.cd, 5);
  nextDay(s, b); nextDay(s, b);
  assert.equal(mate.buff.days, 1);
  assert.equal(mate.buff.atk, 0.35);
  nextDay(s, b);
  assert.equal(mate.buff.days, 0);
  assert.equal(mate.buff.atk, 0, '사흘 뒤 풀린다');
  assert.ok(b.events.some((e) => e.type === 'buffEnd'));
  // 당 태종의 현갑 돌진은 이동도 빨라진다. 육상 전법이라 해전에서는 막힌다
  const t = createGame({ scenarioId: 's645', faction: 'tang', seed: 26 });
  getCity(t, 'yeongju').troops += 30000;
  const tb = fieldOf(t, { from: 'yeongju', to: 'sinseong', units: [{ officerId: 'taizong', type: 'hyeongab', troops: 8000 }, { officerId: 'li_daozong', type: 'infantry', troops: 6000 }], provisions: 5000 });
  const ta = sideUnits(tb, 'attacker').find((u) => u.officerId === 'taizong');
  const tm = sideUnits(tb, 'attacker').find((u) => u.officerId === 'li_daozong');
  for (const x of sideUnits(tb, 'attacker')) x.acted = false;
  tb.active = 'attacker';
  const walk0 = reachable(t, tb, tm).size;
  assert.ok(act(t, tb, { uid: ta.uid, kind: 'tactic', tactic: 'ut_taizong' }).ok);
  assert.equal(tm.buff.move, 1);
  assert.ok(reachable(t, tb, tm).size > walk0, '모든 아군의 이동 +1');
  const naval = availableTactics(t, { ...tb, kind: 'naval' }, { ...ta, cd: 0 }).find((x) => x.id === 'ut_taizong');
  assert.equal(naval.usable, false);
  assert.match(naval.reason, /육상/);
  // 공성 전법(파성)은 야전에서 못 쓴다
  const shiji = availableTactics(t, tb, { ...ta, officerId: 'li_shiji', cd: 0 }).find((x) => x.id === 'ut_shiji');
  assert.equal(shiji.usable, false);
  assert.match(shiji.reason, /공방전/);
});

test('군심 수습(김춘추): 모든 아군의 사기와 병력을 회복하고 혼란을 푼다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 27 });
  const b = fieldOf(s, { from: 'geumseong', to: 'daeya', units: [{ officerId: 'kim_chunchu', type: 'infantry', troops: 5000 }, { officerId: 'alcheon', type: 'cavalry', troops: 6000 }], provisions: 3000 });
  const a = sideUnits(b, 'attacker').find((u) => u.officerId === 'kim_chunchu');
  const mate = sideUnits(b, 'attacker').find((u) => u.officerId === 'alcheon');
  for (const x of sideUnits(b, 'defender')) x.acted = true;
  mate.troops = 3000; mate.morale = 40; mate.confused = 2;
  a.acted = false;
  b.active = 'attacker';
  const m0 = a.morale;
  assert.ok(act(s, b, { uid: a.uid, kind: 'tactic', tactic: 'ut_chunchu' }).ok);
  assert.equal(mate.troops, 3300, '병력 5% 회복');
  assert.equal(mate.morale, 54);
  assert.equal(mate.confused, 0);
  assert.equal(a.morale, Math.min(100, m0 + 14));
  assert.ok(b.events.some((e) => e.type === 'heal' && e.targets?.includes(mate.uid)));
});

test('안시의 성벽(양만춘): 수비군만, 공방전에서만. 무너진 성벽·성문을 되살린다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 28 });
  getCity(s, 'yeongju').troops += 60000;
  getCity(s, 'yeongju').food += 20000;
  const b = launch(s, { from: 'yeongju', to: 'ansi', units: army(TANG_ARMY, 6000, ['xue_rengui']), provisions: 15000 });
  assert.ok(chooseSortie(s, b, false).ok);
  const yang = sideUnits(b, 'defender').find((u) => u.officerId === 'yang_manchun');
  assert.ok(yang, '양만춘은 안시성 수비군으로 편성된다');
  const st0 = availableTactics(s, b, yang).find((t) => t.id === 'ut_yang');
  assert.equal(st0.usable, false);
  assert.match(st0.reason, /무너진 성벽/);
  const { g: gate } = gateAt(b, 0);
  gate.hp = 0;
  const wall = Object.values(b.walls).find((w) => w.hp > 0);
  wall.hp = Math.round(wall.max * 0.2);
  yang.acted = false;
  b.active = 'defender';
  assert.ok(act(s, b, { uid: yang.uid, kind: 'tactic', tactic: 'ut_yang' }).ok);
  assert.equal(b.day, 1, '하루가 아직 끝나지 않았다');
  assert.equal(gate.hp, Math.round(gate.max * 0.35), '무너진 성문이 35%까지 다시 선다');
  assert.equal(wall.hp, Math.min(wall.max, Math.round(wall.max * 0.2) + Math.round(wall.max * 0.35)));
  assert.ok(b.events.some((e) => e.type === 'repair'));
  assert.equal(yang.cd, 4);
  // 공격군이 양만춘을 이끌고 있다면 목록에 없고, 야전에서는 못 쓴다
  assert.equal(availableTactics(s, b, { ...yang, side: 'attacker' }).some((t) => t.id === 'ut_yang'), false);
  assert.equal(availableTactics(s, { ...b, kind: 'field' }, yang).find((t) => t.id === 'ut_yang').usable, false);
});

test('파성(이적): 공방전에서 공격군이 성문을 2.5배로 친다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 29 });
  getCity(s, 'yeongju').troops += 30000;
  getCity(s, 'yeongju').food += 20000;
  const b = siegeOf(s, { from: 'yeongju', to: 'ansi', units: [{ officerId: 'li_shiji', type: 'infantry', troops: 1000 }], provisions: 15000 });
  const u = sideUnits(b, 'attacker')[0];
  const { x: gx, y: gy } = gateAt(b);
  u.x = gx - 1; u.y = gy; u.acted = false;
  b.active = 'attacker';
  const expected = siegeDamage(s, b, u, true) * 2.5;
  const ev0 = b.events.length;
  assert.ok(act(s, b, { uid: u.uid, kind: 'siege', tactic: 'ut_shiji', targetTile: { x: gx, y: gy } }).ok);
  const ev = b.events.slice(ev0).find((e) => e.type === 'structure');
  assert.ok(ev.dmg >= expected * 0.8 && ev.dmg <= expected * 1.2, `파성 ${ev.dmg} (예상 ${expected})`);
  assert.equal(ev.label, '破');
  assert.equal(u.cd, 2);
});

test('백의 신궁(설인귀): 거리 4까지 멀리서 치고 반격을 받지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 30 });
  getCity(s, 'yeongju').troops += 30000;
  const b = fieldOf(s, { from: 'yeongju', to: 'sinseong', units: [{ officerId: 'xue_rengui', type: 'archer', troops: 5000 }], provisions: 5000 });
  const u = sideUnits(b, 'attacker')[0];
  const d = sideUnits(b, 'defender')[0];
  u.x = 2; u.y = 6;
  d.x = 6; d.y = 6; d.troops = 5000;
  for (const x of b.units) x.acted = x !== u;
  u.acted = false;
  b.active = 'attacker';
  assert.match(act(s, b, { uid: u.uid, kind: 'attack', target: d.uid }).reason, /사거리/, '보통 공격은 거리 3까지');
  assert.ok(act(s, b, { uid: u.uid, kind: 'tactic', tactic: 'ut_xue', target: d.uid }).ok);
  assert.ok(d.troops < 5000);
  assert.equal(u.troops, 5000, '반격을 받지 않는다');
  assert.equal(b.events.filter((e) => e.type === 'attack').pop().label, '白衣');
  const foot = { ...u, type: 'infantry', cd: 0 };
  const st = availableTactics(s, b, foot).find((t) => t.id === 'ut_xue');
  assert.equal(st.usable, false);
  assert.match(st.reason, /궁병/);
});

test('을사의 변(나카노오에)·황산·백강(성충): 모든 적의 사기를 꺾고 공격을 약화한다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'wa', seed: 31 });
  const b = fieldOf(s, { from: 'tsukushi', to: 'geumgwan', units: [{ officerId: 'nakanooe', type: 'infantry', troops: 6000 }], provisions: 4000 });
  const u = sideUnits(b, 'attacker')[0];
  const foes = sideUnits(b, 'defender');
  foes.forEach((e, i) => { e.morale = 80 + (i % 3) * 5; });
  u.acted = false;
  b.active = 'attacker';
  assert.ok(act(s, b, { uid: u.uid, kind: 'tactic', tactic: 'ut_nakano' }).ok);
  foes.forEach((e, i) => assert.equal(e.morale, 62 + (i % 3) * 5));
  assert.ok(b.events.some((e) => e.type === 'buff' && !e.good && e.label === '乙巳'));

  const g = createGame({ scenarioId: 's645', faction: 'baekje', seed: 31 });
  const gb = fieldOf(g, { from: 'saebi', to: 'daeya', units: [{ officerId: 'seongchung', type: 'infantry', troops: 6000 }, { officerId: 'gyebaek', type: 'infantry', troops: 6000 }], provisions: 5000 });
  const sc = sideUnits(gb, 'attacker').find((x) => x.officerId === 'seongchung');
  const gbk = sideUnits(gb, 'attacker').find((x) => x.officerId === 'gyebaek');
  const foe = sideUnits(gb, 'defender')[0];
  foe.x = gbk.x + 1; foe.y = gbk.y; foe.type = 'infantry'; foe.troops = 6000;
  sc.acted = false;
  gb.active = 'attacker';
  const before = calcDamage(g, gb, foe, gbk, 1, true);
  assert.ok(act(g, gb, { uid: sc.uid, kind: 'tactic', tactic: 'ut_seongchung' }).ok);
  assert.equal(foe.buff.atk, -0.25);
  assert.equal(foe.buff.days, 3);
  assert.ok(Math.abs(calcDamage(g, gb, foe, gbk, 1, true) / before - 0.75) < 0.01, '모든 적의 공격 −25%');
});

test('오심창(계백)은 근접 부대만 쓰고 결사대답게 자기 병력의 8%를 잃는다. 컴퓨터도 고유 전법을 쓴다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 32 });
  const b = fieldOf(s, { from: 'saebi', to: 'daeya', units: [{ officerId: 'gyebaek', type: 'infantry', troops: 8000 }], provisions: 4000 });
  const u = sideUnits(b, 'attacker')[0];
  const d = sideUnits(b, 'defender')[0];
  d.x = u.x + 1; d.y = u.y; d.type = 'infantry'; d.troops = 6000; d.confused = 1; // 혼란에 빠진 적은 반격하지 못한다
  u.morale = 80; u.acted = false;
  b.active = 'attacker';
  const normal = calcDamage(s, b, u, d, 1, true);
  assert.ok(act(s, b, { uid: u.uid, kind: 'tactic', tactic: 'ut_gyebaek', target: d.uid }).ok);
  assert.equal(u.troops, Math.round(8000 * 0.92), '자기 병력 8%를 잃는다');
  assert.equal(u.morale, 100);
  const ev = b.events.filter((e) => e.type === 'attack').pop();
  assert.ok(ev.dmg >= normal * 2 * 0.8, `오심창 ${ev.dmg} (보통 ${normal})`);
  const bow = { ...u, type: 'archer', cd: 0 };
  const st = availableTactics(s, b, bow).find((t) => t.id === 'ut_gyebaek');
  assert.equal(st.usable, false);
  assert.match(st.reason, /근접/);
  // 고유 전법이 없는 장수는 목록에 없다
  assert.equal(availableTactics(s, b, { ...u, officerId: 'sataek_chungsang' }).some((t) => t.unique), false);
  // 컴퓨터 지휘로 싸우면 연개소문은 철기 돌진을 쓴다
  let used = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const g = createGame({ scenarioId: 's645', observer: true, seed });
    getCity(g, 'pyongyang').troops += 40000;
    getCity(g, 'pyongyang').food += 30000;
    const gb = siegeOf(g, { from: 'pyongyang', to: 'hanju', units: [{ officerId: 'yeon_gaesomun', type: 'gaema', troops: 10000 }, { officerId: 'yeon_namsaeng', type: 'gaema', troops: 10000 }], provisions: 20000 });
    autoResolve(g, gb);
    if (gb.events.some((e) => e.type === 'buff' && e.label === '鐵')) used++;
  }
  assert.ok(used >= 4, `컴퓨터도 고유 전법을 쓴다 (${used}/6)`);
});

// ───────────────────────── 지원군 ─────────────────────────
test('지원군: 포위당한 성의 이웃에서 넷째 날부터 밤마다 올 수 있고, 한 번만 온다', () => {
  const s = createGame({ scenarioId: 's645', observer: true, seed: 33 });
  getCity(s, 'pyongyang').troops += 40000;
  getCity(s, 'pyongyang').food += 30000;
  const src = ['guwon', 'sakju'].map((id) => getCity(s, id)).sort((x, y) => y.troops - x.troops)[0];
  src.troops = 20000;
  const b = siegeOf(s, { from: 'pyongyang', to: 'hanju', units: army(['yeon_gaesomun', 'yeon_namsaeng'], 8000), provisions: 20000 });
  b.day = 3;
  assert.equal(reliefTonight(s, b), null, '넷째 날 전에는 오지 않는다');
  b.day = 5;
  let came = false;
  for (let tried = 0; tried < 600 && !came; tried++) came = !!reliefTonight(s, b);
  assert.ok(came, '이웃 성에서 온다');
  b.reliefDone = true;
  assert.equal(reliefTonight(s, b), null, '한 번 왔으면 다시 오지 않는다');
  // 이웃 성에 병력이 없으면 올 수 없다
  const lone = createGame({ scenarioId: 's645', observer: true, seed: 33 });
  for (const id of ['guwon', 'sakju']) getCity(lone, id).troops = 1000;
  getCity(lone, 'pyongyang').troops += 40000;
  getCity(lone, 'pyongyang').food += 30000;
  const lb = siegeOf(lone, { from: 'pyongyang', to: 'hanju', units: army(['yeon_gaesomun', 'yeon_namsaeng'], 8000), provisions: 20000 });
  lb.day = 6;
  assert.equal(reliefTonight(lone, lb), null);
  // 실제 전투에서 밤을 넘기면 지원군이 포위선 뒤로 들어온다 (넷째 날부터 밤마다 8~14%)
  const g = createGame({ scenarioId: 's645', observer: true, seed: 33 });
  getCity(g, 'pyongyang').troops += 40000;
  getCity(g, 'pyongyang').food += 30000;
  const gs = ['guwon', 'sakju'].map((id) => getCity(g, id)).sort((x, y) => y.troops - x.troops)[0];
  gs.troops = 20000;
  const gb = siegeOf(g, { from: 'pyongyang', to: 'hanju', units: army(['yeon_gaesomun', 'yeon_namsaeng'], 8000), provisions: 20000 });
  gb.day = 4;
  const defenders0 = sideUnits(gb, 'defender').length;
  const troops0 = gs.troops;
  for (let night = 0; night < 40 && gb.phase === 'active' && !gb.reliefDone; night++) {
    // 원정군이 서둘러 함락시키지 못하게 하루하루 넘긴다
    for (const u of sideUnits(gb, 'attacker')) { u.x = 1; u.y = 6; }
    nextDay(g, gb);
  }
  assert.equal(gb.reliefDone, true, '지원군이 도착했다');
  const arrived = gb.units.filter((u) => u.side === 'defender').length - defenders0;
  assert.ok(arrived >= 1 && arrived <= 2, `지원군 ${arrived}부대`);
  assert.ok(gs.troops < troops0, '이웃 성의 병력이 빠졌다');
  assert.ok(gb.events.some((e) => e.type === 'relief'));
  assert.ok(gb.messages.some((m) => m.includes('지원군')));
  for (const u of gb.units.filter((x) => x.side === 'defender').slice(defenders0)) {
    assert.ok(u.x <= 2, '포위선 뒤(왼쪽 가장자리)로 들어온다');
    assert.equal(getOfficer(g, u.officerId).city, 'hanju', '지원군 장수는 포위당한 성 소속이 된다');
  }
});

// ───────────────────────── 계절·보급·국책이 전투에 스며든다 ─────────────────────────
test('겨울 원정: 원정군은 사기가 낮고 느리고 군량을 더 쓴다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 34 });
  s.turn.month = 12;
  getCity(s, 'yeongju').troops += 30000;
  getCity(s, 'yeongju').food += 30000;
  const yeongju = getCity(s, 'yeongju');
  const b = siegeOf(s, { from: 'yeongju', to: 'sinseong', units: army(['li_shiji', 'li_daozong'], 6000), provisions: 20000 });
  assert.equal(b.campaign.winter, true);
  assert.equal(b.campaign.move, -1);
  assert.ok(b.campaign.prov > 1.29 && b.campaign.prov < 1.31);
  assert.ok(b.messages.some((m) => m.includes('추위')));
  const u = sideUnits(b, 'attacker')[0];
  assert.equal(u.morale, Math.max(5, Math.round(yeongju.morale) + b.campaign.morale), '추위(−12)와 보급선이 사기에 스며든다');
  assert.ok(b.campaign.morale <= -12);
  // 여름에 출정하면 사기가 그대로다
  const sum = createGame({ scenarioId: 's645', faction: 'tang', seed: 34 });
  sum.turn.month = 5;
  getCity(sum, 'yeongju').troops += 30000;
  getCity(sum, 'yeongju').food += 30000;
  const sb = siegeOf(sum, { from: 'yeongju', to: 'sinseong', units: army(['li_shiji', 'li_daozong'], 6000), provisions: 20000 });
  assert.equal(sb.campaign.winter, false);
  assert.equal(sideUnits(sb, 'attacker')[0].morale, Math.max(5, Math.round(getCity(sum, 'yeongju').morale) + sb.campaign.morale), '여름에는 보급선(영주는 수도에서 두 칸)만 사기에 스며든다');
  assert.equal(sb.campaign.morale, -3);
  // 이동 −1: 같은 판에서 겨울 원정군은 갈 수 있는 칸이 줄어든다
  const mild = { ...b, campaign: { ...b.campaign, move: 0 } };
  const probe = { ...u, type: 'infantry' };
  let shrunk = 0;
  for (let y = 1; y < 12; y++) for (let x = 1; x < 9; x++) {
    const at = { ...probe, x, y };
    if (b.tiles[y * BATTLE_W + x] !== 'plain' || b.units.some((o) => o !== u && o.troops > 0 && !o.gone && (o.x === x && o.y === y || dist(o, at) <= 2))) continue;
    if (reachable(s, b, at).size < reachable(s, mild, at).size) shrunk++;
  }
  assert.ok(shrunk >= 5, `겨울 원정군이 갈 수 있는 칸이 줄어드는 자리 ${shrunk}`);
});
const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

test('먼 보급선과 국책(축성·원정·경마·부상 궁시·수군)이 공방의 힘을 바꾼다', () => {
  // 보급: 수도에서 네 칸인 평양에서 출정한 당군은 사기가 9 낮다
  const t = createGame({ scenarioId: 's645', faction: 'tang', seed: 35 });
  getCity(t, 'yoosung').owner = 'tang';
  getCity(t, 'ansi').owner = 'tang';
  const pyongyang = getCity(t, 'pyongyang');
  pyongyang.owner = 'tang';
  pyongyang.troops += 8000;
  pyongyang.food += 5000;
  const fb = siegeOf(t, { from: 'pyongyang', to: 'songak', units: army(['li_shiji'], 6000), provisions: 3000 });
  assert.equal(supplyOf(t, 'pyongyang').dist, 4);
  assert.equal(fb.campaign.supply, -9);
  assert.equal(sideUnits(fb, 'attacker')[0].morale, Math.max(5, Math.round(pyongyang.morale) - 9), '긴 보급선에 사기가 낮다');
  // 국책 원정(당): 공성 피해 +30%, 군량 소모 −25%
  t.turn.month = 4;
  const au = sideUnits(fb, 'attacker')[0];
  const plainSiege = siegeDamage(t, fb, au, true);
  assert.equal(campaignModifiers(t, 'tang', 'pyongyang', 4).prov, 1);
  choosePolicies(t, 'tang', ['wonjeong']);
  assert.ok(Math.abs(siegeDamage(t, fb, au, true) / plainSiege - 2.2 / 1.9) < 0.01, '공성 특기와 세력 보너스(1.9)에 0.3이 더해진다');
  assert.equal(campaignModifiers(t, 'tang', 'pyongyang', 4).prov, 0.75, '국책 원정은 군량 소모를 25% 줄인다');
  // 국책 축성(백제): 성안 수비군의 방어 +15%
  const b = createGame({ scenarioId: 's645', faction: 'baekje', seed: 35 });
  b.turn.month = 4;
  getCity(b, 'geumgwan').troops += 8000;
  getCity(b, 'geumgwan').food += 5000;
  const bb = siegeOf(b, { from: 'geumgwan', to: 'daeya', units: army(['kim_yusin'], 6000), provisions: 3000 });
  const dw = wallDefender(bb);
  const d0 = defenseMult(b, bb, dw);
  choosePolicies(b, 'baekje', ['chuksung']);
  assert.ok(Math.abs(defenseMult(b, bb, dw) / d0 - 1.15) < 1e-9, '성안 수비군이 15% 단단해진다');
  // 국책 경마(고구려)·부상 궁시(왜)·수군(백제)
  const g = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 35 });
  g.turn.month = 4;
  getCity(g, 'pyongyang').troops += 20000;
  getCity(g, 'pyongyang').food += 10000;
  const gb = fieldOf(g, { from: 'pyongyang', to: 'hanju', units: [{ officerId: 'yeon_gaesomun', type: 'cavalry', troops: 6000 }, { officerId: 'yeon_namsaeng', type: 'archer', troops: 6000 }], provisions: 3000 });
  const [cav, bow] = sideUnits(gb, 'attacker');
  const dc = sideUnits(gb, 'defender')[0];
  dc.x = cav.x + 1; dc.y = cav.y; dc.type = 'infantry'; dc.troops = 5000;
  const cavDmg = () => calcDamage(g, gb, { ...cav, x: 3, y: 6 }, dc, 1, true);
  const bowDmg = () => calcDamage(g, gb, { ...bow, x: 3, y: 7 }, dc, 1, true);
  const c0 = cavDmg();
  const w0 = bowDmg();
  choosePolicies(g, 'goguryeo', ['gyeongma']);
  assert.ok(Math.abs(cavDmg() / c0 - 1.15) < 0.01, '기병 위력 +15%');
  assert.equal(bowDmg(), w0, '궁병은 그대로다');
  const w = createGame({ scenarioId: 's645', faction: 'wa', seed: 35 });
  w.turn.month = 4;
  const nb = { ...gb, kind: 'naval', attacker: 'baekje' };
  const bu = { ...cav, type: 'archer', officerId: 'sataek_jiweon' };
  choosePolicies(w, 'wa', ['bongsang']);
  const wb = navalOf(w, { from: 'tsukushi', to: 'geumgwan', units: [{ officerId: 'kamitsukenu_wakako', type: 'archer', troops: 6000 }], provisions: 4000 });
  const waArcher = sideUnits(wb, 'attacker')[0];
  const wd = sideUnits(wb, 'defender')[0];
  wd.x = waArcher.x + 2; wd.y = waArcher.y; wd.type = 'infantry'; wd.troops = 5000;
  const waShot = () => calcDamage(w, wb, waArcher, wd, 1, true);
  const ws0 = waShot();
  choosePolicies(w, 'wa', []);
  assert.ok(Math.abs(ws0 / waShot() - 1.25) < 0.01, '부상 궁시는 궁병 위력 +25%');
  const bp = createGame({ scenarioId: 's645', faction: 'baekje', seed: 35 });
  bp.turn.month = 4;
  const nbb = { ...nb, attacker: 'baekje' };
  choosePolicies(bp, 'baekje', ['sugun']);
  assert.ok(Math.abs(unitPowerMul(bp, nbb, { ...bu, side: 'attacker' }, true) / unitPowerMul(createGame({ scenarioId: 's645', faction: 'baekje', seed: 35 }), nbb, { ...bu, side: 'attacker' }, true) - 1.15) < 1e-9, '수군 국책은 해전 위력 +15%');
  assert.equal(unitPowerMul(bp, { ...nbb, kind: 'siege' }, { ...bu, side: 'attacker' }, true) > 0, true);
});

test('수확월(7월)에 빼앗은 성은 아 거두지 못한 곡식이 들판에 남아 있다', () => {
  const capture = (month) => {
    const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 37 });
    s.turn.month = month;
    getCity(s, 'yeongju').troops += 120000;
    getCity(s, 'yeongju').food += 60000;
    const b = siegeOf(s, { from: 'yeongju', to: 'hanju', units: army(TANG_ARMY, 10000, ['xue_rengui']), provisions: 40000 });
    autoResolve(s, b);
    assert.equal(b.result.winner, 'attacker', `${month}월에는 당군이 함락한다`);
    const to = getCity(s, 'hanju');
    const loot = month === 7 ? Math.round(to.agri * HARVEST_FACTOR * 0.5 * (to.order / 100)) : 0;
    const food0 = to.food;
    const log0 = s.log.length;
    finishBattle(s, b);
    clearPrisoners(s, b);
    return { extra: to.food - Math.round(food0 * 0.9), loot, logged: s.log.slice(log0).some((l) => l.text.includes('들판에 남아 있던 곡식')) };
  };
  const june = capture(6);
  assert.equal(june.extra, 0);
  assert.equal(june.logged, false);
  const july = capture(7);
  assert.equal(july.extra, july.loot);
  assert.ok(july.loot > 0);
  assert.equal(july.logged, true);
});

test('승리는 세 단계: 삼한 통일 → 동방 평정 → 천하 통일. 낮은 단계의 엔딩을 보고 계속하면 다음 단계를 노린다', () => {
  assert.deepEqual(VICTORY_TIERS.map((t) => t.name), ['삼한 통일', '동방 평정', '천하 통일']);
  assert.equal(VICTORY_TIERS[0].cities.length, 18);
  assert.equal(VICTORY_TIERS[1].cities.length, 41 - 6);
  assert.equal(VICTORY_TIERS[2].cities.length, 41);
  assert.deepEqual(VICTORY_TIERS[2].cities.slice().sort(), Object.keys(createGame({ scenarioId: 's645', faction: 'baekje', seed: 38 }).cities).sort());
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 38 });
  const give = (ids) => { for (const id of ids) s.cities[id].owner = 'baekje'; };
  checkVictory(s);
  assert.ok(!s.ending);
  give(VICTORY_TIERS[0].cities.slice(0, 17));
  checkVictory(s);
  assert.ok(!s.ending, '열일곱 성으로는 아니다');
  give(VICTORY_TIERS[0].cities);
  checkVictory(s);
  assert.equal(s.ending.type, 'victory');
  assert.equal(s.ending.tier, 1);
  assert.equal(s.ending.final, false);
  assert.equal(s.ending.name, '삼한 통일');
  // 대업을 이어간다
  s.ending = null;
  s.flags.victoryTier = 1;
  checkVictory(s);
  assert.ok(!s.ending, '이미 본 엔딩은 다시 뜨지 않는다');
  give(VICTORY_TIERS[1].cities);
  checkVictory(s);
  assert.equal(s.ending.tier, 2);
  assert.equal(s.ending.final, false);
  assert.match(s.ending.text, /당군/);
  s.ending = null;
  s.flags.victoryTier = 2;
  checkVictory(s);
  assert.ok(!s.ending);
  give(VICTORY_TIERS[2].cities);
  checkVictory(s);
  assert.equal(s.ending.tier, 3);
  assert.equal(s.ending.final, true);
  assert.match(s.ending.text, /645년/);
});

test('컴퓨터도 변경 도시에 축차를 만들어 두었다가 원정에 싣는다', () => {
  const s = createGame({ scenarioId: 's645', observer: true, seed: 36 });
  for (const c of Object.values(s.cities)) if (c.owner !== 'neutral') c.gold = 4000;
  const acts = planFaction(s, 'baekje');
  const built = acts.filter((a) => a.cmdId === 'gear');
  assert.ok(built.length >= 1, '금이 남는 변경 도시는 병기를 만든다');
  assert.ok(built.every((a) => a.ctx.sub === 'chukcha'));
  const g = createGame({ scenarioId: 's645', observer: true, seed: 36 });
  for (const c of citiesOf(g, 'baekje')) {
    c.troops = 60000; c.training = 90; c.morale = 90; c.food = 40000; c.gear.chukcha = 2; c.gold = 3000;
  }
  const acts2 = planFaction(g, 'baekje');
  const attacks = acts2.filter((a) => a.kind === 'attack');
  assert.ok(attacks.length >= 1, '강한 나라는 원정을 일으킨다');
  for (const a of attacks) assert.ok(a.ctx.gear.includes('chukcha'), `${a.cityId}의 원정군은 축차를 싣는다`);
});

test('컴퓨터끼리의 야전·해전에서 원정군이 이기면 같은 달에 곧바로 공방전까지 이어진다 (대기 중인 전투가 남지 않는다)', () => {
  const s = createGame({ scenarioId: 's660', observer: true, seed: 707 });
  const kinds = { siege: 0, field: 0, naval: 0 };
  const seen = new Set();
  for (let m = 0; m < 60; m++) {
    assert.ok(endTurn(s).ok, `${m}개월째: 진행 중인 전투가 남아 있으면 안 된다`);
    let res;
    let guard = 0;
    do {
      res = stepTurn(s);
      assert.ok(!['battle', 'decision'].includes(res.type), `관전자인데 사람의 입력을 기다린다: ${res.type}`);
      for (const x of res.report || []) if (x.type === 'battle' && !seen.has(x)) { seen.add(x); kinds[x.kind || 'siege']++; }
    } while (res.type !== 'done' && ++guard < 4000);
    assert.equal(s.pending.battles.filter((b) => b.phase === 'active').length, 0, '달이 끝나면 대기 중인 전투가 없다');
  }
  assert.ok(kinds.field >= 1, `야전 ${JSON.stringify(kinds)}`);
  assert.ok(kinds.naval >= 1, `해전 ${JSON.stringify(kinds)}`);
  assert.ok(kinds.siege >= 10, `공방전 ${JSON.stringify(kinds)}`);
  assert.deepEqual(validateState(s), []);
});
