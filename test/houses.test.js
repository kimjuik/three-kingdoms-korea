import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, getCity, getOfficer, officersOfFaction, canAppoint } from '../src/engine/state.js';
import { runCommand, LOYALTY_PER_RANK } from '../src/engine/commands.js';
import { canChoosePolicies, choosePolicies, activePolicies, planPolicy, policyFlag } from '../src/engine/policy.js';
import { HOUSES } from '../src/data/houses.js';
import { POLICY_MAP } from '../src/data/policies.js';
import { rankList, rankMinBone, boneById } from '../src/data/ranks.js';
import {
  houseOf, houseList, favorOf, bumpHouse, onAppointed, onGovernor, appointmentShift, governorShift, houseWork, houseRestless, houseMonthly, favorLabel, FAVOR_LOW, FAVOR_HIGH,
} from '../src/engine/houses.js';
import { exportJson, importJson, hydrate } from '../src/engine/save.js';

const NATIONS = ['goguryeo', 'baekje', 'silla', 'tang', 'wa'];
const byName = (s, name) => Object.values(s.officers).find((o) => o.name === name);

// ───────────────────────── 데이터 ─────────────────────────
test('가문 데이터: 다섯 나라에 저마다 가문이 있고, 소속 장수는 누구나 꼭 한 가문에 든다. 임금은 왕족 가문이다', () => {
  assert.deepEqual(Object.keys(HOUSES).sort(), [...NATIONS].sort());
  const filled = new Set();
  for (const sc of ['s645', 's660']) {
    const s = createGame({ scenarioId: sc, observer: true, seed: 1 });
    for (const fid of NATIONS) {
      const defs = HOUSES[fid];
      assert.ok(defs._rest, `${fid}의 그 밖 가문`);
      const ruler = s.factions[fid].ruler;
      assert.equal(houseOf(s, getOfficer(s, ruler))?.royal, true, `${sc}/${fid}: 임금은 왕족 가문`);
      const os = officersOfFaction(s, fid);
      for (const o of os) {
        const h = houseOf(s, o);
        assert.ok(h && defs[h.id], `${sc}/${fid}: ${o.name}의 가문`);
        filled.add(`${fid}/${h.id}`);
      }
      // 가문들로 사람을 나누면 한 사람도 빠지거나 겹치지 않는다
      const houses = houseList(s, fid);
      assert.equal(houses.reduce((n, h) => n + h.members.length, 0), os.length);
      assert.ok(Math.abs(houses.reduce((n, h) => n + h.power, 0) - 1) < 1e-9, '영향력의 합은 1');
      assert.ok(houses.every((h) => h.favor === 50), '신뢰는 50에서 시작한다');
      for (const [id, def] of Object.entries(defs)) {
        assert.ok(def.name && def.hanja && def.desc, `${fid}/${id}의 이름·한자·사연`);
        if (id !== '_rest') assert.ok(def.match || def.bone || def.royal, `${fid}/${id}: 가리는 기준`);
        for (const b of def.bone || []) assert.ok(boneById(b).key === b, `${fid}/${id}: 없는 골품 ${b}`);
      }
    }
  }
  for (const fid of NATIONS) {
    for (const id of Object.keys(HOUSES[fid])) {
      // 그 밖(_rest)은 나라마다 사람이 없을 수도 있다 (빈자리로 두는 그릇). 이름 붙은 가문은 사람이 있어야 한다
      if (id !== '_rest') assert.ok(filled.has(`${fid}/${id}`), `${fid}/${id}: 어느 시나리오에도 사람이 없는 가문`);
    }
  }
});

test('장수는 출신과 골품으로 제 가문에 든다', () => {
  const s = createGame({ scenarioId: 's645', observer: true, seed: 1 });
  const expect = [
    ['연개소문', 'yeon'], ['보장왕', 'go'], ['고연수', 'go'], ['양만춘', '_rest'],
    ['의자왕', 'buyeo'], ['계백', 'daesung'], ['사택충상', 'daesung'], ['계문', 'daesung'], ['흑치상주', 'heukchi'], ['도침', '_rest'],
    ['선덕여왕', 'seonggol'], ['진덕여왕', 'seonggol'], ['김춘추', 'jingol_kim'], ['김유신', 'gaya'], ['박진석', 'jingol_other'], ['설공진', 'jingol_other'], ['비장', 'low'], ['한지필', 'low'],
    ['당 태종', 'zongshi'], ['이적', 'gongsin'], ['장손무기', 'zongshi'], ['마주', 'hanin'], ['설만숙', '_rest'],
    ['소가노 이루카', 'soga'], ['고교쿠 천황', 'ozoku'], ['후지와라노 가마타리', 'nakatomi'], ['아베노 히라부', '_rest'],
  ];
  for (const [name, id] of expect) assert.equal(houseOf(s, byName(s, name))?.id, id, name);
  const ronin = { id: 'nobody', faction: null, status: 'active' };
  assert.equal(houseOf(s, ronin), null, '재야에는 가문이 없다');
  assert.equal(favorOf(s, ronin), 50);
  assert.equal(houseWork(s, ronin), 1);
});

