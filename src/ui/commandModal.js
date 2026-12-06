// 모든 19개 명령(내정·군사·인사·계략·외교·기타)을 한 흐름으로 내리는 모달.
// 한 달 짜리 명령(농업·훈련·징병·계략·외교…)은 여기서 접수만 하고 턴 종료에 실행된다 (engine/orders.js).
import { COMMANDS, maxRecruit, reservedLevy, marketRate, councilAdvice, beingRecruited, levyCostOf, GEAR_STOCK_MAX, LOYALTY_PER_RANK } from '../engine/commands.js';
import { giveOrder } from '../engine/orders.js';
import {
  getCity, getOfficer, stat, idleOfficers, servingOfficers, roninInCity,
  friendlyNeighbors, enemyNeighbors, neighborsOf, citiesOf, canReach,
  atWar, allied, relation, commandCap, canFormType, canAppoint, rankOf, rankHolders,
  BONE_NAME,
} from '../engine/state.js';
import { CITIES } from '../data/cities.js';
import { FACTIONS, FACTION_IDS } from '../data/factions.js';
import {
  STAT_NAMES, TROOP_TYPES, TROOP_TYPE_IDS, MAX_TROOPS_PER_UNIT, MAX_UNITS_PER_SIDE,
  PROVISIONS_PER_TROOP_PER_DAY, BATTLE_DAYS, GOLD_PER_RECRUIT,
} from '../data/constants.js';
import { rankList, rankMinBone, boneById } from '../data/ranks.js';
import { ITEMS } from '../data/items.js';
import { GEAR, GEAR_IDS } from '../data/gear.js';
import { esc, fmtNum } from '../core/util.js';
import { renderPortrait, renderRankSample } from './portrait.js';
import { unitArt } from './assets.js';
import { cityIntel, intelOfficers, spyChance, SPY_COST, INTEL_MONTHS } from '../engine/intel.js';
import { winterPenalty, isMonsoon } from '../engine/season.js';
import { supplyOf, supplyMorale } from '../engine/supply.js';
import { tieWorkLabel } from '../engine/ties.js';
import { houseOf, favorOf, favorLabel, appointmentShift, governorShift, signedFavor, APPOINT_FAVOR, GOVERNOR_FAVOR } from '../engine/houses.js';

/** 임명 창이 처음에 골라 둘 자리: 그 장수가 올라갈 수 있는 가장 높은 자리. 없으면 0 */
function bestPromotion(state, o) {
  const idx = o.faction ? rankList(o.faction).findIndex((_, i) => i > 0 && Number.isInteger(o.rank) && i < o.rank && canAppoint(state, o, i).ok) : -1;
  return idx > 0 ? idx : 0;
}

/** 명령 창에 쓰는 대상 성 이름표. 아는 만큼만 적는다: 모르는 성은 "병력 미상", 밀정 보고는 그때의 숫자와 몇 개월 전 것인지 */
function targetLabel(state, id, prefix = '') {
  const k = cityIntel(state, id);
  const tf = FACTIONS[state.cities[id].owner];
  const rest = k.intel === 'unknown' ? '병력 미상'
    : `병력 ${fmtNum(k.troops)} · 방어 ${k.defense}${k.intel === 'report' ? ` · ${k.age === 0 ? '이번 달' : `${k.age}개월 전`} 보고` : ''}`;
  return `${prefix}${esc(CITIES[id].def.name)} (${esc(tf.name)} · ${rest})`;
}

/**
 * 출진하기 전에 알아 두어야 할 계절과 보급의 사정. 없으면 빈 문자열
 * @returns {string}
 */
function campaignNotes(state, cityId) {
  const c = getCity(state, cityId);
  const out = [];
  const winter = winterPenalty(state, c.owner, state.turn.month);
  if (winter) out.push(`<span class="text-warn">겨울 원정 — 원정군 사기 ${winter.morale} · 이동 ${winter.move} · 군량 소모 +${Math.round((winter.prov - 1) * 100)}%</span>`);
  if (isMonsoon(state.turn.month)) out.push('<span class="text-warn">장마 — 궁병의 위력 −20%</span>');
  if (state.turn.month === 7) out.push('<span class="text-good">수확월 — 이달 안에 함락하면 그 해 수확을 빼앗습니다</span>');
  const sup = supplyOf(state, cityId);
  if (sup.cut) out.push('<span class="text-bad">보급이 끊긴 성 — 원정군의 사기가 크게 낮습니다</span>');
  else if (sup.level < 100) out.push(`<span class="text-warn">보급선이 멀다 — 원정군 사기 ${supplyMorale(sup)}</span>`);
  return out.length ? `<div style="display:flex;flex-direction:column;gap:2px;margin-top:6px;font-size:11.5px">${out.join('')}</div>` : '';
}

/**
 * 명령 실행 모달을 열고, 완료 시 onDone(result)을 호출한다.
 * @param {HTMLElement} modalRoot
 * @param {any} state
 * @param {string} cityId
 * @param {string} cmdId
 * @param {{onDone:(res:any)=>void, onClose:()=>void}} hooks
 * @param {{targetCityId?: string}} [opts] 처음부터 대상 성을 정해 둔다 (적 성 패널의 "밀정 보내기")
 */
/** 인연이 성과에 스미는 명령 (engine/ties.js tieWork) */
const TIE_WORK_CMDS = new Set(['farm', 'trade', 'repair', 'train', 'patrol']);

