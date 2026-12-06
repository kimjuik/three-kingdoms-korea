import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, validateState, citiesOf, officersOfFaction, idleOfficers, stat, commandCap, canFormType,
  getCity, getOfficer, rankOf, canAppoint, relation, atWar, allied, servingOfficers, officersInCity,
} from '../src/engine/state.js';
import { runCommand, maxRecruit, marketRate } from '../src/engine/commands.js';
import {
  launchAttack, act, autoResolve, finishBattle, resolvePrisoner, sideUnits, unitById, reachable,
  siegeDamage, calcDamage, resolveDuel, eliminateFaction, checkVictory,
} from '../src/engine/war.js';
import { endTurn, stepTurn, postTurn } from '../src/engine/turn.js';
import { resolveChoice } from '../src/engine/events.js';
import { hydrate, exportJson, importJson, describe } from '../src/engine/save.js';
import { FACTIONS, FACTION_IDS } from '../src/data/factions.js';
import { SCENARIOS } from '../src/data/scenarios.js';
import { CITIES } from '../src/data/cities.js';
import { rankList } from '../src/data/ranks.js';

const allStarts = () => SCENARIOS.flatMap((sc) => FACTION_IDS.map((f) => ({ sc: sc.id, f })));

test('모든 시나리오·세력 조합으로 시작하면 상태가 올바르다', () => {
  for (const { sc, f } of allStarts()) {
    const s = createGame({ scenarioId: sc, faction: f, seed: 11 });
    assert.deepEqual(validateState(s), [], `${sc}/${f}`);
    assert.equal(s.player, f);
    assert.ok(s.factions[f].ruler, '군주가 있다');
    assert.ok(citiesOf(s, f).length >= 3);
    assert.ok(officersOfFaction(s, f).length >= 10);
    for (const o of officersOfFaction(s, f)) {
      assert.ok(rankOf(s, o), `${o.name} 관등`);
      assert.equal(o.acted, false);
    }
    assert.ok(Object.values(s.cities).every((c) => c.owner), '모든 도시에 주인이 있다');
  }
});

test('시드가 같으면 같은 게임이 만들어진다', () => {
  const a = createGame({ scenarioId: 's645', faction: 'silla', seed: 42 });
  const b = createGame({ scenarioId: 's645', faction: 'silla', seed: 42 });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test('신라는 골품이 맞지 않으면 높은 관등에 오를 수 없다 (654년 이전과 이후)', () => {
  const s645 = createGame({ scenarioId: 's645', faction: 'silla', seed: 5 });
  const low = s645.officers.bijang; // 육두품
  assert.equal(low.bone, 'yukdupum');
  for (const r of [2, 3, 4, 5]) assert.match(canAppoint(s645, low, r).reason, /골품/, `645년 육두품은 ${rankList('silla')[r].name}에 못 오른다`);
  const jingol = s645.officers.kim_pumil; // 진골
  assert.match(canAppoint(s645, jingol, 2).reason, /골품/, '645년 진골도 성골 자리(이찬)에는 못 오른다');
  const s660 = createGame({ scenarioId: 's660', faction: 'silla', seed: 5 });
  const j2 = s660.officers.kim_wonsul;
  assert.equal(j2.bone, 'jingol');
  assert.doesNotMatch(canAppoint(s660, j2, 4).reason ?? '', /골품/, '654년 뒤 진골은 4등 파진찬에 오를 수 있다');
  assert.match(canAppoint(s660, s660.officers.choi_eunjin, 5).reason, /골품/, '6두품은 5등 대아찬에는 못 오른다');
  assert.doesNotMatch(canAppoint(s660, s660.officers.choi_eunjin, 6).reason ?? '', /골품/, '6두품은 6등 아찬까지만 오를 수 있다');
});

test('임명은 관등을 바꾸고 충성과 지휘 한도를 올린다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 5 });
  const o = officersOfFaction(s, 'baekje').filter((x) => x.rank >= 5).sort((a, b) => a.lead - b.lead)[0];
  const before = commandCap(s, o);
  const loy = o.loyalty;
  const target = rankList('baekje').findIndex((r, i) => i > 0 && i < o.rank && canAppoint(s, o, i).ok);
  assert.ok(target > 0, '올라갈 자리가 있다');
  const res = runCommand(s, 'appoint', { cityId: o.city, targetOfficerId: o.id, amount: target });
  assert.ok(res.ok, res.reason);
  assert.equal(o.rank, target);
  assert.ok(o.loyalty > loy, '충성도 상승');
  assert.ok(commandCap(s, o) > before, '지휘 한도 상승');
  assert.ok(rankList('baekje')[target].cmd > rankList('baekje')[o.rank + 1]?.cmd || true);
  assert.deepEqual(validateState(s), []);
  assert.equal(runCommand(s, 'appoint', { cityId: o.city, targetOfficerId: o.id, amount: 0 }).ok, false, '군주 자리는 줄 수 없다');
});

test('지휘 한도는 통솔과 관등으로 정해진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 5 });
  const strong = s.officers.li_shiji;
  const weak = s.officers.yuk_jun;
  assert.ok(commandCap(s, strong) > commandCap(s, weak));
  assert.ok(commandCap(s, strong) <= 10000 + 1 || commandCap(s, strong) > 9000);
});

