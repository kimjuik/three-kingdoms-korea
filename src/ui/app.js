// 메인 애플리케이션 컨트롤러: 타이틀 → 시나리오/세력 선택 → 회화 전략 지도 → 전술 전투 → 엔딩
import { SCENARIOS } from '../data/scenarios.js';
import { FACTIONS, PLAYABLE_FACTIONS } from '../data/factions.js';
import { DIFFICULTIES, TROOP_TYPES } from '../data/constants.js';
import { CITIES } from '../data/cities.js';
import { createGame, citiesOf, officersOfFaction, getOfficer, idleOfficers } from '../engine/state.js';
import { endTurn, stepTurn, takeNews } from '../engine/turn.js';
import { finishBattle, playerSide, continueCampaign } from '../engine/war.js';
import {
  MAP_GRAPH, allArmies, armiesOfFaction, moveFieldArmy, enterFriendlyCity,
  attackFieldArmy, selfFieldTactic, fieldDuel, siegeCityOnMap, nodeDistance, armyAttackRange,
} from '../engine/field.js';
import { saveToSlot, loadFromSlot, listSlots, AUTOSAVE_SLOT } from '../engine/save.js';
import { esc, fmtMan, resolveJosa } from '../core/util.js';
import { renderPortrait } from './portrait.js';
import { StrategyMap } from './map.js';
import { renderCityTab, renderOfficersTab, renderFactionsTab, renderLogTab } from './panels.js';
import { openCommandModal } from './commandModal.js';
import { openOfficerOrderModal } from './officerOrder.js';
import { cancelOrder, takeResults, orderOfOfficer } from '../engine/orders.js';
import { setDelegate } from '../engine/delegate.js';
import { policyOf, activePolicies, seasonName } from '../engine/policy.js';
import { seasonNotes } from '../engine/season.js';
import { currentObjective, objectiveList } from '../engine/objectives.js';
import { openPolicyModal } from './policyModal.js';
import { showResultPopups, clearResultPopups } from './popups.js';
import { showOrderCard } from './orderCard.js';
import { turnFx, applySeasonWash } from './turnFx.js';
import { snapshotCities, cityDeltas } from './deltas.js';
import { renderCourtTab } from './court.js';
import { briefingOf } from '../engine/briefing.js';
import { spyOriginFor, SPY_COST } from '../engine/intel.js';
import { BattleView } from './battle.js';
import {
  openOfficerModal, openTurnReportModal, openDecisionModal, openPrisonersModal,
  openSaveModal, openHelpModal, openEndingModal, openDuelModal, openChoiceModal, openObjectivesModal, openGrowthModal,
  openSpoilsModal, openCityLostModal, openMonthReportModal,
} from './modals.js';

const appRoot = /** @type {HTMLElement} */ (document.getElementById('app'));
const modalRoot = /** @type {HTMLElement} */ (document.getElementById('modal-root'));
const toastRoot = /** @type {HTMLElement} */ (document.getElementById('toast-root'));

const ui = {
  screen: 'title', // 'title' | 'main' | 'battle'
  setup: { scenarioId: 's645', faction: 'goguryeo', difficulty: 'normal' },
  state: null,
  selectedCity: null,
  selectedArmyId: null,
  fieldMode: null, // null | 'move' | 'attack' | 'charge' | 'volley' | 'confuse' | 'duel' | 'siege'
  sideTab: 'city', // 'city' | 'officers' | 'factions' | 'log'
  cmdCat: 'develop',
  officerFilter: 'player',
  officerSort: 'lead',
  drawerOpen: false, // 모바일 하단 시트
  map: null,
  battleView: null,
  // 턴 종료 연출: 종료 직전의 성 숫자와 카메라 자리를 적어 두었다가 새 달에 비교한다 (ui/turnFx.js, ui/deltas.js)
  turnBusy: false, // 연출이 진행되는 동안 턴 종료를 다시 누르지 못한다
  cityBefore: null,
  lastTurn: null,
  camBefore: null,
  cityDelta: null, // 지난달 사이 움직인 성의 숫자
  monthReport: null, // 지난달 결산 (결과 팝업은 지나가지만 이것은 남는다)
};

