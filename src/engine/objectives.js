// 시나리오의 대업(三 단계 목표). 데이터는 data/objectives.js에 있고, 여기서 조건을 읽어 진척을 재고 달성하면 보상을 준다.
// 사람이 맡은 나라에만 있다. 컴퓨터는 저마다의 판단으로 움직이므로 목표가 필요 없다.
import { OBJECTIVES } from '../data/objectives.js';
import { ITEMS } from '../data/items.js';
import { FACTIONS } from '../data/factions.js';
import { CITIES } from '../data/cities.js';
import {
  citiesOf, officersOfFaction, allied, log, getOfficer,
} from './state.js';

/** 그 나라의 중심 성: 수도, 빼앗겼으면 가장 큰 성 */
function seat(state) {
  const cap = FACTIONS[state.player]?.capital;
  const cs = citiesOf(state, state.player);
  return cap && state.cities[cap]?.owner === state.player ? state.cities[cap] : cs.slice().sort((a, b) => (b.pop + b.troops) - (a.pop + a.troops))[0];
}

/**
 * 조건의 진척. [지금, 목표, 단위]를 돌려준다 (단위는 빈 칸일 수 있다)
 * @returns {[number, number, string]}
 */
export function objectiveProgress(state, cond) {
  const f = state.player;
  const mine = (id) => state.cities[id]?.owner === f;
  const capped = (cur, need) => Math.min(Math.max(0, cur), need);
  switch (cond.type) {
    case 'own': {
      const cur = cond.cities.filter(mine).length;
      return [cur, cond.cities.length, '성'];
    }
    case 'cities':
      return [capped(citiesOf(state, f).length, cond.need), cond.need, '성'];
    case 'defense': {
      const cur = cond.cities.filter((id) => mine(id) && (state.cities[id].defense || 0) >= cond.need).length;
      return [cur, cond.cities.length, '성'];
    }
    case 'alliance':
      return [allied(state, f, cond.with) ? 1 : 0, 1, ''];
    case 'take': {
      const cur = Object.values(state.cities).filter((c) => c.owner === f && c.originalOwner === cond.from).length;
      return [capped(cur, cond.need), cond.need, '성'];
    }
    case 'capital': {
      const c = seat(state);
      const unit = { gold: '금', food: '식량', pop: '명', troops: '명' }[cond.stat] || '';
      return [capped(c ? c[cond.stat] || 0 : 0, cond.need), cond.need, unit];
    }
    case 'any': {
      // 여러 갈래 가운데 가장 가까운 것을 보여 준다
      let best = null;
      let bestRatio = -1;
      for (const sub of cond.of) {
        const p = objectiveProgress(state, sub);
        const ratio = p[1] ? p[0] / p[1] : 0;
        if (ratio > bestRatio) { bestRatio = ratio; best = p; }
      }
      return best || [0, 1, ''];
    }
    default:
      return [0, 1, ''];
  }
}

/** 조건을 한눈에 읽게 풀어 쓴 글 (목표 창에 줄로 놓인다) */
export function objectiveDetail(state, cond) {
  const f = state.player;
  const name = (id) => CITIES[id]?.def.name || id;
  const ko = (n) => Math.round(n || 0).toLocaleString('ko-KR');
  switch (cond.type) {
    case 'own':
      return cond.cities.map((id) => `${name(id)} — ${state.cities[id]?.owner === f ? '손안에 있음' : '아직 아님'}`);
    case 'cities':
      return [`지금 ${citiesOf(state, f).length}성 · ${cond.need}성까지`];
    case 'defense':
      return cond.cities.map((id) => {
        const c = state.cities[id];
        return c?.owner === f ? `${name(id)} — 방어 ${Math.round(c.defense)}/${cond.need}` : `${name(id)} — 내 성이 아니다`;
      });
    case 'alliance':
      return [`${FACTIONS[cond.with]?.name || cond.with} — 동맹 ${allied(state, f, cond.with) ? '맺음' : '아직 아님'}`];
    case 'take': {
      const n = Object.values(state.cities).filter((c) => c.owner === f && c.originalOwner === cond.from).length;
      return [`${FACTIONS[cond.from]?.name || cond.from}의 성을 뺏은 수 — ${n}/${cond.need}`];
    }
    case 'capital': {
      const c = seat(state);
      const label = { gold: '금', food: '식량', pop: '인구', troops: '병력' }[cond.stat] || cond.stat;
      return [`${c ? name(c.id) : '수도'}의 ${label} — ${ko(c?.[cond.stat])}/${ko(cond.need)}`];
    }
    case 'any':
      return cond.of.flatMap((sub) => objectiveDetail(state, sub));
    default:
      return [];
  }
}

/** 플레이어의 대업 목록 (없는 시나리오·나라이면 빈 배열) */
export function objectiveList(state) {
  if (!state.player) return [];
  return OBJECTIVES[state.scenarioId]?.[state.player] || [];
}

