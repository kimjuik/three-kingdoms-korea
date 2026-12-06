// 가문·파벌의 효과. 가문의 데이터는 data/houses.js에 있고, 가문의 신뢰는 state.houses[나라][가문].favor에 저장된다.
//   영향력  관등·태수 자리를 사람 수 대비 얼마나 차지했는가로 잰다. 제 몫보다 덜 차지한 가문은 달이 갈수록 신뢰가 떨어지고,
//           더 차지한 가문은 올라간다
//   신뢰    35 아래로 떨어진 가문의 장수는 일이 더디고(−10%) 충성이 떨어지며 떠나기 쉽다. 70 위로 오르면 일이 잘 풀린다(+5%)
//   임명    높은 관등은 그 가문의 신뢰를 크게 올리고 다른 가문의 시기를 산다. 태수 자리도 그렇다
//   골품    신라에서 국책 「골품 완화」는 한 단계 아래 골품까지 임명할 수 있게 하고(임명 규칙은 state.js canAppoint),
//           낮은 가문의 신뢰를 올리는 대신 높은 가문의 신뢰를 떨어뜨린다. 「골품 엄수」는 그 반대다
import { HOUSES } from '../data/houses.js';
import { rankList } from '../data/ranks.js';
import { FACTION_IDS, officersOfFaction, getOfficer, log, rndChance } from './state.js';
import { policyFlag } from './policy.js';
import { clamp, josa, withJosa } from '../core/util.js';

/** 신뢰가 이 아래로 떨어진 가문의 장수는 일이 더디고 떠나기 쉽다 */
export const FAVOR_LOW = 35;
/** 신뢰가 이 위로 오른 가문의 장수는 일이 잘 풀린다 */
export const FAVOR_HIGH = 70;

export const housesOf = (fid) => HOUSES[fid] || null;

/** 장수의 가문. 가문이 정의되지 않은 나라·재야의 장수에는 없다 */
export function houseOf(state, o) {
  const defs = o && o.faction ? HOUSES[o.faction] : null;
  if (!defs) return null;
  const ruler = state.factions[o.faction]?.ruler;
  let rest = null;
  for (const [id, def] of Object.entries(defs)) {
    if (id === '_rest') {
      rest = { id, ...def };
    } else if ((def.royal && o.id === ruler) || def.match?.some((m) => (o.origin || '').includes(m)) || def.bone?.includes(o.bone)) {
      return { id, ...def };
    }
  }
  return rest;
}

const storeOf = (state, fid) => {
  state.houses = state.houses || {};
  return (state.houses[fid] = state.houses[fid] || {});
};
/** 가문의 신뢰 칸 (없으면 50으로 만든다) */
function entryOf(state, fid, id) {
  const store = storeOf(state, fid);
  return (store[id] = store[id] || { favor: 50 });
}

/** 장수가 속한 가문의 신뢰. 가문이 없으면 50 */
export function favorOf(state, o) {
  const h = houseOf(state, o);
  return h ? entryOf(state, o.faction, h.id).favor : 50;
}

/** 장수 하나의 무게: 임금은 넉 배, 높은 관등일수록, 태수면 더 무겁다 */
function weighter(state, fid) {
  const ruler = state.factions[fid]?.ruler;
  const n = rankList(fid).length || 1;
  const governors = new Set(Object.values(state.cities).filter((c) => c.owner === fid && c.governor).map((c) => c.governor));
  return (o) => (o.id === ruler ? 4 : 1) * (o.rank == null ? 0.5 : 1 + ((n - o.rank) / n) * 2) * (governors.has(o.id) ? 1.4 : 1);
}

/**
 * 나라의 가문들. power는 조정에서의 영향력(모든 가문의 무게를 더한 가운데의 몫), manpower는 장수 수의 몫,
 * favor는 신뢰(저장된 값)이다
 */
export function houseList(state, fid) {
  const defs = housesOf(fid);
  if (!defs || !state.factions[fid]?.alive) return [];
  const os = officersOfFaction(state, fid);
  const w = weighter(state, fid);
  const byHouse = new Map();
  let total = 0;
  for (const o of os) {
    const id = houseOf(state, o)?.id || '_rest';
    const weight = w(o);
    total += weight;
    byHouse.set(id, [...(byHouse.get(id) || []), { o, weight }]);
  }
  return Object.entries(defs).map(([id, def]) => {
    const list = byHouse.get(id) || [];
    const weight = list.reduce((s, x) => s + x.weight, 0);
    return {
      id, ...def, members: list.map((x) => x.o), weight,
      power: total ? weight / total : 0, manpower: os.length ? list.length / os.length : 0,
      favor: entryOf(state, fid, id).favor,
    };
  });
}