function toast(msg, tone = 'neutral') {
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.textContent = resolveJosa(msg);
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function closeModal() {
  modalRoot.innerHTML = '';
}

function defaultHomeCity(state) {
  const cap = FACTIONS[state.player]?.capital;
  if (cap && state.cities[cap]?.owner === state.player) return cap;
  return citiesOf(state, state.player)[0]?.id || 'pyongyang';
}

// ───────────────────────── 타이틀 / 새 게임 선택 ─────────────────────────
function renderTitle() {
  if (ui.battleView) { ui.battleView.destroy(); ui.battleView = null; }
  ui.map?.destroy();
  ui.map = null;
  clearResultPopups();
  const slots = listSlots();
  const hasAuto = slots.some((s) => s.slot === AUTOSAVE_SLOT && !s.empty && !s.broken && !s.outdated);
  const hasAnySave = slots.some((s) => !s.empty && !s.broken && !s.outdated);

  const preview = createGame({ scenarioId: ui.setup.scenarioId, faction: ui.setup.faction, difficulty: ui.setup.difficulty, seed: 1 });

  const scCards = SCENARIOS.map((sc) => `
    <button type="button" class="choice-card ${ui.setup.scenarioId === sc.id ? 'selected' : ''}" data-sc="${sc.id}">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong class="serif" style="font-size:15px">${esc(sc.name)}</strong>
        <span class="seal-badge">${sc.year}년 ${sc.month}월</span>
      </div>
      <div class="muted" style="font-size:12px;margin-top:4px">${esc(sc.subtitle)}</div>
      <p style="margin:6px 0 0;font-size:12px;color:var(--ink-soft)">${esc(sc.desc)}</p>
    </button>
  `).join('');

  const facCards = PLAYABLE_FACTIONS.map((fid) => {
    const f = FACTIONS[fid];
    const sf = preview.factions[fid];
    const ruler = sf.ruler ? getOfficer(preview, sf.ruler) : null;
    const cs = citiesOf(preview, fid);
    const os = officersOfFaction(preview, fid);
    const elite = Object.values(TROOP_TYPES).find((t) => t.elite === fid);
    return `<button type="button" class="choice-card ${ui.setup.faction === fid ? 'selected' : ''}" data-fac="${fid}">
      <div class="faction-card-head">
        <div class="faction-card-portrait">${ruler ? renderPortrait(preview, ruler, { size: 62 }) : ''}</div>
        <div>
          <div style="display:flex;align-items:center;gap:5px">
            <span class="faction-dot" style="background:${f.color}"></span>
            <strong class="serif" style="font-size:16px">${esc(f.name)}</strong>
            <span class="muted" style="font-size:11px">${esc(f.hanja)}</span>
          </div>
          <div style="font-size:11.5px;color:var(--ink-soft);margin-top:2px">군주 <b>${ruler ? esc(ruler.name) : ''}</b></div>
          <div class="muted" style="font-size:11px">성 ${cs.length} · 장수 ${os.length}</div>
        </div>
      </div>
      <div style="font-size:11px;color:var(--ink-soft);line-height:1.45">
        <span class="tag gold">${esc(f.trait?.name || '')}</span><br/>
        ${esc(f.trait?.desc || '')}<br/>
        특수 병과 <b>${elite ? esc(elite.name) : ''}</b> <span class="muted">${elite ? esc(elite.hanja) : ''}</span>
      </div>
    </button>`;
  }).join('');

  const selF = FACTIONS[ui.setup.faction];
  const selElite = Object.values(TROOP_TYPES).find((t) => t.elite === ui.setup.faction);
  const factionIntro = `<div class="card" style="margin-bottom:16px;border-left:4px solid ${selF.color};display:flex;gap:14px;align-items:stretch;flex-wrap:wrap">
    <div style="flex:1 1 320px;min-width:0">
      <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">
        <strong class="serif" style="font-size:18px"><span class="faction-dot" style="background:${selF.color}"></span> ${esc(selF.name)}</strong>
        <span class="muted" style="font-size:12px">「${esc(selF.motto)}」</span>
      </div>
      <p style="margin:6px 0 0;font-size:12.5px;line-height:1.55;color:var(--ink-soft)">${esc(selF.desc)}</p>
    </div>
    <div class="card" style="flex:0 1 310px;background:rgba(212,175,100,0.08);border-color:rgba(212,175,100,0.34);font-size:12px;line-height:1.5;padding:9px 11px;margin:0">
      <strong class="serif" style="color:var(--gold-light)">특수 병과 · ${esc(selElite?.name || '')} <span class="muted" style="font-weight:400">${esc(selElite?.hanja || '')}</span></strong>
      <div class="muted" style="margin-top:3px">${esc(selElite?.desc || '')}</div>
      <div style="margin-top:3px;color:var(--ink-soft)">편성: ${esc(selElite?.req || '')}</div>
    </div>
  </div>`;

  const diffBtns = Object.values(DIFFICULTIES).map((d) =>
    `<button type="button" class="${ui.setup.difficulty === d.id ? 'active' : ''}" data-diff="${d.id}">${esc(d.name)}</button>`
  ).join('');

  appRoot.innerHTML = `<div class="title-screen">
    <div class="title-hero">
      <div class="title-eyebrow">EAST ASIA 7TH CENTURY · GRAND STRATEGY</div>
      <h1 class="title-main">삼국지: 동아쟁패</h1>
      <p class="title-sub">고구려 · 백제 · 신라(가야) · 당 · 왜 — 7세기 의관 고증과 회화로 그린 전략 지도·전술 전장</p>
      ${hasAuto || hasAnySave ? `<div class="title-actions">
        ${hasAuto ? `<button type="button" class="btn-gold" data-continue>이어하기 (자동 저장)</button>` : ''}
        ${hasAnySave ? `<button type="button" class="btn-dark" data-open-load>저장 불러오기</button>` : ''}
      </div>` : ''}
    </div>

    <div class="setup-box paper-panel">
      <h2 class="setup-section-title"><span class="seal-badge">一</span> 시나리오 선택</h2>
      <div class="scenario-grid">${scCards}</div>

      <h2 class="setup-section-title"><span class="seal-badge">二</span> 세력 선택</h2>
      <div class="faction-grid">${facCards}</div>
      ${factionIntro}

      <div class="diff-row">
        <div>
          <span style="font-weight:700;margin-right:8px;color:var(--gold-light)">난이도</span>
          <span class="diff-pills">${diffBtns}</span>
        </div>
        <button type="button" class="btn-primary" data-start-game style="min-width:196px;min-height:46px;font-size:16px">출진 — 새 게임 시작</button>
      </div>
    </div>
  </div>`;

  appRoot.querySelectorAll('[data-sc]').forEach((el) => el.addEventListener('click', () => {
    ui.setup.scenarioId = el.getAttribute('data-sc');
    renderTitle();
  }));
  appRoot.querySelectorAll('[data-fac]').forEach((el) => el.addEventListener('click', () => {
    ui.setup.faction = el.getAttribute('data-fac');
    renderTitle();
  }));
  appRoot.querySelectorAll('[data-diff]').forEach((el) => el.addEventListener('click', () => {
    ui.setup.difficulty = el.getAttribute('data-diff');
    renderTitle();
  }));

  appRoot.querySelector('[data-start-game]').addEventListener('click', () => {
    const state = createGame({
      scenarioId: ui.setup.scenarioId,
      faction: ui.setup.faction,
      difficulty: ui.setup.difficulty,
    });
    enterMainGame(state, { fresh: true });
  });

  const cont = appRoot.querySelector('[data-continue]');
  if (cont) {
    cont.addEventListener('click', () => {
      const res = loadFromSlot(AUTOSAVE_SLOT);
      if (res.ok) enterMainGame(res.state);
      else toast(res.reason, 'bad');
    });
  }
  const loadBtn = appRoot.querySelector('[data-open-load]');
  if (loadBtn) {
    loadBtn.addEventListener('click', () => openSaveModal(modalRoot, null, {
      onClose: closeModal,
      onToast: toast,
      onLoaded: (st) => { closeModal(); enterMainGame(st); },
    }));
  }
}

// ───────────────────────── 메인 전략 화면 (원맵 지휘) ─────────────────────────
function enterMainGame(state, opts = {}) {
  const s = state;
  ui.state = state;
  ui.screen = 'main';
  // 새로 시작한 게임은 먼저 세 대업을 보여 준다
  ui.introObjectives = !!opts.fresh;
  ui.selectedCity = defaultHomeCity(state);
  ui.selectedArmyId = null;
  ui.fieldMode = null;
  ui.sideTab = 'city';
  ui.drawerOpen = false;
  turnFx.cancel();
  ui.turnBusy = false;
  ui.cityDelta = null;
  ui.monthReport = null;
  ui.camBefore = null;
  mountMainShell();
  clearResultPopups();
  ui.map.centerOn(ui.selectedCity, ui.map.homeZoom());
  syncMainView();
  checkPendingHooks();
  // 턴이 바뀌자마자 묶인 자동 저장을 불러온 경우: 아직 보지 않은 지난달 명령 결과를 띄운다
  if (ui.screen === 'main' && s.pending.stage === 'idle') playOrderResults();
}

function mountMainShell() {
  appRoot.innerHTML = `
    <header class="topbar">
      <div class="topbar-left">
        <span class="date-pill" data-hud-date></span>
        <button type="button" class="policy-chip" data-nav-policy title="계절마다 두 가지까지 세우는 국책"></button>
        <button type="button" class="policy-chip objective-chip" data-nav-objective title="시나리오의 세 대업"></button>
        <button type="button" class="policy-chip report-chip" data-nav-report title="지난달 결산 — 명령 결과와 성의 변화" hidden></button>
        <span class="player-pill" data-hud-player></span>
        <span class="summary-stats" data-hud-stats></span>
      </div>
      <div class="topbar-right topbar-nav">
        <button type="button" class="btn-dark hide-sm" data-nav-save>저장</button>
        <button type="button" class="btn-dark hide-sm" data-nav-help>도움말</button>
        <button type="button" class="btn-dark hide-sm" data-nav-title>타이틀</button>
        <button type="button" class="btn-primary" data-end-turn>턴 종료</button>
      </div>
    </header>
    <div class="main-stage">
      <div class="map-viewport" data-map-host></div>
      <aside class="side-panel" data-side-panel>
        <div class="drawer-handle">
          <span data-drawer-title>정보</span>
          <div style="display:flex;gap:6px">
            <button type="button" class="btn-sm" data-nav-save>저장</button>
            <button type="button" class="btn-sm" data-nav-help>안내</button>
            <button type="button" class="btn-sm btn-dark" data-drawer-close>지도 보기</button>
          </div>
        </div>
        <nav class="side-tabs">
          <button type="button" data-tab="city">도시</button>
          <button type="button" data-tab="officers">장수</button>
          <button type="button" data-tab="factions">세력</button>
          <button type="button" data-tab="log">기록</button>
          <button type="button" data-tab="court">조정</button>
        </nav>
        <div class="side-body" data-side-body></div>
      </aside>
    </div>
    <nav class="mobile-bar">
      <button type="button" data-mob-tab="city"><span>🏯</span><span>도시</span></button>
      <button type="button" data-mob-tab="officers"><span>👤</span><span>장수</span></button>
      <button type="button" data-mob-tab="factions"><span>🚩</span><span>세력</span></button>
      <button type="button" class="turn-end-mob" data-end-turn><span>▶</span><span>턴 종료</span></button>
    </nav>
  `;

  ui.map = new StrategyMap(appRoot.querySelector('[data-map-host]'), {
    onSelectCity(cityId) {
      ui.selectedArmyId = null;
      ui.fieldMode = null;
      ui.selectedCity = cityId;
      ui.sideTab = 'city';
      ui.drawerOpen = true;
      syncMainView();
    },
    onSelectArmy(armyId) {
      ui.selectedArmyId = armyId;
      ui.fieldMode = null;
      ui.drawerOpen = false;
      syncMainView();
    },
    onSelectNode(nodeId) {
      handleMapMoveNode(nodeId);
    },
    onTargetArmy(targetArmyId) {
      handleMapTargetArmy(targetArmyId);
    },
    onTargetCity(targetCityId) {
      handleMapTargetCity(targetCityId);
    },
  });

  appRoot.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => {
    ui.sideTab = el.getAttribute('data-tab');
    syncSidePanel();
  }));

  appRoot.querySelectorAll('[data-mob-tab]').forEach((el) => el.addEventListener('click', () => {
    const tab = el.getAttribute('data-mob-tab');
    if (ui.drawerOpen && ui.sideTab === tab) {
      ui.drawerOpen = false;
    } else {
      ui.sideTab = tab;
      ui.drawerOpen = true;
    }
    syncSidePanel();
  }));

  appRoot.querySelector('[data-drawer-close]').addEventListener('click', () => {
    ui.drawerOpen = false;
    syncSidePanel();
  });

  appRoot.querySelectorAll('[data-nav-save]').forEach((el) => el.addEventListener('click', () => {
    openSaveModal(modalRoot, ui.state, {
      onClose: closeModal,
      onToast: toast,
      onLoaded: (st) => { closeModal(); enterMainGame(st); toast('저장 데이터를 불러왔습니다.', 'good'); },
    });
  }));

  appRoot.querySelectorAll('[data-nav-help]').forEach((el) => el.addEventListener('click', () => openHelpModal(modalRoot, closeModal)));
  appRoot.querySelectorAll('[data-nav-title]').forEach((el) => el.addEventListener('click', () => {
    ui.screen = 'title';
    renderTitle();
  }));
  appRoot.querySelectorAll('[data-end-turn]').forEach((el) => el.addEventListener('click', () => handleEndTurn()));
  appRoot.querySelectorAll('[data-nav-report]').forEach((el) => el.addEventListener('click', openReport));
  appRoot.querySelectorAll('[data-nav-policy]').forEach((el) => el.addEventListener('click', () => openPolicy()));
  appRoot.querySelectorAll('[data-nav-objective]').forEach((el) => el.addEventListener('click', () => {
    if (ui.state && ui.screen === 'main') openObjectivesModal(modalRoot, ui.state, closeModal);
  }));
}

