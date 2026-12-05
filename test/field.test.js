import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, getCity, servingOfficers } from '../src/engine/state.js';
import { runCommand } from '../src/engine/commands.js';
import { endTurn, stepTurn } from '../src/engine/turn.js';
import { planFaction } from '../src/engine/ai.js';
import {
  MAP_GRAPH, allArmies, fieldReachable, deployFieldArmies, shortestPathNodes,
  moveFieldArmy, enterFriendlyCity, attackFieldArmy, selfFieldTactic, fieldDuel,
  siegeCityOnMap, postTurnFieldArmies, nodeDistance, pruneOrphanArmies, recallAllFieldArmies,
} from '../src/engine/field.js';
import { hydrate } from '../src/engine/save.js';

test('원맵 전략 지도 그래프가 모든 41개 도시와 경유지를 연결한다', () => {
  const cityNodes = Object.values(MAP_GRAPH.nodes).filter((n) => n.isCity);
  const wpNodes = Object.values(MAP_GRAPH.nodes).filter((n) => !n.isCity);
  assert.equal(cityNodes.length, 41);
  assert.ok(wpNodes.length >= 60, `경유지 노드 부족: ${wpNodes.length}`);
  const d = nodeDistance('city:pyongyang', 'city:gungnae');
  assert.ok(d >= 2 && d <= 4, `평양-국내성 거리 이상: ${d}`);
  const dUsan = nodeDistance('city:usan', 'city:hasulla');
  assert.ok(dUsan >= 2 && dUsan < 10, `우산국-하슬라 해로 연결 이상: ${dUsan}`);
});

test('onMapBattle 출진이 지도 위 부대를 생성하고 이동·재입성할 수 있다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 101, onMapBattle: true });
  const city = getCity(s, 'ansi');
  const officers = servingOfficers(s, 'ansi');
  assert.ok(officers.length >= 1);
  const lead = officers[0];
  const startTroops = city.troops;
  const res = runCommand(s, 'attack', {
    cityId: 'ansi',
    targetCityId: 'yeongju',
    officerIds: [lead.id],
    units: [{ officerId: lead.id, type: 'infantry', troops: 3000 }],
    provisions: 2000,
  });
  assert.equal(res.ok, true, res.reason);
  assert.equal(res.data.onMap, true);
  assert.equal(res.data.armies.length, 1);
  assert.equal(city.troops, startTroops - 3000);
  assert.equal(lead.mission?.type, 'field');

  const army = res.data.armies[0];
  const reach = fieldReachable(s, army);
  assert.ok(reach.size >= 2, '이동 가능한 경유지가 있어야 한다');

  const dest = [...reach.keys()].find((nid) => nid !== army.node);
  const mv = moveFieldArmy(s, army.id, dest);
  assert.equal(mv.ok, true);
  assert.equal(army.node, dest);

  // 안시성 인접 노드로 이동 후 입성 확인
  postTurnFieldArmies(s);
  assert.equal(army.acted, false);
  army.node = MAP_GRAPH.nodes['city:ansi'].neighbors[0];
  const back = enterFriendlyCity(s, army.id, 'ansi');
  assert.equal(back.ok, true, back.reason);
  assert.equal(allArmies(s).length, 0);
  assert.equal(lead.mission, null);
  assert.equal(validateState(s).length, 0);
});

test('지도 위에서 적 부대와 직접 교전·책략·일기토를 수행할 수 있다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 202, onMapBattle: true });
  const gOff = servingOfficers(s, 'ansi')[0];
  const tOff = servingOfficers(s, 'yeongju')[0];
  const gDep = deployFieldArmies(s, {
    fromCityId: 'ansi',
    targetCityId: 'yeongju',
    units: [{ officerId: gOff.id, type: 'gaema', troops: 4000 }],
    provisions: 3000,
  });
  const tDep = deployFieldArmies(s, {
    fromCityId: 'yeongju',
    targetCityId: 'ansi',
    units: [{ officerId: tOff.id, type: 'infantry', troops: 3500 }],
    provisions: 3000,
  });
  assert.equal(gDep.ok, true);
  assert.equal(tDep.ok, true);

  const a1 = gDep.armies[0];
  const a2 = tDep.armies[0];
  a2.node = MAP_GRAPH.nodes[a1.node].neighbors[0];
  assert.equal(nodeDistance(a1.node, a2.node), 1);

  const duelRes = fieldDuel(s, a1.id, a2.id);
  assert.equal(duelRes.ok, true, duelRes.reason);
  assert.ok(duelRes.duel.rounds.length >= 1);
  assert.ok(['a', 'd', 'draw'].includes(duelRes.duel.winner));

  postTurnFieldArmies(s);
  if (s.armies[a1.id] && s.armies[a2.id]) {
    const before = a2.troops;
    const atkRes = attackFieldArmy(s, a1.id, a2.id, 'charge');
    assert.equal(atkRes.ok, true, atkRes.reason);
    assert.ok(atkRes.dmg > 0);
    assert.ok(a2.troops < before || atkRes.routedDef);
  }

  postTurnFieldArmies(s);
  if (s.armies[a1.id]) {
    const holdRes = selfFieldTactic(s, a1.id, 'hold');
    assert.equal(holdRes.ok, true);
    assert.equal(a1.holding, true);
  }
});

