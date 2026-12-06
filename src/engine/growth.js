// 장수의 성장. 경험을 100 쌓을 때마다 무엇을 닦을지 정한다: 능력치를 1 올리거나 새 특기를 익힌다.
// 사람이 맡은 나라의 장수는 달이 바뀔 때 선택지가 결정으로 놓여 직접 고르고, 컴퓨터의 장수는 저마다 알아서 닦는다.
import { TRAITS, TRAIT_IDS, STAT_KEYS, STAT_NAMES } from '../data/constants.js';
import { ITEMS } from '../data/items.js';
import { rndPick, rndChance, rndShuffle, log, getOfficer } from './state.js';
import { josa, withJosa } from '../core/util.js';

/** 특기마다 재능을 보는 능력치. 그 능력치가 70 이상인 특기는 배우기 쉽다 (선택지에 오른다) */
export const TRAIT_APTITUDE = /** @type {Record<string, string>} */ ({
  cavalry: 'war', archer: 'war', spear: 'war', siege: 'int', navy: 'war', scheme: 'int', defend: 'war', awe: 'war',
  valor: 'war', charge: 'war', duel: 'war', farm: 'pol', trade: 'pol', build: 'int', recruit: 'lead', drill: 'lead',
  charm: 'cha', diplomat: 'cha', heal: 'int', lore: 'int', scout: 'war',
});

/** 재능이 보이는 기준 */
const GIFTED_AT = 70;

/** 이미 지닌 특기(물건으로 얻은 것도 포함) */
const knownTraits = (o) => new Set([...o.traits, ...(o.items || []).map((id) => ITEMS[id]?.effect?.trait).filter(Boolean)]);

/** 이 장수가 아직 배우지 않은 특기 */
export function learnableTraits(o) {
  const known = knownTraits(o);
  return TRAIT_IDS.filter((t) => !known.has(t));
}

/** 특기 하나를 익힌다. 되돌려 주는 말은 기록과 팝업에 쓰인다 */
function learnTrait(o, t) {
  if (!o.traits.includes(t)) o.traits.push(t);
  return `${withJosa(o.name, '이가')} 특기「${TRAITS[t].name}」${josa(TRAITS[t].name, '을를')} 익혔다. ${TRAITS[t].desc}`;
}

/** 이 장수 앞에 이미 놓인 성장 선택이 있는가 */
const growthPending = (state, o) => (state.pending.decisions || []).some((d) => d.type === 'growth' && d.officerId === o.id);

/**
 * 사람의 장수가 경험을 채웠다. 고를 선택지는 달이 바뀔 때 놓인다 (flushGrowth)
 * @param {number} [times] 한 번에 채운 성장의 수
 */
export function oweGrowth(o, times = 1) {
  o.growth = (o.growth || 0) + times;
}

/**
 * 성장할 때가 된 장수 앞에 고를 선택지를 결정으로 놓는다. 능력치 +1과 배울 수 있는 특기 가운데다
 * @returns {boolean} 놓였는가 (이미 고르는 중이거나 고를 것이 없으면 false)
 */
export function pushGrowth(state, o) {
  if (!o || o.status !== 'active' || o.faction !== state.player) return false;
  const list = (state.pending.decisions = state.pending.decisions || []);
  if (growthPending(state, o)) return false;
  const choices = [];
  for (const k of STAT_KEYS) if (o[k] < 100) choices.push({ kind: 'stat', stat: k });
  // 특기는 재능 있는 것 하나와 그 밖에서 하나
  const pool = learnableTraits(o);
  const gifted = rndShuffle(state, pool.filter((t) => o[TRAIT_APTITUDE[t]] >= GIFTED_AT));
  const others = rndShuffle(state, pool.filter((t) => o[TRAIT_APTITUDE[t]] < GIFTED_AT));
  // 고루 뛰어난 장수에게는 재능 있는 것 둘을, 재능이 보이지 않는 장수에게는 그 밖에서 둘을 놓는다
  const picks = others.length ? [...gifted.slice(0, 1), ...others.slice(0, 1)] : (gifted.length ? gifted : others).slice(0, 2);
  for (const t of picks) choices.push({ kind: 'trait', trait: t, gifted: gifted.includes(t) });
  if (!choices.length) return false;
  list.push({ type: 'growth', officerId: o.id, choices });
  return true;
}

/** 달이 바뀔 때 부른다. 성장할 때가 된 사람의 장수 앞에 선택지를 놓는다 (한 사람 앞에 한 번에 하나씩) */
export function flushGrowth(state) {
  if (!state.player) return;
  for (const o of Object.values(state.officers)) {
    if (o.growth > 0 && !growthPending(state, o)) pushGrowth(state, o);
  }
}

/**
 * 성장 선택을 적용한다. 남은 성장이 있으면 곧바로 다음 선택지가 놓인다
 * @returns {{ok:boolean, reason?:string, text?:string, choice?:object}}
 */
export function resolveGrowth(state, index) {
  const d = state.pending.decisions[0];
  if (!d || d.type !== 'growth') return { ok: false, reason: '성장 선택이 아닙니다.' };
  const c = d.choices[index];
  if (!c) return { ok: false, reason: '없는 선택입니다.' };
  state.pending.decisions.shift();
  const o = getOfficer(state, d.officerId);
  if (!o || o.status !== 'active' || o.faction !== state.player) return { ok: true, text: '', choice: c };
  let text;
  if (c.kind === 'stat') {
    const before = o[c.stat];
    o[c.stat] = Math.min(100, before + 1);
    text = `${o.name}의 ${withJosa(STAT_NAMES[c.stat], '이가')} ${before}에서 ${o[c.stat]}로 올랐다.`;
  } else {
    text = learnTrait(o, c.trait);
  }
  o.growth = Math.max(0, (o.growth || 0) - 1);
  log(state, text, 'good', state.player);
  // 쌓아 둔 성장이 더 있으면 곧바로 다음 선택지가 놓인다
  if (o.growth > 0) pushGrowth(state, o);
  return { ok: true, text, choice: c };
}

/**
 * 컴퓨터의 장수가 저마다 성장한다. 하던 일의 능력치를 닦고, 그 능력치가 넉넉히 닦인 뒤에는 특기를 익히기도 한다
 * @param {string} [statKey] 하던 일과 닿는 능력치
 * @returns {string} 기록에 남길 말 (성장할 것이 없으면 빈 칸)
 */
export function autoGrowth(state, o, statKey) {
  const key = statKey && o[statKey] < 100 ? statKey : STAT_KEYS.find((k) => o[k] < 100);
  const pickTrait = () => {
    const pool = learnableTraits(o);
    const t = pool.length ? rndPick(state, pool) : null;
    return t ? learnTrait(o, t) : '';
  };
  if (!key) return pickTrait();
  if (o[key] >= 75 && rndChance(state, 0.25)) {
    const text = pickTrait();
    if (text) return text;
  }
  const before = o[key];
  o[key] += 1;
  return `${o.name}의 ${withJosa(STAT_NAMES[key], '이가')} ${before}에서 ${o[key]}로 올랐다.`;
}