/** 국책 창을 연다 */
function openPolicy() {
  if (!ui.state || ui.screen !== 'main') return;
  openPolicyModal(modalRoot, ui.state, { onToast: toast, onClose: () => syncMainView() });
}

/** 새 계절에 아직 국책을 고르지 않았으면 국책 창을 연다. 다른 창이나 결과 팝업이 떠 있으면 열지 않는다 */
function maybeOpenPolicy(after) {
  const s = ui.state;
  if (!s || !s.player || ui.screen !== 'main' || modalRoot.innerHTML || document.querySelector('.result-pop')) return false;
  if (!policyOf(s, s.player).open) return false;
  return openPolicyModal(modalRoot, s, { onToast: toast, onClose: () => { syncMainView(); after?.(); } });
}

/** 사람의 결정을 기다리는 일(전투·결정·컴퓨터 차례·엔딩)이 있는가 */
function hooksPending(s) {
  return !!s.ending || s.pending.decisions.length > 0 || s.pending.stage === 'ai'
    || (s.pending.battles || []).some((b) => b.phase === 'active' && playerSide(s, b));
}

// ───────────────────────── 원맵 부대 직접 조작 핸들러 ─────────────────────────
function handleMapMoveNode(nodeId) {
  const s = ui.state;
  const a = ui.selectedArmyId ? s.armies?.[ui.selectedArmyId] : null;
  if (!a || a.faction !== s.player) return;

  // 길목이든 아군 성 앞(집결)이든 같은 이동이다. 성에 병력을 합치는 입성은 지휘 바의 [입성] 버튼으로만 한다
  const node = MAP_GRAPH.nodes[nodeId];
  const res = moveFieldArmy(s, a.id, nodeId);
  if (!res.ok) {
    toast(res.reason, 'bad');
    return;
  }
  ui.map?.flashFx(nodeId, node?.isCity ? '집결' : '진군', '#57d4ec');
  toast(res.msg);
  ui.fieldMode = null;
  syncMainView();
}

