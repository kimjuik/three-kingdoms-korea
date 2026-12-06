// 턴 종료 뒤 지난달 명령 결과를 알려 주는 작은 팝업. 지도 오른쪽 위에 차례로 떠오르고 잠시 뒤 사라진다.
// 행운이 따른 명령은 금박으로 빛난다. 팝업은 지나가는 알림일 뿐이고 내용은 사기(史記)에도 남는다.
import { CITIES } from '../data/cities.js';
import { getOfficer } from '../engine/state.js';
import { COMMANDS } from '../engine/commands.js';
import { esc } from '../core/util.js';
import { renderPortrait } from './portrait.js';

const STAY_MS = 4000; // 한 장이 머무는 시간
const CARD_H = 104; // 장 한 개가 차지하는 높이(간격 포함)
const OUT_MS = 320;

let timers = [];
let shown = [];
let doneTimer = null;

function dismiss(el) {
  if (!el.isConnected || el.classList.contains('out')) return;
  el.classList.add('out');
  timers.push(setTimeout(() => el.remove(), OUT_MS));
}

function cardHtml(state, r) {
  // 위임 보고는 성 하나의 명령이 아니라 여러 성의 태수가 마친 일을 묶은 것이다
  if (r.cmdId === 'delegate') {
    const head = r.msgs.filter((m) => !m.startsWith('('));
    const rest = r.msgs.filter((m) => m.startsWith('('));
    return `
    <div class="result-pop-head"><b>위임 보고</b></div>
    <div class="result-pop-text">${esc(head.join(' '))}</div>
    ${rest.length ? `<div class="result-pop-sub">${esc(rest.join(' '))}</div>` : ''}
  `;
  }
  // 대업 달성은 성 하나의 명령이 아니라 나라의 일이다
  if (r.cmdId === 'objective') {
    // 받은 것은 가운데점으로 잇고, 맨 뒤의 "다음 대업은 …"은 작은 글씨로 붙인다
    const tail = r.msgs.filter((m) => /다음 대업은|세 대업을 모두/.test(m));
    const got = r.msgs.filter((m) => !tail.includes(m));
    return `
    <div class="result-pop-head"><b>대업 달성</b> <span class="tag gold">大業</span></div>
    <span class="result-pop-luck">「${esc(r.title)}」</span>
    <div class="result-pop-text">${esc(got.join(' · '))}</div>
    ${tail.length ? `<div class="result-pop-sub">${esc(tail.join(' '))}</div>` : ''}
  `;
  }
  const cmd = COMMANDS[r.cmdId];
  const o = getOfficer(state, r.officerIds[0]);
  const city = CITIES[r.cityId]?.def.name || '';
  // 행운의 말은 머리에 따로 보이고, 나머지에서 괄호로 시작하는 부연은 작은 글씨로 붙인다
  const body = r.msgs.filter((m) => m !== r.luck?.text);
  const main = body.filter((m) => !m.startsWith('(')).join(' ');
  const sub = body.filter((m) => m.startsWith('(')).join(' ');
  return `
    <div class="result-pop-head"><b>${esc(cmd?.name || r.cmdId)}</b> · ${esc(city)}${r.luck ? ' <span class="tag gold">행운</span>' : ''}</div>
    ${r.luck ? `<span class="result-pop-luck">「${esc(r.luck.title)}」 ${esc(r.luck.text)}</span>` : ''}
    <div class="result-pop-text">${esc(main)}</div>
    ${sub ? `<div class="result-pop-sub">${esc(sub)}</div>` : ''}
  `;
}

/** 떠 있는 팝업을 모두 거둔다 (다른 저장본을 불러올 때 등) */
export function clearResultPopups() {
  for (const t of timers) clearTimeout(t);
  timers = [];
  shown = [];
  // 거두면 뒤이을 일도 없던 것이 된다 (다른 저장본을 불러온 경우 등)
  if (doneTimer) clearTimeout(doneTimer);
  doneTimer = null;
  const root = document.getElementById('result-root');
  if (root) root.innerHTML = '';
}

/**
 * 팝업 자리를 지도 영역 오른쪽 위에 맞춘다 (오른쪽 정보 패널과 모바일 하단 시트를 덮지 않는다).
 * 온전히 들어가는 장 수를 돌려준다
 */
function anchor(root) {
  const host = document.querySelector('[data-map-host]');
  const narrow = window.innerWidth <= 959;
  const rect = host ? host.getBoundingClientRect() : { top: 52, bottom: window.innerHeight, right: window.innerWidth, width: window.innerWidth };
  root.style.top = `${Math.round(rect.top + 10)}px`;
  root.style.right = `${Math.round(Math.max(8, window.innerWidth - rect.right + 12))}px`;
  root.style.width = `${Math.round(Math.max(220, Math.min(narrow ? 300 : 344, rect.width - 24)))}px`;
  const sheet = narrow ? document.querySelector('.side-panel.open') : null;
  const bottom = sheet ? sheet.getBoundingClientRect().top : rect.bottom;
  return Math.max(2, Math.min(5, Math.floor((bottom - rect.top - 20) / CARD_H)));
}

/**
 * 결과 팝업을 차례로 띄운다.
 * @param {any} state
 * @param {Array<{cmdId:string, cityId:string, officerIds:string[], tone:string, msgs:string[], luck:{title:string,text:string}|null}>} results
 * @param {() => void} [onDone] 마지막 장이 사라진 뒤에 할 일. 기다리는 결정(성장·사건) 창은 결과를 다 보여 준 뒤에 열리도록 이때 부른다
 */
export function showResultPopups(state, results, onDone) {
  const root = document.getElementById('result-root');
  if (!root || !results?.length) return;
  clearResultPopups();
  // 화면에 온전히 들어가는 장 수가 적으면 한 장씩 천천히 띄워 읽을 시간을 준다
  const maxShown = anchor(root);
  const gap = maxShown >= 4 ? 560 : maxShown === 3 ? 900 : 1400;
  results.forEach((r, i) => {
    timers.push(setTimeout(() => {
      if (!root.isConnected) return;
      const el = document.createElement('div');
      el.className = `result-pop ${r.tone === 'bad' ? 'bad' : r.tone === 'good' ? 'good' : ''}${r.luck ? ' luck' : ''}`;
      const o = r.officerIds ? getOfficer(state, r.officerIds[0]) : null;
      el.innerHTML = `
        ${o ? `<div class="officer-portrait">${renderPortrait(state, o, { size: 40 })}</div>` : ''}
        <div class="result-pop-main">${cardHtml(state, r)}</div>
      `;
      root.appendChild(el);
      shown.push(el);
      // 화면에 너무 많으면 오래된 장부터 비켜 낸다
      while (shown.length > maxShown) dismiss(shown.shift());
      timers.push(setTimeout(() => dismiss(el), STAY_MS));
    }, i * gap));
  });
  if (onDone) doneTimer = setTimeout(() => { doneTimer = null; onDone(); }, (results.length - 1) * gap + STAY_MS + OUT_MS);
}
