import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, citiesOf, idleOfficers, stat, relation, allied, servingOfficers, getCity, neighborsOf, readers } from '../src/engine/state.js';
import { runCommand } from '../src/engine/commands.js';
import { endTurn, stepTurn, postTurn } from '../src/engine/turn.js';
import { launchAttack, autoResolve, finishBattle } from '../src/engine/war.js';
import { hydrate } from '../src/engine/save.js';
import { FACTION_IDS } from '../src/data/factions.js';
import { SCENARIOS } from '../src/data/scenarios.js';
import {
  INTEL_MONTHS, SPY_COST, intelState, cityIntel, reportOn, reportAge, reportError, officerSiteKnown, loyaltyKnown,
  takeReport, pruneIntel, spyChance, spyOriginFor,
} from '../src/engine/intel.js';

const newGame = (seed = 5) => createGame({ scenarioId: 's645', faction: 'goguryeo', seed });
/** 평양에서 지력이 가장 높은 행동 가능한 장수 */
const bestSpy = (s) => idleOfficers(s, 'pyongyang').sort((a, b) => stat(s, b, 'int') - stat(s, a, 'int'))[0];

test('첩보: 아군 성만 보이고, 동맹 성과 그 밖의 성은 숫자도 장수도 비어 있다', () => {
  for (const { sc, f } of SCENARIOS.flatMap((c) => FACTION_IDS.map((faction) => ({ sc: c.id, f: faction })))) {
    const s = createGame({ scenarioId: sc, faction: f, seed: 3 });
    // 시나리오에 동맹이 없을 수 있으니, 다른 나라 하나를 강제로 동맹으로 만들어 본다
    const partner = FACTION_IDS.find((x) => x !== f && s.factions[x].alive && citiesOf(s, x).length);
    s.factions[f].alliance[partner] = 12;
    s.factions[partner].alliance[f] = 12;
    assert.equal(allied(s, f, partner), true);
    for (const c of Object.values(s.cities)) {
      const k = cityIntel(s, c.id);
      if (c.owner === f) {
        assert.equal(k.intel, 'own');
        assert.equal(k.troops, c.troops, `${sc}/${f} ${c.id}`);
        assert.deepEqual(k.officers, servingOfficers(s, c.id).map((o) => o.id));
      } else {
        assert.equal(k.intel, 'unknown', `${sc}/${f} ${c.id}`);
        assert.equal(k.owner, c.owner, '누구의 성인지는 보인다');
        for (const key of ['troops', 'pop', 'gold', 'food', 'training', 'morale', 'order', 'agri', 'trade', 'defense', 'governor', 'officers', 'ronin']) {
          assert.equal(k[key], null, `${c.id}.${key}는 알 수 없다`);
        }
      }
    }
  }
});

test('첩보: 남의 나라 장수의 소재와 충성은 모르고, 아군 것은 안다', () => {
  const s = newGame();
  const mine = servingOfficers(s, 'pyongyang')[0];
  assert.equal(officerSiteKnown(s, mine), true);
  assert.equal(loyaltyKnown(s, mine), true);
  const theirs = servingOfficers(s, 'hanju')[0];
  assert.equal(officerSiteKnown(s, theirs), false);
  assert.equal(loyaltyKnown(s, theirs), false);
  // 동맹을 맺어도 마찬가지다
  const partner = s.cities.hanju.owner;
  s.factions[s.player].alliance[partner] = 12;
  s.factions[partner].alliance[s.player] = 12;
  assert.equal(allied(s, s.player, partner), true);
  assert.equal(intelState(s, 'hanju'), 'unknown');
  assert.equal(officerSiteKnown(s, theirs), false, '동맹국 장수의 소재는 보고서가 있어야 안다');
});