function handleMapTargetArmy(targetArmyId) {
  const s = ui.state;
  const a = ui.selectedArmyId ? s.armies?.[ui.selectedArmyId] : null;
  const d = s.armies?.[targetArmyId];
  if (!a || !d || a.faction !== s.player) return;

  const targetNode = d.node;
  if (ui.fieldMode === 'duel') {
    const res = fieldDuel(s, a.id, d.id);
    if (!res.ok) { toast(res.reason, 'bad'); return; }
    ui.map?.flashFx(targetNode, '일기토!', '#f3dba0');
    ui.fieldMode = null;
    if (!s.armies[a.id]) ui.selectedArmyId = null;
    syncMainView();
    openDuelModal(modalRoot, s, res.duel, res.msg, () => {
      closeModal();
      syncMainView();
      checkPendingHooks();
    });
    return;
  }

  const tactic = ['charge', 'volley', 'confuse'].includes(ui.fieldMode) ? ui.fieldMode : null;
  const res = attackFieldArmy(s, a.id, d.id, tactic);
  if (!res.ok) { toast(res.reason, 'bad'); return; }
  if (res.kind === 'confuse') {
    ui.map?.flashFx(targetNode, res.success ? '혼란!' : '실패', res.success ? '#f3dba0' : '#9aa2b2');
  } else {
    ui.map?.flashFx(targetNode, res.routedDef ? '격파!' : `-${fmtMan(res.dmg)}`, '#ff6b5e');
    if (res.counter > 0) ui.map?.flashFx(a.node, `반격 -${fmtMan(res.counter)}`, '#f0a250');
  }
  toast(res.msg, res.routedDef ? 'good' : 'neutral');
  ui.fieldMode = null;
  if (!s.armies[a.id]) ui.selectedArmyId = null;
  syncMainView();
  checkPendingHooks();
}

function handleMapTargetCity(targetCityId) {
  const s = ui.state;
  const a = ui.selectedArmyId ? s.armies?.[ui.selectedArmyId] : null;
  if (!a || a.faction !== s.player) return;

  const res = siegeCityOnMap(s, a.id, targetCityId);
  if (!res.ok) { toast(res.reason, 'bad'); return; }

  const cNode = `city:${targetCityId}`;
  if (res.captured) {
    ui.map?.flashFx(cNode, '함락!', '#f3dba0');
    toast(res.msg, 'good');
    ui.selectedArmyId = null;
    ui.selectedCity = targetCityId;
  } else {
    ui.map?.flashFx(cNode, res.sallied ? `출격 반격 -${fmtMan(res.counter)}` : `공성 -${fmtMan(res.garrisonDmg)}`, '#ff7b54');
    if (res.counter > 0 && res.sallied) ui.map?.flashFx(a.node, `-${fmtMan(res.counter)}`, '#f0a250');
    toast(res.msg, 'neutral');
    if (!s.armies[a.id]) ui.selectedArmyId = null;
  }
  ui.fieldMode = null;
  syncMainView();
  checkPendingHooks();
}

