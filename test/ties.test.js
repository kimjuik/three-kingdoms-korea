import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, validateState, getCity, getOfficer, idleOfficers, citiesOf } from '../src/engine/state.js';
import { giveOrder } from '../src/engine/orders.js';
import { endTurn, naturalDeath } from '../src/engine/turn.js';
import { runEvents, resolveChoice, choiceOptions } from '../src/engine/events.js';
import { launchAttack, calcDamage, sideUnits, setupBattle } from '../src/engine/war.js';
import {
  tiesOf, tieBetween, addTie, breakTie, tieWork, tieWorkLabel, tieAttackMul, tieRestless, tieMonthly, onTieDeath,
} from '../src/engine/ties.js';
import { TIES, TIE_KINDS } from '../src/data/ties.js';
import { OFFICERS } from '../src/data/officers.js';
import { exportJson, importJson, hydrate } from '../src/engine/save.js';

const both = (s, aId, bId) => {
  const a = getOfficer(s, aId);
  const b = getOfficer(s, bId);
  if (!a || !b) return null;
  a.acted = false; b.acted = false;
  a.injury = 0; b.injury = 0;
  return [a, b];
};
/** 사건 하나를 찾아 그 앞에 놓인 다른 결정을 먼저 처리한다 */
function reach(s, id) {
  for (let i = 0; i < 5 && s.pending.decisions[0]?.id !== id; i++) {
    const first = s.pending.decisions[0];
    const oid = choiceOptions(s, first).find((o) => !o.disabled)?.id;
    assert.ok(oid, `앞선 결정 ${first.id}을(를) 처리할 선택지`);
    assert.ok(resolveChoice(s, oid).ok);
  }
  return s.pending.decisions[0];
}

// ───────────────────────── 데이터 ─────────────────────────
test('인물 관계 데이터: 두 사람은 실존 장수이고 종류와 사연이 있다. 짝은 한 번씩만', () => {
  const pairs = new Set();
  const worlds = ['s645', 's660'].map((sc) => createGame({ scenarioId: sc, observer: true, seed: 1 }));
  for (const t of TIES) {
    assert.ok(TIE_KINDS[t.kind], `${t.a}·${t.b}: 알 수 없는 종류 ${t.kind}`);
    assert.ok(OFFICERS[t.a] && OFFICERS[t.b], `${t.a}·${t.b}: 실존 장수`);
    assert.notEqual(t.a, t.b);
    const key = [t.a, t.b].sort().join('|');
    assert.ok(!pairs.has(key), `${key} 인연이 두 번`);
    pairs.add(key);
    assert.ok(t.text.length >= 20, `${key}의 사연`);
    assert.ok(worlds.some((s) => s.officers[t.a] && s.officers[t.b]), `${key}: 두 사람이 함께 있는 시나리오가 있다`);
    if (t.from) assert.ok(t.from >= 645 && t.from <= 666, `${key}: 시작 해`);
  }
  for (const k of ['pact', 'inlaw', 'sworn', 'grace', 'rival', 'feud']) assert.ok(TIE_KINDS[k]);
});

