import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, getCity, getOfficer, citiesOf, makeAlliance } from '../src/engine/state.js';
import { postTurn } from '../src/engine/turn.js';
import { launchAttack, autoResolve, finishBattle } from '../src/engine/war.js';
import { hydrate, exportJson, importJson } from '../src/engine/save.js';
import { OBJECTIVES } from '../src/data/objectives.js';
import { CITIES } from '../src/data/cities.js';
import { ITEMS } from '../src/data/items.js';
import { FACTION_IDS, PLAYABLE_FACTIONS } from '../src/data/factions.js';
import {
  objectiveList, objectiveProgress, objectiveDetail, currentObjective, checkObjectives, rewardText, objectiveState,
} from '../src/engine/objectives.js';

const combos = () => ['s645', 's660'].flatMap((sc) => PLAYABLE_FACTIONS.map((f) => ({ sc, f })));

// ───────────────────────── 데이터 ─────────────────────────
test('세 대업: 시나리오마다 플레이할 수 있는 나라마다 세 단계가 있고, 조건과 보상이 바르다', () => {
  assert.deepEqual(Object.keys(OBJECTIVES).sort(), ['s645', 's660']);
  for (const { sc, f } of combos()) {
    const list = OBJECTIVES[sc][f];
    assert.ok(list, `${sc}/${f}의 대업이 있다`);
    assert.equal(list.length, 3, `${sc}/${f}는 세 단계`);
    const ids = new Set();
    const walk = (cond) => {
      assert.ok(['own', 'cities', 'defense', 'alliance', 'take', 'capital', 'any'].includes(cond.type), `알 수 없는 조건 ${cond.type}`);
      for (const id of cond.cities || []) assert.ok(CITIES[id], `${sc}/${f}: 없는 성 ${id}`);
      if (cond.type === 'alliance' || cond.type === 'take') assert.ok(FACTION_IDS.includes(cond.with || cond.from), '상대가 실제 나라다');
      if (cond.type === 'capital') assert.ok(['gold', 'food', 'pop', 'troops'].includes(cond.stat));
      for (const sub of cond.of || []) walk(sub);
    };
    for (const o of list) {
      assert.ok(o.id && !ids.has(o.id), `대업 id가 유일하다 ${o.id}`);
      ids.add(o.id);
      assert.ok(o.title && o.text.length >= 30, `${o.id}의 제목과 사연`);
      walk(o.cond);
      assert.ok(rewardText(o.reward).length > 0, `${o.id}의 보상`);
      if (o.reward.item) assert.ok(ITEMS[o.reward.item], `${o.id}: 없는 물건 ${o.reward.item}`);
    }
  }
  // 나라마다 첫 대업의 제목이 다르다 (모두에게 같은 목표를 주지 않는다)
  const titles = combos().map(({ sc, f }) => OBJECTIVES[sc][f][0].title + OBJECTIVES[sc][f][1].title);
  assert.equal(new Set(titles).size, titles.length);
});

test('어느 시나리오·나라로 시작해도 첫 대업은 아직 이루어져 있지 않다', () => {
  for (const { sc, f } of combos()) {
    const s = createGame({ scenarioId: sc, faction: f, seed: 1 });
    const cur = currentObjective(s);
    assert.ok(cur, `${sc}/${f}의 첫 대업`);
    assert.equal(cur.done, false, `${sc}/${f}: ${cur.def.title}이(가) 시작부터 이루어져 있다 (${cur.cur}/${cur.max})`);
    assert.equal(cur.index, 0);
    assert.equal(cur.total, 3);
    assert.equal(objectiveList(s).length, 3);
    assert.ok(objectiveDetail(s, cur.def.cond).length > 0, '조건을 풀어 쓴 설명이 있다');
    assert.deepEqual(validateState(s), []);
  }
  // 컴퓨터끼리의 세계에는 대업이 없다
  const o = createGame({ scenarioId: 's645', observer: true, seed: 1 });
  assert.equal(objectiveList(o).length, 0);
  assert.equal(checkObjectives(o), null);
});