function renderMapOverlay() {
  const s = ui.state;
  if (!s || !ui.map?.elOverlay) return;

  const myArmies = armiesOfFaction(s, s.player);
  const selArmy = ui.selectedArmyId ? s.armies?.[ui.selectedArmyId] : null;
  if (ui.selectedArmyId && !selArmy) {
    ui.selectedArmyId = null;
    ui.fieldMode = null;
  }

  // 1) 우측 상단 출진 부대 빠른 전환 목록
  const rosterHtml = myArmies.length ? `
    <div class="field-roster-strip">
      ${myArmies.map((a) => {
        const tt = TROOP_TYPES[a.type] || TROOP_TYPES.infantry;
        return `<button type="button" class="field-roster-chip ${a.id === ui.selectedArmyId ? 'selected' : ''} ${a.acted ? 'done' : ''}" data-pick-army="${a.id}">
          <span class="tag gold" style="padding:0 5px">${esc(tt.hanja)}</span>
          <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            <b>${esc(a.name)}</b> ${fmtMan(a.troops)}
          </span>
          <span>${a.acted ? '✓' : '●'}</span>
        </button>`;
      }).join('')}
    </div>
  ` : '';

  // 2) 상단 액션 가이드 배너
  let bannerHtml = '';
  if (selArmy && selArmy.faction === s.player && !selArmy.acted && selArmy.confused <= 0) {
    const guide = ui.fieldMode === 'duel' ? '일기토를 신청할 적 부대(적색 표식)를 누르세요'
      : ui.fieldMode === 'confuse' ? '혼란 책략을 걸 적 부대(두 칸 안)를 누르세요'
      : ui.fieldMode === 'charge' ? '돌격할 바로 옆의 적 부대를 누르세요'
      : ui.fieldMode === 'volley' ? '일제사격할 적 부대(두 칸 안)를 누르세요'
      : ui.fieldMode === 'siege' ? '공성할 적 성(적색 표식)을 누르세요 · 수비군의 출격 반격은 첫 부대에게 집중됩니다'
      : ui.fieldMode === 'attack' ? '공격할 적 부대 또는 적 성(적색 표식)을 누르세요'
      : '청색 길목을 눌러 진군 · 교전·공성은 아래 지휘 바에서 고르세요';
    bannerHtml = `<div class="map-mode-banner">
      <span>⚔ ${esc(guide)}</span>
      ${ui.fieldMode ? `<button type="button" class="btn-sm btn-dark" data-cancel-mode>취소</button>` : ''}
    </div>`;
  }

  // 3) 하단 부대 지휘 바
  let barHtml = '';
  if (selArmy) {
    const o = getOfficer(s, selArmy.officerId);
    const f = FACTIONS[selArmy.faction] || FACTIONS.neutral;
    const tt = TROOP_TYPES[selArmy.type] || TROOP_TYPES.infantry;
    const node = MAP_GRAPH.nodes[selArmy.node];
    const isMine = selArmy.faction === s.player;
    const nearFriendly = isMine ? citiesOf(s, s.player).find((c) => nodeDistance(selArmy.node, `city:${c.id}`) <= 1) : null;
    const enemiesInRange = isMine ? allArmies(s).filter((e) => e.faction !== s.player && nodeDistance(selArmy.node, e.node) <= armyAttackRange(selArmy)) : [];
    const enemyInRangeCount = enemiesInRange.length;
    const hasEnemyInRange = enemiesInRange.length > 0;
    const hasAdjEnemy = isMine && allArmies(s).some((e) => e.faction !== s.player && nodeDistance(selArmy.node, e.node) <= 1);
    const siegeCities = isMine ? Object.values(s.cities).filter((c) => c.owner !== s.player && nodeDistance(selArmy.node, `city:${c.id}`) <= armyAttackRange(selArmy)) : [];
    const siegeCityCount = siegeCities.length;
    const hasSiegeCity = siegeCities.length > 0;
    const canAct = isMine && !selArmy.acted && selArmy.confused <= 0;

    barHtml = `<div class="field-cmd-bar">
      <div class="field-cmd-head">
        <div class="field-cmd-info">
          <div class="officer-portrait" style="width:44px;height:44px">${o ? renderPortrait(s, o, { size: 44 }) : ''}</div>
          <div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span class="faction-dot" style="background:${f.color}"></span>
              <strong class="serif" style="font-size:15px">${esc(selArmy.name)}</strong>
              <span class="tag gold">${esc(tt.name)}(${esc(tt.hanja)})</span>
              <span class="tag">${esc(node?.label || '야전')}</span>
              ${selArmy.acted ? '<span class="tag">행동 완료</span>' : ''}
              ${selArmy.confused > 0 ? '<span class="tag bad">혼란</span>' : ''}
            </div>
            <div class="officer-stats-mini" style="margin-top:2px">
              <span>병력 <b style="color:var(--ink)">${fmtMan(selArmy.troops)}</b>/${fmtMan(selArmy.max)}</span>
              <span>사기 <b style="color:var(--ink)">${selArmy.morale}</b></span>
              <span>군량 <b style="color:var(--ink)">${fmtMan(selArmy.provisions)}</b></span>
            </div>
          </div>
        </div>
        <button type="button" class="btn-sm btn-ghost" data-deselect-army>닫기 ✕</button>
      </div>
      ${isMine ? `<div class="field-cmd-actions">
        <button type="button" class="${ui.fieldMode === 'move' ? 'active' : ''}" data-fcmd="move" ${!canAct || selArmy.moved ? 'disabled' : ''}>이동</button>
        <button type="button" class="${ui.fieldMode === 'attack' ? 'active' : ''}" data-fcmd="attack" ${!canAct || (!hasEnemyInRange && !hasSiegeCity) ? 'disabled' : ''}>공격${enemyInRangeCount ? ` ${enemyInRangeCount}` : ''}</button>
        <button type="button" class="${ui.fieldMode === 'siege' ? 'active' : ''}" data-fcmd="siege" ${!canAct || !hasSiegeCity ? 'disabled' : ''}>공성${siegeCityCount ? ` ${siegeCityCount}` : ''}</button>
        ${tt.range > 1
          ? `<button type="button" class="${ui.fieldMode === 'volley' ? 'active' : ''}" data-fcmd="volley" ${!canAct || selArmy.cd > 0 || !hasEnemyInRange ? 'disabled' : ''}>일제사격</button>`
          : `<button type="button" class="${ui.fieldMode === 'charge' ? 'active' : ''}" data-fcmd="charge" ${!canAct || selArmy.cd > 0 || !hasAdjEnemy ? 'disabled' : ''}>돌격</button>`}
        <button type="button" class="${ui.fieldMode === 'confuse' ? 'active' : ''}" data-fcmd="confuse" ${!canAct || selArmy.cd > 0 ? 'disabled' : ''}>혼란</button>
        <button type="button" class="${ui.fieldMode === 'duel' ? 'active' : ''}" data-fcmd="duel" ${!canAct || !hasAdjEnemy ? 'disabled' : ''}>일기토</button>
        <button type="button" data-fcmd="heal" ${!canAct || selArmy.cd > 0 ? 'disabled' : ''}>회복</button>
        <button type="button" data-fcmd="hold" ${!canAct ? 'disabled' : ''}>방어</button>
        ${nearFriendly ? `<button type="button" class="btn-gold" data-fcmd="enter:${nearFriendly.id}">${esc(CITIES[nearFriendly.id].def.name)} 입성</button>` : ''}
        <button type="button" class="btn-dark" data-fcmd="auto">${selArmy.auto ? '위임 해제' : 'AI 위임'}</button>
      </div>` : `<div class="muted" style="font-size:12px">적군 야전 부대입니다. 아군 부대를 선택해 사거리 안으로 접근하면 지도 위에서 바로 교전할 수 있습니다.</div>`}
    </div>`;
  }

  ui.map.elOverlay.innerHTML = rosterHtml + bannerHtml + barHtml;

  // 오버레이 버튼 이벤트 연결
  ui.map.elOverlay.querySelectorAll('[data-pick-army]').forEach((el) => {
    el.addEventListener('click', () => {
      const aid = el.getAttribute('data-pick-army');
      const target = s.armies?.[aid];
      if (!target) return;
      ui.selectedArmyId = aid;
      ui.fieldMode = null;
      ui.drawerOpen = false;
      ui.map.centerOnNode(target.node);
      syncMainView();
    });
  });

  ui.map.elOverlay.querySelector('[data-cancel-mode]')?.addEventListener('click', () => {
    ui.fieldMode = null;
    syncMainView();
  });

  ui.map.elOverlay.querySelector('[data-deselect-army]')?.addEventListener('click', () => {
    ui.selectedArmyId = null;
    ui.fieldMode = null;
    syncMainView();
  });

  ui.map.elOverlay.querySelectorAll('[data-fcmd]').forEach((el) => {
    el.addEventListener('click', () => {
      const cmd = el.getAttribute('data-fcmd');
      if (!selArmy) return;
      if (cmd === 'heal' || cmd === 'hold') {
        const res = selfFieldTactic(s, selArmy.id, cmd);
        if (!res.ok) toast(res.reason, 'bad');
        else {
          ui.map?.flashFx(selArmy.node, cmd === 'heal' ? '회복' : '방어', '#52c48c');
          toast(res.msg, 'good');
        }
        ui.fieldMode = null;
        syncMainView();
        return;
      }
      if (cmd === 'auto') {
        selArmy.auto = !selArmy.auto;
        toast(selArmy.auto ? `${selArmy.name} 부대를 AI 위임으로 전환했습니다.` : `${selArmy.name} 부대의 직접 지휘를 재개합니다.`);
        syncMainView();
        return;
      }
      if (cmd.startsWith('enter:')) {
        const cid = cmd.slice(6);
        const res = enterFriendlyCity(s, selArmy.id, cid);
        if (!res.ok) toast(res.reason, 'bad');
        else {
          ui.map?.flashFx(`city:${cid}`, '입성', '#52c48c');
          toast(res.msg, 'good');
          ui.selectedArmyId = null;
          ui.selectedCity = cid;
        }
        ui.fieldMode = null;
        syncMainView();
        return;
      }
      ui.fieldMode = ui.fieldMode === cmd ? null : cmd;
      syncMainView();
    });
  });
}