test('인연은 두 사람이 세상에 있고 그 해가 되어야 한다', () => {
  const s45 = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  assert.equal(tieBetween(s45, 'kim_chunchu', 'kim_yusin'), null, '사돈은 648년부터');
  assert.equal(tieBetween(s45, 'kim_chunchu', 'alcheon').id, 'grace');
  assert.equal(tieBetween(s45, 'alcheon', 'kim_chunchu').other.id, 'kim_chunchu', '순서는 상관없다');
  assert.equal(tieBetween(s45, 'yeon_namsaeng', 'yeon_namgeon'), null, '645년에는 형제가 세상에 없다');
  assert.equal(tiesOf(s45, getOfficer(s45, 'alcheon')).length, 1);
  s45.turn.year = 648;
  assert.equal(tieBetween(s45, 'kim_chunchu', 'kim_yusin').id, 'inlaw');
  const s60 = createGame({ scenarioId: 's660', faction: 'goguryeo', seed: 2 });
  assert.equal(tieBetween(s60, 'yeon_namsaeng', 'yeon_namgeon'), null, '666년까지는 아직');
  s60.turn.year = 666;
  assert.equal(tieBetween(s60, 'yeon_namsaeng', 'yeon_namgeon').id, 'feud');
  // 660년의 알천은 이미 죽었다. 인연 자체는 남아 열전에 적히지만 효과는 없다
  const gone = tieBetween(s60, 'kim_chunchu', 'alcheon');
  assert.equal(gone.other.status, 'dead');
  const chun60 = getOfficer(s60, 'kim_chunchu');
  getOfficer(s60, 'alcheon').city = chun60.city;
  const withDead = tieWork(s60, chun60);
  getOfficer(s60, 'alcheon').city = null;
  assert.equal(tieWork(s60, chun60), withDead, '죽은 은인은 일을 돕지 않는다');
  assert.equal(tiesOf(s60, chun60).filter((t) => t.sign > 0 && t.other.status === 'active' && t.other.city === chun60.city).every((t) => t.other.id !== 'alcheon'), true);
  assert.equal(tieBetween(s60, 'kim_chunchu', 'kim_yusin').name, '사돈');
});

// ───────────────────────── 함께 일하기 ─────────────────────────
test('같은 성에 있는 벗은 일을 돕고(+10%) 원수는 방해한다(−8%) — 개발·훈련·순찰의 성과에 스민다', () => {
  const run = (faction, cmdId, cityId, aId, bId, together) => {
    const s = createGame({ scenarioId: 's645', faction, seed: 9 });
    const [a, b] = both(s, aId, bId);
    const other = citiesOf(s, faction).find((c) => c.id !== cityId);
    b.city = together ? cityId : other.id;
    a.city = cityId;
    // 이 장수의 다른 인연은 모두 다른 성으로 보내어 이 한 쌍의 효과만 잰다
    for (const { other: mate } of tiesOf(s, a)) {
      if (mate.id !== b.id && mate.status === 'active' && mate.faction === faction && mate.city === cityId) mate.city = other.id;
    }
    assert.ok(idleOfficers(s, cityId).includes(a), `${a.name}이(가) ${cityId}에서 쉬고 있다`);
    const key = cmdId === 'farm' ? 'agri' : cmdId === 'train' ? 'training' : 'order';
    assert.ok(giveOrder(s, cmdId, { cityId, officerIds: [a.id] }).ok);
    const before = getCity(s, cityId)[key];
    assert.ok(endTurn(s).ok);
    const r = s.pending.results[0];
    assert.equal(r.cmdId, cmdId);
    return { s, gain: getCity(s, cityId)[key] - before, a, b };
  };
  const helped = run('silla', 'farm', 'geumseong', 'kim_chunchu', 'alcheon', true);
  const alone = run('silla', 'farm', 'geumseong', 'kim_chunchu', 'alcheon', false);
  assert.ok(helped.gain > alone.gain, `벗과 함께 ${helped.gain} > 혼자 ${alone.gain}`);
  assert.ok(Math.abs(helped.gain / alone.gain - 1.1) < 0.06, `배율 ${helped.gain / alone.gain}`);
  assert.equal(tieWork(helped.s, helped.a), 1.1);
  assert.equal(tieWork(alone.s, alone.a), 1);
  assert.equal(tieWorkLabel(helped.s, helped.a), '인연 +10%');
  assert.equal(tieWorkLabel(alone.s, alone.a), '');

  const capital = getOfficer(createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 9 }), 'yeon_gaesomun').city;
  const hindered = run('goguryeo', 'train', capital, 'yeon_gaesomun', 'yang_manchun', true);
  const sole = run('goguryeo', 'train', capital, 'yeon_gaesomun', 'yang_manchun', false);
  assert.ok(hindered.gain < sole.gain, `원수와 함께 ${hindered.gain} < 혼자 ${sole.gain}`);
  assert.ok(Math.abs(hindered.gain / sole.gain - 0.92) < 0.06, `배율 ${hindered.gain / sole.gain}`);
  assert.equal(tieWork(hindered.s, hindered.a), 0.92);
  assert.equal(tieWorkLabel(hindered.s, hindered.a), '인연 −8%');
});

