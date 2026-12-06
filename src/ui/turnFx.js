// 턴이 넘어가는 연출. 턴 종료를 누른 뒤 한 달이 흐른 것을 눈으로 알게 한다 —
//   먹이 번지며 화면을 가린다 → 새 달의 월력 카드 → 지난달 내 명령의 결과(성마다 카메라가 옮겨 가며 장수가 보고한다)
//   → 세상의 움직임(지도 위 연출) → 천하 소식·국책·결정
// 판 계산 자체는 한순간에 끝난다. 연출은 다음 단계를 늦춰 줄 뿐 판을 바꾸지 않으며, 아무 곳이나 누르면 건너뛴다.
import { CITIES } from '../data/cities.js';
import { FACTIONS } from '../data/factions.js';
import { MAP_GRAPH } from '../engine/field.js';
import { seasonName } from '../engine/policy.js';
import { seasonNotes } from '../engine/season.js';
import { esc, fmtNum, fmtMan } from '../core/util.js';
import { showResultPopups, dismissResultPopups } from './popups.js';
import { deltaList, WORK_KEYS, lostCity } from './deltas.js';
import { clearOrderCards } from './orderCard.js';
import { renderPortrait } from './portrait.js';

const INK_IN_MS = 280;
const INK_OUT_MS = 220;
const CARD_MS = 2100;
const CARD_OUT_MS = 380;
const FLY_MS = 860;

const sgn = (n) => (n > 0 ? `+${fmtNum(n)}` : `−${fmtNum(-n)}`);

let run = 0; // 번호가 바뀌면 진행 중이던 연출은 멈춘다 (다른 저장본을 불러왔다거나 전투에 들어갔다거나)
let waiter = null;
let root = null;

function el() {
  if (root) return root;
  root = document.createElement('div');
  root.className = 'turn-fx';
  root.hidden = true;
  root.innerHTML = `
    <div class="turn-fx-ink"></div>
    <div class="month-card">
      <span class="month-eyebrow">새로운 한 달</span>
      <div class="month-date"></div>
      <div class="month-season"></div>
      <p class="month-note"></p>
      <p class="month-voice"></p>
      <span class="month-skip">아무 곳이나 눌러 건너뛰기</span>
    </div>
    <div class="turn-fx-caption"></div>`;
  root.addEventListener('click', () => waiter?.());
  document.body.appendChild(root);
  return root;
}

/** ms 뒤에 풀린다. 누르면 곧바로 풀린다 */
function wait(ms) {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      waiter = null;
      resolve();
    };
    const timer = setTimeout(finish, ms);
    waiter = finish;
  });
}

const alive = (ui, mine) => mine === run && (!ui || ui.screen === 'main');

/** 계절·날씨로 지도를 물들인다 (그림 위에 얇게 얹는 빛이다. 이름표는 물들이지 않는다) */
export function applySeasonWash(host, state) {
  if (!host || !state) return;
  let w = host.querySelector('.season-wash');
  if (!w) {
    w = document.createElement('div');
    w.className = 'season-wash';
    w.innerHTML = '<div class="sw-tint"></div><div class="sw-weather"></div>';
    host.appendChild(w);
  }
  const season = ['spring', 'summer', 'autumn', 'winter'][Math.floor((state.turn.month - 1) / 3)] || 'spring';
  const ids = seasonNotes(state).map((n) => n.id);
  const weather = ids.includes('monsoon') ? 'monsoon' : ids.includes('typhoon') ? 'typhoon' : ids.includes('harvest') ? 'harvest' : ids.includes('winter') ? 'snow' : 'none';
  if (w.dataset.season !== season) w.dataset.season = season;
  if (w.dataset.weather !== weather) w.dataset.weather = weather;
}