function syncMainView() {
  if (!ui.state || ui.screen !== 'main') return;
  const s = ui.state;
  const f = FACTIONS[s.player] || FACTIONS.goguryeo;
  const myCities = citiesOf(s, s.player);
  const myFieldTroops = armiesOfFaction(s, s.player).reduce((acc, a) => acc + a.troops, 0);
  const myTroops = myCities.reduce((a, c) => a + c.troops, 0) + myFieldTroops;
  const myGold = myCities.reduce((a, c) => a + c.gold, 0);
  const myIdle = myCities.reduce((a, c) => a + idleOfficers(s, c.id).length, 0);
  const fieldCount = armiesOfFaction(s, s.player).length;

  const notes = seasonNotes(s);
  const dateEl = /** @type {HTMLElement} */ (appRoot.querySelector('[data-hud-date]'));
  dateEl.innerHTML = `${s.turn.year}년 ${s.turn.month}월 <span class="season-mark">· ${esc(seasonName(s))}${notes.map((n) => ` <span class="sn">${esc(n.text)}</span>`).join('')}</span>`;
  dateEl.title = notes.map((n) => `${n.text} — ${n.desc}`).join('\n');
  // 국책 표시: 이번 계절에 고른 국책. 아직 고르지 않았으면 금빛으로 두드러진다
  const chip = /** @type {HTMLElement} */ (appRoot.querySelector('[data-nav-policy]'));
  if (chip) {
    const pinfo = s.player ? policyOf(s, s.player) : null;
    const active = s.player ? activePolicies(s, s.player) : [];
    const names = active.map((p) => p.name);
    chip.title = s.player ? (names.length ? `이번 계절의 국책\n${active.map((p) => `${p.name}: ${p.good} / ${p.bad}`).join('\n')}` : '아직 이번 계절의 국책을 고르지 않았습니다') : '';
    chip.style.display = s.player ? '' : 'none';
    chip.classList.toggle('alert', !!pinfo?.open);
    chip.innerHTML = `<span>국책${pinfo?.open ? ' !' : ''}</span><span class="pc-names">${names.length ? esc(names.join(' · ')) : pinfo?.open ? '고르기' : '없음'}</span>`;
  }
  // 대업 표시: 지금 하는 대업의 제목과 진척. 다 이루었으면 완료
  const ochip = /** @type {HTMLElement} */ (appRoot.querySelector('[data-nav-objective]'));
  if (ochip) {
    const cur = s.player ? currentObjective(s) : null;
    const has = s.player ? objectiveList(s).length > 0 : false;
    ochip.style.display = has ? '' : 'none';
    ochip.title = cur ? `대업 ${cur.index + 1}/${cur.total} — ${cur.def.title}\n${cur.def.text}` : '세 대업을 모두 이루었다. 남은 것은 승리뿐이다.';
    const prog = cur && cur.max ? ` <b>${cur.cur}/${cur.max}${esc(cur.unit)}</b>` : '';
    ochip.innerHTML = cur ? `<span>대업 ${cur.index + 1}</span><span class="pc-names">${esc(cur.def.title)}${prog}</span>` : '<span>大業</span><span class="pc-names">완료</span>';
    ochip.classList.toggle('alert', !!cur && cur.done);
  }
  appRoot.querySelector('[data-hud-player]').innerHTML = `<span class="faction-dot" style="background:${f.color}"></span><strong>${esc(f.name)}</strong>`;
  appRoot.querySelector('[data-hud-stats]').innerHTML = `
    <span>성 <b>${myCities.length}</b></span>
    <span>병력 <b>${fmtMan(myTroops)}</b></span>
    <span>금 <b>${fmtMan(myGold)}</b></span>
    <span>대기 장수 <b>${myIdle}</b></span>
    ${fieldCount ? `<span style="color:var(--gold-light)">야전군 <b>${fieldCount}</b></span>` : ''}
  `;

  ui.map?.render(s, ui.selectedCity, { selectedArmyId: ui.selectedArmyId, fieldMode: ui.fieldMode });
  // 계절과 날씨의 빛을 지도 위에 얇게 얹는다 (ui/turnFx.js)
  applySeasonWash(appRoot.querySelector('[data-map-host]'), s);
  updateReportChip();
  renderMapOverlay();
  syncSidePanel();
}

/** 상단의 "결산" 표시: 지난달 결산이 있을 때만 보인다 */
function updateReportChip() {
  const chip = /** @type {HTMLElement} */ (appRoot.querySelector('[data-nav-report]'));
  if (!chip) return;
  const rep = ui.monthReport;
  chip.hidden = !rep;
  if (rep) chip.innerHTML = `<span>결산</span><span class="pc-names">${rep.month}월 · ${rep.results.length}건</span>`;
}

/** 지난달 결산: 내 명령의 결과와 성의 변화를 다시 본다 */
function openReport() {
  if (!ui.monthReport || !ui.state || ui.screen !== 'main') return;
  openMonthReportModal(modalRoot, ui.state, ui.monthReport, {
    onClose: closeModal,
    onJump(cid) {
      closeModal();
      ui.selectedArmyId = null;
      ui.fieldMode = null;
      ui.selectedCity = cid;
      ui.sideTab = 'city';
      ui.drawerOpen = true;
      ui.map?.centerOn(cid, ui.map.homeZoom());
      syncMainView();
    },
  });
}

/** 명령 창이 닫혔을 때와 끝났을 때 할 일 — 도시 탭에서 열었든 조정에서 열었든 같다 */
function commandHooks(cmdId) {
  return {
    onClose: closeModal,
    onDone(res) {
      closeModal();
      if (!res.ok) {
        toast(res.reason || '명령 실패', 'bad');
        return;
      }
      if (cmdId === 'attack' && res.data?.onMap && res.data.armies?.length) {
        const first = res.data.armies[0];
        ui.selectedArmyId = first.id;
        ui.fieldMode = null;
        ui.drawerOpen = false;
        ui.map?.centerOnNode(first.node, 1.55);
        ui.map?.flashFx(first.node, '출진!', '#f3dba0');
        toast(`${first.name} 등 ${res.data.armies.length}개 부대가 지도 위에 출진했습니다! 청색 길목으로 진군하세요.`, 'good');
        syncMainView();
        return;
      }
      // 한 달 짜리 명령은 접수만 되었다. 장수가 명을 받들이는 카드를 띄운다. 효과와 결과는 턴 종료에 온다
      if (res.data?.ordered) {
        showOrderCard(ui.state, res.data.orderId, appRoot.querySelector('[data-map-host]'));
        syncMainView();
        return;
      }
      if (res.msgs && res.msgs.length) toast(res.msgs[0], res.tone || 'neutral');
      if (cmdId === 'attack' && res.data?.battle) {
        enterBattle(res.data.battle);
        return;
      }
      syncMainView();
    },
  };
}

/** 조정에서 행동 가능한 장수를 골랐다: 그 장수가 있는 성에서 내릴 수 있는 명령을 늘어놓은 창을 연다 (ui/officerOrder.js) */
function openCourtOrder(officerId) {
  const s = ui.state;
  const o = s && getOfficer(s, officerId);
  if (!o || !o.city || o.status !== 'active' || o.acted || o.mission || orderOfOfficer(s, officerId)) return;
  openOfficerOrderModal(modalRoot, s, officerId, {
    onClose: closeModal,
    // 고른 명령의 창이 그 장수가 미리 골라진 채로 열린다
    onCommand(cmdId) {
      closeModal();
      openCommandModal(modalRoot, s, o.city, cmdId, commandHooks(cmdId), { officerId });
    },
    onViewDetail() {
      closeModal();
      openOfficerModal(modalRoot, s, officerId, closeModal);
    },
  });
}