test('여러 겹의 인연도 0.85 ~ 1.2를 넘지 않고, 다른 나라의 벗은 일을 돕지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  const [a, b] = both(s, 'kim_chunchu', 'kim_yusin');
  s.turn.year = 648;
  b.city = a.city;
  getOfficer(s, 'alcheon').city = a.city;
  assert.equal(tieWork(s, a), 1.2, '사돈과 은인이 함께 있다');
  for (const id of ['seondeok', 'jindeok', 'munmu']) addTie(s, 'kim_chunchu', id, 'pact');
  for (const id of ['seondeok', 'jindeok', 'munmu']) getOfficer(s, id).city = a.city;
  assert.equal(tieWork(s, a), 1.2, '많아도 1.2까지');
  assert.equal(tiesOf(s, a).filter((t) => t.other.id === 'kim_yusin').length, 1, '사건으로 맺은 인연이 데이터의 인연을 덮는다');
  for (const { other } of tiesOf(s, a)) if (other.id !== a.id) other.faction = 'baekje';
  assert.equal(tieWork(s, a), 1, '다른 나라로 간 벗은 세지 않는다');
  for (const id of ['seondeok', 'jindeok', 'munmu']) addTie(s, 'kim_chunchu', id, 'feud');
  for (const id of ['seondeok', 'jindeok', 'munmu']) { const o = getOfficer(s, id); o.faction = 'silla'; o.city = a.city; }
  assert.equal(tieWork(s, a), 0.85, '원수가 셋이면 0.85까지');
});

// ───────────────────────── 전장 ─────────────────────────
test('전장에서 곁에 있는 벗은 +10% 세게 치고, 원수가 이끄는 부대는 +15% 세게 친다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'tang', seed: 17 });
  getCity(s, 'yeongju').troops += 20000;
  const from = getCity(s, 'yeongju');
  const units = ['li_shiji', 'taizong', 'qibi_heli'].map((id) => ({ officerId: id, type: 'infantry', troops: 5000 }));
  from.troops -= 15000;
  from.food -= 8000;
  const b = launchAttack(s, { from: 'yeongju', to: 'sinseong', units, provisions: 8000 });
  b.kind = 'field';
  setupBattle(s, b);
  const a = sideUnits(b, 'attacker').find((u) => u.officerId === 'li_shiji');
  const mate = sideUnits(b, 'attacker').find((u) => u.officerId === 'taizong');
  const other = sideUnits(b, 'attacker').find((u) => u.officerId === 'qibi_heli');
  const d = sideUnits(b, 'defender')[0];
  d.x = 6; d.y = 6; d.type = 'infantry'; d.troops = 3000;
  a.x = 5; a.y = 6; a.type = 'infantry'; a.troops = 3000;
  // 곁에 아군이 있으면 포위 보너스가 있으니, 같은 자리에 벗이 섰을 때와 벗이 아닌 이가 섰을 때를 비교한다
  other.x = 5; other.y = 5; mate.x = 1; mate.y = 1;
  const plain = calcDamage(s, b, a, d, 1, true);
  assert.equal(tieAttackMul(s, b, a, d), 1, '벗이 멀리 있으면 인연은 스미지 않는다');
  other.x = 1; other.y = 1; mate.x = 5; mate.y = 5;
  const withMate = calcDamage(s, b, a, d, 1, true);
  assert.ok(withMate > plain, `벗과 함께 ${withMate} > ${plain}`);
  assert.ok(Math.abs(withMate / plain - 1.1) < 0.01, `배율 ${withMate / plain}`);
  assert.equal(tieAttackMul(s, b, a, d), 1.1);
  // 상대가 원수라면
  addTie(s, 'li_shiji', d.officerId, 'feud');
  const vsFoe = calcDamage(s, b, a, d, 1, true);
  assert.ok(Math.abs(vsFoe / withMate - 1.15) < 0.01, `원수를 칠 때 ${vsFoe / withMate}`);
  assert.equal(tieAttackMul(s, b, a, d), 1.1 * 1.15);
  breakTie(s, 'li_shiji', d.officerId);
  assert.equal(calcDamage(s, b, a, d, 1, true), withMate, '인연을 끊으면 원래대로');
  assert.equal(tieAttackMul(s, b, a, { ...d, officerId: 'nobody' }), 1.1);
});