// ───────────────────────── 영향력과 신뢰 ─────────────────────────
test('영향력은 관등·태수 자리로 잰다: 임금과 높은 관등·태수가 있는 가문이 크고, 달이 지나면 신뢰가 그 몫을 따라간다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  const rows = () => houseList(s, 'baekje');
  const r0 = rows();
  const buyeo = r0.find((h) => h.id === 'buyeo');
  const rest = r0.find((h) => h.id === '_rest');
  assert.ok(buyeo.power > 0.1 && rest.power > 0.1, `왕족 ${buyeo.power.toFixed(2)} · 그 밖 ${rest.power.toFixed(2)}`);
  // 임금의 무게는 넉 배여서 임금의 관등을 낮추면 왕족의 영향력이 크게 줄어든다
  const ruler = getOfficer(s, s.factions.baekje.ruler);
  const before = buyeo.power;
  ruler.rank = 5;
  assert.ok(rows().find((h) => h.id === 'buyeo').power < before);
  ruler.rank = 0;
  // 태수를 맡기면 그 가문의 영향력이 커진다
  const gyemun = byName(s, '계문');
  const city = getCity(s, gyemun.city);
  city.governor = null;
  const daesung0 = rows().find((h) => h.id === 'daesung').power;
  city.governor = gyemun.id;
  assert.ok(rows().find((h) => h.id === 'daesung').power > daesung0);

  // 달이 바뀌면: 사람 수 대비 자리가 적은 가문은 신뢰가 떨어지고, 많은 가문은 오른다
  for (const h of rows()) bumpHouse(s, 'baekje', h.id, 50 - h.favor);
  // 그 밖의 장수들을 모두 가장 낮은 관등으로 내리면 그 가문은 사람 수에 비해 자리를 덜 차지게 된다
  for (const o of rows().find((h) => h.id === '_rest').members) o.rank = rankList('baekje').length - 1;
  const gaps = Object.fromEntries(rows().map((h) => [h.id, h.power - h.manpower]));
  assert.ok(Object.values(gaps).some((g) => g < -0.06) && Object.values(gaps).some((g) => g > 0.06), '어긋난 가문이 있다');
  houseMonthly(s);
  for (const h of rows()) {
    const d = gaps[h.id] < -0.06 ? -1 : gaps[h.id] > 0.06 ? 1 : 0;
    assert.equal(h.favor, 50 + d, `${h.name}`);
  }
  assert.deepEqual(validateState(s), []);
});

