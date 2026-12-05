// 사이드바 및 전체 정보 패널: 도시, 장수, 세력, 외교, 의관·관등 도감, 역사 기록
import { CITIES, SPEC_NAMES } from '../data/cities.js';
import { FACTIONS, FACTION_IDS, ALL_FACTION_IDS } from '../data/factions.js';
import { STAT_KEYS, STAT_NAMES, TRAITS, TROOP_TYPES, ELITE_TYPES } from '../data/constants.js';
import { RANKS, DRESS_LORE, BONES, BONE_IDS, rankList } from '../data/ranks.js';
import { ITEMS } from '../data/items.js';
import { CMD_CATEGORIES, COMMAND_LIST, commandAvailable } from '../engine/commands.js';
import {
  getCity, getOfficer, stat, officersInCity, roninInCity, idleOfficers, citiesOf,
  officersOfFaction, relation, atWar, allied, factionPower, troopCap, commandCap,
  rankOf, BONE_NAME, ageOf, canFormType,
} from '../engine/state.js';
import { allArmies, nodeDistance, isOnField, isFieldEnemy } from '../engine/field.js';
import { cityIntel, intelOfficers, officerSiteKnown, loyaltyKnown, INTEL_MONTHS } from '../engine/intel.js';
import { esc, fmtNum, fmtMan } from '../core/util.js';
import { renderPortrait, renderRankSample } from './portrait.js';

function statBarHtml(label, val) {
  const cls = val >= 85 ? 'high' : val >= 70 ? 'good' : '';
  return `<div class="stat-row">
    <span>${label}</span>
    <div class="stat-bar"><div class="stat-fill ${cls}" style="width:${Math.min(100, val)}%"></div></div>
    <strong style="text-align:right">${val}</strong>
  </div>`;
}

/** 모르는 숫자는 "미상"으로 적는다 */
const known = (v, f = fmtNum) => (v == null ? '<span class="muted">미상</span>' : f(v));

/** 장수 한 줄 카드 */
export function renderOfficerRow(state, o, opts = {}) {
  const f = FACTIONS[o.faction] || FACTIONS.neutral;
  const r = rankOf(state, o);
  const rankBadge = r ? `<span class="tag gold">${esc(r.name)}</span>` : `<span class="tag">재야</span>`;
  const boneBadge = o.faction === 'silla' && o.bone ? `<span class="tag">${esc(BONE_NAME[o.bone] || '')}</span>` : '';
  const originBadge = o.origin ? `<span class="tag">${esc(o.origin)}</span>` : '';
  const onField = isOnField(o);
  const mine = o.faction === state.player;
  const actedCls = o.acted && mine && !onField ? ' acted' : '';
  // 남의 장수가 다쳤는지, 충성이 어떤지는 알 수 없다
  const statusTag = onField && mine ? `<span class="tag gold">⚔ 출전 중</span>`
    : o.injury > 0 && (mine || !o.faction) ? `<span class="tag bad">부상 ${o.injury}월</span>`
    : o.acted && mine ? `<span class="tag">행동 완료</span>` : '';
  const selectedCls = opts.selected ? ' selected' : '';
  return `<div class="officer-item${actedCls}${selectedCls}" data-officer="${o.id}">
    <div class="officer-portrait">${renderPortrait(state, o, { size: 48 })}</div>
    <div class="officer-info">
      <div class="officer-name-row">
        <strong>${esc(o.name)}</strong>
        <span class="muted" style="font-size:11px">${esc(o.hanja)}</span>
        ${rankBadge}${boneBadge}${originBadge}${statusTag}
      </div>
      <div class="officer-stats-mini">
        <span>통 <b>${stat(state, o, 'lead')}</b></span>
        <span>무 <b>${stat(state, o, 'war')}</b></span>
        <span>지 <b>${stat(state, o, 'int')}</b></span>
        <span>정 <b>${stat(state, o, 'pol')}</b></span>
        <span>매 <b>${stat(state, o, 'cha')}</b></span>
        ${o.faction ? `<span class="muted">충 ${loyaltyKnown(state, o) ? o.loyalty : '미상'}</span>` : ''}
      </div>
    </div>
    ${opts.showFaction ? `<span class="faction-dot" style="background:${f.color}" title="${esc(f.name)}"></span>` : ''}
  </div>`;
}