test('밀정: 성공하면 그 성의 보고서가 생기고 6개월 동안 숫자와 장수가 보인다', () => {
  let s = null;
  let res = null;
  for (let seed = 1; seed < 60 && !res?.data?.success; seed++) {
    s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed });
    res = runCommand(s, 'spy', { cityId: 'pyongyang', officerIds: [bestSpy(s).id], targetCityId: 'hanju' });
    assert.equal(res.ok, true);
  }
  assert.equal(res.data.success, true, '성공한 시드를 찾아야 한다');
  const spy = getCity(s, 'pyongyang');
  const o = s.officers[res.data.report.by];
  const real = s.cities.hanju;
  assert.equal(spy.gold + SPY_COST, newGame(s.seed).cities.pyongyang.gold, '금 150을 쓴다');
  assert.equal(o.acted, true, '장수의 행동을 쓴다');
  assert.equal(intelState(s, 'hanju'), 'report');
  assert.equal(reportAge(s, 'hanju'), 0);
  const k = cityIntel(s, 'hanju');
  assert.equal(k.owner, 'silla', '소속은 지금 그대로');
  // 지력이 높을수록 정확하지만 어느 정도의 오차는 있다
  const err = reportError(stat(s, o, 'int')) + 0.001;
  for (const key of ['troops', 'pop', 'gold', 'food']) {
    assert.ok(Math.abs(k[key] - real[key]) <= Math.max(1, real[key]) * err, `${key}: 보고 ${k[key]} / 실제 ${real[key]}`);
  }
  assert.equal(k.defense, real.defense, '방어·치안 같은 눈에 보이는 것은 정확하다');
  assert.deepEqual(k.officers, servingOfficers(s, 'hanju').map((x) => x.id));
  assert.ok(res.msgs[0].includes('병력'), '결과 메시지에 정찰 내용이 적힌다');
  assert.equal(officerSiteKnown(s, servingOfficers(s, 'hanju')[0]), true, '보고에 이름이 올라간 성의 장수는 소재를 안다');
  assert.deepEqual(validateState(s), []);

  // 여섯 달까지는 보고서를 쓰고, 그 뒤로는 다시 모르는 성이 된다
  s.turn.no += INTEL_MONTHS - 1;
  assert.equal(intelState(s, 'hanju'), 'report');
  assert.equal(reportAge(s, 'hanju'), INTEL_MONTHS - 1);
  s.turn.no += 1;
  assert.equal(intelState(s, 'hanju'), 'unknown');
  assert.equal(reportOn(s, 'hanju'), null);
  pruneIntel(s);
  assert.equal(s.intel.goguryeo.hanju, undefined, '기한이 지난 보고서는 치운다');
});

test('밀정: 실패하면 보고서가 없고 금과 장수의 행동만 쓰며 관계가 나빠진다', () => {
  let s = null;
  let res = null;
  let oid = null;
  for (let seed = 1; seed < 80 && res?.data?.success !== false; seed++) {
    s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed });
    oid = bestSpy(s).id;
    res = runCommand(s, 'spy', { cityId: 'pyongyang', officerIds: [oid], targetCityId: 'hanju' });
  }
  assert.equal(res.data.success, false);
  assert.equal(res.tone, 'bad');
  assert.equal(intelState(s, 'hanju'), 'unknown');
  assert.equal(s.intel.goguryeo, undefined);
  assert.equal(relation(s, 'goguryeo', 'silla'), relation(newGame(s.seed), 'goguryeo', 'silla') - 4, '들통나면 관계가 4 나빠진다');
  assert.equal(s.officers[oid].acted, true, '실패해도 행동은 쓴다');
});

test('밀정: 아군 성은 정찰할 수 없고, 금이 부족하면 못 보내며 아무 성이나 골라 볼 수 있다', () => {
  const s = newGame();
  const o = bestSpy(s);
  const own = runCommand(s, 'spy', { cityId: 'pyongyang', officerIds: [o.id], targetCityId: 'gungnae' });
  assert.equal(own.ok, false);
  assert.match(own.reason, /아군 도시/);
  s.cities.pyongyang.gold = SPY_COST - 1;
  const poor = runCommand(s, 'spy', { cityId: 'pyongyang', officerIds: [o.id], targetCityId: 'asuka' });
  assert.equal(poor.ok, false);
  assert.match(poor.reason, /금이 부족/);
  s.cities.pyongyang.gold = SPY_COST;
  const can = runCommand(s, 'spy', { cityId: 'pyongyang', officerIds: [o.id], targetCityId: 'asuka' });
  assert.equal(can.ok, true, '멀리 있는 왜의 수도도 볼 수 있다');
  assert.equal(intelState(s, 'asuka'), can.data.success ? 'report' : 'unknown');
});