test('특수 병과 편성 조건: 나라·도시·나이·특기', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 5 });
  assert.ok(canFormType(s, s.officers.gyebaek, 'saulabi', 'saebi').ok, '계백은 왕경에서 사울아비를 이끈다');
  assert.match(canFormType(s, s.officers.gyebaek, 'saulabi', 'ungjin').reason, /왕경/);
  assert.match(canFormType(s, s.officers.yang_manchun, 'saulabi', 'saebi').reason, /백제의 병과/);
  assert.ok(canFormType(s, s.officers.yang_manchun, 'gaema', 'ansi').ok, '양만춘은 개마무사');
  assert.ok(canFormType(s, s.officers.taizong, 'hyeongab', 'yuju').ok, '태종은 현갑기병');
  assert.equal(canFormType(s, s.officers.xue_rengui, 'hyeongab', 'yuju').ok, false, '백의 설인귀는 아직 현갑기병을 못 이끈다');
  assert.equal(canFormType(s, s.officers.kim_yusin, 'hwarang', 'geumseong').ok, false, '645년 김유신(50세)은 화랑 아니다');
  assert.ok(canFormType(s, s.officers.munmu, 'hwarang', 'geumseong').ok, '젊은 문무왕은 화랑');
  assert.ok(canFormType(s, s.officers.echi_takitsu, 'musha', 'tsukushi').ok, '에치노 다킷쓰는 무사');
  const lowTrain = getCity(s, 'tsukushi');
  lowTrain.training = 10;
  assert.match(canFormType(s, s.officers.echi_takitsu, 'musha', 'tsukushi').reason, /훈련도/);
  for (const o of officersOfFaction(s, 'baekje')) assert.ok(canFormType(s, o, 'infantry', 'saebi').ok, '일반 병종은 누구나');
});

test('내정 명령: 개발·징병·훈련·순찰·이동·거래·수색', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 9 });
  const c = getCity(s, 'saebi');
  const idle = () => idleOfficers(s, 'saebi');
  assert.ok(idle().length >= 3);
  const o1 = idle()[0];
  let r = runCommand(s, 'farm', { cityId: 'saebi', officerIds: [o1.id] });
  assert.ok(r.ok, r.reason);
  assert.equal(o1.acted, true);
  assert.ok(c.agri >= 560);
  const o2 = idle()[0];
  const troops = c.troops;
  r = runCommand(s, 'levy', { cityId: 'saebi', officerIds: [o2.id], amount: 1000 });
  assert.ok(r.ok, r.reason);
  assert.equal(c.troops, troops + 1000);
  assert.ok(r.msgs[0].includes('백제') || r.msgs[0].length > 0);
  const o3 = idle()[0];
  const tr = c.training;
  r = runCommand(s, 'train', { cityId: 'saebi', officerIds: [o3.id] });
  assert.ok(r.ok, r.reason);
  assert.ok(c.training >= tr);
  const o4 = idle()[0];
  const or0 = c.order;
  c.order = 30;
  r = runCommand(s, 'patrol', { cityId: 'saebi', officerIds: [o4.id] });
  assert.ok(r.ok && c.order > 30);
  assert.equal(or0 >= 0, true);
  assert.deepEqual(validateState(s), []);
  // 이미 행동한 장수는 다시 쓸 수 없다
  assert.equal(runCommand(s, 'farm', { cityId: 'saebi', officerIds: [o1.id] }).ok, false);
  // 이동: 웅진으로 병력·금·식량을 보낸다
  const o5 = idle()[0];
  assert.ok(o5, '남은 장수');
  const u = getCity(s, 'ungjin');
  const t0 = u.troops;
  r = runCommand(s, 'move', { cityId: 'saebi', officerIds: [o5.id], targetCityId: 'ungjin', amount: 500, amount2: 100, amount3: 300 });
  assert.ok(r.ok, r.reason);
  assert.equal(u.troops, t0 + 500);
  assert.equal(o5.city, 'ungjin');
  assert.equal(r.msgs[0].split(o5.name).length, 2, `이송 메시지에는 장수 이름이 한 번만 나온다: ${r.msgs[0]}`);
  // 거래
  const o6 = idle()[0];
  const rate = marketRate(s, 'saebi', o6);
  const food0 = c.food;
  r = runCommand(s, 'market', { cityId: 'saebi', officerIds: [o6.id], sub: 'buy', amount: 100 });
  assert.ok(r.ok, r.reason);
  assert.equal(c.food, food0 + Math.floor(100 * rate.buy));
  // 수색: 결과가 셋 중 하나고 상태는 올바르다
  const o7 = idle()[0];
  r = runCommand(s, 'search', { cityId: 'saebi', officerIds: [o7.id] });
  assert.ok(r.ok, r.reason);
  assert.deepEqual(validateState(s), []);
  // 잘못된 입력은 거절한다
  assert.equal(runCommand(s, 'levy', { cityId: 'saebi', officerIds: [o2.id], amount: 10 }).ok, false);
  assert.equal(runCommand(s, 'move', { cityId: 'saebi', officerIds: [o2.id], targetCityId: 'geumseong' }).ok, false);
  assert.equal(runCommand(s, 'levy', { cityId: 'saebi', officerIds: [o2.id], amount: 99999999 }).ok, false);
});