test('지도 위 부대가 적 도시에 인접해 공성하고 함락·점령할 수 있다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 303, onMapBattle: true });
  const gOff = servingOfficers(s, 'ansi')[0];
  const target = getCity(s, 'yeongju');
  target.troops = 500;
  target.defense = 100;
  const dep = deployFieldArmies(s, {
    fromCityId: 'ansi',
    targetCityId: 'yeongju',
    units: [{ officerId: gOff.id, type: 'infantry', troops: 5000 }],
    provisions: 4000,
  });
  assert.equal(dep.ok, true);
  const army = dep.armies[0];
  army.node = MAP_GRAPH.nodes['city:yeongju'].neighbors[0];

  let captured = false;
  for (let i = 0; i < 6 && !captured; i++) {
    const r = siegeCityOnMap(s, army.id, 'yeongju');
    assert.equal(r.ok, true, r.reason);
    if (r.captured) captured = true;
    else postTurnFieldArmies(s);
  }
  assert.equal(captured, true, '약화된 영주를 공성으로 함락해야 한다');
  assert.equal(target.owner, 'goguryeo');
  assert.equal(validateState(s).length, 0);
});

test('원맵 모드 18개월 AI 시뮬레이션에서 크래시 없이 진군·교전하고 상태 불변식을 지킨다', () => {
  const s = createGame({ scenarioId: 's645', observer: true, seed: 404, onMapBattle: true });
  let sawFieldArmy = false;
  for (let m = 0; m < 18 && !s.ending; m++) {
    const e = endTurn(s);
    assert.equal(e.ok, true);
    let guard = 0;
    while (s.pending.stage !== 'idle' && guard++ < 200) {
      const step = stepTurn(s);
      if (allArmies(s).length > 0) sawFieldArmy = true;
      if (step.type === 'done') break;
    }
    const errs = validateState(s);
    assert.deepEqual(errs, [], `${m + 1}개월차 상태 불변식 위반: ${errs.join('; ')}`);
  }
  assert.ok(sawFieldArmy, '18개월 동안 AI 원맵 부대가 지도 위에 전개되어야 한다');
});

// ───────────── 공성 밸런스: 성벽과 수비군의 출격 ─────────────
test('공성: 같은 병력의 단독 공격군은 성을 못 빼앗고 큰 피해를 입는다 (수비 우위)', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 501, onMapBattle: true });
  const gOff = servingOfficers(s, 'ansi')[0];
  const target = getCity(s, 'yeongju');
  target.troops = 9000;
  target.defense = 480;
  const dep = deployFieldArmies(s, {
    fromCityId: 'ansi', targetCityId: 'yeongju', units: [{ officerId: gOff.id, type: 'infantry', troops: 9000 }], provisions: 9000,
  });
  const army = dep.armies[0];
  army.node = MAP_GRAPH.nodes['city:yeongju'].neighbors[0];
  const startTroops = army.troops;
  const r = siegeCityOnMap(s, army.id, 'yeongju');
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.captured, false);
  assert.equal(r.sallied, true, '첫 공성은 수비군의 출격 반격을 받아야 한다');
  // 수비군이 입힌 피해가 공격군이 입힌 피해보다 훨씬 커야 한다 (약 1.8배)
  assert.ok(r.counter > r.garrisonDmg * 1.4 && r.counter < r.garrisonDmg * 2.4, `반격 ${r.counter} vs 수비병 피해 ${r.garrisonDmg}`);
  assert.equal(army.troops, startTroops - r.counter);
  // 같은 달에 두 번째 부대가 공성하면 출격은 이미 끝나 성벽 화살만 맞는다
  const dep2 = deployFieldArmies(s, {
    fromCityId: 'ansi', targetCityId: 'yeongju', units: [{ officerId: servingOfficers(s, 'ansi')[0].id, type: 'archer', troops: 6000 }], provisions: 6000,
  });
  const army2 = dep2.armies[0];
  army2.node = MAP_GRAPH.nodes['city:yeongju'].neighbors[0];
  const r2 = siegeCityOnMap(s, army2.id, 'yeongju');
  assert.equal(r2.sallied, false, '한 달에는 한 번만 출격한다');
  assert.ok(r2.counter < r.counter * 0.3, `성벽 화살 ${r2.counter}은 출격 반격 ${r.counter}보다 훨씬 약해야 한다`);
  // 방어치는 60 아래로 내려가지 않는다
  target.defense = 70;
  const r3 = siegeCityOnMap(s, army.id, 'yeongju');
  assert.equal(r3.ok, false, '이미 행동한 부대는 다시 공성할 수 없다');
  assert.equal(validateState(s).length, 0);
});