test('밀정 보내기: 목표와 이웃한 아군 성에서 먼저 보내고, 보낼 성이 없으면 null', () => {
  const s = newGame();
  const from = spyOriginFor(s, 'hanju');
  assert.ok(from && from.owner === 'goguryeo' && neighborsOf(s, 'hanju').includes(from.id) && from.gold >= SPY_COST, '한주와 이웃한 고구려 성');
  for (const c of citiesOf(s, 'goguryeo')) c.gold = 0;
  assert.equal(spyOriginFor(s, 'hanju'), null);
});

test('첩보: 지력이 높은 밀정이 성공률과 정확도가 모두 좋다', () => {
  const s = newGame();
  const o = { ...bestSpy(s) };
  const low = spyChance(s, { ...o, int: 30, traits: [] }, 45);
  const high = spyChance(s, { ...o, int: 90, traits: [] }, 45);
  assert.ok(high > low);
  assert.ok(reportError(30) > reportError(90));
});

test('첩보: 첩보가 없던 저장본은 보고서 없는 상태로 불러온다', () => {
  const s = newGame();
  delete s.intel;
  const h = hydrate(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(h.intel, {});
  assert.equal(intelState(h, 'hanju'), 'unknown');
});

test('첩보: 다른 나라가 벌인 일의 결과는 그 나라 앞으로만 적히고 플레이어의 기록에 보이지 않는다', () => {
  const s = newGame();
  const before = s.log.length;
  const o = idleOfficers(s, 'saebi')[0];
  const res = runCommand(s, 'levy', { cityId: 'saebi', officerIds: [o.id], amount: 500 });
  assert.equal(res.ok, true);
  const added = s.log.slice(before);
  assert.ok(added.length > 0);
  assert.ok(added.every((l) => l.faction === 'baekje'), '백제의 징병 결과는 백제만 안다');
});

test('takeReport: 같은 성에 다시 보내면 새 보고서로 바뀐다', () => {
  const s = newGame();
  const o = bestSpy(s);
  takeReport(s, 'hanju', o, 'goguryeo');
  s.turn.no += 2;
  assert.equal(reportAge(s, 'hanju'), 2, '두 달이 지나면 두 달 전 보고가 된다');
  s.cities.hanju.troops += 1000;
  const r2 = takeReport(s, 'hanju', o, 'goguryeo');
  assert.equal(reportAge(s, 'hanju'), 0, '다시 보내면 이번 달 보고로 바뀐다');
  assert.equal(reportOn(s, 'hanju'), r2);
  assert.ok(Math.abs(r2.city.troops - s.cities.hanju.troops) <= s.cities.hanju.troops * (reportError(stat(s, o, 'int')) + 0.001));
});

/** 플레이어의 사기(史記)에 올라오는 기록: 공개 소식과 아군 앞으로 적힌 것뿐이어야 한다 */
const seenByPlayer = (s) => s.log.filter((l) => !s.player || !l.faction || l.faction === s.player);

test('기록: 한 달을 넘긴 뒤 사기에는 컴퓨터 나라의 내정 결과가 한 줄도 보이지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 12 });
  assert.ok(endTurn(s).ok);
  for (let guard = 0; guard < 400; guard++) {
    const r = stepTurn(s);
    if (r.type === 'battle') { autoResolve(s, r.battle); finishBattle(s, r.battle); }
    else if (r.type !== 'news') break; // done · decision · idle
  }
  const hidden = s.log.filter((l) => l.faction && l.faction !== s.player);
  assert.ok(hidden.length > 10, `컴퓨터가 벌인 일은 그 나라 앞으로 적힌다 (${hidden.length}건)`);
  // 남의 나라 순찰·훈련·징집·개발·이송의 결과를 뜻하는 말이 공개 기록에 없어야 한다
  const domestic = /징집해|순찰해|훈련해|치안이 [\d.]+ 올랐|훈련도가 [\d.]+ 올랐|보수치가|농업치가|상업치가|방어치가|이동했습니다/;
  assert.deepEqual(seenByPlayer(s).filter((l) => domestic.test(l.text)), []);
  assert.ok(seenByPlayer(s).length > 0);
  assert.deepEqual(validateState(s), []);
});