// ───────────────────────── 조건 ─────────────────────────
test('조건: 성을 가진다 · 성의 수 · 방비 · 동맹 · 빼앗기 · 수도 · 가운데 하나', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  assert.deepEqual(objectiveProgress(s, { type: 'own', cities: ['hanju', 'daeya', 'geumseong'] }), [2, 3, '성']);
  assert.deepEqual(objectiveProgress(s, { type: 'cities', need: 5 }), [5, 5, '성']);
  assert.deepEqual(objectiveProgress(s, { type: 'cities', need: 20 }), [9, 20, '성']); // 신라는 아홉 성으로 시작한다
  getCity(s, 'hanju').defense = 400;
  assert.deepEqual(objectiveProgress(s, { type: 'defense', cities: ['hanju', 'geumseong', 'daeya'], need: 450 }), [1, 3, '성'], '남의 성은 세지 않는다');
  assert.deepEqual(objectiveProgress(s, { type: 'alliance', with: 'tang' }), [0, 1, '']);
  makeAlliance(s, 'silla', 'tang', 120);
  assert.deepEqual(objectiveProgress(s, { type: 'alliance', with: 'tang' }), [1, 1, '']);
  assert.deepEqual(objectiveProgress(s, { type: 'take', from: 'baekje', need: 2 }), [0, 2, '성']);
  getCity(s, 'daeya').owner = 'silla';
  assert.deepEqual(objectiveProgress(s, { type: 'take', from: 'baekje', need: 2 }), [1, 2, '성']);
  const gold = getCity(s, 'geumseong').gold;
  const cap = objectiveProgress(s, { type: 'capital', stat: 'gold', need: gold + 1000 });
  assert.equal(cap[0], gold);
  assert.equal(cap[2], '금');
  assert.deepEqual(objectiveProgress(s, { type: 'any', of: [{ type: 'alliance', with: 'tang' }, { type: 'take', from: 'baekje', need: 5 }] }), [1, 1, ''], '가운데 하나만 채우면 채운 것이다');
  assert.ok(objectiveDetail(s, { type: 'defense', cities: ['hanju'], need: 500 })[0].includes('400/500'));
});

// ───────────────────────── 달성과 보상 ─────────────────────────
test('대업을 이루면 보상을 주고 결과 팝업·천하 소식·사기에 남고, 두 번 주지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  const ruler = getOfficer(s, s.factions.silla.ruler);
  const gold0 = citiesOf(s, 'silla').reduce((n, c) => n + c.gold, 0);
  const food0 = citiesOf(s, 'silla').reduce((n, c) => n + c.food, 0);
  makeAlliance(s, 'silla', 'tang', 120);
  const got = checkObjectives(s);
  assert.ok(got, '나당 동맹을 맺자 첫 대업이 이루어진다');
  assert.equal(got.def.id, 's45a');
  assert.deepEqual(objectiveState(s).done.map((d) => d.id), ['s45a']);
  assert.equal(objectiveState(s).done[0].year, s.turn.year);
  assert.equal(objectiveState(s).stage, 1);
  // 보상: 금 600 · 식량 3,000 · 모든 장수 충성 +3
  assert.equal(citiesOf(s, 'silla').reduce((n, c) => n + c.gold, 0), gold0 + 600);
  assert.equal(citiesOf(s, 'silla').reduce((n, c) => n + c.food, 0), food0 + 3000);
  assert.equal(ruler.loyalty, 100, '충성 100인 군주는 100을 넘지 않는다');
  assert.ok(s.pending.results.some((r) => r.cmdId === 'objective' && r.title === '나당 동맹'), '결과 팝업 한 장');
  assert.ok(s.pending.news.some((n) => n.title.includes('나당 동맹')), '천하 소식');
  assert.ok(s.log.some((l) => l.text.includes('대업 달성 「나당 동맹」')), '사기');
  assert.equal(currentObjective(s).def.id, 's45b', '다음 대업이 열린다');
  assert.equal(checkObjectives(s), null, '이미 이룬 대업은 다시 이루어지지 않는다');
  assert.equal(s.pending.results.filter((r) => r.cmdId === 'objective').length, 1);
  assert.deepEqual(validateState(s), []);
  // 보상의 물건은 군주에게 간다
  getCity(s, 'daeya').owner = 'silla';
  getCity(s, 'hanju').owner = 'silla';
  assert.ok(checkObjectives(s));
  assert.equal(objectiveState(s).stage, 2);
  assert.ok(ruler.items.includes('hyeop'), '칠척검을 군주가 받는다');
  assert.ok(s.pending.results.at(-1).msgs.some((m) => m.includes('다음 대업')));
});