test('공성: 병력 우위(약 2:1)와 여러 부대로 성을 함락할 수 있다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 502, onMapBattle: true });
  const officers = servingOfficers(s, 'ansi');
  const target = getCity(s, 'yeongju');
  target.troops = 9000;
  target.defense = 480;
  const dep = deployFieldArmies(s, {
    fromCityId: 'ansi', targetCityId: 'yeongju',
    units: officers.slice(0, 3).map((o) => ({ officerId: o.id, type: 'infantry', troops: 6500 })),
    provisions: 20000,
  });
  for (const a of dep.armies) a.node = MAP_GRAPH.nodes['city:yeongju'].neighbors[0];
  let captured = false;
  for (let m = 0; m < 6 && !captured; m++) {
    for (const a of dep.armies.slice()) {
      if (!s.armies[a.id]) continue;
      const r = siegeCityOnMap(s, a.id, 'yeongju');
      if (r.captured) { captured = true; break; }
    }
    if (!captured) postTurnFieldArmies(s);
  }
  assert.equal(captured, true, '약 2:1 병력이면 여러 달에 걸쳐 함락할 수 있어야 한다');
  assert.equal(target.owner, 'goguryeo');
  assert.equal(validateState(s).length, 0);
});

// ───────────── 결함 회귀: 출전 중인 장수는 성안의 수비 장수가 아니다 ─────────────
test('출전 중인 장수는 고향 성이 함락돼도 포로로 잡히지 않고 남은 아군 성으로 본거지를 옮긴다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 503, onMapBattle: true });
  const ansi = getCity(s, 'ansi');
  const fieldOff = servingOfficers(s, 'ansi').find((o) => o.id === 'yang_manchun') || servingOfficers(s, 'ansi')[0];
  const dep = deployFieldArmies(s, {
    fromCityId: 'ansi', targetCityId: 'yeongju', units: [{ officerId: fieldOff.id, type: 'infantry', troops: 3000 }], provisions: 3000,
  });
  const fieldArmy = dep.armies[0];
  assert.equal(fieldOff.city, 'ansi');
  // 당나라 대군이 안시성을 함락시킨다
  ansi.troops = 100;
  const tOff = servingOfficers(s, 'yeongju')[0];
  const tDep = deployFieldArmies(s, {
    fromCityId: 'yeongju', targetCityId: 'ansi', units: [{ officerId: tOff.id, type: 'infantry', troops: 8000 }], provisions: 8000,
  });
  const tArmy = tDep.armies[0];
  tArmy.node = MAP_GRAPH.nodes['city:ansi'].neighbors[0];
  let captured = false;
  for (let i = 0; i < 3 && !captured; i++) {
    const r = siegeCityOnMap(s, tArmy.id, 'ansi');
    if (r.captured) captured = true; else postTurnFieldArmies(s);
  }
  assert.equal(captured, true, '안시성이 함락되어야 한다');
  assert.equal(ansi.owner, 'tang');
  // 야전의 양만춘은 포로가 되지 않고, 아군 성을 본거지로 삼은 채 부대를 이끌고 있다
  assert.equal(fieldOff.status, 'active');
  assert.equal(fieldOff.faction, 'goguryeo');
  assert.equal(s.cities[fieldOff.city].owner, 'goguryeo', '출전 장수의 소속 도시는 아군 성이어야 한다');
  assert.ok(s.armies[fieldArmy.id], '출전 부대는 살아 있어야 한다');
  assert.notEqual(s.armies[fieldArmy.id].fromCity, 'ansi', '패주처도 남은 아군 성으로 바뀌어야 한다');
  assert.equal(validateState(s).length, 0);
});