test('신뢰가 35 아래로 떨어진 가문의 장수는 일이 더디고(−10%) 충성이 떨어지며 떠나기 쉽고, 70 위로 오르면 일이 잘 풀린다(+5%)', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 3 });
  const bijang = byName(s, '비장');
  assert.equal(houseWork(s, bijang), 1);
  assert.equal(houseRestless(s, bijang), 1);
  bumpHouse(s, 'silla', 'low', 35 - 50);
  assert.equal(favorLabel(favorOf(s, bijang)), '서운');
  assert.equal(houseWork(s, bijang), 1, '35에서는 아직 서운할 뿐');
  bumpHouse(s, 'silla', 'low', -1);
  assert.equal(favorOf(s, bijang), FAVOR_LOW - 1);
  assert.equal(favorLabel(34), '불만');
  assert.equal(houseWork(s, bijang), 0.9);
  assert.equal(houseRestless(s, bijang), 1.5);
  // 사람의 나라에서는 달이 바뀌어 35 아래로 떨어지거나 70을 넘는 순간 기록에 남는다
  const seat = (hot) => {
    for (const o of officersOfFaction(s, 'silla')) {
      if (o.id === s.factions.silla.ruler) continue;
      o.rank = houseOf(s, o)?.id === 'low' ? (hot ? 1 : null) : (hot ? null : 1);
    }
  };
  seat(false);
  bumpHouse(s, 'silla', 'low', 35 - favorOf(s, bijang));
  let logs = s.log.length;
  houseMonthly(s);
  assert.equal(favorOf(s, bijang), FAVOR_LOW - 1, '자리를 덜 차지한 가문은 신뢰가 떨어진다');
  assert.ok(s.log.slice(logs).some((l) => l.text.startsWith('육두품 이하가 조정에서 소외되어 불만이 커지고 있다') && l.faction === 'silla'), '35 아래로 떨어지면 기록에 남는다');
  bijang.loyalty = 60;
  for (let i = 0; i < 40; i++) houseMonthly(s);
  assert.ok(bijang.loyalty < 60, `불만 품은 가문의 장수 충성 ${bijang.loyalty}`);
  logs = s.log.length;
  houseMonthly(s);
  assert.ok(s.log.slice(logs).every((l) => !l.text.includes('소외되어')), '이미 불만인 가문은 달마다 적지 않는다');

  seat(true);
  bumpHouse(s, 'silla', 'low', FAVOR_HIGH - 1 - favorOf(s, bijang));
  assert.equal(houseWork(s, bijang), 1, '69에서는 아직 보통이다');
  logs = s.log.length;
  houseMonthly(s);
  assert.ok(favorOf(s, bijang) >= FAVOR_HIGH, '자리를 많이 차지한 가문은 신뢰가 오른다');
  assert.equal(houseWork(s, bijang), 1.05);
  assert.equal(favorLabel(favorOf(s, bijang)), '따름');
  assert.ok(s.log.slice(logs).some((l) => l.text.startsWith('육두품 이하는 임금을 깊이 믿고 따른다')), '70을 넘으면 기록에 남는다');
  bijang.loyalty = 60;
  for (let i = 0; i < 40; i++) houseMonthly(s);
  assert.ok(bijang.loyalty > 60, `임금을 믿는 가문의 장수 충성 ${bijang.loyalty}`);
  assert.equal(houseRestless(s, bijang), 1);
});

// ───────────────────────── 임명·태수 ─────────────────────────
test('관등을 올리면 한 단계에 그 가문의 신뢰가 3 오르고, 네 번째 위 자리에 오르면 그 밖의 가문이 시기한다. 내리면 그만큼 돌아간다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  const favor = (id) => houseList(s, 'baekje').find((h) => h.id === id).favor;
  const gyebaek = byName(s, '계백');
  // 대성팔씨 계백이 여섯 번째 자리에서 두 번째 자리로: 네 단계 오르고 네 번째 위 자리에 들었다
  assert.deepEqual(appointmentShift(1, 5), { steps: 4, own: 12, others: -2 });
  assert.equal(onAppointed(s, gyebaek, 1, 5), '가문 신뢰 — 대성팔씨 +12 · 그 밖의 가문 −2');
  assert.deepEqual([favor('daesung'), favor('buyeo'), favor('heukchi'), favor('_rest')], [62, 48, 48, 48]);
  // 네 번째 위 자리 밖에서 한 단계 올라도 그 가문만 오른다
  assert.equal(onAppointed(s, gyebaek, 4, 5), '가문 신뢰 — 대성팔씨 +3');
  assert.deepEqual([favor('daesung'), favor('buyeo'), favor('heukchi'), favor('_rest')], [65, 48, 48, 48]);
  // 되돌리면 빈틈없이 제자리
  assert.equal(onAppointed(s, gyebaek, 5, 4), '가문 신뢰 — 대성팔씨 −3');
  assert.equal(onAppointed(s, gyebaek, 5, 1), '가문 신뢰 — 대성팔씨 −12 · 그 밖의 가문 +2');
  assert.deepEqual([favor('daesung'), favor('buyeo'), favor('heukchi'), favor('_rest')], [50, 50, 50, 50]);
  // 같은 자리는 아무 일도 일어나지 않는다
  assert.equal(onAppointed(s, gyebaek, 5, 5), '');
  assert.equal(appointmentShift(5, 5), null);
  // 임명 명령을 내리면 결과 말에 오른 충성과 가문의 신뢰가 붙는다
  const dochim = byName(s, '도침');
  const rank = [1, 2, 3, 4, 5, 6, 7, 8].find((r) => canAppoint(s, dochim, r).ok && r < dochim.rank);
  assert.ok(rank > 0, '도침이 오를 수 있는 자리');
  const steps = dochim.rank - rank;
  const loy = dochim.loyalty;
  const r = runCommand(s, 'appoint', { cityId: dochim.city, targetOfficerId: dochim.id, amount: rank });
  assert.ok(r.ok, r.reason);
  assert.match(r.msgs[0], new RegExp(`충성도가 ${LOYALTY_PER_RANK * steps} 올랐다`));
  assert.match(r.msgs[0], /가문 신뢰 — 관료·승려·장수 \+\d+/);
  assert.equal(dochim.loyalty, Math.min(100, loy + LOYALTY_PER_RANK * steps));
  assert.deepEqual(validateState(s), []);
});

