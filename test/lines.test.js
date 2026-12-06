import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS } from '../src/engine/commands.js';
import { ACCEPT_GROUP, ACCEPT_LINES, ACCEPT_TALENT, RULER_LINES, GENERIC_RULER_LINES, VOICE_OF } from '../src/data/lines.js';
import { OFFICERS } from '../src/data/officers.js';
import { TRAITS } from '../src/data/constants.js';

test('장수의 말: 한 달 짜리 명령마다 받들이는 말이 있고, 세 가지 마음씨로 나뉜다', () => {
  const deferred = Object.values(COMMANDS).filter((c) => c.deferred).map((c) => c.id);
  for (const id of deferred) assert.ok(ACCEPT_GROUP[id], `${id}의 말`);
  for (const id of Object.keys(ACCEPT_GROUP)) assert.ok(deferred.includes(id), `${id}은(는) 한 달 짜리 명령이다`);
  for (const [group, moods] of Object.entries(ACCEPT_LINES)) {
    assert.ok(Object.values(ACCEPT_GROUP).includes(group), `${group} 갈래는 쓰인다`);
    for (const mood of ['normal', 'eager', 'reluctant']) {
      assert.ok(Array.isArray(moods[mood]) && moods[mood].length >= 2, `${group}/${mood}`);
      for (const line of moods[mood]) assert.ok(line.trim().length >= 4 && !line.includes('\n'), line);
    }
  }
  for (const [cmd, trait] of Object.entries(ACCEPT_TALENT)) {
    assert.ok(deferred.includes(cmd), cmd);
    assert.ok(TRAITS[trait], `${cmd}의 재능 ${trait}`);
  }
});

test('임금들의 한마디: 말하는 이는 실존 장수이고, 성을 취했을 때와 지켰을 때의 말이 있다', () => {
  for (const id of Object.keys(RULER_LINES)) {
    assert.ok(OFFICERS[id], id);
    for (const key of ['siege', 'defense']) assert.ok(RULER_LINES[id][key].length >= 1, `${id}/${key}`);
  }
  for (const key of ['siege', 'defense']) assert.ok(GENERIC_RULER_LINES[key].length >= 2, key);
  for (const [fid, id] of Object.entries(VOICE_OF)) assert.ok(OFFICERS[id], `${fid}의 목소리 ${id}`);
});