test('기록: 남의 나라끼리 싸운 공성전은 결과만 공개되고 피해 숫자는 싸운 나라만 안다', () => {
  const s = newGame();
  assert.equal(readers(s, 'baekje', 'tang'), 'baekje', '플레이어와 상관없는 일은 그 나라 기록에만 남는다');
  assert.equal(readers(s, 'tang', 'goguryeo'), 'goguryeo', '플레이어가 끼면 플레이어 앞으로 적힌다');
  assert.equal(readers(s, 'neutral'), null, '중립 세력끼리의 일은 공개다');

  const tang = citiesOf(s, 'tang')[0];
  const baekje = citiesOf(s, 'baekje')[0];
  const officer = servingOfficers(s, tang.id)[0];
  let before = s.log.length;
  const theirs = launchAttack(s, { from: tang.id, to: baekje.id, units: [{ officerId: officer.id, type: 'cavalry', troops: 20000 }], provisions: 5000 });
  autoResolve(s, theirs);
  finishBattle(s, theirs);
  const outcome = /함락했다\.|지켜냈다\./;
  const line = s.log.slice(before).find((l) => outcome.test(l.text));
  assert.ok(line, '누가 이겼는지는 적힌다');
  assert.equal(line.faction, null, '성이 넘어가거나 버틴 것은 천하가 아는 일이다');
  assert.ok(!line.text.includes('피해'), `남의 전투의 숫자는 적지 않는다: ${line.text}`);

  before = s.log.length;
  const mine = launchAttack(s, { from: 'pyongyang', to: 'hanju', units: [{ officerId: 'yeon_gaesomun', type: 'gaema', troops: 10000 }], provisions: 5000 });
  autoResolve(s, mine);
  finishBattle(s, mine);
  const myLine = s.log.slice(before).find((l) => outcome.test(l.text));
  assert.ok(myLine, '내가 싸운 전투는 내 기록에 남는다');
  assert.equal(myLine.faction, 'goguryeo');
  assert.ok(myLine.text.includes('피해'), `내 전투는 숫자까지 안다: ${myLine.text}`);
  assert.deepEqual(validateState(s), []);
});

test('소식: 모르는 성에 든 해적·역병은 그 나라 안에서 끝나고, 아군 성의 일은 소식이 된다', () => {
  const far = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 195 });
  postTurn(far);
  assert.equal(intelState(far, 'tsukushi'), 'unknown');
  const raid = far.log.filter((l) => l.text.startsWith('[해적의 습격]'));
  assert.equal(raid.length, 1);
  assert.equal(raid[0].faction, 'wa', '왜의 항구 소식은 왜 앞으로 적힌다');
  assert.equal((far.pending.news || []).some((n) => n.city === 'tsukushi'), false, '플레이어의 턴 시작 소식에는 오르지 않는다');
  assert.deepEqual(seenByPlayer(far), far.log.filter((l) => l.faction !== 'wa'));

  const home = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 114 });
  postTurn(home);
  const item = (home.pending.news || []).find((n) => n.title === '역병');
  assert.ok(item && item.city === 'daehaeng' && intelState(home, 'daehaeng') === 'own');
  const plague = home.log.find((l) => l.text.startsWith('[역병]'));
  assert.equal(plague.faction, 'goguryeo', '아군 성의 일은 플레이어 앞으로 적힌다');
});
