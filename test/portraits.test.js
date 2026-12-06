import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createGame } from '../src/engine/state.js';
import { portraitImageFor } from '../src/ui/portrait.js';
import { INDIVIDUAL_PORTRAITS } from '../src/data/portraits.js';
import { SCENARIOS } from '../src/data/scenarios.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const webDir = `${root}assets/web/portraits`;
/** 인물의 것이 아니라 뒷받침으로만 쓰는 그림 */
const ARCHETYPES = new Set(['hwarang_youth', 'neutral_chief']);
const WOMEN = ['seondeok', 'jindeok', 'kogyoku', 'myunghwa', 'munhui', 'okchun'];

/** 두 시나리오를 통틀어 세상에 있는 모든 인물 */
function allOfficers() {
  const seen = new Map();
  for (const sc of SCENARIOS) {
    for (const faction of ['goguryeo', 'baekje', 'silla', 'tang', 'wa']) {
      const s = createGame({ scenarioId: sc.id, faction, seed: 1 });
      for (const o of Object.values(s.officers)) if (!seen.has(o.id)) seen.set(o.id, o);
    }
  }
  return seen;
}

test('모든 인물이 저마다 다른 초상화를 쓴다', () => {
  const officers = allOfficers();
  assert.ok(officers.size > 100, `인물 ${officers.size}명`);
  const s = createGame({ scenarioId: 's645', faction: 'goguryeo', seed: 1 });
  const paths = new Set();
  for (const o of officers.values()) {
    const p = portraitImageFor(s, o);
    assert.equal(p, `assets/web/portraits/${o.id}.webp`, `${o.name}(${o.id})은 제 그림을 쓴다`);
    paths.add(p);
  }
  assert.equal(paths.size, officers.size, '두 인물이 같은 그림을 쓰지 않는다');
});

test('인물마다 그림 파일이 있고, 목록은 그림 문구와 일치한다', () => {
  const officers = allOfficers();
  for (const id of officers.keys()) assert.ok(INDIVIDUAL_PORTRAITS.has(id), `목록에 없는 인물: ${id}`);
  for (const id of INDIVIDUAL_PORTRAITS) {
    assert.ok(officers.has(id), `없는 인물의 그림: ${id}`);
    assert.ok(existsSync(`${webDir}/${id}.webp`), `화면용 그림이 없음: ${id}`);
    assert.ok(existsSync(`${root}assets/portraits/${id}.jpg`), `원본 그림이 없음: ${id}`);
  }
  // 그림 폴더에 인물의 것이 아닌 그림이 남아 있으면 안 된다 (뒷받침 두 장은 제외)
  for (const f of readdirSync(webDir)) {
    const id = f.replace(/\.webp$/, '');
    assert.ok(INDIVIDUAL_PORTRAITS.has(id) || ARCHETYPES.has(id), `아무도 쓰지 않는 그림: ${f}`);
  }
  const prompts = JSON.parse(readFileSync(`${root}tools/portrait_prompts.json`, 'utf8'));
  assert.deepEqual([...INDIVIDUAL_PORTRAITS].sort(), Object.keys(prompts).sort(), '목록은 tools/gen_portrait_prompts.mjs 가 만든 것과 같다');
});

test('여성 인물과 목록에 없는 인물', () => {
  const s = createGame({ scenarioId: 's645', faction: 'silla', seed: 1 });
  for (const id of WOMEN) {
    assert.ok(INDIVIDUAL_PORTRAITS.has(id), `여성 인물 ${id}`);
    assert.equal(portraitImageFor(s, s.officers[id]), `assets/web/portraits/${id}.webp`);
  }
  // 목록에 없는 인물(뒷받침): 있는 그림으로 돌아간다
  const stranger = { id: 'stranger', faction: 'silla', war: 10, lead: 10, int: 60, pol: 60 };
  const p = portraitImageFor(s, stranger);
  assert.match(p, /^assets\/web\/portraits\/[a-z_]+\.webp$/);
  assert.ok(existsSync(`${root}${p}`), p);
});
