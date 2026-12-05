// 공용 모달: 역사 사건/턴 리포트, 외교 결정, 포로 처리, 저장/불러오기, 장수 상세, 엔딩, 도움말
import { FACTIONS } from '../data/factions.js';
import { CITIES } from '../data/cities.js';
import { getOfficer, stat, rankOf } from '../engine/state.js';
import { resolvePrisoner } from '../engine/war.js';
import { resolveDecision } from '../engine/turn.js';
import { SPY_COST, INTEL_MONTHS } from '../engine/intel.js';
import { listSlots, saveToSlot, loadFromSlot, deleteSlot, exportJson, importJson, AUTOSAVE_SLOT } from '../engine/save.js';
import { BATTLE_DAYS } from '../data/constants.js';
import { esc, fmtNum } from '../core/util.js';
import { renderPortrait } from './portrait.js';
import { renderOfficerDetail } from './panels.js';

function mountModal(modalRoot, html, onClose, allowBgClose = true) {
  modalRoot.innerHTML = `<div class="modal-backdrop" data-bg>${html}</div>`;
  modalRoot.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', onClose));
  if (allowBgClose) {
    modalRoot.querySelector('[data-bg]').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) onClose();
    });
  }
}

export function openOfficerModal(modalRoot, state, officerId, onClose) {
  const o = getOfficer(state, officerId);
  if (!o) return;
  mountModal(modalRoot, `<div class="modal-box paper-panel">
    <div class="modal-head">
      <h3 class="modal-title">장수 열전 — ${esc(o.name)}</h3>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">${renderOfficerDetail(state, officerId)}</div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>닫기</button></div>
  </div>`, onClose);
}

/** 지난달 전투 보고와 역사 사건 알림 */
export function openTurnReportModal(modalRoot, state, report, news, onClose) {
  const newsHtml = (news || []).map((n) => {
    const portraits = (n.officers || []).slice(0, 3).map((id) => {
      const o = getOfficer(state, id);
      return o ? `<div class="officer-portrait">${renderPortrait(state, o, { size: 48 })}</div>` : '';
    }).join('');
    return `<div class="card" style="margin-bottom:8px;border-color:var(--gold);background:rgba(212,175,100,0.09)">
      <div style="display:flex;gap:10px;align-items:flex-start">
        ${portraits ? `<div style="display:flex;gap:4px">${portraits}</div>` : ''}
        <div>
          <strong class="serif" style="font-size:15px">${esc(n.title)}</strong>
          <p style="margin:4px 0 0;font-size:13px;line-height:1.5">${esc(n.text)}</p>
        </div>
      </div>
    </div>`;
  }).join('');

  const repHtml = (report || []).length ? `
    <div style="font-size:12px;font-weight:700;margin:8px 0 5px">천하 전보 (${report.length}건)</div>
    <div class="card" style="font-size:12.5px;max-height:240px;overflow-y:auto">
      ${(report || []).map((r) => {
        const fac = r.type === 'field' ? r.attacker : r.type === 'battle' ? r.attacker : null;
        const f = fac ? FACTIONS[fac] : null;
        const mine = state.player && ((r.attacker === state.player) || (r.defender === state.player) || r.type === 'march');
        const strong = r.captured || r.type === 'march';
        return `<div style="padding:4px 0;border-bottom:1px dashed rgba(212,175,100,0.18);${mine ? 'color:var(--gold-light)' : ''}">
          ${f ? `<span class="faction-dot" style="background:${f.color};width:8px;height:8px"></span> ` : ''}${strong ? `<b>${esc(r.text)}</b>` : esc(r.text)}
        </div>`;
      }).join('')}
    </div>
  ` : '';

  mountModal(modalRoot, `<div class="modal-box paper-panel">
    <div class="modal-head">
      <h3 class="modal-title">${state.turn.year}년 ${state.turn.month}월 천하 소식</h3>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">
      ${newsHtml}
      ${repHtml}
    </div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>확인</button></div>
  </div>`, onClose);
}