test('지휘관을 잃은 부대는 흩어져 본국으로 돌아가고 장수의 소속 도시도 바로잡는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 504, onMapBattle: true });
  const off = servingOfficers(s, 'ansi')[0];
  const dep = deployFieldArmies(s, {
    fromCityId: 'ansi', targetCityId: 'yeongju', units: [{ officerId: off.id, type: 'infantry', troops: 4000 }], provisions: 3000,
  });
  const army = dep.armies[0];
  const before = getCity(s, 'ansi').troops;
  // 지휘관이 적에게 등용되어 진영이 바뀌었다고 치자
  off.faction = 'tang';
  off.city = 'yeongju';
  pruneOrphanArmies(s);
  assert.equal(s.armies[army.id], undefined, '주인 잃은 부대는 걷어내야 한다');
  assert.equal(getCity(s, 'ansi').troops, before + 4000, '병력은 고구려 성으로 돌아간다');
  assert.equal(validateState(s).length, 0);
});

// ───────────── 규칙: 행동 소모·길목 점유·출진 명령 ─────────────
test('책략 재사용 대기 중인 명령은 실패해도 부대의 행동을 소모하지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 505, onMapBattle: true });
  const gOff = servingOfficers(s, 'ansi')[0];
  const tOff = servingOfficers(s, 'yeongju')[0];
  const a1 = deployFieldArmies(s, { fromCityId: 'ansi', targetCityId: 'yeongju', units: [{ officerId: gOff.id, type: 'archer', troops: 3000 }], provisions: 3000 }).armies[0];
  const a2 = deployFieldArmies(s, { fromCityId: 'yeongju', targetCityId: 'ansi', units: [{ officerId: tOff.id, type: 'infantry', troops: 3000 }], provisions: 3000 }).armies[0];
  a2.node = MAP_GRAPH.nodes[a1.node].neighbors[0];
  a1.cd = 2;
  const r = attackFieldArmy(s, a1.id, a2.id, 'volley');
  assert.equal(r.ok, false);
  assert.equal(a1.acted, false, '실패한 책략으로 행동이 낭비되면 안 된다');
  assert.equal(selfFieldTactic(s, a1.id, 'heal').ok, false);
  assert.equal(a1.acted, false);
  // 보병은 일제사격을 쓸 수 없다
  a1.type = 'infantry';
  assert.equal(attackFieldArmy(s, a1.id, a2.id, 'volley').ok, false);
  assert.equal(a1.acted, false);
});

test('길목은 아군끼리 겹칠 수 있지만 적이 막고 있으면 지나갈 수 없다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 506, onMapBattle: true });
  const [o1, o2] = servingOfficers(s, 'ansi');
  const dep = deployFieldArmies(s, {
    fromCityId: 'ansi', targetCityId: 'yeongju', units: [
      { officerId: o1.id, type: 'infantry', troops: 2000 }, { officerId: o2.id, type: 'infantry', troops: 2000 },
    ], provisions: 3000,
  });
  const [a1, a2] = dep.armies;
  // 두 부대 모두 목표 쪽 첫 길목에 함께 진을 친다
  assert.equal(a1.node, a2.node);
  assert.notEqual(a1.node, 'city:ansi');
  const tOff = servingOfficers(s, 'yeongju')[0];
  const e = deployFieldArmies(s, { fromCityId: 'yeongju', targetCityId: 'ansi', units: [{ officerId: tOff.id, type: 'infantry', troops: 3000 }], provisions: 3000 }).armies[0];
  // 적 부대가 a1·a2 바로 앞 길목을 막는다
  const next = shortestPathNodes(a1.node, 'city:yeongju')[1];
  e.node = next;
  const reach = fieldReachable(s, a1);
  assert.equal(reach.has(next), false, '적이 점거한 길목은 이동 목록에 없어야 한다');
  assert.equal(moveFieldArmy(s, a1.id, next).ok, false);
});

test('원맵 모드에서는 목표 없이 출진할 수 있고, 격자 모드에서는 목표 없는 공격이 거절된다', () => {
  const onMap = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 507, onMapBattle: true });
  const off = servingOfficers(onMap, 'pyongyang')[0];
  const res = runCommand(onMap, 'attack', {
    cityId: 'pyongyang', officerIds: [off.id], units: [{ officerId: off.id, type: 'infantry', troops: 3000 }], provisions: 1000,
  });
  assert.equal(res.ok, true, res.reason);
  assert.equal(res.data.onMap, true);
  assert.equal(res.data.armies[0].node, 'city:pyongyang', '목표 없는 출진은 성 위에 진을 친다');
  assert.equal(res.data.armies[0].stance, 'attack');

  const legacy = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 507 });
  const loff = servingOfficers(legacy, 'ansi')[0];
  const res2 = runCommand(legacy, 'attack', {
    cityId: 'ansi', officerIds: [loff.id], units: [{ officerId: loff.id, type: 'infantry', troops: 3000 }], provisions: 1000,
  });
  assert.equal(res2.ok, false, '격자 전투에서는 목표 도시가 필요하다');
  const res3 = runCommand(legacy, 'attack', {
    cityId: 'ansi', targetCityId: 'yeongju', officerIds: [loff.id], units: [{ officerId: loff.id, type: 'infantry', troops: 3000 }], provisions: 1000,
  });
  assert.equal(res3.ok, true, res3.reason);
  assert.ok(res3.data.battle, '격자 전투 모드는 여전히 전술 전투를 만든다');
});