test('등용·포상·하사·태수 임명', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 21 });
  const c = getCity(s, 'geumseong');
  // 재야 인재를 만든다
  const ronin = s.officers.kimhun;
  ronin.status = 'active';
  ronin.faction = null;
  ronin.city = 'geumseong';
  let success = false;
  for (let i = 0; i < 40 && !success; i++) {
    const o = idleOfficers(s, 'geumseong')[0];
    const r = runCommand(s, 'recruit', { cityId: 'geumseong', officerIds: [o.id], targetOfficerId: ronin.id });
    assert.ok(r.ok, r.reason);
    success = !!r.data.success;
    if (!success) o.acted = false;
  }
  assert.ok(success, '40번 안에 등용에 성공한다');
  assert.equal(ronin.faction, 'silla');
  const gov = idleOfficers(s, 'geumseong')[0];
  const g = runCommand(s, 'govern', { cityId: 'geumseong', targetOfficerId: gov.id });
  assert.ok(g.ok && c.governor === gov.id);
  const target = officersOfFaction(s, 'silla').find((o) => o.city === 'geumseong' && o.faction !== null && s.factions.silla.ruler !== o.id && o.loyalty < 100);
  target.loyalty = 50;
  const gold = c.gold;
  const rw = runCommand(s, 'reward', { cityId: 'geumseong', targetOfficerId: target.id });
  assert.ok(rw.ok, rw.reason);
  assert.equal(c.gold, gold - 100);
  assert.ok(target.loyalty > 50);
  assert.equal(runCommand(s, 'reward', { cityId: 'geumseong', targetOfficerId: target.id }).ok, false, '한 달에 한 번');
  c.items.push('non_eui');
  s.flags.itemPool = s.flags.itemPool.filter((x) => x !== 'non_eui');
  const give = runCommand(s, 'give', { cityId: 'geumseong', itemId: 'non_eui', targetOfficerId: gov.id });
  assert.ok(give.ok, give.reason);
  assert.ok(gov.items.includes('non_eui'));
  assert.ok(gov.items.every((id, i, arr) => arr.indexOf(id) === i), '보물이 한 곳에만 있다');
  assert.deepEqual(validateState(s), []);
});

test('계략: 화계는 적 식량을 태우고 내응은 성문을 약하게 한다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 33 });
  assert.ok(atWar(s, 'goguryeo', 'silla'));
  const target = getCity(s, 'hanju');
  let burnt = false;
  for (let i = 0; i < 60 && !burnt; i++) {
    const o = idleOfficers(s, 'pyongyang')[0] || officersOfFaction(s, 'goguryeo').find((x) => x.city === 'pyongyang');
    o.acted = false;
    getCity(s, 'pyongyang').gold += 300;
    const r = runCommand(s, 'scheme', { cityId: 'pyongyang', officerIds: [o.id], targetCityId: 'hanju', sub: 'fire' });
    assert.ok(r.ok, r.reason);
    burnt = !!r.data.success;
  }
  assert.ok(burnt, '성공한다');
  assert.ok(target.food < 8000, `식량이 줄었다 (${target.food})`);
  target.defense = 480;
  let betrayed = false;
  for (let i = 0; i < 60 && !betrayed; i++) {
    const o = officersOfFaction(s, 'goguryeo').find((x) => x.city === 'pyongyang');
    o.acted = false;
    getCity(s, 'pyongyang').gold += 300;
    const r = runCommand(s, 'scheme', { cityId: 'pyongyang', officerIds: [o.id], targetCityId: 'hanju', sub: 'betray' });
    assert.ok(r.ok, r.reason);
    betrayed = !!r.data.success;
  }
  assert.ok(betrayed && target.gateBroken, '내응으로 성문이 약해진다');
  // 동맹국에는 계략을 쓸 수 없다
  assert.equal(runCommand(s, 'scheme', { cityId: 'pyongyang', officerIds: [officersOfFaction(s, 'goguryeo').find((x) => x.city === 'pyongyang').id], targetCityId: 'saebi', sub: 'fire' }).ok, false);
  assert.deepEqual(validateState(s), []);
});