/** 플레이어의 외교/참전 결정 모달 */
export function openDecisionModal(modalRoot, state, decision, onResolved) {
  let title = decision.title || '외교 사신 도착';
  let text = decision.text || '';
  if (decision.type === 'peaceOffer') {
    const f = FACTIONS[decision.from];
    title = `${f.name}의 화친 제안`;
    text = `${f.name}에서 사신을 보내 전쟁을 멈추고 화친하자고 청해 왔습니다. 수락하시겠습니까?`;
  } else if (decision.type === 'callToArms') {
    const ally = FACTIONS[decision.ally];
    const agg = FACTIONS[decision.aggressor];
    title = `${ally.name}의 동맹 참전 요청`;
    text = `동맹국 ${ally.name}이(가) ${agg.name}의 공격을 받아 참전을 요청했습니다. 거절하면 동맹이 파기됩니다.`;
  }

  mountModal(modalRoot, `<div class="modal-box paper-panel">
    <div class="modal-head"><h3 class="modal-title">${esc(title)}</h3></div>
    <div class="modal-body">
      <p style="font-size:14px;line-height:1.6;margin:4px 0">${esc(text)}</p>
    </div>
    <div class="modal-foot">
      <button type="button" data-dec="no">거절</button>
      <button type="button" class="btn-primary" data-dec="yes">수락</button>
    </div>
  </div>`, () => {}, false);

  modalRoot.querySelectorAll('[data-dec]').forEach((el) => {
    el.addEventListener('click', () => {
      const accept = el.getAttribute('data-dec') === 'yes';
      resolveDecision(state, accept);
      onResolved(accept);
    });
  });
}

/** 포로 처우 모달 */
export function openPrisonersModal(modalRoot, state, battleId, onDone, onToast) {
  function render() {
    const battle = (state.pending.battles || []).find((b) => b.id === battleId);
    const list = battle ? (battle.prisoners || []).filter((p) => !p.done && p.by === state.player) : [];
    if (!battle || !list.length) {
      onDone();
      return;
    }
    const cards = list.map((p) => {
      const o = getOfficer(state, p.id);
      if (!o) return '';
      const r = rankOf(state, o);
      return `<div class="card" style="margin-bottom:8px">
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <div class="officer-portrait">${renderPortrait(state, o, { size: 48 })}</div>
          <div style="flex:1;min-width:150px">
            <strong>${esc(o.name)}</strong> <span class="muted">${esc(o.hanja)}</span>
            ${r ? `<span class="tag gold">${esc(r.name)}</span>` : ''}
            <div class="officer-stats-mini">통${stat(state, o, 'lead')} 무${stat(state, o, 'war')} 지${stat(state, o, 'int')} 정${stat(state, o, 'pol')} 매${stat(state, o, 'cha')} · 충성 ${o.loyalty}</div>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            <button type="button" class="btn-sm btn-primary" data-pris="${o.id}:recruit" ${p.tried ? 'disabled' : ''}>${p.tried ? '등용 거절됨' : '등용'}</button>
            <button type="button" class="btn-sm" data-pris="${o.id}:release">석방</button>
            <button type="button" class="btn-sm btn-dark" data-pris="${o.id}:execute">처형</button>
          </div>
        </div>
      </div>`;
    }).join('');

    mountModal(modalRoot, `<div class="modal-box paper-panel">
      <div class="modal-head"><h3 class="modal-title">포로 처우 결정 (${list.length}명)</h3></div>
      <div class="modal-body">
        <p class="muted" style="margin-top:0;font-size:12px">사로잡은 적장의 처우를 결정하십시오. 등용은 한 번만 설 수 있으며, 거절당하면 석방하거나 처형해야 합니다.</p>
        ${cards}
      </div>
    </div>`, () => {}, false);

    modalRoot.querySelectorAll('[data-pris]').forEach((el) => {
      el.addEventListener('click', () => {
        const [oid, choice] = el.getAttribute('data-pris').split(':');
        const res = resolvePrisoner(state, battleId, oid, choice);
        if (!res.ok) onToast(res.reason || '처우를 정하지 못했습니다.', 'bad');
        else if (res.joined) onToast(`${getOfficer(state, oid).name}이(가) 우리 편이 되었습니다!`, 'good');
        else if (choice === 'recruit') onToast(`${getOfficer(state, oid).name}은(는) 등용을 거절했습니다.`, 'bad');
        else if (choice === 'execute') onToast(`${getOfficer(state, oid)?.name || ''}을(를) 처형했습니다.`, 'bad');
        render();
      });
    });
  }
  render();
}

