// 조정 화면. 내 나라의 장수를 관등 순으로 도열시켜 보여 준다 — 누가 어느 자리에 있고 어디서 무엇을 하는지 한눈에 보인다.
// 행동 가능한 장수를 누르면 그 자리에서 명령을 내린다 (ui/officerOrder.js). 그 위에서 모사가 이달의 요점을 아뢴다 (engine/briefing.js).
import { FACTIONS } from '../data/factions.js';
import { CITIES } from '../data/cities.js';
import { getOfficer, officersOfFaction, rankOf } from '../engine/state.js';
import { rankList } from '../data/ranks.js';
import { orderOfOfficer, describeOrder } from '../engine/orders.js';
import { briefingOf } from '../engine/briefing.js';
import { houseOf, favorOf, favorLabel, FAVOR_LOW, FAVOR_HIGH } from '../engine/houses.js';
import { esc } from '../core/util.js';
import { renderPortrait } from './portrait.js';

/** 장수가 지금 무엇을 하고 있는가 (태그로 적는다) */
function dutyOf(state, o, c) {
  const order = orderOfOfficer(state, o.id);
  if (order) return `<span class="tag gold">명령 · ${esc(describeOrder(state, order).name)}</span>`;
  if (o.status === 'captured') return '<span class="tag bad">포로</span>';
  if (o.mission?.type === 'attack') return '<span class="tag bad">출전 중</span>';
  const tags = [];
  if (c?.governor === o.id) tags.push('<span class="tag">태수</span>');
  if (o.injury > 0) tags.push(`<span class="tag bad">부상 ${o.injury}</span>`);
  if (o.acted) tags.push('<span class="tag">행동 완료</span>');
  return tags.join('');
}

function officerCard(state, o) {
  const c = o.city ? state.cities[o.city] : null;
  const house = houseOf(state, o);
  const favor = house ? favorOf(state, o) : null;
  const idle = o.status === 'active' && !o.acted && !orderOfOfficer(state, o.id) && !o.mission;
  const favorColor = favor == null ? '' : ` style="color:${favor < FAVOR_LOW ? 'var(--bad)' : favor >= FAVOR_HIGH ? 'var(--good)' : 'var(--ink-soft)'}"`;
  // 행동 가능한 장수는 명령 메뉴로, 그 밖의 장수(이미 명을 받았거나 행동을 마친 장수)는 열전으로 간다
  const pick = idle ? `data-court-order="${o.id}" title="${esc(o.name)} — 명령 내리기"` : `data-officer="${o.id}" title="${esc(o.name)} — 자세히 보기"`;
  return `<button type="button" class="court-officer${idle ? ' idle' : ''}" ${pick}>
    <div class="officer-portrait">${renderPortrait(state, o, { size: 44 })}</div>
    <div class="court-officer-main">
      <div class="court-officer-name"><b>${esc(o.name)}</b>${house ? `<span class="tag gold">${esc(house.name)}</span>` : ''}</div>
      <div class="court-officer-sub">${c ? esc(CITIES[c.id].def.name) : o.status === 'captured' ? '포로' : '—'}${o.status === 'active' ? ` · 충성 <b${favorColor}>${o.loyalty}</b>${favor != null ? ` · 가문 신뢰 <b${favorColor}>${favor}</b> <span class="muted">(${favorLabel(favor)})</span>` : ''}` : ''}</div>
      <div class="court-officer-tags">${dutyOf(state, o, c)}${idle ? '<span class="tag good">행동 가능</span>' : ''}</div>
    </div>
  </button>`;
}

export function renderCourtTab(state) {
  const fid = state.player;
  const list = rankList(fid);
  const all = officersOfFaction(state, fid);
  const court = all.filter((o) => o.status === 'active' && Number.isInteger(o.rank));
  const captured = all.filter((o) => o.status === 'captured');
  const rows = list.map((rank, idx) => ({ rank, idx, list: court.filter((o) => o.rank === idx).sort((a, b) => (a.city || '').localeCompare(b.city || '') || a.name.localeCompare(b.name)) }));
  const ruler = state.factions[fid]?.ruler;

  const briefing = briefingOf(state);
  const adviser = briefing.adviser ? getOfficer(state, briefing.adviser) : null;
  const briefHtml = `
    <div class="card court-briefing">
      <div class="court-briefing-head">
        ${adviser ? `<div class="officer-portrait">${renderPortrait(state, adviser, { size: 40 })}</div>` : ''}
        <div><strong class="serif">${esc(adviser?.name || '모사')}의 아뢸</strong> <span class="muted">${state.turn.month}월 · 이달의 요점</span></div>
      </div>
      <ul class="court-briefing-lines">
        ${briefing.lines.map((l) => `<li class="${l.tone}">${l.cityId ? `<button type="button" class="court-line-btn" data-jump-city="${l.cityId}" title="그 성으로 이동">${esc(l.text)}</button>` : `<span>${esc(l.text)}</span>`}</li>`).join('')}
      </ul>
    </div>`;

  const rowsHtml = rows.filter((r) => r.list.length).map(({ rank, idx, list: os }) => `
    <div class="court-row${idx === 0 ? ' ruler' : ''}">
      <div class="court-rank">
        <span class="court-rank-hanja serif">${esc(rank.hanja || '')}</span>
        <span class="court-rank-name">${esc(rank.name)}</span>
        ${rank.slots ? `<span class="court-rank-slots">${os.length}/${rank.slots}</span>` : ''}
      </div>
      <div class="court-seats">${os.map((o) => officerCard(state, o)).join('')}</div>
    </div>`).join('');

  const idle = court.filter((o) => !o.acted && !o.mission).length;
  return `<div class="court">
    ${briefHtml}
    <div class="court-sum">${esc(FACTIONS[fid]?.name || '')}의 조정 — 장수 ${court.length}명${captured.length ? ` · 포로 ${captured.length}명` : ''} · 행동 가능 ${idle}명${ruler ? '' : ''}</div>
    ${rowsHtml}
    ${captured.length ? `<div class="court-sum" style="margin-top:12px">포로 — 적에게 붙잡혀 있다</div><div class="court-seats">${captured.map((o) => officerCard(state, o)).join('')}</div>` : ''}
    <p class="muted" style="font-size:11.5px;margin:10px 0 0;line-height:1.5">관등 순으로 도열합니다. <b>행동 가능한 장수를 누르면 그 자리에서 명령을 내리고</b>, 그 밖의 장수를 누르면 열전을 봅니다. 임금은 맨 윗줄, 그 아래로 높은 자리부터 차례입니다. 임명은 도시 탭에서 합니다.</p>
  </div>`;
}