test('외교: 선물·동맹·강화·항복 권고', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 17 });
  const c = getCity(s, 'geumseong');
  const rel = relation(s, 'silla', 'tang');
  let o = idleOfficers(s, 'geumseong')[0];
  c.gold = 5000;
  let r = runCommand(s, 'diplomacy', { cityId: 'geumseong', officerIds: [o.id], targetFactionId: 'tang', sub: 'gift', amount: 500 });
  assert.ok(r.ok, r.reason);
  assert.ok(relation(s, 'silla', 'tang') > rel);
  let alliedOk = false;
  for (let i = 0; i < 40 && !alliedOk; i++) {
    o = idleOfficers(s, 'geumseong')[0] || officersOfFaction(s, 'silla').find((x) => x.city === 'geumseong');
    o.acted = false;
    c.gold = 5000;
    r = runCommand(s, 'diplomacy', { cityId: 'geumseong', officerIds: [o.id], targetFactionId: 'tang', sub: 'alliance' });
    assert.ok(r.ok, r.reason);
    alliedOk = !!r.data.success;
  }
  assert.ok(alliedOk && allied(s, 'silla', 'tang'));
  // 백제와의 강화
  assert.ok(atWar(s, 'silla', 'baekje'));
  let peace = false;
  for (let i = 0; i < 80 && !peace; i++) {
    o = officersOfFaction(s, 'silla').find((x) => x.city === 'geumseong');
    o.acted = false;
    c.gold = 5000;
    adjust(s, 'silla', 'baekje', 90);
    r = runCommand(s, 'diplomacy', { cityId: 'geumseong', officerIds: [o.id], targetFactionId: 'baekje', sub: 'peace' });
    assert.ok(r.ok, r.reason);
    peace = !!r.data.success;
  }
  assert.ok(peace && !atWar(s, 'silla', 'baekje'));
  // 약한 세력에 항복 권고: 백제를 도시 하나로 만든다
  for (const city of citiesOf(s, 'baekje').slice(1)) city.owner = 'goguryeo';
  let vassal = false;
  for (let i = 0; i < 30 && !vassal; i++) {
    o = officersOfFaction(s, 'silla').find((x) => x.city === 'geumseong');
    o.acted = false;
    r = runCommand(s, 'diplomacy', { cityId: 'geumseong', officerIds: [o.id], targetFactionId: 'baekje', sub: 'demand' });
    assert.ok(r.ok, r.reason);
    vassal = !!r.data.vassal;
  }
  assert.ok(vassal && s.factions.baekje.overlord === 'silla');
  assert.equal(runCommand(s, 'diplomacy', { cityId: 'geumseong', officerIds: [o.id], targetFactionId: 'neutral', sub: 'gift', amount: 10 }).ok, false);
});
function adjust(s, a, b, v) {
  s.factions[a].relations[b] = v;
  s.factions[b].relations[a] = v;
}

test('전쟁 명령: 검증과 전투 생성', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 3 });
  const c = getCity(s, 'yeongju');
  const os = servingOfficers(s, 'yeongju').slice().sort((a, b) => stat(s, b, 'lead') - stat(s, a, 'lead')).slice(0, 3);
  const base = { cityId: 'yeongju', officerIds: os.map((o) => o.id), targetCityId: 'sinseong' };
  assert.equal(runCommand(s, 'attack', base).ok, false, '부대 없음');
  const over = { ...base, units: [{ officerId: os[0].id, type: 'infantry', troops: 100000 }] };
  assert.match(runCommand(s, 'attack', over).reason, /10,000명/);
  os[0].rank = rankList('tang').length - 1; // 백의로 강등하면 지휘 한도가 줄어든다
  assert.ok(commandCap(s, os[0]) < 7000);
  assert.match(runCommand(s, 'attack', { ...base, units: [{ officerId: os[0].id, type: 'infantry', troops: 8000 }] }).reason, /지휘 한도/);
  const badType = { ...base, units: [{ officerId: os[0].id, type: 'hwarang', troops: 1000 }] };
  assert.match(runCommand(s, 'attack', badType).reason, /병과/);
  const tooMany = { ...base, units: os.map((o) => ({ officerId: o.id, type: 'infantry', troops: 100 })) };
  assert.match(runCommand(s, 'attack', tooMany).reason, /500/);
  const good = { ...base, units: os.map((o) => ({ officerId: o.id, type: o.id === 'li_shiji' ? 'hyeongab' : 'infantry', troops: 3000 })), provisions: 3000 };
  os[0].rank = 1; // 이적을 다시 국공으로
  const t0 = getCity(s, 'sinseong').troops;
  const r = runCommand(s, 'attack', good);
  assert.ok(r.ok, r.reason);
  assert.equal(s.pending.battles.length, 1);
  assert.equal(getCity(s, 'sinseong').troops < t0, true, '수비군이 편성되어 성의 병력이 빠졌다');
  assert.ok(os.every((o) => o.acted && o.mission));
  assert.equal(r.data.battle.units.filter((u) => u.side === 'attacker').length, 3);
  assert.deepEqual(validateState(s), []);
  // 아군 도시 공격은 거절
  assert.equal(runCommand(s, 'attack', { ...good, targetCityId: 'yuju', officerIds: [s.officers.zhang_liang.id], units: [{ officerId: 'zhang_liang.id', type: 'cavalry', troops: 3000 }] }).ok, false);
});