test('컴퓨터는 아군 성 밖에 적 부대가 붙고 병력이 우세하면 방어 태세로 출격해 막는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 508, onMapBattle: true });
  // 고구려(플레이어) 부대가 당나라 영주성 바로 밖에 붙는다
  const gOff = servingOfficers(s, 'ansi')[0];
  const g = deployFieldArmies(s, { fromCityId: 'ansi', targetCityId: 'yeongju', units: [{ officerId: gOff.id, type: 'infantry', troops: 6000 }], provisions: 6000 }).armies[0];
  g.node = MAP_GRAPH.nodes['city:yeongju'].neighbors[0];
  const yeongju = getCity(s, 'yeongju');
  yeongju.troops = 16000;
  const plans = planFaction(s, 'tang');
  const sortie = plans.find((p) => p.kind === 'attack' && p.cityId === 'yeongju' && p.ctx.stance === 'defend');
  assert.ok(sortie, '영주성은 우세한 병력으로 출격 계획을 세워야 한다');
  assert.ok(sortie.ctx.units.reduce((n, u) => n + u.troops, 0) >= 6000 * 0.7, '위협 병력보다 많이 이끌고 나간다');
  assert.ok(yeongju.troops - sortie.ctx.units.reduce((n, u) => n + u.troops, 0) >= 1200, '성에는 방비군을 남긴다');
  // 적이 너무 강하면 성벽 뒤에서 버틴다
  g.troops = 40000;
  const plans2 = planFaction(s, 'tang');
  assert.equal(plans2.some((p) => p.kind === 'attack' && p.cityId === 'yeongju' && p.ctx.stance === 'defend'), false, '압도적인 적에게는 출격하지 않는다');
});

test('지도 위 전투로 저장된 진행본을 불러오면 부대가 본국으로 돌아가고 전용 전장으로 바뀐다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 304, onMapBattle: true });
  s.settings.onMapBattle = true;
  const gOff = servingOfficers(s, 'ansi')[0];
  const dep = deployFieldArmies(s, {
    fromCityId: 'ansi',
    targetCityId: 'yeongju',
    units: [{ officerId: gOff.id, type: 'infantry', troops: 5000 }],
    provisions: 4000,
  });
  assert.equal(dep.ok, true, dep.reason);
  const army = dep.armies[0];
  assert.equal(Object.keys(s.armies).length, 1);
  assert.equal(gOff.mission?.type, 'field');
  const homeT = getCity(s, 'ansi').troops;
  const homeF = getCity(s, 'ansi').food;

  const loaded = hydrate(JSON.parse(JSON.stringify(s)));
  assert.equal(loaded.settings.onMapBattle, false, '전투 방식은 전용 전장으로');
  assert.equal(Object.keys(loaded.armies).length, 0, '지도 위 부대는 없다');
  assert.equal(loaded.officers[gOff.id].mission, null, '지휘관의 출전 임무를 지운다');
  assert.equal(getCity(loaded, 'ansi').troops, homeT + army.troops, '병력은 출전한 성으로 돌아간다');
  assert.equal(getCity(loaded, 'ansi').food, homeF + army.provisions, '군량도 돌려놓는다');
  assert.equal(loaded.settings.events, true);
  assert.equal(loaded.settings.autosave, true);
  assert.deepEqual(validateState(loaded), []);

  // 전투 방식이 기록되지 않았거나 이상한 값이면 전용 전장이 기본이다
  const fresh = createGame({ scenarioId: 's645', faction: 'baekje', seed: 1 });
  delete fresh.settings.onMapBattle;
  assert.equal(hydrate(fresh).settings.onMapBattle, false);
  /** @type {any} */ (fresh.settings).onMapBattle = 'yes';
  assert.equal(hydrate(fresh).settings.onMapBattle, false);
  assert.equal(recallAllFieldArmies(fresh), 0);
});