function syncSidePanel() {
  if (!ui.state || ui.screen !== 'main') return;
  const panel = appRoot.querySelector('[data-side-panel]');
  const body = appRoot.querySelector('[data-side-body]');
  const drawerTitle = appRoot.querySelector('[data-drawer-title]');
  panel.classList.toggle('open', ui.drawerOpen);

  appRoot.querySelectorAll('[data-tab]').forEach((el) => {
    el.classList.toggle('active', el.getAttribute('data-tab') === ui.sideTab);
  });
  appRoot.querySelectorAll('[data-mob-tab]').forEach((el) => {
    el.classList.toggle('active', ui.drawerOpen && el.getAttribute('data-mob-tab') === ui.sideTab);
  });

  const tabTitles = { city: '도시 명령', officers: '장수 목록', factions: '세력 · 외교', log: '역사 기록', court: '조정' };
  drawerTitle.textContent = tabTitles[ui.sideTab] || '정보';

  // 지난달 변화는 내 성에만 적는다 (남의 성의 숫자는 본래 알 수 없다)
  if (ui.sideTab === 'city') body.innerHTML = renderCityTab(ui.state, ui.selectedCity, ui.cmdCat, ui.state.cities[ui.selectedCity]?.owner === ui.state.player ? ui.cityDelta?.[ui.selectedCity] || null : null);
  else if (ui.sideTab === 'officers') body.innerHTML = renderOfficersTab(ui.state, ui.officerFilter, ui.officerSort);
  else if (ui.sideTab === 'factions') body.innerHTML = renderFactionsTab(ui.state);
  else if (ui.sideTab === 'log') body.innerHTML = renderLogTab(ui.state);
  else if (ui.sideTab === 'court') body.innerHTML = renderCourtTab(ui.state);

  body.querySelectorAll('[data-cmd-cat]').forEach((el) => el.addEventListener('click', () => {
    ui.cmdCat = el.getAttribute('data-cmd-cat');
    syncSidePanel();
  }));

  // 명령 창을 연다. from은 명령을 내리는 아군 성 (적 성 패널의 "밀정 보내기"는 고른 성과 다른 성에서 보낸다)
  const openCmd = (cmdId, from = ui.selectedCity, opts = {}) => openCommandModal(modalRoot, ui.state, from, cmdId, commandHooks(cmdId), opts);

  body.querySelectorAll('[data-run-cmd]').forEach((el) => el.addEventListener('click', () => openCmd(el.getAttribute('data-run-cmd'))));

  // 이번 달 명령 거두기: 비용과 장수의 행동이 돌아온다
  body.querySelectorAll('[data-cancel-order]').forEach((el) => el.addEventListener('click', () => {
    const res = cancelOrder(ui.state, Number(el.getAttribute('data-cancel-order')));
    toast(res.ok ? res.msgs[0] : res.reason, res.ok ? 'neutral' : 'bad');
    syncMainView();
  }));

  // 태수 위임 방침: 직접 지휘 / 내정 우선 / 군사 우선 / 균형
  const deleg = body.querySelector('[data-delegate]');
  if (deleg) deleg.addEventListener('change', () => {
    const res = setDelegate(ui.state, deleg.getAttribute('data-delegate'), /** @type {HTMLSelectElement} */ (deleg).value);
    toast(res.ok ? (res.msgs?.[0] || '') : res.reason || '위임할 수 없습니다.', res.ok ? (res.tone === 'good' ? 'good' : 'neutral') : 'bad');
    syncMainView();
  });

  // 남의 성 패널의 "밀정 보내기": 목표와 이웃한 아군 성(없으면 행동할 장수가 가장 많은 아군 성)에서 보낸다
  body.querySelectorAll('[data-spy-city]').forEach((el) => el.addEventListener('click', () => {
    const target = el.getAttribute('data-spy-city');
    const from = spyOriginFor(ui.state, target);
    if (!from) {
      toast(`밀정을 보낼 아군 성이 없습니다. 금 ${SPY_COST}과 행동할 수 있는 장수가 있는 아군 성에서 보내십시오.`, 'bad');
      return;
    }
    openCmd('spy', from.id, { targetCityId: target });
  }));

  body.querySelectorAll('[data-pick-army]').forEach((el) => el.addEventListener('click', () => {
    const target = ui.state.armies?.[el.getAttribute('data-pick-army')];
    if (!target) return;
    ui.selectedArmyId = target.id;
    ui.fieldMode = null;
    ui.drawerOpen = false;
    ui.map?.centerOnNode(target.node);
    syncMainView();
  }));

  body.querySelectorAll('[data-jump-city]').forEach((el) => el.addEventListener('click', () => {
    const cid = el.getAttribute('data-jump-city');
    ui.selectedArmyId = null;
    ui.fieldMode = null;
    ui.selectedCity = cid;
    ui.map?.centerOn(cid);
    syncMainView();
  }));

  // 조정: 행동 가능한 장수를 고르면 그 자리에서 명령을 내린다
  body.querySelectorAll('[data-court-order]').forEach((el) => el.addEventListener('click', () => openCourtOrder(el.getAttribute('data-court-order'))));

  body.querySelectorAll('[data-officer]').forEach((el) => el.addEventListener('click', () => {
    openOfficerModal(modalRoot, ui.state, el.getAttribute('data-officer'), closeModal);
  }));

  const offFilter = body.querySelector('[data-officer-filter]');
  if (offFilter) offFilter.addEventListener('change', () => {
    ui.officerFilter = /** @type {HTMLSelectElement} */ (offFilter).value;
    syncSidePanel();
  });
  const offSort = body.querySelector('[data-officer-sort]');
  if (offSort) offSort.addEventListener('change', () => {
    ui.officerSort = /** @type {HTMLSelectElement} */ (offSort).value;
    syncSidePanel();
  });

}

// ───────────────────────── 턴 진행 / 이벤트 연결 ─────────────────────────
async function handleEndTurn() {
  const s = ui.state;
  if (!s || ui.turnBusy) return;
  ui.fieldMode = null;
  if (s.pending.stage === 'idle') {
    // 한 달이 흐르는 동안 판은 한순간에 바뀐다. 먹이 번지는 막으로 가리고, 새 달의 월력 카드로 연다 (ui/turnFx.js)
    ui.turnBusy = true;
    ui.cityBefore = snapshotCities(s);
    ui.lastTurn = { year: s.turn.year, month: s.turn.month };
    ui.camBefore = ui.map?.getCamera() || null;
    await turnFx.beginInk();
    const res = endTurn(s);
    if (!res.ok) {
      turnFx.cancel();
      ui.turnBusy = false;
      toast(res.reason, 'bad');
      checkPendingHooks();
      return;
    }
    advanceTurnPipeline();
    return;
  }
  advanceTurnPipeline();
}