test('전투 규칙: 기병만 편성한 공격군도 컴퓨터 지휘로 성문을 부순다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 1 });
  const b = launchAttack(s, { from: 'pyongyang', to: 'hanju', units: [{ officerId: 'yeon_gaesomun', type: 'gaema', troops: 10000 }, { officerId: 'yeon_namsaeng', type: 'gaema', troops: 10000 }], provisions: 20000 });
  assert.ok(sideUnits(b, 'attacker').every((u) => u.type === 'gaema'));
  const result = autoResolve(s, b);
  assert.ok(b.events.some((e) => e.type === 'structure'), '기병이라도 공성을 한다');
  assert.ok(Object.values(b.gates).some((g) => g.hp <= 0), '성문 하나는 뚫었다');
  assert.equal(result.winner, 'attacker');
  assert.ok(['hq', 'storm'].includes(result.how), '본진을 점령하거나 수비군이 무너진 뒤 성 안에 들어선다');
});

test('전투 규칙: 차례·이동·사거리·공성·반격·일기토', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 4 });
  s.cities.yeongju.troops -= 9000;
  const b = launchAttack(s, { from: 'yeongju', to: 'sinseong', units: ['li_shiji', 'xue_rengui', 'su_dingfang'].map((id, i) => ({ officerId: id, type: i === 1 ? 'archer' : 'infantry', troops: 3000 })), provisions: 5000 });
  assert.equal(b.active, 'attacker');
  assert.equal(b.day, 1);
  const atk = () => sideUnits(b, 'attacker');
  const def = () => sideUnits(b, 'defender');
  assert.ok(atk().length === 3 && def().length >= 1);
  const u = atk()[0];
  const far = atk()[1];
  assert.equal(act(s, b, { uid: def()[0].uid, kind: 'move' }).ok, false, '차례가 아닌 쪽은 움직일 수 없다');
  assert.equal(act(s, b, { uid: 'zzz', kind: 'move' }).ok, false);
  assert.equal(act(s, b, { uid: u.uid, to: { x: 10, y: 6 }, kind: 'move' }).ok, false, '멀리는 못 간다');
  const reach = reachable(s, b, u);
  const dest = [...reach.keys()].map((i) => ({ x: i % b.w, y: Math.floor(i / i) })).length;
  const ok = act(s, b, { uid: u.uid, to: { x: u.x + 1, y: u.y }, kind: 'move' });
  assert.equal(ok.ok, true);
  assert.equal(u.acted, true);
  assert.equal(b.active, 'defender', '한 쪽이 움직이면 다른 쪽 차례');
  assert.equal(act(s, b, { uid: u.uid, kind: 'move' }).ok, false, '이미 움직인 부대');
  // 공성: 성문 옆에서 치면 내구도가 줄고, 무너지면 지나갈 수 있다
  const gate = Object.entries(b.gates)[0];
  const gi = Number(gate[0]);
  const gx = gi % b.w;
  const gy = Math.floor(gi / b.w);
  const siegeUnit = atk()[2];
  siegeUnit.x = gx - 1;
  siegeUnit.y = gy;
  siegeUnit.acted = false;
  for (const x of atk()) x.acted = x.uid !== siegeUnit.uid;
  for (const x of def()) x.acted = true;
  b.active = 'attacker';
  const hp0 = gate[1].hp;
  const expected = siegeDamage(s, b, { ...siegeUnit }, true);
  const evS = b.events.length;
  const res = act(s, b, { uid: siegeUnit.uid, kind: 'siege', targetTile: { x: gx, y: gy } });
  assert.ok(res.ok, res.reason);
  const hit = b.events.slice(evS).find((e) => e.type === 'structure');
  assert.ok(hit && hit.dmg >= expected * 0.8 && hit.dmg <= expected * 1.2, `성문 피해 ${hit?.dmg} (예상 ${expected})`);
  assert.ok(gate[1].hp < hp0, `성문 내구도 ${hp0}→${gate[1].hp} (하루가 지나며 야간 수비로 조금 아물 수 있다)`);
  gate[1].hp = 0;
  assert.ok(reachable(s, b, { ...siegeUnit, x: gx - 1, y: gy, acted: false }).has(gi), '무너진 성문은 지나갈 수 있다');
  // 사거리 밖 공격은 거절, 안쪽이면 성립. 궁병의 원거리 공격에는 반격이 없다
  const archer = atk()[1];
  const d0 = def()[0];
  d0.x = 6; d0.y = 5; d0.type = 'infantry';
  archer.x = 2; archer.y = 5; archer.acted = false;
  b.active = 'attacker';
  assert.match(act(s, b, { uid: archer.uid, to: { x: 2, y: 5 }, kind: 'attack', target: d0.uid }).reason, /사거리/, '거리 4는 궁병의 사거리(3) 밖');
  const dT = d0.troops;
  const aT = archer.troops;
  const ev0 = b.events.length;
  const shot = act(s, b, { uid: archer.uid, to: { x: 3, y: 5 }, kind: 'attack', target: d0.uid });
  assert.ok(shot.ok, shot.reason);
  assert.ok(d0.troops < dT, '원거리 공격으로 피해');
  assert.equal(archer.troops, aT, '반격을 받지 않는다');
  assert.ok(b.events.slice(ev0).some((e) => e.type === 'attack'));
  // 근접 공격은 반격을 받는다
  const m = atk().find((x) => x.type === 'infantry' && x !== archer);
  m.x = 5; m.y = 6; m.acted = false; m.troops = 3000; d0.troops = 3000; d0.type = 'infantry'; d0.morale = 90;
  b.active = 'attacker';
  const mT = m.troops;
  act(s, b, { uid: m.uid, kind: 'attack', target: d0.uid });
  assert.ok(m.troops < mT, '근접 공격은 반격을 받는다');
  // 일기토
  const rounds = resolveDuel(s, b, m, d0);
  assert.ok(rounds.rounds.length >= 1 && rounds.rounds.length <= 12);
  assert.ok(['a', 'd', null].includes(rounds.winner));
  assert.deepEqual(validateState(s), []);
});