export function openCommandModal(modalRoot, state, cityId, cmdId, hooks, opts = {}) {
  const cmd = COMMANDS[cmdId];
  const city = getCity(state, cityId);
  if (!cmd || !city) return;

  // 군사 회의는 즉시 조언 모달을 띄운다
  if (cmdId === 'council') {
    const tips = councilAdvice(state, cityId);
    modalRoot.innerHTML = `<div class="modal-backdrop" data-close-bg>
      <div class="modal-box paper-panel">
        <div class="modal-head">
          <h3 class="modal-title">군사 회의 — ${esc(CITIES[cityId].def.name)}</h3>
          <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
        </div>
        <div class="modal-body">
          <p class="muted" style="margin-top:0;font-size:12px">참모들이 현재 도시와 국세를 살핀 뒤 올린 의견입니다.</p>
          ${tips.map((t) => `<div class="card" style="margin-bottom:8px;font-size:13px">${esc(t)}</div>`).join('')}
        </div>
        <div class="modal-foot"><button type="button" class="btn-primary" data-close>확인</button></div>
      </div>
    </div>`;
    modalRoot.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', hooks.onClose));
    modalRoot.querySelector('[data-close-bg]').addEventListener('click', (e) => { if (e.target === e.currentTarget) hooks.onClose(); });
    return;
  }

  const statKey = cmd.stat || 'pol';
  const idle = idleOfficers(state, cityId).slice().sort((a, b) => stat(state, b, statKey) - stat(state, a, statKey));
  const staff = servingOfficers(state, cityId).slice().sort((a, b) => stat(state, b, 'pol') - stat(state, a, 'pol'));
  const ronin = roninInCity(state, cityId);
  const fNeighbors = friendlyNeighbors(state, cityId);
  const eNeighbors = enemyNeighbors(state, cityId);
  const aliveOthers = FACTION_IDS.filter((f) => f !== city.owner && state.factions[f].alive);

  // 모달 내부 입력 상태
  const draft = {
    officerIds: (cmd.officers[0] > 0 && idle.length) ? [idle[0].id] : [],
    targetCityId: cmdId === 'move' ? (fNeighbors[0] || '') : (cmdId === 'attack' || cmdId === 'scheme') ? (eNeighbors[0] || '') : cmdId === 'spy' ? (opts.targetCityId || eNeighbors[0] || '') : '',
    targetOfficerId: cmdId === 'recruit' ? (ronin.find((o) => !beingRecruited(state, o.id))?.id || '') : (cmdId === 'reward' || cmdId === 'govern' || cmdId === 'appoint' || cmdId === 'give') ? ((cmdId === 'govern' ? staff.find((o) => o.id !== city.governor) : null) || staff[0])?.id || '' : '',
    targetFactionId: cmdId === 'diplomacy' ? (aliveOthers[0] || '') : '',
    sub: cmd.subs ? cmd.subs[0].id : '',
    amount: 0,
    amount2: 0,
    amount3: 0,
    provisions: 0,
    breakAlliance: false,
    itemId: city.items[0] || '',
    units: [], // attack용: [{officerId, type, troops}]
    gear: [], // attack용: 실고 가는 공성 병기
  };

  if (cmdId === 'levy' && idle[0]) {
    draft.amount = Math.min(maxRecruit(state, cityId, idle[0]), 3000);
  } else if (cmdId === 'market') {
    draft.sub = 'buy';
    draft.amount = Math.min(city.gold, 500);
  } else if (cmdId === 'diplomacy') {
    draft.amount = Math.min(city.gold, 300);
  } else if (cmdId === 'appoint' && staff[0]) {
    // 올라갈 자리가 있는 장수를 먼저 골라 둔다. 이미 가장 높은 자리에 있는 사람이 걸리면 창이 오류와 함께 열린다
    const rulerId = state.factions[city.owner].ruler;
    const first = staff.find((o) => o.id !== rulerId && bestPromotion(state, o) > 0);
    if (first) {
      draft.targetOfficerId = first.id;
      draft.amount = bestPromotion(state, first);
    } else {
      draft.targetOfficerId = (staff.find((o) => o.id !== rulerId) || staff[0])?.id || '';
      draft.amount = getOfficer(state, draft.targetOfficerId)?.rank || 1;
    }
  } else if (cmdId === 'attack' && idle[0]) {
    const cap = Math.min(commandCap(state, idle[0]), MAX_TROOPS_PER_UNIT, city.troops);
    const defaultType = bestTypeFor(state, idle[0], cityId);
    draft.units = [{ officerId: idle[0].id, type: defaultType, troops: Math.max(0, Math.min(cap, Math.floor(city.troops * 0.7))) }];
    draft.provisions = Math.min(city.food, Math.round(draft.units[0].troops * PROVISIONS_PER_TROOP_PER_DAY * BATTLE_DAYS));
  }

  function bestTypeFor(st, off, cid) {
    for (const tid of TROOP_TYPE_IDS) {
      if (TROOP_TYPES[tid].elite && canFormType(st, off, tid, cid).ok) return tid;
    }
    return 'infantry';
  }

  function buildCtx() {
    const ctx = {
      cityId,
      officerIds: cmdId === 'attack' ? draft.units.map((u) => u.officerId) : draft.officerIds,
      targetCityId: draft.targetCityId || undefined,
      targetOfficerId: draft.targetOfficerId || undefined,
      targetFactionId: draft.targetFactionId || undefined,
      amount: Number(draft.amount) || 0,
      amount2: Number(draft.amount2) || 0,
      amount3: Number(draft.amount3) || 0,
      sub: draft.sub || undefined,
      units: cmdId === 'attack' ? draft.units.map((u) => ({ ...u, troops: Number(u.troops) || 0 })) : undefined,
      provisions: Number(draft.provisions) || 0,
      breakAlliance: !!draft.breakAlliance,
      itemId: draft.itemId || undefined,
      gear: cmdId === 'attack' ? draft.gear : undefined,
    };
    return ctx;
  }

  function render() {
    const ctx = buildCtx();
    const err = cmd.can(state, ctx);
    let body = `<p class="muted" style="margin:0 0 10px;font-size:12px">${esc(cmd.desc)}</p>`;
    if (cmd.deferred) {
      body += `<div class="card" style="margin:0 0 10px;padding:6px 10px;font-size:12px;color:var(--ink-soft);border-color:rgba(212,175,100,0.4);background:rgba(212,175,100,0.07)">이 명령은 <b>턴 종료</b> 때 실행됩니다. 장수의 이번 달 행동과 비용은 지금 묶이고, 턴 종료 전까지 도시 탭에서 거둘 수 있습니다.</div>`;
    }

    // 1) 실행 장수 선택 (attack은 부대 편성 UI에서 처리)
    if (cmd.officers[1] > 0 && cmdId !== 'attack') {
      const multi = cmd.officers[1] > 1;
      body += `<div style="margin-bottom:10px">
        <div style="font-size:12px;font-weight:700;margin-bottom:5px">실행 장수 선택 (${multi ? `최대 ${cmd.officers[1]}명` : '1명'} · 추천: ${STAT_NAMES[statKey] || '정치'})</div>
        <div style="max-height:175px;overflow-y:auto;padding-right:2px">
          ${idle.map((o) => {
            const sel = draft.officerIds.includes(o.id);
            // 인연이 성과에 스미는 일에서는 벗·원수가 같은 성에 있는 장수에 그것을 적어 준다 (engine/ties.js)
            const tie = TIE_WORK_CMDS.has(cmdId) ? tieWorkLabel(state, o) : '';
            return `<div class="officer-item${sel ? ' selected' : ''}" data-pick-off="${o.id}">
              <div class="officer-portrait" style="width:40px;height:40px">${renderPortrait(state, o, { size: 40 })}</div>
              <div class="officer-info">
                <strong>${esc(o.name)}</strong> <span class="tag">${STAT_NAMES[statKey]} ${stat(state, o, statKey)}</span>${tie ? `<span class="tag ${tie.includes('+') ? 'good' : 'bad'}">${tie}</span>` : ''}
                <div class="officer-stats-mini">통${stat(state, o, 'lead')} 무${stat(state, o, 'war')} 지${stat(state, o, 'int')} 정${stat(state, o, 'pol')} 매${stat(state, o, 'cha')}</div>
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>`;
    }

    // 2) 명령별 세부 설정
    if (cmdId === 'levy') {
      const o = draft.officerIds[0] ? getOfficer(state, draft.officerIds[0]) : null;
      const maxN = o ? maxRecruit(state, cityId, o) : 0;
      if (draft.amount > maxN) draft.amount = maxN;
      const cost = levyCostOf(state, city, Math.floor(draft.amount));
      const reserved = reservedLevy(state, cityId);
      body += `<div class="card">
        <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px">
          <span>징병 수: <strong>${fmtNum(draft.amount)}</strong>명</span>
          <span class="muted">필요 금: ${fmtNum(cost)} (보유 ${fmtNum(city.gold)})</span>
        </div>
        <input type="range" min="0" max="${maxN}" step="100" value="${draft.amount}" data-range="amount"/>
        <div class="muted" style="font-size:11px;margin-top:4px">최대 징병 가능: ${fmtNum(maxN)}명 (징병 시 치안이 소폭 떨어집니다)${reserved ? `<br/>이번 달에 이미 징병을 명한 <b>${fmtNum(reserved)}명</b>이 턴 종료에 들어옵니다.` : ''}</div>
      </div>`;
    } else if (cmdId === 'move') {
      body += `<div class="card" style="display:grid;gap:8px">
        <label style="font-size:12px">이동 대상 아군 도시
          <select data-field="targetCityId" style="width:100%;margin-top:4px">
            ${fNeighbors.map((id) => `<option value="${id}" ${draft.targetCityId === id ? 'selected' : ''}>${esc(CITIES[id].def.name)} (병력 ${fmtNum(state.cities[id].troops)})</option>`).join('')}
          </select>
        </label>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px"><span>병사 이송</span><strong>${fmtNum(draft.amount)} / ${fmtNum(city.troops)}</strong></div>
          <input type="range" min="0" max="${city.troops}" step="500" value="${draft.amount}" data-range="amount"/>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px"><span>금 이송</span><strong>${fmtNum(draft.amount2)} / ${fmtNum(city.gold)}</strong></div>
          <input type="range" min="0" max="${city.gold}" step="100" value="${draft.amount2}" data-range="amount2"/>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px"><span>식량 이송</span><strong>${fmtNum(draft.amount3)} / ${fmtNum(city.food)}</strong></div>
          <input type="range" min="0" max="${city.food}" step="200" value="${draft.amount3}" data-range="amount3"/>
        </div>
      </div>`;
    } else if (cmdId === 'attack') {
      const onMap = !!state.settings?.onMapBattle;
      const target = draft.targetCityId ? getCity(state, draft.targetCityId) : null;
      const reach = target ? canReach(state, cityId, target.id) : { ok: false, sea: false };
      const isAlly = !!(target && allied(state, city.owner, target.owner));
      const usedTroops = draft.units.reduce((s, u) => s + Number(u.troops || 0), 0);
      const minProv = Math.round(usedTroops * PROVISIONS_PER_TROOP_PER_DAY * 8);
      const recProv = Math.round(usedTroops * PROVISIONS_PER_TROOP_PER_DAY * BATTLE_DAYS);
      const pickIds = new Set(draft.units.map((u) => u.officerId));
      // 공성 팁: 병력 우위가 분명하지 않으면 수비군의 출격에 밀린다. 적 병력은 밀정 보고가 있어야 알 수 있다
      const tk = target ? cityIntel(state, target.id) : null;
      const targetKnown = !!tk && tk.intel !== 'unknown';
      const ratio = targetKnown && tk.troops > 0 ? usedTroops / tk.troops : null;
      const intelTag = target && !targetKnown
        ? '<span class="tag">적 병력 미상</span><span class="muted" style="font-size:11.5px">계략 → 밀정을 보내 살필 수 있습니다.</span>'
        : target && tk.intel === 'report' ? `<span class="tag gold">밀정 보고 · ${tk.age === 0 ? '이번 달' : `${tk.age}개월 전`}</span>` : '';
      const ratioTag = !onMap || !target ? '' : ratio >= 2 ? '<span class="tag good">병력 우위 — 공성 유리</span>'
        : ratio >= 1.2 ? '<span class="tag gold">약간 우위 — 성벽을 먼저 무너뜨려야</span>'
        : '<span class="tag bad">병력 열세 — 수비군 출격에 밀릴 수 있음</span>';

      if (onMap) {
        body += `<div class="card" style="margin-bottom:8px;border-color:rgba(212,175,100,0.4);background:rgba(212,175,100,0.07)">
          <label style="font-size:12px;font-weight:700">진군 목표 (선택)
            <select data-field="targetCityId" style="width:100%;margin-top:4px">
              <option value="" ${draft.targetCityId ? '' : 'selected'}>목표 없음 — 지도 위에서 직접 지휘</option>
              ${eNeighbors.map((id) => {
                const tc = state.cities[id];
                const tf = FACTIONS[tc.owner];
                const r = canReach(state, cityId, id);
                return `<option value="${id}" ${draft.targetCityId === id ? 'selected' : ''}>${targetLabel(state, id, r.sea ? '⚓ ' : '')}</option>`;
              }).join('')}
            </select>
          </label>
          ${target ? `${intelTag}${ratioTag}${reach.sea ? '<div class="text-warn" style="font-size:11.5px;margin-top:5px">⚓ 해로를 건넙니다. 수군 특기가 없거나 왜가 아니면 항해 중 병력의 일부를 잃습니다.</div>' : ''}
          ${isAlly ? `<label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px" class="text-bad">
            <input type="checkbox" data-check="breakAlliance" ${draft.breakAlliance ? 'checked' : ''}/> 동맹을 파기하고 공격합니다 (관계 급락)
          </label>` : ''}` : ''}
          <div class="muted" style="font-size:11.5px;margin-top:6px;line-height:1.5">
            출진한 부대는 지도 위에 놓입니다. 부대를 누른 뒤 <b>청색 길목</b>으로 진군하고 <b>적 부대·적 성</b>을 눌러 교전·공성하세요.<br/>
            성벽은 방어치만큼 수비를 돕고 <b>수비군의 출격 반격은 한 달에 한 번</b> 가장 먼저 달려든 부대에게 집중됩니다. 튼튼한 부대(개마무사 등)부터 공성에 투입하고, 궁병은 사거리 2에서 반격 없이 성을 쏠 수 있습니다.
          </div>
        </div>`;
      } else {
        body += `<div class="card" style="margin-bottom:8px">
          <label style="font-size:12px;font-weight:700">공격 대상 도시
            <select data-field="targetCityId" style="width:100%;margin-top:4px">
              ${eNeighbors.map((id) => {
                const tc = state.cities[id];
                const tf = FACTIONS[tc.owner];
                const r = canReach(state, cityId, id);
                return `<option value="${id}" ${draft.targetCityId === id ? 'selected' : ''}>${targetLabel(state, id, r.sea ? '⚓ ' : '')}</option>`;
              }).join('')}
            </select>
          </label>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px">${target ? intelTag : ''}${reach.sea ? `<span class="text-warn" style="font-size:11.5px">⚓ 해로 원정입니다. 수군 특기가 없거나 왜가 아니면 항해 중 병력 10% 손실이 생길 수 있습니다.</span>` : ''}</div>
          ${isAlly ? `<label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:12px" class="text-bad">
            <input type="checkbox" data-check="breakAlliance" ${draft.breakAlliance ? 'checked' : ''}/> 동맹을 파기하고 공격합니다 (관계 급락)
          </label>` : ''}
          ${campaignNotes(state, cityId)}
          <div class="muted" style="font-size:11.5px;margin-top:7px;line-height:1.55">
            전투는 <b>별도의 전술 지도</b>(15×13)에서 직접 지휘합니다. <b>성문을 부수고 本陣을 점령</b>하면 승리이며 기한은 <b>${BATTLE_DAYS}일</b>입니다.
            보병·창병이 성문을 잘 부수고 기병은 절반의 위력이니, 거점 공략에는 보병을 함께 편성하십시오. 전투가 시작되면 <b>[위임]</b>으로 컴퓨터에 맡길 수도 있습니다.
          </div>
        </div>`;
      }

      body += `<div style="font-size:12px;font-weight:700;margin-bottom:4px">출전 부대 편성 (${draft.units.length}/${MAX_UNITS_PER_SIDE}부대 · 총 병력 ${fmtNum(usedTroops)} / ${fmtNum(city.troops)})</div>`;
      body += `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px">
        ${idle.map((o) => {
          const on = pickIds.has(o.id);
          return `<button type="button" class="btn-sm ${on ? 'btn-primary' : ''}" data-toggle-unit="${o.id}">
            ${esc(o.name)} (통${stat(state, o, 'lead')} 무${stat(state, o, 'war')})
          </button>`;
        }).join('')}
      </div>`;

      body += draft.units.map((u, idx) => {
        const o = getOfficer(state, u.officerId);
        const cap = Math.min(commandCap(state, o), MAX_TROOPS_PER_UNIT);
        const remain = Math.max(0, city.troops - usedTroops + Number(u.troops || 0));
        const maxU = Math.min(cap, remain);
        const typeOpts = TROOP_TYPE_IDS.map((tid) => {
          const t = TROOP_TYPES[tid];
          if (t.elite && t.elite !== city.owner) return '';
          const chk = canFormType(state, o, tid, cityId);
          const label = t.elite ? `★ ${t.name}(${t.hanja})${chk.ok ? '' : ` — 불가: ${chk.reason}`}` : `${t.name}(${t.hanja})`;
          return `<option value="${tid}" ${u.type === tid ? 'selected' : ''} ${chk.ok ? '' : 'disabled'}>${esc(label)}</option>`;
        }).join('');
        return `<div class="card" style="margin-bottom:6px;padding:8px">
          <div style="display:flex;align-items:center;gap:8px;justify-content:space-between;flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:8px">
              <div class="cm-unit-art"><img src="${unitArt(u.type)}" alt="${esc(TROOP_TYPES[u.type].name)}" loading="lazy"/></div>
              <div style="display:flex;align-items:center;gap:6px">
                <div class="officer-portrait" style="width:36px;height:36px">${renderPortrait(state, o, { size: 36 })}</div>
                <div>
                  <strong>${esc(o.name)}</strong>
                  <div class="muted" style="font-size:11px">한도 ${fmtNum(cap)} · ${esc(rankOf(state, o)?.name || '')}</div>
                </div>
              </div>
            </div>
            <select data-unit-type="${idx}" style="font-size:12px">${typeOpts}</select>
          </div>
          <div style="margin-top:6px">
            <div style="display:flex;justify-content:space-between;font-size:12px"><span>배치 병력</span><strong>${fmtNum(u.troops)}명</strong></div>
            <input type="range" min="500" max="${Math.max(500, maxU)}" step="100" value="${Math.min(u.troops, maxU)}" data-unit-troops="${idx}"/>
          </div>
        </div>`;
      }).join('');

      body += `<div class="card" style="margin-top:6px">
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
          <span>군량 휴대</span>
          <strong>${fmtNum(draft.provisions)} (권장 ${fmtNum(recProv)} / 보유 ${fmtNum(city.food)})</strong>
        </div>
        <input type="range" min="${Math.min(city.food, minProv)}" max="${city.food}" step="100" value="${Math.min(city.food, Math.max(draft.provisions, minProv))}" data-range="provisions"/>
      </div>`;
      // 공성 병기: 성에 쌓아 둔 것을 고른다 (없으면 [병기]로 먼저 만들어야 한다)
      const stock = city.gear || {};
      const owned = GEAR_IDS.filter((id) => stock[id] > 0);
      const booked = (state.pending.orders || []).some((o) => o.cmdId === 'gear' && o.cityId === cityId && !owned.includes(o.ctx?.sub));
      body += `<div class="card" style="margin-top:6px">
        <div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;font-weight:700;margin-bottom:4px;flex-wrap:wrap">
          <span>공성 병기</span><span class="muted" style="font-weight:400">종류마다 하나씩 실고 간다</span>
        </div>
        ${owned.length ? `<div style="display:grid;gap:5px">${owned.map((id) => `<label style="display:flex;gap:7px;align-items:flex-start;font-size:12px;cursor:pointer">
          <input type="checkbox" data-gear="${id}" ${draft.gear.includes(id) ? 'checked' : ''} style="margin-top:3px"/>
          <span><b>${esc(GEAR[id].name)}</b> <span class="muted">${esc(GEAR[id].hanja)} · 보유 ${stock[id]}</span><br/><span class="muted" style="font-size:11px">${esc(GEAR[id].desc)}</span></span>
        </label>`).join('')}</div>
        <div class="muted" style="font-size:11px;margin-top:5px">성을 함락하면 쓰고 남은 병기는 그 성의 병기고로 옮겨진다. 패하면 버리고 물러난다.</div>` : `<div class="muted" style="font-size:11.5px">이 성에는 병기가 없습니다. [군사 › 병기]로 미리 만들어 두십시오.${booked ? ' 이번 달 만들고 있는 병기는 턴 종료에 창고에 들어옵니다.' : ''}</div>`}
      </div>`;
    } else if (cmdId === 'gear') {
      const stock = city.gear || {};
      const sub = cmd.subs.find((x) => x.id === draft.sub) || cmd.subs[0];
      body += `<div class="card">
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
          ${cmd.subs.map((x) => `<button type="button" class="btn-sm ${x.id === sub.id ? 'btn-primary' : ''}" data-sub="${x.id}">${esc(x.name)} <span class="muted" style="font-weight:400">${esc(GEAR[x.id].hanja)}</span></button>`).join('')}
        </div>
        <div style="font-size:12.5px;line-height:1.5">${esc(sub.desc)}</div>
        <div class="muted" style="font-size:12px;margin-top:6px">비용 금 ${sub.cost} (보유 ${fmtNum(city.gold)}) · 보유 ${stock[sub.id] || 0} / ${GEAR_STOCK_MAX}개 · 턴 종료에 하나가 완성된다${sub.id === 'poseok' ? '<br/>포석은 정교한 기계라 공성 특기가 있거나 지력 70 이상인 장수가 만들어야 한다' : ''}</div>
      </div>`;
    } else if (cmdId === 'recruit') {
      body += `<div class="card">
        <div style="font-size:12px;font-weight:700;margin-bottom:6px">등용할 재야 인물</div>
        ${ronin.map((o) => {
          // 다른 장수가 이미 설득하러 간 인재는 이번 달에는 다시 청할 수 없다
          const busy = beingRecruited(state, o.id);
          return `
          <div class="officer-item${busy ? ' acted' : draft.targetOfficerId === o.id ? ' selected' : ''}" ${busy ? '' : `data-pick-target-off="${o.id}"`}>
            <div class="officer-portrait" style="width:40px;height:40px">${renderPortrait(state, o, { size: 40 })}</div>
            <div class="officer-info">
              <strong>${esc(o.name)}</strong> <span class="muted">${esc(o.hanja)}</span>${busy ? ' <span class="tag gold">설득 중</span>' : ''}
              <div class="officer-stats-mini">통${o.lead} 무${o.war} 지${o.int} 정${o.pol} 매${o.cha}</div>
            </div>
          </div>
        `; }).join('')}
      </div>`;
    } else if (cmdId === 'appoint') {
      const targetOff = draft.targetOfficerId ? getOfficer(state, draft.targetOfficerId) : null;
      const rList = rankList(city.owner);
      const selRank = rList[draft.amount];
      body += `<div class="card" style="display:grid;gap:8px">
        <label style="font-size:12px;font-weight:700">대상 장수
          <select data-field="targetOfficerId" style="width:100%;margin-top:4px">
            ${staff.filter((o) => state.factions[city.owner].ruler !== o.id).map((o) => {
              const cr = rankOf(state, o);
              const bone = o.faction === 'silla' && o.bone ? ` · ${BONE_NAME[o.bone]}` : '';
              const hs = houseOf(state, o);
              return `<option value="${o.id}" ${draft.targetOfficerId === o.id ? 'selected' : ''}>${esc(o.name)} (현재 ${esc(cr?.name || '없음')}${bone} · 충성 ${o.loyalty}${hs ? ` · ${esc(hs.name)}` : ''})</option>`;
            }).join('')}
          </select>
          ${targetOff && houseOf(state, targetOff) ? (() => {
            // 이번 임명으로 충성과 가문의 신뢰가 어떻게 움직이는지 미리 보여 준다 (engine/houses.js). 자리가 오른 만큼만 오르고 내리면 그만큼 내려간다
            const h = houseOf(state, targetOff);
            const f = favorOf(state, targetOff);
            const shift = appointmentShift(Number(draft.amount), targetOff.rank);
            const moves = shift
              ? [`충성 ${signedFavor(LOYALTY_PER_RANK * shift.steps)}`, `${h.name} 신뢰 ${signedFavor(shift.own)}${shift.others ? ` · 그 밖의 가문 ${signedFavor(shift.others)}` : ''}`]
              : [];
            const need = selRank ? rankMinBone(targetOff.faction, selRank, state.turn.year) : 0;
            const waived = targetOff.faction === 'silla' && need > 0 && boneById(targetOff.bone).id > need;
            return `<div class="house-hint">${esc(h.name)} <span class="muted">${esc(h.hanja)}</span> — 신뢰 <b>${f}</b> <span class="muted">(${favorLabel(f)})</span> ${moves.length ? ` · 이번 임명: <b>${esc(moves.join(' · '))}</b><br/><span class="muted">한 단계에 충성 ${LOYALTY_PER_RANK} · 가문의 신뢰 ${APPOINT_FAVOR}. 내리면 그만큼 내려간다.</span>` : !bestPromotion(state, targetOff) ? '<br/><span class="muted">올라갈 수 있는 자리가 없습니다(정원이 찼거나 골품이 맞지 않습니다). 내리려면 자리를 직접 고르십시오.</span>' : ''}${waived ? '<br/>파격 등용 — 국책 「골품 완화」이 선 계절에만 가능하다. 한 번 오르면 국책이 끝나도 자리를 지킨다.' : ''}</div>`;
          })() : ''}
        </label>
        <label style="font-size:12px;font-weight:700">임명할 관등
          <select data-field="amount" style="width:100%;margin-top:4px">
            ${rList.map((r, idx) => {
              if (idx === 0) return '';
              const chk = targetOff ? canAppoint(state, targetOff, idx) : { ok: false, reason: '' };
              const used = r.slots ? ` (${rankHolders(state, city.owner, idx).length}/${r.slots})` : '';
              return `<option value="${idx}" ${Number(draft.amount) === idx ? 'selected' : ''} ${chk.ok ? '' : 'disabled'}>
                ${esc(r.name)} [${esc(r.grade)}]${used} · 지휘 +${fmtNum(r.cmd)} ${chk.ok ? '' : `— ${esc(chk.reason || '')}`}
              </option>`;
            }).join('')}
          </select>
        </label>
        ${selRank ? `<div style="display:flex;gap:10px;align-items:center;padding-top:4px">
          <div class="officer-portrait" style="width:56px;height:56px">${renderRankSample(city.owner, selRank)}</div>
          <div style="font-size:12px">
            <strong>${esc(selRank.name)} (${esc(selRank.hanja)})</strong> · ${esc(selRank.dress.robeName)} 공복<br/>
            <span class="muted">${esc(selRank.note)}</span>
          </div>
        </div>` : ''}
      </div>`;
    } else if (cmdId === 'govern' || cmdId === 'reward') {
      body += `<div class="card">
        <label style="font-size:12px;font-weight:700">${cmdId === 'govern' ? '태수로 세울 장수 (정치가 높을수록 수입·수확 증가)' : '포상할 장수 (금 100 소모, 충성 증가)'}
          <select data-field="targetOfficerId" style="width:100%;margin-top:4px">
            ${staff.map((o) => `<option value="${o.id}" ${draft.targetOfficerId === o.id ? 'selected' : ''}>${esc(o.name)} (정치 ${stat(state, o, 'pol')} · 충성 ${o.loyalty})</option>`).join('')}
          </select>
        </label>
        ${cmdId === 'govern' && draft.targetOfficerId ? (() => {
          // 가문의 신뢰가 어떻게 움직이는지 미리 보여 준다 (engine/houses.js). 이미 태수인 사람을 다시 임명하는 일은 아무것도 바꾸지 않는다
          const t = getOfficer(state, draft.targetOfficerId);
          const h = t ? houseOf(state, t) : null;
          if (!t || !h) return '';
          if (city.governor === t.id) return '<div class="house-hint">이미 이 성의 태수입니다.</div>';
          const f = favorOf(state, t);
          const shift = governorShift(state, t, city.governor);
          return `<div class="house-hint">${esc(h.name)} — 신뢰 <b>${f}</b> <span class="muted">(${favorLabel(f)})</span>${shift ? ` · 태수를 맡으면 <b>${esc(shift.house.name)} +${GOVERNOR_FAVOR} · ${esc(shift.prevHouse.name)} −${GOVERNOR_FAVOR}</b>` : ''}<br/><span class="muted">앉아 있던 태수를 다른 가문이 대신하면 새 태수의 가문은 신뢰가 오르고 자리를 내준 가문은 내려간다.</span></div>`;
        })() : ''}
      </div>`;
    } else if (cmdId === 'give') {
      body += `<div class="card" style="display:grid;gap:8px">
        <label style="font-size:12px;font-weight:700">하사할 보물 (도시 창고)
          <select data-field="itemId" style="width:100%;margin-top:4px">
            ${city.items.map((id) => `<option value="${id}" ${draft.itemId === id ? 'selected' : ''}>${esc(ITEMS[id]?.name || id)} — ${esc(ITEMS[id]?.desc || '')}</option>`).join('')}
          </select>
        </label>
        <label style="font-size:12px;font-weight:700">받을 장수
          <select data-field="targetOfficerId" style="width:100%;margin-top:4px">
            ${staff.map((o) => `<option value="${o.id}" ${draft.targetOfficerId === o.id ? 'selected' : ''}>${esc(o.name)} (충성 ${o.loyalty})</option>`).join('')}
          </select>
        </label>
      </div>`;
    } else if (cmdId === 'spy') {
      const o = draft.officerIds[0] ? getOfficer(state, draft.officerIds[0]) : null;
      // 이웃한 남의 성을 먼저, 그 다음은 세력·이름순
      const near = new Set(eNeighbors);
      const targets = Object.values(state.cities)
        .filter((tc) => tc.owner !== city.owner)
        .sort((a, b) => Number(near.has(b.id)) - Number(near.has(a.id)) || FACTION_IDS.indexOf(a.owner) - FACTION_IDS.indexOf(b.owner));
      // 그 성에 누가 있는지 알면(밀정 보고) 실제 지력으로, 모르면 흔한 값으로 성공률을 가늠한다
      const tk = draft.targetCityId ? cityIntel(state, draft.targetCityId) : null;
      const guards = tk && tk.intel !== 'unknown' ? intelOfficers(state, tk).map((x) => stat(state, x, 'int')) : [];
      const chance = o ? spyChance(state, o, guards.length ? Math.max(...guards) : 45) : 0;
      body += `<div class="card" style="display:grid;gap:8px">
        <label style="font-size:12px;font-weight:700">정찰할 도시 (아군이 아닌 모든 성)
          <select data-field="targetCityId" style="width:100%;margin-top:4px">
            <option value="" ${draft.targetCityId ? '' : 'selected'}>도시를 고르십시오</option>
            ${targets.map((tc) => `<option value="${tc.id}" ${draft.targetCityId === tc.id ? 'selected' : ''}>${near.has(tc.id) ? '· 이웃 ' : ''}${targetLabel(state, tc.id)}</option>`).join('')}
          </select>
        </label>
        ${o ? `<div class="muted" style="font-size:12px;line-height:1.55">
          예상 성공률 <b>${Math.round(chance * 100)}%</b> (${guards.length ? '그 성에 안다고 하는 장수의 지력으로 계산' : '적 장수의 지력에 따라 달라집니다'}) · 비용 금 ${SPY_COST}<br/>
          성공하면 병력·방어·식량·주둔 장수를 ${INTEL_MONTHS}개월 동안 볼 수 있습니다. 지력이 높을수록 숫자가 정확합니다.
        </div>` : ''}
      </div>`;
    } else if (cmdId === 'scheme') {
      const targetCity = draft.targetCityId ? getCity(state, draft.targetCityId) : null;
      // 그 성에 누가 있는지는 밀정 보고가 있어야 안다. 모르면 매수할 장수를 고를 수 없다
      const tk = targetCity ? cityIntel(state, targetCity.id) : null;
      const enemyStaff = tk && tk.intel !== 'unknown' ? intelOfficers(state, tk).filter((o) => state.factions[targetCity.owner]?.ruler !== o.id) : [];
      if (draft.sub === 'bribe' && !enemyStaff.some((o) => o.id === draft.targetOfficerId)) {
        draft.targetOfficerId = enemyStaff[0]?.id || '';
      }
      body += `<div class="card" style="display:grid;gap:8px">
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px">
          ${cmd.subs.map((s) => `<button type="button" data-sub="${s.id}" class="${draft.sub === s.id ? 'btn-primary' : ''}" style="text-align:left">
            <div><strong>${esc(s.name)}</strong> <span style="font-size:11px">(금 ${s.cost})</span></div>
            <div style="font-size:11px;opacity:0.85">${esc(s.desc)}</div>
          </button>`).join('')}
        </div>
        <label style="font-size:12px;font-weight:700">대상 적 도시 (전쟁 중인 이웃)
          <select data-field="targetCityId" style="width:100%;margin-top:4px">
            ${eNeighbors.map((id) => `<option value="${id}" ${draft.targetCityId === id ? 'selected' : ''}>${targetLabel(state, id)}</option>`).join('')}
          </select>
        </label>
        ${draft.sub === 'bribe' ? (enemyStaff.length
          ? `<label style="font-size:12px;font-weight:700">매수할 적 장수
          <select data-field="targetOfficerId" style="width:100%;margin-top:4px">
            ${enemyStaff.map((o) => `<option value="${o.id}" ${draft.targetOfficerId === o.id ? 'selected' : ''}>${esc(o.name)} (지${stat(state, o, 'int')} 정${stat(state, o, 'pol')})</option>`).join('')}
          </select>
        </label>`
          : `<div class="text-warn" style="font-size:12px">그 성에 누가 있는지 모릅니다. 먼저 <b>계략 → 밀정</b>을 보내 살피십시오.</div>`) : ''}
      </div>`;
    } else if (cmdId === 'diplomacy') {
      const you = draft.targetFactionId;
      const rel = you ? relation(state, city.owner, you) : 0;
      const warTargets = you ? Object.values(state.cities).filter((tc) => tc.owner !== 'neutral' && atWar(state, city.owner, tc.owner) && atWar(state, you, tc.owner)) : [];
      if (draft.sub === 'aid' && !warTargets.some((c) => c.id === draft.targetCityId)) {
        draft.targetCityId = warTargets[0]?.id || '';
      }
      body += `<div class="card" style="display:grid;gap:8px">
        <div style="display:flex;flex-wrap:wrap;gap:5px">
          ${cmd.subs.map((s) => `<button type="button" class="btn-sm ${draft.sub === s.id ? 'btn-primary' : ''}" data-sub="${s.id}">${esc(s.name)}${s.cost ? ` (금${s.cost})` : ''}</button>`).join('')}
        </div>
        <div class="muted" style="font-size:12px">${esc(cmd.subs.find((s) => s.id === draft.sub)?.desc || '')}</div>
        <label style="font-size:12px;font-weight:700">상대 세력
          <select data-field="targetFactionId" style="width:100%;margin-top:4px">
            ${aliveOthers.map((fid) => {
              const status = atWar(state, city.owner, fid) ? '전쟁 중' : allied(state, city.owner, fid) ? '동맹' : `우호 ${relation(state, city.owner, fid)}`;
              return `<option value="${fid}" ${you === fid ? 'selected' : ''}>${esc(FACTIONS[fid].name)} (${status})</option>`;
            }).join('')}
          </select>
        </label>
        ${you ? `<div class="muted" style="font-size:12px">현재 관계: 우호 ${rel}</div>` : ''}
        ${draft.sub === 'gift' ? `<div>
          <div style="display:flex;justify-content:space-between;font-size:12px"><span>선물 금액</span><strong>금 ${fmtNum(draft.amount)} / ${fmtNum(city.gold)}</strong></div>
          <input type="range" min="100" max="${Math.max(100, city.gold)}" step="50" value="${Math.min(city.gold, Math.max(100, draft.amount))}" data-range="amount"/>
        </div>` : ''}
        ${draft.sub === 'aid' ? `<label style="font-size:12px;font-weight:700">공동 공격 목표 도시
          <select data-field="targetCityId" style="width:100%;margin-top:4px">
            ${warTargets.map((tc) => `<option value="${tc.id}" ${draft.targetCityId === tc.id ? 'selected' : ''}>${esc(CITIES[tc.id].def.name)} (${esc(FACTIONS[tc.owner].name)})</option>`).join('')}
          </select>
        </label>` : ''}
      </div>`;
    } else if (cmdId === 'market') {
      const o = draft.officerIds[0] ? getOfficer(state, draft.officerIds[0]) : null;
      const rate = marketRate(state, cityId, o);
      const isBuy = draft.sub !== 'sell';
      const maxVal = isBuy ? city.gold : city.food;
      if (draft.amount > maxVal) draft.amount = maxVal;
      const out = isBuy ? Math.round(draft.amount * rate.buy) : Math.round(draft.amount / rate.sell);
      body += `<div class="card" style="display:grid;gap:8px">
        <div style="display:flex;gap:6px">
          <button type="button" class="${isBuy ? 'btn-primary' : ''}" data-sub="buy" style="flex:1">식량 구매 (금 → 식량)</button>
          <button type="button" class="${!isBuy ? 'btn-primary' : ''}" data-sub="sell" style="flex:1">식량 판매 (식량 → 금)</button>
        </div>
        <div class="muted" style="font-size:12px">${isBuy ? `금 1당 식량 ${rate.buy}` : `식량 ${rate.sell}당 금 1`}</div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px">
            <span>${isBuy ? '지불할 금' : '판매할 식량'}: <strong>${fmtNum(draft.amount)}</strong></span>
            <span>예상 획득: <strong>${isBuy ? `식량 ${fmtNum(out)}` : `금 ${fmtNum(out)}`}</strong></span>
          </div>
          <input type="range" min="0" max="${maxVal}" step="100" value="${draft.amount}" data-range="amount"/>
        </div>
      </div>`;
    }

    const errBox = err ? `<div class="card text-bad" style="margin-top:10px;border-color:rgba(227,101,91,0.55);background:rgba(201,63,52,0.16);font-size:12px">${esc(err.reason)}</div>` : '';

    modalRoot.innerHTML = `<div class="modal-backdrop" data-close-bg>
      <div class="modal-box paper-panel">
        <div class="modal-head">
          <h3 class="modal-title">${esc(cmd.name)} — ${esc(CITIES[cityId].def.name)}</h3>
          <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
        </div>
        <div class="modal-body">${body}${errBox}</div>
        <div class="modal-foot">
          <button type="button" data-close>취소</button>
          <button type="button" class="btn-primary" data-exec ${err ? 'disabled' : ''}>${cmd.deferred ? '명령 내리기' : '실행'}</button>
        </div>
      </div>
    </div>`;

    // 이벤트 연결
    modalRoot.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', hooks.onClose));
    modalRoot.querySelector('[data-close-bg]').addEventListener('click', (e) => { if (e.target === e.currentTarget) hooks.onClose(); });

    modalRoot.querySelectorAll('[data-pick-off]').forEach((el) => {
      el.addEventListener('click', () => {
        const oid = el.getAttribute('data-pick-off');
        if (cmd.officers[1] > 1) {
          if (draft.officerIds.includes(oid)) draft.officerIds = draft.officerIds.filter((x) => x !== oid);
          else if (draft.officerIds.length < cmd.officers[1]) draft.officerIds = [...draft.officerIds, oid];
        } else {
          draft.officerIds = [oid];
        }
        render();
      });
    });

    modalRoot.querySelectorAll('[data-pick-target-off]').forEach((el) => {
      el.addEventListener('click', () => {
        draft.targetOfficerId = el.getAttribute('data-pick-target-off');
        render();
      });
    });

    modalRoot.querySelectorAll('[data-sub]').forEach((el) => {
      el.addEventListener('click', () => {
        draft.sub = el.getAttribute('data-sub');
        if (cmdId === 'market') draft.amount = Math.min(draft.sub === 'buy' ? city.gold : city.food, 500);
        render();
      });
    });

    modalRoot.querySelectorAll('[data-gear]').forEach((el) => {
      el.addEventListener('change', () => {
        const id = el.getAttribute('data-gear');
        if (/** @type {HTMLInputElement} */ (el).checked) draft.gear = [...draft.gear, id];
        else draft.gear = draft.gear.filter((x) => x !== id);
        render();
      });
    });

    modalRoot.querySelectorAll('[data-field]').forEach((el) => {
      el.addEventListener('change', () => {
        const f = el.getAttribute('data-field');
        draft[f] = /** @type {HTMLSelectElement} */ (el).value;
        if (f === 'amount') draft.amount = Number(draft.amount);
        // 임명 창에서 장수를 바꾸면 그 장수가 올라갈 수 있는 가장 높은 자리로 함께 옮긴다. 올라갈 자리가 없으면 지금 자리에 둔다 —
        // 전 사람의 자리에 그대로 걸려 있다면 실수로 강등하게 된다. 내리는 것은 늘 직접 골라야 한다
        if (f === 'targetOfficerId' && cmdId === 'appoint') {
          const o = getOfficer(state, draft.targetOfficerId);
          const best = o ? bestPromotion(state, o) : 0;
          draft.amount = best > 0 ? best : o?.rank ?? draft.amount;
        }
        render();
      });
    });

    modalRoot.querySelectorAll('[data-range]').forEach((el) => {
      el.addEventListener('input', () => {
        const f = el.getAttribute('data-range');
        draft[f] = Number(/** @type {HTMLInputElement} */ (el).value);
        render();
      });
    });

    modalRoot.querySelectorAll('[data-check]').forEach((el) => {
      el.addEventListener('change', () => {
        const f = el.getAttribute('data-check');
        draft[f] = /** @type {HTMLInputElement} */ (el).checked;
        render();
      });
    });

    modalRoot.querySelectorAll('[data-toggle-unit]').forEach((el) => {
      el.addEventListener('click', () => {
        const oid = el.getAttribute('data-toggle-unit');
        const exists = draft.units.findIndex((u) => u.officerId === oid);
        if (exists >= 0) {
          draft.units.splice(exists, 1);
        } else if (draft.units.length < MAX_UNITS_PER_SIDE) {
          const o = getOfficer(state, oid);
          const used = draft.units.reduce((s, u) => s + Number(u.troops || 0), 0);
          const remain = Math.max(0, city.troops - used);
          const cap = Math.min(commandCap(state, o), MAX_TROOPS_PER_UNIT, remain);
          draft.units.push({ officerId: oid, type: bestTypeFor(state, o, cityId), troops: Math.max(500, Math.min(cap, 3000)) });
        }
        const total = draft.units.reduce((s, u) => s + Number(u.troops || 0), 0);
        draft.provisions = Math.min(city.food, Math.round(total * PROVISIONS_PER_TROOP_PER_DAY * BATTLE_DAYS));
        render();
      });
    });

    modalRoot.querySelectorAll('[data-unit-type]').forEach((el) => {
      el.addEventListener('change', () => {
        const idx = Number(el.getAttribute('data-unit-type'));
        draft.units[idx].type = /** @type {HTMLSelectElement} */ (el).value;
        render();
      });
    });

    modalRoot.querySelectorAll('[data-unit-troops]').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.getAttribute('data-unit-troops'));
        draft.units[idx].troops = Number(/** @type {HTMLInputElement} */ (el).value);
        const total = draft.units.reduce((s, u) => s + Number(u.troops || 0), 0);
        draft.provisions = Math.min(city.food, Math.round(total * PROVISIONS_PER_TROOP_PER_DAY * BATTLE_DAYS));
        render();
      });
    });

    const execBtn = modalRoot.querySelector('[data-exec]');
    if (execBtn) {
      execBtn.addEventListener('click', () => {
        const res = giveOrder(state, cmdId, buildCtx());
        hooks.onDone(res);
      });
    }
  }

  render();
}