/** 신뢰의 한마디 */
export const favorLabel = (favor) => (favor >= FAVOR_HIGH ? '따름' : favor >= 50 ? '보통' : favor >= FAVOR_LOW ? '서운' : '불만');

/** 가문의 신뢰를 움직인다 (0 ~ 100) */
export function bumpHouse(state, fid, id, d) {
  const e = entryOf(state, fid, id);
  e.favor = clamp(e.favor + d, 0, 100);
  return e.favor;
}

/** 관등을 내렸다. 그 가문의 신뢰가 오르고, 높은 자리(네 번째 위)는 다른 가문의 시기를 산다. 되돌려 주는 말은 명령 결과에 붙는다 */
export function onAppointed(state, o, rankIdx) {
  const h = houseOf(state, o);
  if (!h) return '';
  bumpHouse(state, o.faction, h.id, 5);
  const high = rankIdx <= 3;
  if (high) for (const other of houseList(state, o.faction)) if (other.id !== h.id && other.members.length) bumpHouse(state, o.faction, other.id, -2);
  return `가문 신뢰 — ${h.name} +5${high ? ' · 그 밖의 가문 −2' : ''}`;
}

/** 태수를 정했다. 그 가문의 신뢰가 오르고, 자리를 빼앗긴 가문의 신뢰가 떨어진다 */
export function onGovernor(state, o, prevId) {
  const h = houseOf(state, o);
  if (!h) return '';
  bumpHouse(state, o.faction, h.id, 3);
  const prev = prevId && prevId !== o.id ? getOfficer(state, prevId) : null;
  const ph = prev && prev.status === 'active' && prev.faction === o.faction ? houseOf(state, prev) : null;
  if (ph && ph.id !== h.id) {
    bumpHouse(state, o.faction, ph.id, -2);
    return `가문 신뢰 — ${h.name} +3 · ${ph.name} −2`;
  }
  return `가문 신뢰 — ${h.name} +3`;
}

/** 함께 일하는 성과에 스미는 배율 */
export function houseWork(state, o) {
  const f = favorOf(state, o);
  return f < FAVOR_LOW ? 0.9 : f >= FAVOR_HIGH ? 1.05 : 1;
}

/** 떠나고 싶은 마음. 불만 품은 가문의 장수는 더 잘 떠난다 */
export const houseRestless = (state, o) => (favorOf(state, o) < FAVOR_LOW ? 1.5 : 1);

/** 달이 바뀔 때: 영향력과 사람 수가 어긋난 가문의 신뢰가 움직이고, 신뢰가 장수의 충성에 스민다 */
export function houseMonthly(state) {
  const settle = state.turn.month % 3 === 0;
  for (const fid of FACTION_IDS) {
    if (!housesOf(fid)) continue;
    const relax = fid === 'silla' && policyFlag(state, fid, 'boneRelax');
    const strict = fid === 'silla' && policyFlag(state, fid, 'boneStrict');
    const ruler = state.factions[fid]?.ruler;
    for (const h of houseList(state, fid)) {
      if (!h.members.length) continue;
      const gap = h.power - h.manpower;
      let d = gap < -0.06 ? -1 : gap > 0.06 ? 1 : settle ? (h.favor > 50 ? -1 : h.favor < 50 ? 1 : 0) : 0;
      if (relax) d += h.lowBone ? 1 : h.highBone ? -1 : 0;
      if (strict) d += h.lowBone ? -1 : h.highBone ? 1 : 0;
      const favor = bumpHouse(state, fid, h.id, d);
      if (fid === state.player) {
        if (h.favor >= FAVOR_LOW && favor < FAVOR_LOW) log(state, `${withJosa(h.name, '이가')} 조정에서 소외되어 불만이 커지고 있다. (신뢰 ${favor})`, 'bad', state.player);
        else if (h.favor < FAVOR_HIGH && favor >= FAVOR_HIGH) log(state, `${h.name}${josa(h.name, '은는')} 임금을 깊이 믿고 따른다. (신뢰 ${favor})`, 'good', state.player);
      }
      for (const o of h.members) {
        if (o.id === ruler) continue;
        if (favor < FAVOR_LOW) {
          if (o.loyalty > 0 && rndChance(state, 0.5)) o.loyalty -= 1;
        } else if (favor >= FAVOR_HIGH && o.loyalty < 100 && rndChance(state, 0.3)) o.loyalty += 1;
      }
    }
  }
}