/** 대업 진행 상태 (저장본에 없으면 채운다) */
export function objectiveState(state) {
  const o = (state.objectives = state.objectives || { stage: 0, done: [] });
  o.done = o.done || [];
  return o;
}

/** 지금 할 대업 (세 단계를 다 이루었으면 null)과 그 진척 */
export function currentObjective(state) {
  const list = objectiveList(state);
  const o = objectiveState(state);
  const def = list[o.stage];
  if (!def) return null;
  const [cur, max, unit] = objectiveProgress(state, def.cond);
  return { def, index: o.stage, total: list.length, cur, max, unit, done: cur >= max };
}

/** 보상의 글 */
export function rewardText(reward = {}) {
  const parts = [];
  if (reward.gold) parts.push(`금 ${reward.gold.toLocaleString('ko-KR')}`);
  if (reward.food) parts.push(`식량 ${reward.food.toLocaleString('ko-KR')}`);
  if (reward.morale) parts.push(`온 나라 사기 +${reward.morale}`);
  if (reward.loyalty) parts.push(`모든 장수 충성 +${reward.loyalty}`);
  if (reward.item && ITEMS[reward.item]) parts.push(`${ITEMS[reward.item].name} (${ITEMS[reward.item].hanja})`);
  return parts.join(' · ');
}

/** 보상을 준다. 되돌려 주는 말은 결과 팝업에 붙는다 */
function applyReward(state, reward) {
  const msgs = [];
  const c = seat(state);
  const seatName = CITIES[c?.id]?.def.name || '수도';
  if (reward.gold) { c.gold += reward.gold; msgs.push(`${seatName}에 금 ${reward.gold.toLocaleString('ko-KR')}`); }
  if (reward.food) { c.food += reward.food; msgs.push(`식량 ${reward.food.toLocaleString('ko-KR')}`); }
  if (reward.morale) {
    for (const x of citiesOf(state, state.player)) x.morale = Math.min(100, x.morale + reward.morale);
    msgs.push(`온 나라 사기 +${reward.morale}`);
  }
  if (reward.loyalty) {
    for (const o of officersOfFaction(state, state.player)) o.loyalty = Math.min(100, o.loyalty + reward.loyalty);
    msgs.push(`모든 장수 충성 +${reward.loyalty}`);
  }
  if (reward.item && ITEMS[reward.item]) {
    const ruler = getOfficer(state, state.factions[state.player]?.ruler);
    const item = ITEMS[reward.item];
    if (ruler && ruler.status === 'active') {
      if (!ruler.items.includes(reward.item)) ruler.items.push(reward.item);
      msgs.push(`군주 ${ruler.name}에게 ${item.name}(${item.hanja}) — ${item.desc}`);
    } else {
      if (c && !c.items.includes(reward.item)) c.items.push(reward.item);
      msgs.push(`${item.name}(${item.hanja})을(를) 창고에 두었다 — ${item.desc}`);
    }
  }
  return msgs;
}

/**
 * 이번 달 대업을 이루었는가. 이루었으면 보상을 주고 다음 단계로 간다.
 * 결과는 명령 결과 팝업과 천하 소식, 사기(史記)에 남는다. 컴퓨터의 나라에는 없는 일이다
 * @returns {object|null} 이번에 이룬 대업 (없으면 null)
 */
export function checkObjectives(state) {
  if (!state.player) return null;
  let achieved = null;
  // 조건이 겹쳐 한꺼번에 이루어질 수 있으므로 다 이룰 때까지 본다 (열두 성을 넘기며 셋을 다 채우는 일 등)
  for (let guard = 0; guard < 3; guard++) {
    const cur = currentObjective(state);
    if (!cur || !cur.done) break;
    const o = objectiveState(state);
    const def = cur.def;
    o.done.push({ id: def.id, title: def.title, year: state.turn.year, month: state.turn.month });
    o.stage++;
    const got = applyReward(state, def.reward);
    const last = o.stage >= cur.total;
    const text = last
      ? `세 대업을 모두 이루었다. 이제 남은 것은 승리뿐이다.`
      : `다음 대업은 「${objectiveList(state)[o.stage].title}」이다.`;
    state.pending.results = state.pending.results || [];
    state.pending.results.push({ cmdId: 'objective', objectiveId: def.id, title: def.title, tone: 'good', msgs: [...got, text], luck: null });
    state.pending.news = state.pending.news || [];
    state.pending.news.push({ title: `대업 달성 — ${def.title}`, tone: 'event', faction: state.player, officers: [], text: `${got.join(', ')} ${text}` });
    log(state, `대업 달성 「${def.title}」. ${got.join(', ')}`, 'good', state.player);
    achieved = { def, ...cur };
  }
  return achieved;
}