test('태수를 다른 가문에게 맡기면 새 태수의 가문은 신뢰가 오르고 자리를 내준 가문은 내려간다. 빈 자리에 앉히거나 같은 가문끼리 바꾸는 일은 아무도 신경 쓰지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  const favor = (id) => houseList(s, 'baekje').find((h) => h.id === id).favor;
  const gyebaek = byName(s, '계백');
  const dochim = byName(s, '도침');
  const beopran = byName(s, '법란');
  const city = getCity(s, gyebaek.city);
  dochim.city = city.id;
  beopran.city = city.id;
  city.governor = null;
  // 빈 자리에 앉히는 것은 특별한 일이 아니다
  const r1 = runCommand(s, 'govern', { cityId: city.id, targetOfficerId: gyebaek.id });
  assert.ok(r1.ok, r1.reason);
  assert.equal(r1.msgs[0], '계백을(를) 사비의 태수로 임명했습니다.');
  assert.equal(favor('daesung'), 50);
  // 이미 태수인 사람은 다시 임명할 수 없다
  const again = runCommand(s, 'govern', { cityId: city.id, targetOfficerId: gyebaek.id });
  assert.equal(again.ok, false);
  assert.match(again.reason, /이미 이 성의 태수입니다/);
  // 다른 가문이 대신하면 새 태수의 가문은 오르고 자리를 내준 가문은 내려간다
  const r2 = runCommand(s, 'govern', { cityId: city.id, targetOfficerId: dochim.id });
  assert.ok(r2.ok, r2.reason);
  assert.equal(r2.msgs[0], '도침을(를) 사비의 태수로 임명했습니다. (가문 신뢰 — 관료·승려·장수 +2 · 대성팔씨 −2)');
  assert.deepEqual([favor('daesung'), favor('_rest')], [48, 52]);
  // 같은 가문끼리 바꾸면 아무도 신경 쓰지 않는다
  const r3 = runCommand(s, 'govern', { cityId: city.id, targetOfficerId: beopran.id });
  assert.ok(r3.ok, r3.reason);
  assert.equal(r3.msgs[0], '법란을(를) 사비의 태수로 임명했습니다.');
  assert.deepEqual([favor('daesung'), favor('_rest')], [48, 52]);
  // 도로 바꾸면 제자리
  runCommand(s, 'govern', { cityId: city.id, targetOfficerId: gyebaek.id });
  assert.deepEqual([favor('daesung'), favor('_rest')], [50, 50]);
});