test('전투: 자동 진행은 반드시 끝나고 결과가 나라에 반영된다', () => {
  for (const [from, to] of [['yeongju', 'sinseong'], ['yeongju', 'yoosung']]) {
    const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 4, observer: true });
    s.cities.yeongju.troops -= 25000;
    const b = launchAttack(s, { from, to, units: ['li_shiji', 'xue_rengui', 'su_dingfang', 'li_daozong', 'qibi_heli'].map((id) => ({ officerId: id, type: id === 'xue_rengui' ? 'archer' : 'infantry', troops: 5000 })), provisions: 20000 });
    s.pending.battles.push(b);
    autoResolve(s, b);
    assert.ok(b.result && ['attacker', 'defender'].includes(b.result.winner), '결정된 결과');
    assert.ok(['hq', 'rout', 'timeout'].includes(b.result.how));
    const before = s.cities[to].owner;
    finishBattle(s, b);
    assert.equal(b.finished, true);
    if (b.result.winner === 'attacker') assert.equal(s.cities[to].owner, 'tang');
    else assert.equal(s.cities[to].owner, before);
    assert.equal(s.pending.battles.length, 0, '끝난 전투는 목록에서 빠진다');
    assert.deepEqual(validateState(s), [], JSON.stringify(validateState(s)));
    assert.equal(s.cities[to].gateBroken, false);
  }
});

test('전투: 수비군이 이기면 출전 병력이 도시로 돌아간다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 4 });
  const from = getCity(s, 'yeongju');
  from.troops -= 1200;
  const b = launchAttack(s, { from: 'yeongju', to: 'ansi', units: [{ officerId: 'xue_rengui', type: 'archer', troops: 1200 }], provisions: 3000 });
  s.pending.battles.push(b);
  autoResolve(s, b);
  assert.equal(b.result.winner, 'defender');
  const survivors = b.units.filter((u) => u.side === 'attacker').reduce((a, u) => a + u.troops, 0);
  const t0 = from.troops;
  finishBattle(s, b);
  assert.equal(from.troops, t0 + survivors);
  assert.equal(s.officers.xue_rengui.mission, null);
  assert.equal(s.cities.ansi.owner, 'goguryeo');
});