// ───────────────────────── 충성과 떠남 ─────────────────────────
test('달이 갈수록 벗과 같은 나라에 있는 장수는 붙들리고, 원수와 같은 성에 있는 장수는 뜻을 의심한다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 5 });
  const [g, m] = both(s, 'yeon_gaesomun', 'yang_manchun');
  m.city = g.city;
  g.loyalty = 60;
  for (let i = 0; i < 40; i++) tieMonthly(s);
  assert.ok(g.loyalty < 60, `40달 뒤 ${g.loyalty}`);
  assert.equal(g.loyalty, 40, '40 아래로는 내려가지 않는다');
  assert.ok(s.log.some((l) => l.text.includes('연개소문이 양만춘과 사이가 나빠 뜻을 의심하기 시작했다') && l.faction === 'goguryeo'), '사람의 나라에서만 기록에 남는다');
  assert.ok(tieRestless(s, g) > 1, '원수가 있는 장수는 떠나고 싶은 마음이 크다');
  const far = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 5 });
  const [g2] = both(far, 'yeon_gaesomun', 'yang_manchun');
  g2.loyalty = 60;
  const away = citiesOf(far, 'goguryeo').find((c) => c.id !== g2.city);
  for (const { sign, other } of tiesOf(far, g2)) if (sign < 0) other.city = away.id;
  for (let i = 0; i < 40; i++) tieMonthly(far);
  assert.equal(g2.loyalty, 60, '다른 성에 있는 원수는 충성을 깎지 않는다');
  assert.ok(tieRestless(far, g2) > 1, '떠나고 싶은 마음은 성이 달라도 남는다');

  const t = createGame({ scenarioId: 's645', faction: 'silla', seed: 5 });
  const [c, al] = both(t, 'kim_chunchu', 'alcheon');
  al.city = c.city;
  c.loyalty = 60;
  for (let i = 0; i < 40; i++) tieMonthly(t);
  assert.ok(c.loyalty > 60, `은인과 함께 ${c.loyalty}`);
  assert.equal(tieRestless(t, c), 1);
});

test('인연이 있던 사람이 죽으면 벗은 통곡하며 충성이 8 떨어지고 같은 성의 사기가 상하고, 원수는 도리어 마음이 풀린다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 5 });
  const [c, al] = both(s, 'kim_chunchu', 'alcheon');
  c.loyalty = 90;
  const home = al.city;
  const morale0 = getCity(s, home).morale;
  al.death = s.turn.year;
  al.deathMonth = s.turn.month;
  naturalDeath(s, al);
  assert.equal(al.status, 'dead');
  assert.equal(c.loyalty, 82);
  assert.equal(getCity(s, home).morale, morale0 - 4);
  assert.ok(s.log.some((l) => l.text === '김춘추가 알천과의 인연을 생각하며 통곡했다. 충성이 8 떨어졌다.' && l.faction === 'silla'));
  assert.equal(tiesOf(s, c).filter((t) => t.other.id === 'alcheon').length, 1, '죽은 이와의 인연은 남아 열전에 적힌다');

  const g = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 5 });
  const [ga, go] = both(g, 'yeon_gaesomun', 'go_yeonsu');
  ga.loyalty = 50;
  go.loyalty = 50;
  naturalDeath(g, go);
  assert.equal(ga.loyalty, 54, '원수의 죽음에 도리어 마음이 풀린다');
  assert.ok(g.log.some((l) => l.text === '연개소문은 고연수의 죽음을 듣고도 눈물을 보이지 않았다.'));
  assert.deepEqual(validateState(g), []);
});