test('되돌려 임명을 되풀이해도 충성과 가문의 신뢰는 쌓이지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  const favor = (id) => houseList(s, 'baekje').find((h) => h.id === id).favor;
  const gyebaek = byName(s, '계백');
  const dochim = byName(s, '도침');
  const city = getCity(s, gyebaek.city);
  dochim.city = city.id;
  city.governor = null;
  // 태수를 열 번 번갈아 임명해도 자리를 빼앗긴 만큼만 움직인다
  for (let i = 0; i < 10; i++) assert.ok(runCommand(s, 'govern', { cityId: city.id, targetOfficerId: i % 2 ? dochim.id : gyebaek.id }).ok);
  assert.deepEqual([favor('daesung'), favor('_rest')], [48, 52]);
  runCommand(s, 'govern', { cityId: city.id, targetOfficerId: gyebaek.id });
  assert.deepEqual([favor('daesung'), favor('_rest')], [50, 50]);

  // 올렸다 내렸다를 여덟 번 (계백은 이미 가장 높은 자리라, 위에 빈 자리가 있는 장수로 한다)
  const ruler = s.factions.baekje.ruler;
  const pick = officersOfFaction(s, 'baekje')
    .filter((o) => o.id !== ruler)
    .map((o) => ({ o, up: rankList('baekje').findIndex((_, i) => i > 0 && i < o.rank && canAppoint(s, o, i).ok) }))
    .find((x) => x.up > 0);
  assert.ok(pick, '올라갈 자리가 있는 장수');
  const climber = pick.o;
  const rank = climber.rank;
  const up = pick.up;
  const top = Math.max(up, rank - 4);
  climber.loyalty = 50;
  const loy = climber.loyalty;
  const houses0 = houseList(s, 'baekje').map((h) => h.favor);
  const appoint = (amount) => runCommand(s, 'appoint', { cityId: climber.city, targetOfficerId: climber.id, amount });
  assert.ok(houseList(s, 'baekje').some((h) => h.members.includes(climber)), '가문에 든 장수');
  for (let i = 0; i < 8; i++) {
    assert.ok(appoint(top).ok);
    assert.ok(climber.loyalty > loy, '올리면 충성이 오른다');
    assert.ok(appoint(rank).ok);
  }
  assert.equal(climber.rank, rank);
  assert.equal(climber.loyalty, loy, '충성은 제자리');
  assert.deepEqual(houseList(s, 'baekje').map((h) => h.favor), houses0, '가문의 신뢰도 제자리');
  // 한 단계씩 올리고 한 번에 내려도 제자리
  for (let i = rank - 1; i >= top; i--) assert.ok(appoint(i).ok);
  assert.equal(climber.loyalty, loy + LOYALTY_PER_RANK * (rank - top));
  assert.ok(appoint(rank).ok);
  assert.equal(climber.loyalty, loy);
  assert.deepEqual(houseList(s, 'baekje').map((h) => h.favor), houses0);
  assert.equal(governorShift(s, gyebaek, gyebaek.id), null, '같은 사람을 다시 임명하는 일');
  assert.deepEqual(validateState(s), []);
});

// ───────────────────────── 골품제 ─────────────────────────
test('골품제: 낮은 골품은 진골의 자리에 오르지 못한다. 국책 「골품 완화」이 선 계절에는 한 단계 아래까지 오르고, 오르면 파격 등용으로 자리를 지킨다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 3 });
  const list = rankList('silla');
  const yeomjong = byName(s, '염종');
  assert.equal(boneById(yeomjong.bone).name, '육두품');
  // 진골만 오를 수 있는 자리 가운데 골품만 빼면 오를 수 있는 (정원이 빈) 자리
  const fits = (o, r) => canAppoint(s, { ...o, bone: 'jingol' }, r).ok;
  const seat = list.findIndex((rank, r) => r > 0 && rankMinBone('silla', rank, s.turn.year) === 2 && fits(yeomjong, r));
  assert.ok(seat > 0, '진골만 오를 수 있는 자리');
  const chk = canAppoint(s, yeomjong, seat);
  assert.equal(chk.ok, false);
  assert.match(chk.reason, /골품이 부족합니다/);
  // 국책은 신라만 세울 수 있고 완화와 엄수는 함께 세우지 못한다
  assert.equal(canChoosePolicies(s, 'silla', ['golpum_relax']).ok, true);
  const b = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  assert.equal(canChoosePolicies(b, 'baekje', ['golpum_relax']).ok, false);
  assert.equal(canChoosePolicies(s, 'silla', ['golpum_relax', 'golpum_strict']).ok, false);
  assert.ok(choosePolicies(s, 'silla', ['golpum_relax']).ok);
  assert.equal(policyFlag(s, 'silla', 'boneRelax'), true);
  assert.equal(canAppoint(s, yeomjong, seat).ok, true, '골품 완화: 육두품이라도 오른다');
  const r = runCommand(s, 'appoint', { cityId: yeomjong.city, targetOfficerId: yeomjong.id, amount: seat });
  assert.ok(r.ok, r.reason);
  assert.equal(yeomjong.rank, seat);
  assert.equal(yeomjong.boneWaived, true, '파격 등용');
  assert.deepEqual(validateState(s), []);
  // 계절이 지나 국책이 끝나도 이미 오른 자리는 지킨다. 새로 오르는 것은 다시 막힌다
  s.turn.month += 3;
  assert.deepEqual(activePolicies(s, 'silla'), []);
  assert.equal(canAppoint(s, { ...yeomjong, rank: 16 }, seat).ok, false, '국책이 끝나면 다시 오르지 못한다');
  assert.deepEqual(validateState(s), [], '파격 등용된 장수는 검증을 통과한다');
});

