// 나라를 대신해 말하는 이. 천하 소식 곁에 임금의 얼굴과 한마디를 붙인다 (말은 data/lines.js에 있다)
import { getOfficer } from '../engine/state.js';
import { RULER_LINES, GENERIC_RULER_LINES, VOICE_OF } from '../data/lines.js';

/** 그 나라의 소식을 말하는 이. 고구려는 연개소문이 조정에 있는 동안 임금 대신 말한다 */
export function voiceOf(state, fid) {
  const f = state.factions?.[fid];
  if (!f) return null;
  const v = VOICE_OF[fid] ? getOfficer(state, VOICE_OF[fid]) : null;
  if (v && v.status === 'active' && v.faction === fid) return v;
  const ruler = f.ruler ? getOfficer(state, f.ruler) : null;
  return ruler && ruler.status === 'active' ? ruler : null;
}

/** 그 이가 이 상황에서 하는 말. siege 성을 함락했을 때 · defense 쳐들어온 원정군을 물리쳤을 때 */
export function quoteOf(o, key) {
  const pool = (o && RULER_LINES[o.id]?.[key]) || GENERIC_RULER_LINES[key];
  // 판과 상관없는 일이니 게임의 난수를 쓰지 않는다
  return pool ? pool[Math.floor(Math.random() * pool.length)] : '';
}