test('인연을 맺은 장수는 죽음의 여파를 직접 부를 수 있고, 다른 나라의 죽음은 마음을 흔들지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 5 });
  const [c, al] = both(s, 'kim_chunchu', 'alcheon');
  al.faction = 'baekje';
  c.loyalty = 90;
  onTieDeath(s, al);
  assert.equal(c.loyalty, 90);
});

// ───────────────────────── 사건 ─────────────────────────
test('김유신의 딸: 신라를 맡으면 648년 3월에 사돈을 맺을지 고른다', () => {
  const mk = () => {
    const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 6 });
    s.turn.year = 648;
    s.turn.month = 3;
    const [c, y] = both(s, 'kim_chunchu', 'kim_yusin');
    c.loyalty = 60;
    y.loyalty = 70;
    return { s, c, y };
  };
  const a = mk();
  const gold = getCity(a.s, 'geumseong').gold;
  runEvents(a.s);
  const d = reach(a.s, 'yusin_pact');
  assert.equal(d?.id, 'yusin_pact');
  const opts = choiceOptions(a.s, d);
  assert.equal(opts.find((o) => o.id === 'accept').disabled, false);
  assert.ok(resolveChoice(a.s, 'accept').ok);
  assert.equal(tieBetween(a.s, 'kim_chunchu', 'kim_yusin').name, '사돈');
  assert.equal(a.c.loyalty, 70);
  assert.equal(a.y.loyalty, 80);
  assert.equal(getCity(a.s, 'geumseong').gold, gold - 200);
  assert.equal(a.s.ties.length, 1);
  a.s.turn.year = 650;
  assert.equal(tiesOf(a.s, a.c).filter((t) => t.other.id === 'kim_yusin').length, 1, '데이터의 인연과 겹쳐 두 번 세지 않는다');
  assert.deepEqual(validateState(a.s), []);

  const b = mk();
  runEvents(b.s);
  assert.equal(reach(b.s, 'yusin_pact')?.id, 'yusin_pact');
  assert.ok(resolveChoice(b.s, 'decline').ok);
  assert.equal(tieBetween(b.s, 'kim_chunchu', 'kim_yusin'), null);
  assert.equal(b.y.loyalty, 64);
  b.s.turn.year = 652;
  assert.equal(tieBetween(b.s, 'kim_chunchu', 'kim_yusin'), null, '거절한 인연은 그 뒤로도 맺어지지 않는다');

  const c = mk();
  getCity(c.s, 'geumseong').gold = 0;
  runEvents(c.s);
  const opt = choiceOptions(c.s, reach(c.s, 'yusin_pact')).find((o) => o.id === 'accept');
  assert.equal(opt.disabled, true);
  assert.match(opt.reason, /금 200/);
});

test('컴퓨터의 신라에서는 648년부터 저절로 사돈이 된다. 다른 나라를 맡으면 사건이 놓이지 않는다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 6 });
  s.turn.year = 648;
  s.turn.month = 3;
  runEvents(s);
  assert.ok(!s.pending.decisions.some((d) => d.id === 'yusin_pact'));
  assert.equal(tieBetween(s, 'kim_chunchu', 'kim_yusin').id, 'inlaw');
});

// ───────────────────────── 저장 ─────────────────────────
test('맺은·끊은 인연은 저장본에 남고, 옛 저장본에는 빈 목록이 채워진다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 2 });
  addTie(s, 'kim_yusin', 'alcheon', 'sworn');
  breakTie(s, 'kim_chunchu', 'alcheon');
  const back = importJson(exportJson(s)).state;
  assert.equal(back.ties.length, 1);
  assert.equal(tieBetween(back, 'kim_yusin', 'alcheon').id, 'sworn');
  assert.equal(tieBetween(back, 'kim_chunchu', 'alcheon'), null);
  const old = JSON.parse(exportJson(s));
  delete old.state.ties;
  assert.deepEqual(hydrate(old.state).ties, []);
  assert.equal(s.ties.length, 1);
});