test('골품 국책은 가문의 신뢰를 오른다: 완화는 낮은 가문을 올리고 높은 가문을 내리며, 엄수는 그 반대다', () => {
  const mk = () => {
    const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 3 });
    for (const h of houseList(s, 'silla')) bumpHouse(s, 'silla', h.id, 50 - h.favor);
    return s;
  };
  const move = (s, ids) => {
    const before = Object.fromEntries(ids.map((id) => [id, houseList(s, 'silla').find((h) => h.id === id).favor]));
    houseMonthly(s);
    return Object.fromEntries(ids.map((id) => [id, houseList(s, 'silla').find((h) => h.id === id).favor - before[id]]));
  };
  const ids = ['low', 'seonggol', 'jingol_kim', 'gaya'];
  const none = mk();
  const base = move(none, ids);
  const relax = mk();
  assert.ok(choosePolicies(relax, 'silla', ['golpum_relax']).ok);
  const dRelax = move(relax, ids);
  const strict = mk();
  assert.ok(choosePolicies(strict, 'silla', ['golpum_strict']).ok);
  const dStrict = move(strict, ids);
  assert.equal(dRelax.low - base.low, 1, '완화: 육두품 이하의 신뢰 +1');
  for (const id of ['seonggol', 'jingol_kim']) assert.equal(dRelax[id] - base[id], -1, `완화: ${id}의 신뢰 −1`);
  assert.equal(dRelax.gaya - base.gaya, 0, '가야 후예는 골품 국책으로 움직이지 않는다');
  assert.equal(dStrict.low - base.low, -1, '엄수: 육두품 이하의 신뢰 −1');
  for (const id of ['seonggol', 'jingol_kim']) assert.equal(dStrict[id] - base[id], 1, `엄수: ${id}의 신뢰 +1`);
  // 국책 데이터: 저마다 얻는 것과 잃는 것이 있다
  for (const id of ['golpum_relax', 'golpum_strict']) {
    const p = POLICY_MAP[id];
    assert.ok(p.good && p.bad && p.rare && p.faction === 'silla', id);
  }
});

test('컴퓨터의 신라는 평소에는 골품 국책을 잘 세우지 않다가, 가문이 서운하면 세운다', () => {
  const count = (tune) => {
    let relax = 0;
    let strict = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = createGame({ scenarioId: 's645', faction: 'baekje', seed });
      tune(s);
      const ids = planPolicy(s, 'silla');
      assert.ok(ids.length >= 1 && ids.length <= 2);
      if (ids.includes('golpum_relax')) relax++;
      if (ids.includes('golpum_strict')) strict++;
    }
    return [relax, strict];
  };
  const [r0, s0] = count(() => {});
  assert.ok(r0 <= 12 && s0 <= 12, `평소에는 드물다 (${r0}, ${s0}/60)`);
  const [r1] = count((s) => { s.houses.silla = { low: { favor: 20 } }; });
  assert.ok(r1 >= 24, `육두품 이하가 불만이면 완화를 세운다 (${r1}/60)`);
  const [, s1] = count((s) => { s.houses.silla = { seonggol: { favor: 20 }, jingol_kim: { favor: 20 }, jingol_other: { favor: 20 } }; });
  assert.ok(s1 >= 24, `진골이 불만이면 엄수를 세운다 (${s1}/60)`);
});

// ───────────────────────── 저장 ─────────────────────────
test('가문의 신뢰는 저장본에 남고, 옛 저장본에는 빈 목록이 채워진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  bumpHouse(s, 'baekje', 'heukchi', -18);
  const back = importJson(exportJson(s)).state;
  assert.equal(houseList(back, 'baekje').find((h) => h.id === 'heukchi').favor, 32);
  assert.equal(houseList(back, 'baekje').find((h) => h.id === 'buyeo').favor, 50);
  const old = JSON.parse(exportJson(s));
  delete old.state.houses;
  const h = hydrate(old.state);
  assert.deepEqual(h.houses, {});
  assert.equal(houseList(h, 'baekje').find((x) => x.id === 'heukchi').favor, 50);
  assert.equal(s.houses.baekje.heukchi.favor, 32);
});