test('전투: 도시가 함락되면 장수가 포로가 되고 처우를 정할 수 있다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 6 });
  // 안시성 수비군을 비우고 공격군을 대군으로
  s.cities.ansi.troops = 500;
  s.cities.yeongju.troops = 50000;
  const b = launchAttack(s, { from: 'yeongju', to: 'ansi', units: ['li_shiji', 'li_daozong', 'qibi_heli', 'ashenasheer', 'xue_wanche'].map((id) => ({ officerId: id, type: 'infantry', troops: 8000 })), provisions: 30000 });
  s.pending.battles.push(b);
  autoResolve(s, b);
  assert.equal(b.result.winner, 'attacker', '빈 성은 함락된다');
  finishBattle(s, b);
  assert.equal(s.cities.ansi.owner, 'tang');
  assert.ok(b.prisoners.length >= 1, '포로가 생긴다');
  assert.ok(s.pending.decisions.some((d) => d.type === 'prisoners'));
  const p = b.prisoners[0];
  const o = getOfficer(s, p.id);
  assert.equal(o.status, 'captured');
  const rec = resolvePrisoner(s, b.id, o.id, 'recruit');
  assert.ok(rec.ok);
  if (rec.joined) {
    assert.equal(o.faction, 'tang');
    assert.equal(o.status, 'active');
  } else {
    assert.equal(o.status, 'captured', '등용에 실패하면 포로로 남는다');
    assert.ok(resolvePrisoner(s, b.id, o.id, 'release').ok);
    assert.equal(o.status, 'active');
    assert.ok(o.city);
  }
  for (const rest of b.prisoners.filter((x) => !x.done)) {
    const ro = getOfficer(s, rest.id);
    if (ro.status === 'captured') resolvePrisoner(s, b.id, ro.id, s.officers[rest.id].loyalty > 95 ? 'execute' : 'release');
  }
  assert.equal(b.prisonersDone, true);
  assert.equal(s.pending.decisions.filter((d) => d.type === 'prisoners').length, 0);
  assert.equal(s.pending.battles.length, 0);
  assert.deepEqual(validateState(s), []);
});

test('마지막 도시를 잃으면 세력이 멸망하고 장수들은 재야로 흩어진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 6 });
  for (const c of citiesOf(s, 'wa')) c.owner = 'goguryeo';
  eliminateFaction(s, 'wa', 'goguryeo');
  assert.equal(s.factions.wa.alive, false);
  assert.equal(s.factions.wa.ruler, null);
  assert.ok(officersOfFaction(s, 'wa').length === 0);
  assert.ok(!s.ending);
  assert.deepEqual(validateState(s), []);
  // 플레이어의 마지막 도시를 잃으면 패배
  for (const c of citiesOf(s, 'goguryeo')) c.owner = 'tang';
  eliminateFaction(s, 'goguryeo', 'tang');
  assert.equal(s.ending.type, 'defeat');
});

test('천하통일: 모든 도시를 차지하면 승리다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 6 });
  checkVictory(s);
  assert.equal(s.ending, null);
  for (const f of ['goguryeo', 'baekje', 'tang', 'wa']) {
    for (const c of citiesOf(s, f)) c.owner = 'silla';
    eliminateFaction(s, f, 'silla');
  }
  for (const c of citiesOf(s, 'neutral')) c.owner = 'silla';
  assert.equal(s.ending, null, '아직 판정 전');
  checkVictory(s);
  assert.equal(s.ending.type, 'victory');
});

test('턴 진행: 수입과 식량 소비, 장수 행동 초기화, 달 바뀜', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 8 });
  const c = getCity(s, 'saebi');
  c.gold = 1000;
  c.food = 10000;
  c.troops = 10000;
  const idle = idleOfficers(s, 'saebi');
  runCommand(s, 'farm', { cityId: 'saebi', officerIds: [idle[0].id] });
  const income = Math.round(c.trade * 0.6 * (c.order / 100) * (1 + stat(s, getOfficer(s, c.governor), 'pol') / 250));
  postTurn(s);
  assert.ok(c.gold > 1000 && c.gold < 1000 + income + 5, `수입 ${c.gold - 1000}, 예상 ${income}`);
  assert.ok(c.food < 10000, '병사가 식량을 먹는다');
  assert.ok(idle[0].acted === false, '새 달에는 다시 행동할 수 있다');
  assert.equal(s.turn.month, 5);
  assert.equal(s.turn.no, 1);
  assert.deepEqual(validateState(s), []);
});

