import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, getCity, getOfficer, officersOfFaction, stat, citiesOf, neighborsOf } from '../src/engine/state.js';
import { adviserOf, briefingOf } from '../src/engine/briefing.js';
import { CITIES } from '../src/data/cities.js';

const TONES = ['bad', 'warn', 'info', 'good'];

test('모사는 임금을 뺀 신하 가운데 지력이 가장 높은 이. 지켜보기만 할 때는 없다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  const a = adviserOf(s);
  const ruler = s.factions.baekje.ruler;
  const staff = officersOfFaction(s, 'baekje').filter((o) => o.status === 'active' && o.id !== ruler);
  assert.ok(a && a.id !== ruler);
  assert.equal(stat(s, a, 'int'), Math.max(...staff.map((o) => stat(s, o, 'int'))));
  const obs = createGame({ scenarioId: 's645', observer: true, seed: 3 });
  assert.equal(adviserOf(obs), null);
  assert.deepEqual(briefingOf(obs), { adviser: null, lines: [] });
});

test('모사의 아뢸은 이미 볼 수 있는 것 가운데 급한 것부터 최대 네 가지만, 성을 가리키는 말은 모두 내 성', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  const mine = () => citiesOf(s, 'baekje');
  // 형편을 편안하게 들여 놓는다
  for (const c of mine()) { c.food = 1e7; c.gold = 1e6; }
  for (const o of officersOfFaction(s, 'baekje')) if (o.status === 'active') o.loyalty = 90;

  // 식량이 두 달치를 밑도는 성
  const saebi = getCity(s, 'saebi');
  saebi.food = 0;
  let b = briefingOf(s);
  assert.equal(b.adviser, adviserOf(s).id);
  assert.ok(b.lines.some((l) => l.tone === 'bad' && l.text.startsWith('사비의 식량') && l.cityId === 'saebi'), b.lines.map((l) => l.text).join(' / '));
  // 급한 성이 여럿이면 성마다 늘어 놓지 않고 한 줄로 묶는다
  for (const c of mine()) c.food = 0;
  b = briefingOf(s);
  const foodLines = b.lines.filter((l) => l.text.includes('식량'));
  assert.equal(foodLines.length, 1, b.lines.map((l) => l.text).join(' / '));
  assert.equal(foodLines[0].tone, 'bad');
  assert.ok(mine().every((c) => foodLines[0].text.includes(CITIES[c.id].def.name)), foodLines[0].text);
  saebi.food = 1e7;
  for (const c of mine()) if (c.id !== 'saebi') c.food = 1e7;

  // 국경: 전쟁 중인 나라와 맞닿은 성은 한 줄로. 밀정 보고가 없으면 살피라고 권한다
  const border = mine().find((c) => neighborsOf(s, c.id).some((id) => s.cities[id] && !['baekje', 'neutral'].includes(s.cities[id].owner)));
  assert.ok(border, '적과 맞닿은 성');
  for (const id of neighborsOf(s, border.id)) {
    const owner = s.cities[id]?.owner;
    if (!owner || owner === 'baekje' || owner === 'neutral') continue;
    s.factions.baekje.war[owner] = true;
    s.factions[owner].war = { ...(s.factions[owner].war || {}), baekje: true };
    s.factions.baekje.alliance = Object.fromEntries(Object.entries(s.factions.baekje.alliance || {}).filter(([k]) => k !== owner));
  }
  b = briefingOf(s);
  const edge = b.lines.find((l) => l.tone === 'warn' && /적과 맞닿은 성|적과 맞닿아 있습니다/.test(l.text));
  assert.ok(edge, b.lines.map((l) => l.text).join(' / '));
  assert.ok(edge.text.includes(CITIES[border.id].def.name), edge.text);
  assert.equal(b.lines.filter((l) => /적과 맞닿은 성|적과 맞닿아 있습니다/.test(l.text)).length, 1, '국경 알림은 한 줄');
  assert.ok(edge.text.includes('밀정을 보내 살피는 것이 좋겠습니다'), '보고 없는 적 성은 살피라고 권한다');
  for (const l of b.lines) {
    assert.ok(TONES.includes(l.tone));
    assert.ok(l.text.length > 4);
    assert.ok(!l.cityId || s.cities[l.cityId]?.owner === 'baekje', l.text);
  }
});

test('놀고 있는 장수, 충성이 낮은 장수, 대업, 다음 달의 계절도 아뢴다', () => {
  const s = createGame({ scenarioId: 's645', faction: 'baekje', seed: 3 });
  for (const c of citiesOf(s, 'baekje')) c.food = 1e7;
  for (const o of officersOfFaction(s, 'baekje')) if (o.status === 'active') { o.loyalty = 90; o.acted = false; }
  s.turn.month = 5; // 다음 달은 장마
  const staff = officersOfFaction(s, 'baekje').filter((o) => o.status === 'active' && o.id !== s.factions.baekje.ruler);
  // 사비에 장수 네 명을 모여 둔다
  for (const o of staff.slice(0, 4)) o.city = 'saebi';
  const low = staff.find((o) => o.city === 'saebi');
  low.loyalty = 31;
  const b = briefingOf(s);
  const texts = b.lines.map((l) => l.text);
  assert.ok(texts.includes('다음 달은 장마입니다. 해로로 출진하기 어렵고 보급이 끊기기 쉽습니다.'), texts.join(' / '));
  assert.ok(texts.some((t) => t.startsWith('행동할 장수가 남은 성') && t.includes('사비(')), texts.join(' / '));
  assert.ok(texts.some((t) => t.startsWith(`${low.name}의 충성이 낮습니다(31)`)), texts.join(' / '));
  assert.ok(texts.some((t) => t.startsWith('대업 「')), texts.join(' / '));
  // 여유가 있으면 아뢸도 여유 있다
  // 급한 순서: 나쁨 → 주의 → 알림 → 좋은 소식, 다섯 가지까지만
  const order = b.lines.map((l) => TONES.indexOf(l.tone));
  assert.deepEqual([...order].sort((a, b2) => a - b2), order);
  assert.ok(b.lines.length <= 5);
  assert.ok(getOfficer(s, b.adviser), '모사의 얼굴');
});