function advanceTurnPipeline() {
  const s = ui.state;
  let guard = 0;
  while (guard++ < 500) {
    const r = stepTurn(s);
    if (r.type === 'battle') {
      enterBattle(r.battle);
      return;
    }
    if (r.type === 'decision') {
      turnFx.endInk();
      syncMainView();
      checkPendingHooks();
      return;
    }
    if (r.type === 'news') continue;
    if (r.type === 'done' || r.type === 'idle') {
      if (s.settings?.autosave) saveToSlot(AUTOSAVE_SLOT, s);
      syncMainView();
      const news = takeNews(s);
      const report = s.pending.report || [];
      // 새 달이 열리는 차례 (ui/turnFx.js): 월력 카드 → 지난달 내 명령의 결과(성마다 카메라가 옮겨 가며)
      // → 세상의 움직임 → 천하 소식 → 국책·기다리는 결정(성장·선택형 사건)
      const last = ui.lastTurn || { year: s.turn.month === 1 ? s.turn.year - 1 : s.turn.year, month: s.turn.month === 1 ? 12 : s.turn.month - 1 };
      const showReport = () => {
        if (ui.screen !== 'main') return;
        const results = takeResults(s);
        ui.cityDelta = cityDeltas(ui.cityBefore, s);
        // 결과 장은 지나가지만 결산은 남는다 (상단의 "결산")
        ui.monthReport = { year: last.year, month: last.month, results, report, deltas: ui.cityDelta };
        const finish = () => {
          ui.turnBusy = false;
          updateReportChip();
          syncSidePanel();
          checkPendingHooks();
        };
        // 모사가 이달의 가장 급한 일 한 가지를 월력 카드에서 아뢴다 (engine/briefing.js)
        const br = briefingOf(s);
        const adviser = br.adviser ? getOfficer(s, br.adviser) : null;
        turnFx.monthCard(s, adviser && br.lines.length ? { officer: adviser, text: br.lines[0].text } : null)
          .then((ok) => (ok && ui.screen === 'main' ? turnFx.orderReports(s, ui, results, ui.cityDelta) : false))
          .then((ok) => (ok && ui.screen === 'main' ? turnFx.worldFx(ui, report) : false))
          .then((ok) => {
            if (!ok || ui.screen !== 'main') return;
            if (news.length || report.length) {
              openTurnReportModal(modalRoot, s, report, news, () => { closeModal(); finish(); }, {
                // 소식의 "보기": 창을 닫고 그 성으로 카메라를 옮긴다
                onGoto(cid) {
                  closeModal();
                  ui.selectedArmyId = null;
                  ui.fieldMode = null;
                  ui.selectedCity = cid;
                  ui.sideTab = 'city';
                  ui.camBefore = null;
                  ui.map?.centerOn(cid, ui.map.homeZoom());
                  syncMainView();
                  finish();
                },
              });
            } else finish();
          });
      };
      showReport();
      return;
    }
  }
}

/**
 * 지난달에 접수한 명령의 결과를 작은 팝업으로 보여 준다. 한 번 보여 주면 결과는 비운다
 * @param {() => void} [onDone] 팝업이 다 사라진 뒤에 할 일 (결과가 없으면 부르지 않는다)
 */
function playOrderResults(onDone) {
  const s = ui.state;
  if (!s || ui.screen !== 'main') return false;
  const results = takeResults(s);
  if (!results.length) return false;
  showResultPopups(s, results, onDone);
  return true;
}

function enterBattle(battle) {
  ui.screen = 'battle';
  ui.map?.destroy();
  ui.map = null;
  // 먹이 번지며 어느 성에서 싸우는지 알려 준다 (ui/turnFx.js)
  turnFx.battleIntro(ui.state, battle);
  ui.battleView = new BattleView(appRoot, ui.state, battle, {
    onToast: toast,
    onFinished(b) {
      ui.battleView = null;
      ui.screen = 'main';
      turnFx.cancel();
      ui.turnBusy = false;
      finishBattle(ui.state, b);
      mountMainShell();
      ui.selectedCity = CITIES[b.to] ? b.to : defaultHomeCity(ui.state);
      ui.map.centerOn(ui.selectedCity, ui.map.homeZoom());
      syncMainView();
      // 내가 성을 함락했으면 무엇을 얻었는지, 지키던 성을 빼앗겼으면 무엇을 잃었는지 먼저 보여 준다 (포로 처우 등 뒤이을 결정은 그 다음에)
      const spoils = b.spoils && b.attacker === ui.state.player ? b.spoils : null;
      const lost = !spoils && b.spoils && b.defender === ui.state.player ? b.spoils : null;
      const after = {
        onClose: () => { closeModal(); checkPendingHooks(); },
        onViewCity: (cid) => { ui.selectedCity = cid; ui.sideTab = 'city'; ui.map?.centerOn(cid, ui.map.homeZoom()); syncMainView(); },
      };
      if (spoils) openSpoilsModal(modalRoot, ui.state, spoils, after);
      else if (lost) openCityLostModal(modalRoot, ui.state, lost, after);
      else checkPendingHooks();
    },
  });
}

/** 엔딩 창을 닫고 타이틀로 돌아간다 */
function backToTitle() {
  closeModal();
  ui.screen = 'title';
  renderTitle();
}

/** 단계별 승리 뒤 대업을 이어간다. 마지막 대업이면 (이어갈 것이 없어) 그냥 창만 닫는다 */
function continueAfterVictory() {
  const s = ui.state;
  if (!continueCampaign(s)) return;
  closeModal();
  syncMainView();
}

function checkPendingHooks() {
  const s = ui.state;
  if (!s || ui.screen !== 'main') return;
  if (s.ending) {
    openEndingModal(modalRoot, s, backToTitle, () => { continueAfterVictory(); checkPendingHooks(); });
    return;
  }
  const activeBattle = (s.pending.battles || []).find((b) => b.phase === 'active' && playerSide(s, b));
  if (activeBattle) {
    enterBattle(activeBattle);
    return;
  }
  if (ui.introObjectives && objectiveList(s).length) {
    ui.introObjectives = false;
    openObjectivesModal(modalRoot, s, () => { closeModal(); checkPendingHooks(); });
    return;
  }
  if (s.pending.decisions && s.pending.decisions.length) {
    const d = s.pending.decisions[0];
    if (d.type === 'prisoners') {
      openPrisonersModal(modalRoot, s, d.battle, () => {
        closeModal();
        syncMainView();
        if (s.pending.stage === 'ai') advanceTurnPipeline();
        else checkPendingHooks();
      }, toast);
      return;
    }
    const after = () => {
      closeModal();
      syncMainView();
      if (s.pending.stage === 'ai') advanceTurnPipeline();
      else checkPendingHooks();
    };
    if (d.type === 'choice') openChoiceModal(modalRoot, s, d, after);
    else if (d.type === 'growth') openGrowthModal(modalRoot, s, d, after);
    else openDecisionModal(modalRoot, s, d, after);
    return;
  }
  if (s.pending.stage === 'ai') {
    advanceTurnPipeline();
    return;
  }
  maybeOpenPolicy();
}

// 키보드 단축키 (ESC로 모달 또는 원맵 부대 모드 해제)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (modalRoot.innerHTML) {
      if (modalRoot.querySelector('[data-close]')) closeModal();
    } else if (ui.fieldMode) {
      ui.fieldMode = null;
      syncMainView();
    } else if (ui.selectedArmyId) {
      ui.selectedArmyId = null;
      syncMainView();
    }
  }
});

// 초기 진입
renderTitle();