export const turnFx = {
  /** 먹이 번지며 화면을 가린다. 판이 한순간에 바뀌는 동안 가려 준다 */
  async beginInk() {
    const r = el();
    run++;
    // 접수 알림은 여기까지 — 먹이 걷힌 뒤에는 장수가 결과를 보고한다
    clearOrderCards();
    r.hidden = false;
    r.classList.remove('on', 'card', 'caption');
    // 한 번 칠한 뒤에 번지기 시작한다 (숨겨 둔 채로는 화면에 그려지지 않는다)
    void r.offsetWidth;
    r.classList.add('on');
    await wait(INK_IN_MS);
  },

  /** 먹을 걷어 낸다 */
  endInk() {
    const r = root;
    if (!r || r.hidden) return;
    run++;
    r.classList.remove('on', 'card', 'caption');
    setTimeout(() => {
      if (r.classList.contains('on')) return;
      r.hidden = true;
    }, INK_OUT_MS + 40);
  },

  /** 연출을 모두 거둔다 (다른 저장본을 불러왔다거나 타이틀로 돌아갔다거나) */
  cancel() {
    run++;
    waiter?.();
    if (root) {
      root.hidden = true;
      root.classList.remove('on', 'card', 'caption');
    }
    dismissResultPopups();
  },

  /**
   * 새 달의 월력 카드
   * @param {any} state
   * @param {{ officer: any, text: string } | null} voice 모사가 이달에 드리는 말 (없으면 카드에 적지 않는다)
   * @returns {Promise<boolean>} 끝까지 보여 주었으면 true (중간에 거두어졌으면 false)
   */
  async monthCard(state, voice) {
    const r = el();
    const mine = ++run;
    const notes = seasonNotes(state);
    r.querySelector('.month-date').innerHTML = `<b>${state.turn.year}</b>년 <b>${state.turn.month}</b>월`;
    r.querySelector('.month-season').innerHTML = `${esc(seasonName(state))}${notes.map((n) => ` <span class="sn ${n.tone || ''}">${esc(n.text)}</span>`).join('')}`;
    r.querySelector('.month-note').textContent = notes[0] ? notes[0].desc : '평범한 달입니다.';
    const v = /** @type {HTMLElement} */ (r.querySelector('.month-voice'));
    v.hidden = !voice;
    v.innerHTML = voice
      ? `${voice.officer ? `<span class="mv-portrait officer-portrait">${renderPortrait(state, voice.officer, { size: 34 })}</span>` : ''}<span class="mv-text"><b>${esc(voice.officer?.name || '모사')}</b> “${esc(voice.text)}”</span>`
      : '';
    r.hidden = false;
    r.classList.remove('card', 'caption');
    r.classList.add('on');
    void r.offsetWidth;
    r.classList.add('card');
    // 모사의 말이 있으면 읽을 시간을 더 준다
    await wait(voice ? CARD_MS + 900 : CARD_MS);
    if (mine !== run) return false;
    r.classList.remove('card');
    await wait(CARD_OUT_MS);
    if (mine !== run) return false;
    r.classList.remove('on');
    await wait(INK_OUT_MS);
    if (mine !== run) return false;
    r.hidden = true;
    return true;
  },

  /**
   * 지난달 내 명령의 결과. 성끼리 묶어 카메라를 옮겨 가며 결과 장을 띄운다
   * @returns {Promise<boolean>} 끝까지 보여 주었으면 true
   */
  async orderReports(state, ui, results, deltas) {
    const mine = run;
    if (!results?.length || !ui?.map) return true;
    const groups = [];
    for (const r of results) {
      let g = groups.find((x) => x.cityId === (r.cityId || null));
      if (!g) groups.push((g = { cityId: r.cityId || null, list: [] }));
      g.list.push(r);
    }
    for (const g of groups) {
      if (!alive(ui, mine)) return false;
      const hasCity = !!(g.cityId && CITIES[g.cityId]);
      const fly = hasCity && !ui.map.isCityInView(g.cityId);
      if (fly) ui.map.flyToCity(g.cityId, Math.max(ui.map.getCamera().zoom, ui.map.homeZoom()));
      await wait(fly ? FLY_MS : 140);
      if (!alive(ui, mine)) return false;
      showResultPopups(state, g.list, null, { stay: 0, gap: 460 });
      // 지도 위: 일한 자리의 숫자가 움직인 것을 성 이름 위에 한 번에 띄운다 (두 번 띄우면 겹쳐 읽을 수 없다).
      // 그달 안에 잃은 성에는 띄우지 않는다 — 함락은 세상의 움직임에서 따로 알린다
      const work = lostCity(state, g.cityId) ? [] : deltaList(deltas?.[g.cityId], WORK_KEYS).slice(0, 2);
      if (work.length) {
        setTimeout(() => {
          if (!alive(ui, mine) || !hasCity) return;
          ui.map.flashFx(`city:${g.cityId}`, work.map(([name, value]) => `${name} ${sgn(value)}`).join(' · '), work.every(([, value]) => value > 0) ? '#8fe6ba' : '#ffaba3');
        }, 420);
      }
      await wait(900 + g.list.length * 1250);
      if (!alive(ui, mine)) return false;
      dismissResultPopups();
      await wait(340);
    }
    if (alive(ui, mine) && ui.camBefore) ui.map.flyToCamera(ui.camBefore);
    return true;
  },

  /**
   * 세상의 움직임. 지난달 벌어진 교전·공성·함락·출진을 지도 위에 되돌려 보여 준다 (어느 쪽이 이겼는지는 천하가 다 아는 일이다)
   * @returns {Promise<boolean>} 끝까지 보여 주었으면 true
   */
  async worldFx(ui, report) {
    const mine = run;
    if (!ui?.map || !ui.state) return true;
    const player = ui.state.player;
    const evs = [];
    for (const r of report || []) {
      const mine0 = r.attacker === player || r.defender === player;
      if (r.type === 'field' && r.targetNode && MAP_GRAPH.nodes[r.targetNode]) {
        evs.push({ target: r.targetNode, from: r.node, mine: mine0, hit: mine0 && r.defender === player, army: (r.armyName || '').slice(0, 4), label: r.captured ? '함락!' : `−${fmtMan(r.garrisonDmg || r.dmg || 0)}`, color: r.captured ? '#f3dba0' : r.kind === 'siege' ? '#ff8a5c' : '#ff6b5e' });
      } else if (r.type === 'battle' && r.to && CITIES[r.to]) {
        // 야전·해전에서 이긴 원정군은 곧바로 공성전을 벌이고 그 결과가 따라 적히므로 성이 오간 것만 띄운다
        if (r.kind !== 'siege') continue;
        evs.push({ target: `city:${r.to}`, mine: mine0, label: r.captured ? '함락!' : '방어 성공', color: r.captured ? '#f3dba0' : '#8fe6ba' });
      } else if (r.type === 'march' && r.to && CITIES[r.to]) {
        evs.push({ target: `city:${r.to}`, mine: r.from === player, label: '출진', color: '#b9af9a' });
      }
    }
    const list = evs.slice(0, 8);
    if (!list.length) return true;
    const focus = list.find((e) => e.mine) || list[0];
    const n = MAP_GRAPH.nodes[focus.target];
    if (n) ui.map.flyToCamera({ x: n.x, y: n.y, zoom: Math.max(ui.map.getCamera().zoom, 1.15) }, 180);
    await wait(620);
    if (!alive(ui, mine)) return false;
    list.forEach((e, i) => {
      setTimeout(() => {
        if (!alive(ui, mine) || !ui.map) return;
        ui.map.flashFx(e.target, e.label, e.color);
        if (e.from) ui.map.flashFx(e.from, e.hit ? '피격!' : e.army, e.mine ? '#f3dba0' : '#b9af9a');
      }, 520 * i);
    });
    await wait(520 * list.length + 620);
    if (alive(ui, mine) && ui.camBefore) ui.map.flyToCamera(ui.camBefore);
    return alive(ui, mine);
  },

  /** 전투에 들어간다: 먹이 번지며 어느 성에서 싸우는지 알려 준다 */
  battleIntro(state, battle) {
    const r = el();
    const mine = ++run;
    dismissResultPopups();
    const player = state.player;
    const atk = battle.attacker === player;
    const city = CITIES[battle.to]?.def.name || '';
    const foe = FACTIONS[atk ? battle.defender : battle.attacker] || FACTIONS.neutral;
    r.querySelector('.turn-fx-caption').innerHTML = `
      <span class="cap-eyebrow">${atk ? '出戰' : '內襲'}</span>
      <b>${esc(city)} ${atk ? '공격' : '방어'}</b>
      <span class="cap-sub">${atk ? `${esc(foe.name)}군과 싸웁니다` : `<span class="faction-dot" style="background:${foe.color}"></span> ${esc(foe.name)}군이 쳐들어왔습니다`}</span>`;
    r.hidden = false;
    r.classList.remove('card');
    r.classList.add('on');
    void r.offsetWidth;
    r.classList.add('caption');
    setTimeout(() => {
      if (mine !== run) return;
      r.classList.remove('caption');
      setTimeout(() => {
        if (mine !== run) return;
        r.classList.remove('on');
        setTimeout(() => { if (mine === run) r.hidden = true; }, INK_OUT_MS + 40);
      }, 260);
    }, 1250);
  },
};