/** 도시 탭 */
export function renderCityTab(state, cityId, cmdCat) {
  const c = getCity(state, cityId);
  if (!c) return '<div class="muted">지도에서 도시를 선택해 주십시오.</div>';
  const info = CITIES[cityId];
  const def = info.def;
  const f = FACTIONS[c.owner] || FACTIONS.neutral;
  const isMine = c.owner === state.player;
  // 보여 줄 것은 아는 것만: 남의 성은 밀정 보고가 있어야 숫자와 장수가 나온다 (engine/intel.js)
  const k = cityIntel(state, cityId);
  const gov = k.governor ? getOfficer(state, k.governor) : null;
  const staff = intelOfficers(state, k);
  const ronin = intelOfficers(state, k, 'ronin');
  const idle = isMine ? idleOfficers(state, cityId) : [];

  const specTag = def.spec ? `<span class="tag gold">특산: ${esc(SPEC_NAMES[def.spec] || def.spec)}</span>` : '';
  const portTag = def.port ? `<span class="tag">항구</span>` : '';
  const capTag = FACTIONS[c.owner]?.capital === cityId ? `<span class="seal-badge">수도</span>` : '';
  const gateTag = c.gateBroken ? `<span class="tag bad">성문 내응</span>` : '';

  const adjHtml = [
    ...info.adjacent.map((id) => {
      const nc = state.cities[id];
      const nf = FACTIONS[nc.owner] || FACTIONS.neutral;
      return `<button type="button" class="btn-sm" data-jump-city="${id}">
        <span class="faction-dot" style="background:${nf.color}"></span> ${esc(CITIES[id].def.name)}
      </button>`;
    }),
    ...info.sea.map((id) => {
      const nc = state.cities[id];
      const nf = FACTIONS[nc.owner] || FACTIONS.neutral;
      return `<button type="button" class="btn-sm" data-jump-city="${id}">
        ⚓ <span class="faction-dot" style="background:${nf.color}"></span> ${esc(CITIES[id].def.name)}
      </button>`;
    }),
  ].join(' ');

  // 야전 부대: 이 성에서 출전한 아군 부대와 성 바로 밖에 붙은 적 부대
  let fieldHtml = '';
  if (state.settings?.onMapBattle) {
    const homeNode = `city:${cityId}`;
    const mine = allArmies(state).filter((a) => a.faction === state.player && (a.fromCity === cityId || a.node === homeNode));
    const threats = allArmies(state).filter((a) => isFieldEnemy(state, state.player, a) && nodeDistance(a.node, homeNode) <= 1);
    if (mine.length || threats.length) {
      const row = (a, isMineRow) => {
        const tt = TROOP_TYPES[a.type] || TROOP_TYPES.infantry;
        const atHome = a.node === homeNode;
        return `<div class="officer-item" style="cursor:${isMineRow ? 'pointer' : 'default'}" ${isMineRow ? `data-pick-army="${a.id}"` : ''}>
          <div class="officer-portrait" style="width:38px;height:38px;background:${tt.color || '#1b212e'};display:flex;align-items:center;justify-content:center">
            <span class="serif" style="font-size:17px;font-weight:900;color:#fff">${esc(tt.hanja)}</span>
          </div>
          <div class="officer-info">
            <div class="officer-name-row">
              <strong>${esc(a.name)}</strong>
              <span class="muted" style="font-size:11px">${esc(tt.name)}</span>
              ${isMineRow
                ? `${a.acted ? '<span class="tag">행동 완료</span>' : ''}${a.confused > 0 ? '<span class="tag bad">혼란</span>' : ''}${atHome ? '<span class="tag">성 내 대기</span>' : ''}`
                : '<span class="tag bad">⚔ 성 밖의 적</span>'}
            </div>
            <div class="officer-stats-mini">
              <span>병력 <b>${fmtMan(a.troops)}</b></span>
              <span>사기 <b>${a.morale}</b></span>
              <span>군량 <b>${fmtMan(a.provisions)}</b></span>
              ${isMineRow ? '<span class="muted">클릭 → 지도에서 지휘</span>' : ''}
            </div>
          </div>
        </div>`;
      };
      fieldHtml = `<div class="divider"></div>
        <div style="font-size:12px;margin-bottom:6px"><strong>야전 부대</strong>${threats.length ? ` <span class="tag bad">적 ${threats.length}부대 접근</span>` : ''}</div>
        ${threats.map((a) => row(a, false)).join('')}
        ${mine.map((a) => row(a, true)).join('')}
        ${threats.length ? '<div class="muted" style="font-size:11.5px;margin-bottom:6px">적이 성 밖에 붙어 있습니다. [출진]으로 병력이 우세할 때 요격하거나, 인접 아군 성에서 부대를 보내 막으십시오.</div>' : ''}
      `;
    }
  }

  let cmdHtml = '';
  if (isMine) {
    const activeCat = cmdCat || 'develop';
    const catBtns = CMD_CATEGORIES.map((cat) =>
      `<button type="button" data-cmd-cat="${cat.id}" class="${cat.id === activeCat ? 'active' : ''}">${esc(cat.name)}</button>`
    ).join('');
    const cmds = COMMAND_LIST.filter((cmd) => cmd.cat === activeCat);
    const cmdBtns = cmds.map((cmd) => {
      const avail = commandAvailable(state, cityId, cmd.id);
      return `<button type="button" class="cmd-btn" data-run-cmd="${cmd.id}" ${avail.ok ? '' : `disabled title="${esc(avail.reason || '')}"`}>
        <span class="cmd-btn-name">${esc(cmd.name)}</span>
        <span class="cmd-btn-desc">${esc(avail.ok ? cmd.desc : (avail.reason || cmd.desc))}</span>
      </button>`;
    }).join('');
    cmdHtml = `
      <div class="divider"></div>
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong class="serif">명령 내리기</strong>
        <span class="muted" style="font-size:12px">행동 가능 장수 ${idle.length} / ${staff.length}명</span>
      </div>
      <div class="cmd-cats">${catBtns}</div>
      <div class="cmd-list">${cmdBtns}</div>
    `;
  } else {
    const rel = c.owner !== 'neutral' ? relation(state, state.player, c.owner) : null;
    const status = c.owner === 'neutral' ? '독립 세력'
      : atWar(state, state.player, c.owner) ? '전쟁 중'
      : allied(state, state.player, c.owner) ? `동맹 (${state.factions[state.player].alliance[c.owner]}개월)` : `우호 ${rel}`;
    cmdHtml = `<div class="divider"></div>
      <div class="card" style="font-size:12px">
        <strong>${esc(f.name)}</strong> 영토입니다. (${esc(status)})<br/>
        <span class="muted">아군 도시를 선택하면 내정·군사·계략·외교 명령을 내릴 수 있습니다.</span>
      </div>`;
  }

  return `
    <div class="city-header">
      <div>
        <h2 class="city-title">${esc(def.name)} <span class="muted" style="font-size:14px;font-weight:400">${esc(def.hanja)}</span></h2>
        <div class="city-sub">
          <span class="faction-dot" style="background:${f.color}"></span>
          <strong>${esc(f.name)}</strong> · ${esc(def.modern)}
        </div>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end">${capTag}${portTag}${specTag}${gateTag}</div>
    </div>
    <p style="margin:0 0 8px;font-size:12px;color:var(--ink-soft)">${esc(def.desc)}</p>
    ${k.intel === 'unknown' ? `
      <div class="card intel-card">
        <div><strong>다른 나라의 성</strong> — 안의 병력·식량·장수는 알 수 없습니다.</div>
        <div class="muted" style="margin-top:3px">아군 성에서 <b>계략 → 밀정</b>을 보내 살필 수 있습니다.</div>
        <button type="button" class="btn-sm" style="margin-top:7px" data-spy-city="${cityId}">이 성에 밀정 보내기</button>
      </div>` : k.intel === 'report' ? `
      <div class="card intel-card">
        <div><strong>밀정 보고</strong> · ${k.age === 0 ? '이번 달' : `${k.age}개월 전`}에 잡힌 정보입니다.</div>
        <div class="muted" style="margin-top:3px">숫자는 그때의 기록이며 ${INTEL_MONTHS}개월이 지나면 더는 볼 수 없습니다.</div>
        <button type="button" class="btn-sm" style="margin-top:7px" data-spy-city="${cityId}">다시 밀정 보내기</button>
      </div>` : ''}

    <div class="metric-grid">
      <div class="metric-box"><span class="muted">병력</span><strong>${known(k.troops)}${isMine ? ` <span class="muted" style="font-weight:400">/ ${fmtMan(troopCap(state, c))}</span>` : ''}</strong></div>
      <div class="metric-box"><span class="muted">인구</span><strong>${known(k.pop)}</strong></div>
      <div class="metric-box"><span class="muted">금</span><strong>${known(k.gold)}</strong></div>
      <div class="metric-box"><span class="muted">식량</span><strong>${known(k.food)}</strong></div>
      <div class="metric-box"><span class="muted">훈련 / 사기</span><strong>${known(k.training)} / ${known(k.morale)}</strong></div>
      <div class="metric-box"><span class="muted">치안</span><strong>${known(k.order)}</strong></div>
      <div class="metric-box"><span class="muted">농업 / 상업</span><strong>${known(k.agri)} / ${known(k.trade)}</strong></div>
      <div class="metric-box"><span class="muted">방어</span><strong>${known(k.defense)}</strong></div>
    </div>

    ${gov ? `<div class="card" style="display:flex;align-items:center;gap:8px;padding:6px 8px;margin-bottom:6px;cursor:pointer" data-officer="${gov.id}">
      <div class="officer-portrait" style="width:36px;height:36px">${renderPortrait(state, gov, { size: 36 })}</div>
      <div style="font-size:12px"><span class="muted">태수</span> <strong>${esc(gov.name)}</strong> (${esc(rankOf(state, gov)?.name || '')}) · 정치 ${stat(state, gov, 'pol')}</div>
    </div>` : ''}

    ${cmdHtml}

    <div class="divider"></div>
    <div style="font-size:12px;margin-bottom:6px"><strong>인접 도시</strong></div>
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px">${adjHtml}</div>

    ${fieldHtml}

    ${k.intel === 'unknown' ? `
      <div style="font-size:12px;margin-bottom:6px"><strong>주둔 장수</strong> <span class="muted">— 밀정 보고가 있어야 알 수 있습니다</span></div>`
      : `<div style="font-size:12px;margin-bottom:6px"><strong>주둔 장수 (${staff.length}명)</strong></div>
    ${staff.length ? staff.map((o) => renderOfficerRow(state, o)).join('') : '<div class="muted" style="font-size:12px">주둔한 장수가 없습니다.</div>'}`}

    ${ronin.length ? `
      <div style="font-size:12px;margin:10px 0 6px"><strong>재야 인물 (${ronin.length}명)</strong></div>
      ${ronin.map((o) => renderOfficerRow(state, o)).join('')}
    ` : ''}
  `;
}