test('세 대업을 다 이루면 남은 대업이 없다. 한꺼번에 채워도 한 번에 다 처리된다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 2 });
  // 영주·평주·정주·유주·제주사·밀주(6) + 고구려 열 성 + 백제 일곱 성 + 신라 여덟 성 + 왜 네 성 = 35성
  for (const c of Object.values(s.cities)) if (c.id !== 'ansi') c.owner = 'tang';
  // ansi(고구려)만 남겨 두었으니 take 2성, any, 20성이 한 번에 채워진다
  const got = checkObjectives(s);
  assert.ok(got);
  assert.equal(objectiveState(s).done.length, 3);
  assert.equal(objectiveState(s).stage, 3);
  assert.equal(currentObjective(s), null);
  assert.equal(s.pending.results.filter((r) => r.cmdId === 'objective').length, 3);
  assert.ok(s.pending.results.at(-1).msgs.at(-1).includes('세 대업을 모두 이루었다'));
  assert.equal(checkObjectives(s), null);
});

test('성을 함락해 채워지는 대업은 그 전투가 끝나자마자 보상한다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 2 });
  assert.equal(currentObjective(s).def.id, 'b45a');
  assert.equal(currentObjective(s).cur, 1, '대야성은 이미 백제의 것, 대가야가 남았다');
  const from = getCity(s, 'geuyeol');
  from.troops += 40000;
  from.food += 30000;
  const units = [{ officerId: 'gwilsil_boksin', type: 'infantry', troops: 20000 }];
  from.troops -= 20000;
  from.food -= 20000;
  const b = launchAttack(s, { from: 'geuyeol', to: 'daegaya', units, provisions: 20000 });
  s.pending.battles.push(b);
  autoResolve(s, b);
  finishBattle(s, b);
  assert.equal(getCity(s, 'daegaya').owner, 'baekje');
  assert.deepEqual(objectiveState(s).done.map((d) => d.id), ['b45a'], '함락과 함께 첫 대업이 이루어진다');
  assert.equal(currentObjective(s).def.id, 'b45b');
});

test('전투 밖에서 채워지는 대업(방비·국고)은 달이 바뀔 때 재어진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 2 });
  assert.equal(currentObjective(s).def.id, 'g45a');
  assert.ok(currentObjective(s).cur < 3);
  for (const id of ['sinseong', 'baekam', 'bisa']) getCity(s, id).defense = 700;
  assert.equal(objectiveState(s).done.length, 0, '달이 바뀌기 전에는 아직');
  postTurn(s);
  assert.deepEqual(objectiveState(s).done.map((d) => d.id), ['g45a']);
  assert.ok(getOfficer(s, s.factions.goguryeo.ruler).items.includes('yukto'), '육도를 군주가 받는다');
});

test('대업 진행은 저장본에 남고, 옛 저장본에는 빈 진행이 채워진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  makeAlliance(s, 'silla', 'tang', 120);
  checkObjectives(s);
  const back = importJson(exportJson(s)).state;
  assert.deepEqual(objectiveState(back).done.map((d) => d.id), ['s45a']);
  assert.equal(objectiveState(back).stage, 1);
  const old = JSON.parse(exportJson(s));
  delete old.state.objectives;
  assert.deepEqual(objectiveState(hydrate(old.state)), { stage: 0, done: [] });
});