/** 저장 / 불러오기 모달 */
export function openSaveModal(modalRoot, state, hooks) {
  function render() {
    const slots = listSlots();
    const rows = slots.map((s) => {
      const label = s.slot === AUTOSAVE_SLOT ? '자동 저장' : `슬롯 ${s.slot}`;
      const info = s.empty ? '<span class="muted">비어 있음</span>'
        : s.broken ? '<span class="text-bad">손상된 데이터</span>'
        : s.outdated ? '<span class="text-warn">구버전 데이터</span>'
        : `<strong>${esc(FACTIONS[s.meta.player]?.name || s.meta.player)}</strong> · ${s.meta.year}년 ${s.meta.month}월 · 성 ${s.meta.cities}개 · ${new Date(s.savedAt).toLocaleString('ko-KR')}`;
      return `<div class="card" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <div>
          <div style="font-weight:700;font-size:13px">${label}</div>
          <div style="font-size:12px;margin-top:2px">${info}</div>
        </div>
        <div style="display:flex;gap:5px">
          ${state && s.slot !== AUTOSAVE_SLOT ? `<button type="button" class="btn-sm btn-primary" data-save="${s.slot}">저장</button>` : ''}
          ${!s.empty && !s.broken && !s.outdated ? `<button type="button" class="btn-sm" data-load="${s.slot}">불러오기</button>` : ''}
          ${!s.empty ? `<button type="button" class="btn-sm btn-ghost" data-del="${s.slot}">삭제</button>` : ''}
        </div>
      </div>`;
    }).join('');

    mountModal(modalRoot, `<div class="modal-box paper-panel">
      <div class="modal-head">
        <h3 class="modal-title">저장 및 불러오기</h3>
        <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
      </div>
      <div class="modal-body">
        ${rows}
        <div class="divider"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${state ? `<button type="button" class="btn-sm" data-export>파일로 내보내기 (.json)</button>` : ''}
          <label class="btn-sm" style="display:inline-flex;align-items:center;cursor:pointer;border:1px solid var(--border-strong);border-radius:6px;padding:4px 10px;background:var(--paper-card)">
            파일 불러오기 (.json)
            <input type="file" accept=".json" data-import style="display:none"/>
          </label>
        </div>
      </div>
      <div class="modal-foot"><button type="button" data-close>닫기</button></div>
    </div>`, hooks.onClose);

    modalRoot.querySelectorAll('[data-save]').forEach((el) => {
      el.addEventListener('click', () => {
        const res = saveToSlot(Number(el.getAttribute('data-save')), state);
        hooks.onToast(res.ok ? '저장했습니다.' : res.reason, res.ok ? 'good' : 'bad');
        render();
      });
    });
    modalRoot.querySelectorAll('[data-load]').forEach((el) => {
      el.addEventListener('click', () => {
        const res = loadFromSlot(Number(el.getAttribute('data-load')));
        if (res.ok) hooks.onLoaded(res.state);
        else hooks.onToast(res.reason, 'bad');
      });
    });
    modalRoot.querySelectorAll('[data-del]').forEach((el) => {
      el.addEventListener('click', () => {
        deleteSlot(Number(el.getAttribute('data-del')));
        render();
      });
    });
    const exp = modalRoot.querySelector('[data-export]');
    if (exp && state) {
      exp.addEventListener('click', () => {
        const blob = new Blob([exportJson(state)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `samguksido_${state.player}_${state.turn.year}_${state.turn.month}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      });
    }
    const imp = modalRoot.querySelector('[data-import]');
    if (imp) {
      imp.addEventListener('change', async (e) => {
        const file = /** @type {HTMLInputElement} */ (e.target).files?.[0];
        if (!file) return;
        const text = await file.text();
        const res = importJson(text);
        if (res.ok) hooks.onLoaded(res.state);
        else hooks.onToast(res.reason, 'bad');
      });
    }
  }
  render();
}

/** 도움말 모달 */
export function openHelpModal(modalRoot, onClose) {
  mountModal(modalRoot, `<div class="modal-box paper-panel wide">
    <div class="modal-head">
      <h3 class="modal-title">게임 안내 (삼국지: 동아쟁패)</h3>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body" style="font-size:13px;line-height:1.6">
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">1. 게임 목표</strong>
        <p style="margin:4px 0 0">고구려·백제·신라·당·왜 중 한 세력을 맡아 645년 또는 660년부터 동아시아 41개 도시(울릉도·독도·대가야·서일본 포함)를 통일하는 1인 턴제 전략 게임입니다.</p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">2. 한 턴의 흐름과 전술 전투</strong>
        <p style="margin:4px 0 0">지도에서 아군 도시를 선택해 <b>내정·군사·인사·계략·외교</b> 명령을 내립니다. <b>농업·훈련·징병·수색·등용·계략·밀정·외교·거래</b>는 그 달에 장수가 일하는 것이니 <b>접수만 되고</b>, <b>[턴 종료]</b>를 누르면 비로소 실행되어 결과가 <b>작은 팝업</b>으로 차례로 뜹니다. 가끔 <b>행운</b>이 따라 대성공하기도 합니다(풍년, 병사들이 독기를 품은 훈련 등). 접수한 명령은 턴 종료 전까지 도시 탭의 <b>[거두기]</b>로 돌이킬 수 있습니다. <b>[전쟁]</b>·<b>[이동·수송]</b>·임명·포상·하사는 바로 실행됩니다. <b>[전쟁]</b>으로 부대를 편성하면 <b>별도의 전술 지도</b>(15×13)로 넘어가 전투를 직접 지휘합니다. 모든 지시가 끝나면 <b>[턴 종료]</b>를 누르고, 다른 세력이 움직입니다. 매년 <b>7월</b>에는 농업치에 따라 식량이 수확됩니다.</p>
        <p style="margin:6px 0 0;font-size:12px;color:var(--ink-soft)">
          · <b>목표</b>: 공격측은 성문·성벽을 부수고 성 안의 <b>本陣</b>을 점령하면 이깁니다. <b>${BATTLE_DAYS}일</b> 안에 못 넣으면 물러나고, 수비측은 본진을 지켜 내면 이깁니다.<br/>
          · <b>순서</b>: 한 번에 한 부대씩 양쪽이 번갈아 움직입니다. 부대를 누르고 <b>이동·공격·공성·일기토·전법</b>(돌격·일제사격·급습·계략·치료)을 고른 뒤 칸을 누릅니다.<br/>
          · <b>요령</b>: 산·숲 칸은 방어가 오릅니다. 보병·창병이 성문을 잘 부수고 기병은 절반의 위력입니다. 궁병은 멀리서 반격 없이 쏘지만 성문은 잘 못 부숩니다. 군량이 떨어지면 사기가 내려갑니다.<br/>
          · <b>위임</b>: 전투 화면 우측 위 <b>[위임]</b>을 누르면 컴퓨터가 남은 전투를 끝까지 진행합니다.
        </p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">3. 첩보 — 남의 나라는 보내야 안다</strong>
        <p style="margin:4px 0 0">아군 성만 숫자와 장수가 그대로 보입니다. 동맹국이라도 보이지 않습니다. 그 밖의 성은 이름과 소속만 보이고 병력·식량·방어·주둔 장수가 <b>미상</b>입니다. 성 정보 창의 <b>[이 성에 밀정 보내기]</b> 또는 <b>계략 → 밀정</b>으로 장수를 보내면(금 ${SPY_COST}) 보고서가 생기고 <b>${INTEL_MONTHS}개월 동안</b> 그 성의 병력·식량과 주둔 장수를 볼 수 있습니다. 숫자에는 밀정의 <b>지력</b>만큼 오차가 있고, 적 성 장수의 지력이 높으면 붙잡혀 실패하며 그 나라와의 관계가 나빠집니다. <b>매수</b>는 보고서가 있는 성에만 쓸 수 있고, 남의 나라 장수의 소재와 충성도도 보고에 이름이 오른 장수만 압니다. 사기(史記)에는 공개 소식과 아군의 기록만 남습니다.</p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">4. 관등·복식·신라 골품제 (7세기 고증)</strong>
        <p style="margin:4px 0 0">각 나라는 고유의 관등과 공복(고구려 백라관·자라관·조우관, 백제 16품·은화관, 신라 17관등·금관·골품제, 당 원령포·복두, 왜 관위 12계)을 따릅니다. <b>[임명]</b>으로 관등을 올리면 지휘 병력 한도와 충성이 오르며 초상화 복식도 바뀝니다. 관등별 공복은 <b>[임명]</b> 창에서 고른 관등의 견본으로 볼 수 있습니다.</p>
      </div>
      <div class="card" style="margin-bottom:8px">
        <strong class="serif">5. 국가별 특수 병과</strong>
        <p style="margin:4px 0 0">
          · 고구려 <b>개마무사(鎧)</b> — 중장기병 (기병 특기 또는 통솔 70+)<br/>
          · 백제 <b>사울아비(衛)</b> — 왕경 친위대 (사비·웅진 등 왕경, 충성 80+)<br/>
          · 신라 <b>화랑(花)</b> — 기동·사기 정예 (45세 이하)<br/>
          · 당 <b>현갑기병(玄)</b> — 최속 정예기병 (기병 특기 + 상서·대총관 이상 또는 황제)<br/>
          · 왜 <b>무사(武)</b> — 일기토·결사 정예 (일기토·결사·돌격 특기)
        </p>
      </div>
      <div class="card">
        <strong class="serif">6. 조작 (PC / 모바일)</strong>
        <p style="margin:4px 0 0"><b>전략 지도</b> — PC는 마우스 드래그로 지도를 옮기고 휠(또는 왼쪽 아래 <b>＋ · − · 全</b>)으로 확대·축소하며, 도시를 눌러 명령을 내립니다. 많이 확대하면 성채·산·숲이 더 자세히 그려지고 선택한 도시의 자세한 정보가 뜹니다. 처음 화면은 내 성과 이웃 성 주변만 보이는 가까운 뷰라, 먼 땅은 오른쪽 아래의 작은 전도를 눌러 찾아가거나 <b>全</b>으로 지도 전체를 펼칩니다. 성과 성 사이의 농촌·전답·장터·어촌·사찰 같은 작은 마을은 나라의 풍경이다. 모바일은 한 손가락으로 지도를 움직이고 두 손가락으로 확대·축소하며, 두 번 탭으로 확대합니다. 아래 탭 바로 도시·장수·세력·턴 종료를 조작합니다.</p>
        <p style="margin:6px 0 0"><b>전술 지도</b> — 휠·핀치·두 번 탭으로 확대하고 끌어서 판을 돌립니다. 화면은 움직이는 부대를 따라갑니다. 오른쪽 <b>[지휘]</b> 패널에서 부대와 행동을 고른 뒤 칸을 누르고, <b>[기록]</b>에서 지금까지의 전황을 봅니다. 모바일에서는 판 아래 탭으로 <b>지휘</b>와 <b>기록</b>을 바꿔 봅니다. <b>ESC</b>는 열린 창을 닫습니다.</p>
      </div>
    </div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>확인</button></div>
  </div>`, onClose);
}

/** 야전(원맵) 일기토 컷인 모달 — 원맵 전투 설정을 켠 저장본에서만 쓰인다 */
export function openDuelModal(modalRoot, state, duel, msg, onClose) {
  const oa = getOfficer(state, duel.aId);
  const od = getOfficer(state, duel.dId);
  const last = duel.rounds[duel.rounds.length - 1] || { hpA: 100, hpB: 100 };
  const roundsHtml = duel.rounds.map((r) => `
    <div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px dashed rgba(212,175,100,0.18);font-size:12px">
      <span><b>${r.round}합</b></span>
      <span>${esc(duel.aName)} 체력 ${Math.max(0, Math.round(r.hpA))} (-${Math.round(r.hitA)})</span>
      <span>${esc(duel.dName)} 체력 ${Math.max(0, Math.round(r.hpB))} (-${Math.round(r.hitB)})</span>
    </div>
  `).join('');

  const outcome = duel.winner === 'a' ? `${duel.aName} 승리!`
    : duel.winner === 'd' ? `${duel.dName} 승리!` : '무승부!';

  mountModal(modalRoot, `<div class="modal-box paper-panel">
    <div class="modal-head">
      <h3 class="modal-title">일기토(一騎討) — ${esc(outcome)}</h3>
      <button type="button" class="btn-dark btn-sm" data-close>닫기</button>
    </div>
    <div class="modal-body">
      <div class="duel-stage">
        <div class="duel-fighter">
          <div class="officer-portrait lg">${oa ? renderPortrait(state, oa, { size: 88 }) : ''}</div>
          <strong class="serif" style="font-size:15px">${esc(duel.aName)}</strong>
          <div class="stat-bar" style="width:100%"><div class="stat-fill good" style="width:${Math.max(0, Math.round(last.hpA))}%"></div></div>
          <span class="muted" style="font-size:11px">무력 ${oa ? stat(state, oa, 'war') : '-'} · 잔여 ${Math.max(0, Math.round(last.hpA))}</span>
        </div>
        <div class="duel-vs">對</div>
        <div class="duel-fighter">
          <div class="officer-portrait lg">${od ? renderPortrait(state, od, { size: 88 }) : ''}</div>
          <strong class="serif" style="font-size:15px">${esc(duel.dName)}</strong>
          <div class="stat-bar" style="width:100%"><div class="stat-fill high" style="width:${Math.max(0, Math.round(last.hpB))}%"></div></div>
          <span class="muted" style="font-size:11px">무력 ${od ? stat(state, od, 'war') : '-'} · 잔여 ${Math.max(0, Math.round(last.hpB))}</span>
        </div>
      </div>
      <div class="card" style="margin-bottom:8px;border-color:var(--gold);background:rgba(212,175,100,0.09);font-size:13px">${esc(msg)}</div>
      <div class="card" style="max-height:170px;overflow-y:auto">${roundsHtml}</div>
    </div>
    <div class="modal-foot"><button type="button" class="btn-primary" data-close>확인</button></div>
  </div>`, onClose);
}

/** 승리 / 패배 엔딩 모달 */
export function openEndingModal(modalRoot, state, onRestart) {
  const won = state.ending?.type === 'victory';
  const f = FACTIONS[state.player] || FACTIONS.goguryeo;
  const st = state.stats || {};
  mountModal(modalRoot, `<div class="modal-box paper-panel">
    <div class="modal-head">
      <h3 class="modal-title">${won ? '천하통일 (天下統一)' : '사직이 무너지다'}</h3>
    </div>
    <div class="modal-body" style="text-align:center">
      <div class="seal-badge" style="font-size:20px;padding:6px 14px;margin-bottom:10px">${won ? '大業成就' : '國破山河'}</div>
      <h2 class="serif" style="margin:6px 0">${esc(f.name)}, ${state.turn.year}년 ${state.turn.month}월</h2>
      <p style="font-size:14px;line-height:1.6">${won
        ? `${esc(f.name)}의 깃발이 요동에서 한반도, 서일본과 울릉도·독도에 이르기까지 동아시아 천하를 하나로 아울렀습니다.`
        : `마지막 성마저 함락되어 ${esc(f.name)}의 명맥이 끊어졌습니다. 역사는 다시 쓰이기를 기다립니다.`}</p>
      <div class="metric-grid" style="text-align:left;margin-top:12px">
        <div class="metric-box"><span class="muted">재위 기간</span><strong>${st.months || 0}개월</strong></div>
        <div class="metric-box"><span class="muted">전투 승/패</span><strong>${st.battlesWon || 0} / ${st.battlesLost || 0}</strong></div>
        <div class="metric-box"><span class="muted">점령 / 상실 성</span><strong>${st.citiesTaken || 0} / ${st.citiesLost || 0}</strong></div>
        <div class="metric-box"><span class="muted">등용 장수</span><strong>${st.officersRecruited || 0}명</strong></div>
      </div>
    </div>
    <div class="modal-foot">
      <button type="button" class="btn-primary" data-restart>타이틀로 돌아가기</button>
    </div>
  </div>`, () => {}, false);
  modalRoot.querySelector('[data-restart]').addEventListener('click', onRestart);
}