/** 장수 목록 탭 */
export function renderOfficersTab(state, filter = 'player', sortBy = 'lead') {
  const all = Object.values(state.officers).filter((o) => o.status === 'active');
  const filtered = all.filter((o) => {
    if (filter === 'player') return o.faction === state.player;
    if (filter === 'ronin') return !o.faction;
    if (filter === 'all') return true;
    return o.faction === filter;
  });
  filtered.sort((a, b) => stat(state, b, sortBy) - stat(state, a, sortBy));

  const fOpts = [
    ['player', '아군'],
    ['all', '전체'],
    ['ronin', '재야'],
    ...FACTION_IDS.map((fid) => [fid, FACTIONS[fid].name]),
  ].map(([k, lbl]) => `<option value="${k}" ${filter === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('');

  const sOpts = STAT_KEYS.map((k) =>
    `<option value="${k}" ${sortBy === k ? 'selected' : ''}>${STAT_NAMES[k]}순</option>`
  ).join('');

  return `
    <div style="display:flex;gap:6px;margin-bottom:10px">
      <select data-officer-filter style="flex:1">${fOpts}</select>
      <select data-officer-sort style="flex:1">${sOpts}</select>
    </div>
    <div class="muted" style="font-size:12px;margin-bottom:8px">총 ${filtered.length}명 (클릭하면 상세 복식·열전 보기)</div>
    ${filtered.map((o) => renderOfficerRow(state, o, { showFaction: filter !== 'player' })).join('')}
  `;
}

/** 장수 상세 모달 본문 */
export function renderOfficerDetail(state, officerId) {
  const o = getOfficer(state, officerId);
  if (!o) return '';
  const f = FACTIONS[o.faction] || FACTIONS.neutral;
  const r = rankOf(state, o);
  const age = ageOf(state, o);
  const cmdCap = commandCap(state, o);
  // 남의 나라 장수가 어디 있는지는 그 성을 알아야 안다
  const cityName = !officerSiteKnown(state, o) ? '미상' : o.city && CITIES[o.city] ? CITIES[o.city].def.name : '없음';
  const mineOfficer = o.faction === state.player;
  const traitsHtml = o.traits.map((t) => {
    const tr = TRAITS[t];
    return tr ? `<span class="tag good" title="${esc(tr.desc)}">${esc(tr.name)}</span>` : '';
  }).join(' ');
  const itemsHtml = (o.items || []).map((id) => {
    const it = ITEMS[id];
    return it ? `<span class="tag gold" title="${esc(it.desc)}">${esc(it.name)}</span>` : '';
  }).join(' ');

  const eliteInfo = ELITE_TYPES
    .map((tid) => ({ t: TROOP_TYPES[tid], chk: canFormType(state, o, tid, o.city) }))
    .filter(({ t }) => t.elite === o.faction);

  return `
    <div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap">
      <div class="officer-portrait xl">${renderPortrait(state, o, { size: 108 })}</div>
      <div style="flex:1;min-width:190px">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <h3 class="serif" style="margin:0;font-size:20px">${esc(o.name)}</h3>
          <span class="muted">${esc(o.hanja)}</span>
          <span class="tag"><span class="faction-dot" style="background:${f.color}"></span> ${esc(f.name)}</span>
          ${o.fiction ? '<span class="tag">가공</span>' : '<span class="tag gold">실존</span>'}
        </div>
        <div style="margin-top:6px;display:flex;gap:5px;flex-wrap:wrap">
          ${r ? `<span class="tag gold">${esc(r.name)} (${esc(r.hanja)} · ${esc(r.grade)})</span>` : '<span class="tag">재야</span>'}
          ${o.faction === 'silla' && o.bone ? `<span class="tag">${esc(BONE_NAME[o.bone] || '')}</span>` : ''}
          ${o.origin ? `<span class="tag">${esc(o.origin)}</span>` : ''}
          <span class="tag">${age}세</span>
          <span class="tag">소재: ${esc(cityName)}</span>
        </div>
        <div style="margin-top:6px;font-size:12px;color:var(--ink-soft)">
          지휘 한도 <strong>${fmtNum(cmdCap)}</strong>명 · 충성 <strong>${loyaltyKnown(state, o) ? o.loyalty : '미상'}</strong>${mineOfficer ? ` · 경험 ${o.exp || 0}/100` : ''}
        </div>
        ${r ? `<div style="margin-top:6px;font-size:12px;color:var(--ink-mute)">
          복식: ${esc(r.dress.robeName)} 공복 — ${esc(r.note)}
        </div>` : ''}
      </div>
    </div>
    <div class="divider"></div>
    <div style="display:grid;gap:5px;margin-bottom:10px">
      ${STAT_KEYS.map((k) => statBarHtml(STAT_NAMES[k], stat(state, o, k))).join('')}
    </div>
    <div style="margin-bottom:8px">
      <strong style="font-size:12px">특기:</strong> ${traitsHtml || '<span class="muted" style="font-size:12px">없음</span>'}
    </div>
    <div style="margin-bottom:8px">
      <strong style="font-size:12px">보물:</strong> ${itemsHtml || '<span class="muted" style="font-size:12px">없음</span>'}
    </div>
    ${eliteInfo.length ? `<div class="card" style="font-size:12px;margin-bottom:8px">
      <strong>국가 특수 병과 — ${esc(eliteInfo[0].t.name)}(${esc(eliteInfo[0].t.hanja)})</strong>:
      ${eliteInfo[0].chk.ok
        ? '<span class="text-good">편성 가능</span>'
        : `<span class="muted">편성 불가 (${esc(eliteInfo[0].chk.reason || '')})</span>`}
    </div>` : ''}
    <div class="card" style="font-size:13px;line-height:1.55">${esc(o.lore)}</div>
  `;
}

/** 세력·외교 탭 */
export function renderFactionsTab(state) {
  const me = state.player;
  const rows = ALL_FACTION_IDS.map((fid) => {
    const f = FACTIONS[fid];
    const sf = state.factions[fid];
    const cs = citiesOf(state, fid);
    const os = officersOfFaction(state, fid);
    // 총 병력은 아군·동맹은 그대로, 그 밖에는 밀정 보고가 있는 성만 더해 보여 준다
    const seen = cs.map((c) => cityIntel(state, c.id)).filter((x) => x.intel !== 'unknown');
    const seenTroops = seen.reduce((s, x) => s + x.troops, 0);
    const troopsTxt = !fid || fid === me || seen.length === cs.length
      ? `병력 ${fmtMan(seenTroops)}`
      : seen.length ? `병력 파악분 ${fmtMan(seenTroops)} (${cs.length}성 중 ${seen.length}성)` : '병력 미상';
    const ruler = sf.ruler ? getOfficer(state, sf.ruler) : null;
    const elite = Object.values(TROOP_TYPES).find((t) => t.elite === fid);

    let relBadge = '';
    if (fid === me) relBadge = '<span class="seal-badge">플레이어</span>';
    else if (fid !== 'neutral' && sf.alive) {
      const r = relation(state, me, fid);
      if (atWar(state, me, fid)) relBadge = `<span class="tag bad">전쟁 중 · 우호 ${r}</span>`;
      else if (allied(state, me, fid)) relBadge = `<span class="tag good">동맹 ${state.factions[me].alliance[fid]}월 · 우호 ${r}</span>`;
      else relBadge = `<span class="tag">우호 ${r}</span>`;
    } else if (!sf.alive) {
      relBadge = '<span class="tag bad">멸망</span>';
    }

    return `<div class="card" style="margin-bottom:8px;opacity:${sf.alive ? 1 : 0.55}">
      <div style="display:flex;align-items:center;gap:10px">
        <div class="officer-portrait">${ruler ? renderPortrait(state, ruler, { size: 48 }) : ''}</div>
        <div style="flex:1;min-width:0">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap">
            <strong><span class="faction-dot" style="background:${f.color}"></span> ${esc(f.name)} <span class="muted" style="font-weight:400">${esc(f.hanja)}</span></strong>
            ${relBadge}
          </div>
          <div style="font-size:12px;color:var(--ink-soft);margin-top:3px">
            군주 ${ruler ? esc(ruler.name) : '없음'} · 성 ${cs.length} · 장수 ${os.length} · ${troopsTxt}
          </div>
          <div style="font-size:11px;color:var(--ink-mute);margin-top:2px">
            특성: ${esc(f.trait?.name || '')} — ${esc(f.trait?.desc || '')} ${elite ? `· 특수 병과: <b>${esc(elite.name)}</b>` : ''}
          </div>
        </div>
      </div>
    </div>`;
  }).join('');

  return `
    <div style="font-size:12px;color:var(--ink-mute);margin-bottom:8px">
      국력 순위와 외교 관계입니다. 외교 명령은 아군 도시의 [외교] 메뉴에서 사신을 보내 실행합니다.
    </div>
    ${rows}
  `;
}

/** 의관·관등·특수 병과 도감 탭 */
export function renderCodexTab(selectedFaction = 'goguryeo') {
  const fids = [...FACTION_IDS, 'neutral'];
  const fid = fids.includes(selectedFaction) ? selectedFaction : 'goguryeo';
  const lore = DRESS_LORE[fid];
  const ranks = rankList(fid);
  const elite = Object.values(TROOP_TYPES).find((t) => t.elite === fid);

  const tabs = fids.map((id) => {
    const f = FACTIONS[id];
    return `<button type="button" class="btn-sm ${id === fid ? 'btn-dark' : ''}" data-codex-faction="${id}">
      <span class="faction-dot" style="background:${f.color}"></span> ${esc(f.name)}
    </button>`;
  }).join(' ');

  const rankCards = ranks.map((r) => `
    <div class="card" style="display:flex;gap:10px;align-items:center;margin-bottom:6px;padding:8px">
      <div class="officer-portrait" style="width:58px;height:58px">${renderRankSample(fid, r)}</div>
      <div style="flex:1;min-width:0">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
          <strong>${esc(r.name)}</strong>
          <span class="muted" style="font-size:11px">${esc(r.hanja)} · ${esc(r.grade)}</span>
          <span class="tag" style="background:${r.dress.robe};color:${['baek', '황색', '오색', '백색', '황포'].includes(r.dress.robeName) ? '#221b14' : '#fff'};border-color:rgba(0,0,0,0.25)">${esc(r.dress.robeName)}</span>
          <span class="tag">지휘 +${fmtNum(r.cmd)}</span>
          ${r.slots ? `<span class="tag">정원 ${r.slots}</span>` : ''}
        </div>
        <div style="font-size:11.5px;color:var(--ink-soft);margin-top:3px">${esc(r.note)}</div>
      </div>
    </div>
  `).join('');

  const boneSection = fid === 'silla' ? `
    <div class="divider"></div>
    <h4 class="serif" style="margin:6px 0">신라 골품제(骨品制)</h4>
    <div style="display:grid;gap:5px;margin-bottom:10px">
      ${BONE_IDS.map((k) => {
        const b = BONES[k];
        return `<div class="card" style="padding:7px 9px;font-size:12px">
          <strong>${esc(b.name)} (${esc(b.hanja)})</strong> — ${esc(b.desc)}
        </div>`;
      }).join('')}
    </div>
  ` : '';

  const eliteSection = elite ? `
    <div class="card" style="margin-bottom:10px;border-color:var(--gold);background:rgba(212,175,100,0.09)">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <strong class="serif">특수 병과: ${esc(elite.name)} (${esc(elite.hanja)})</strong>
        <span class="tag elite">공 ${elite.atk} · 방 ${elite.def} · 이동 ${elite.move}</span>
      </div>
      <div style="font-size:12px;color:var(--ink-soft);margin-top:4px">${esc(elite.desc)}</div>
      <div style="font-size:11.5px;color:var(--ink-mute);margin-top:3px">편성 조건: ${esc(elite.req)}</div>
    </div>
  ` : '';

  return `
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px">${tabs}</div>
    <div class="card" style="margin-bottom:10px">
      <h3 class="serif" style="margin:0 0 6px;font-size:16px">${esc(FACTIONS[fid].name)} 의관(衣冠) — ${esc(lore.title)}</h3>
      <p style="margin:0 0 6px;font-size:12.5px;line-height:1.55">${esc(lore.text)}</p>
      <p style="margin:0;font-size:12px;color:var(--ink-soft)">${esc(lore.rankText)}</p>
    </div>
    ${eliteSection}
    ${boneSection}
    <h4 class="serif" style="margin:6px 0">관등과 공복 (${ranks.length}등급)</h4>
    ${rankCards}
  `;
}

/**
 * 역사 기록 탭. 공개 소식(선전포고·함락·멸망·장수의 생몰)과 아군의 기록만 보인다.
 * 남의 나라의 내사는 기록에 소속이 붙어 있어 애초에 목록에 올리지 않는다
 */
export function renderLogTab(state) {
  const list = state.log.filter((l) => !state.player || !l.faction || l.faction === state.player).reverse().slice(0, 120);
  const rows = list.map((l) => {
    const cls = l.type === 'good' ? 'text-good' : l.type === 'bad' ? 'text-bad' : l.type === 'event' ? 'text-warn' : '';
    return `<div style="padding:5px 0;border-bottom:1px dashed rgba(110,89,64,0.22);font-size:12px">
      <span class="muted" style="margin-right:6px">${l.year}.${String(l.month).padStart(2, '0')}</span>
      <span class="${cls}">${esc(l.text)}</span>
    </div>`;
  }).join('');

  return `
    <div style="margin-bottom:8px">
      <strong class="serif">사기(史記) · 연대기</strong>
      <div class="muted" style="font-size:11.5px;margin-top:3px;line-height:1.45">공개 소식과 아군의 기록만 남습니다. 다른 나라의 내사는 계략 → 밀정이 가져온 보고로만 알 수 있습니다.</div>
    </div>
    ${rows || '<div class="muted">기록이 없습니다.</div>'}
  `;
}