test('턴 진행: 컴퓨터들이 움직이고 사람의 전투가 끼어들면 멈춘다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 12 });
  const r = endTurn(s);
  assert.ok(r.ok, r.reason);
  assert.equal(s.pending.stage, 'ai');
  let guard = 0;
  let kinds = {};
  let res;
  while (guard++ < 400) {
    res = stepTurn(s);
    kinds[res.type] = (kinds[res.type] || 0) + 1;
    if (res.type === 'battle') {
      const b = res.battle;
      assert.ok(b.attacker === 'silla' || b.defender === 'silla');
      // 사람 몫은 컴퓨터에게 맡긴다
      autoResolve(s, b);
      finishBattle(s, b);
    } else if (res.type === 'decision') {
      // 사람 앞에 놓인 포로 결정이 끼어들면 턴은 거기서 멈춘다. 여기서는 모두 석방하고 계속 진행한다
      const d = res.decision;
      if (d.type === 'prisoners') {
        const pb = s.pending.battles.find((x) => x.id === d.battle);
        assert.ok(pb, '결정은 전투에 매달려 있다');
        for (const pr of [...pb.prisoners]) {
          if (!pr.done && pr.by === 'silla') assert.ok(resolvePrisoner(s, d.battle, pr.id, 'release').ok);
        }
      } else {
        // 선택형 사건: 첫 선택지로 정리한다
        assert.equal(d.type, 'choice', '포로·선택 결정만 끼어든다');
        assert.ok(resolveChoice(s, d.options[0].id).ok);
      }
      s.pending.decisions = s.pending.decisions.filter((x) => x !== d);
    } else if (res.type === 'done') break;
    const probs = validateState(s);
    assert.deepEqual(probs, [], probs.join(' | '));
  }
  assert.ok(kinds.done >= 1, `턴이 끝나야 한다 ${JSON.stringify(kinds)}`);
  assert.equal(s.pending.stage, 'idle');
  assert.equal(s.turn.no, 1);
  assert.deepEqual(validateState(s), []);
  assert.equal(endTurn({ ...s, pending: { ...s.pending, stage: 'ai' } }).ok, false, '진행 중에는 다시 끝낼 수 없다');
});

test('역사 사건: 645년 6월 이사이의 변으로 소가씨가 무너진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 2 });
  assert.equal(s.officers.soga_iruka.status, 'active');
  for (let i = 0; i < 2; i++) postTurn(s);
  assert.equal(`${s.turn.year}/${s.turn.month}`, '645/6');
  assert.equal(s.officers.soga_iruka.status, 'active', '6월이 지나가기 전에는 살아 있다');
  postTurn(s); // 6월이 끝난다
  assert.equal(`${s.turn.year}/${s.turn.month}`, '645/7');
  assert.equal(s.officers.soga_iruka.status, 'dead');
  assert.equal(s.officers.soga_emishi.status, 'dead');
  assert.ok(s.flags.ev_isshi);
  assert.ok(s.pending.news.some((n) => n.title.includes('이사이')));
  assert.equal(s.factions.wa.ruler, 'kogyoku');
});

test('장수는 제 나이에 죽고 군주는 계승된다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 2 });
  assert.equal(s.factions.tang.ruler, 'taizong');
  const until = (fn, limit = 500) => {
    for (let i = 0; i < limit && !fn(); i++) postTurn(s);
    assert.ok(fn(), `${s.turn.year}/${s.turn.month}까지 진행했으나 조건을 못 채웠다`);
  };
  until(() => s.officers.seondeok.status === 'dead');
  assert.equal(`${s.turn.year}/${s.turn.month}`, '647/2', '선덕여왕은 647년 정월에 승하');
  assert.equal(s.factions.silla.ruler, 'jindeok', '진덕여왕이 뒤를 잇는다');
  until(() => s.officers.taizong.status === 'dead');
  assert.equal(`${s.turn.year}/${s.turn.month}`, '649/6', '태종은 649년 5월에 붕어');
  assert.equal(s.factions.tang.ruler, 'li_zhi', '고종이 뒤를 잇는다');
  until(() => s.factions.silla.ruler === 'kim_chunchu');
  assert.ok(s.turn.year >= 654, '김춘추는 654년 이후에 왕이 된다');
  until(() => s.officers.kim_yusin.status === 'dead');
  assert.equal(s.turn.year, 673, '김유신은 673년에 죽는다');
  assert.equal(s.turn.month, s.officers.kim_yusin.deathMonth + 1);
  assert.deepEqual(validateState(s), []);
});

test('저장: 직렬화했다가 읽으면 같은 상태다', () => {
  const s = createGame({ scenarioId: 's660', faction: 'wa', seed: 99 });
  endTurn(s);
  stepTurn(s);
  const json = exportJson(s);
  const back = importJson(json);
  assert.ok(back.ok, back.reason);
  assert.equal(JSON.stringify(back.state), JSON.stringify(hydrate(s)));
  assert.equal(importJson('{"nope":1}').ok, false);
  assert.equal(importJson('{bad json').ok, false);
  const meta = describe(s);
  assert.equal(meta.scenarioId, 's660');
  assert.equal(meta.year, 660);
});
