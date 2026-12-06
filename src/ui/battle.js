// 전술 전투 화면 (15×13 격자). 차례는 진영 단위로 바뀌고, 한 번에 한 부대가 움직인다.
// 이동 후 공격·공성·일기토·책략을 한 번에 지시할 수 있고, 위임하면 컴퓨터가 끝까지 진행한다.
// 전투는 공방전·야전·해전 셋이다. 시작 창에서 진형을 고르고, 수비군이면 출격할지, 원정군이면 쳐나온 적과 맞설지 정한다.
// 격자는 회화 텍스처 타일, 부대는 병과 미니어처이다. 휠·핀치·두 번 탭으로 확대하고 끌어서 판을 돌린다.
import {
  unitById, sideUnits, unitAt, tile, structureAt, reachable, availableTactics,
  act, aiStep, playerSide, TACTICS, BATTLE_WIDTH, BATTLE_HEIGHT, chooseSortie, declineField, setFormation, abortAttack,
} from '../engine/war.js';
import { BATTLE_KINDS, WALL_TIERS, climbTargets, poseokTargets } from '../engine/battlekit.js';
import { getOfficer, stat } from '../engine/state.js';
import { FACTIONS } from '../data/factions.js';
import { CITIES } from '../data/cities.js';
import { TROOP_TYPES, TERRAIN } from '../data/constants.js';
import { FORMATIONS, FORMATION_IDS } from '../data/formations.js';
import { UNIQUE_MAP } from '../data/tactics.js';
import { GEAR } from '../data/gear.js';
import { clamp, esc, fmtNum, josa } from '../core/util.js';
import { renderPortrait, portraitImageFor } from './portrait.js';
import { TILE_ART, GROUND_ART, DECAL_ART, unitArt, SHIP_ART } from './assets.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CELL = 48; // 격자 한 칸의 판 좌표
const BOARD_W = BATTLE_WIDTH * CELL;
const BOARD_H = BATTLE_HEIGHT * CELL;
const MAX_ZOOM = 4;
/** 부대 미니어처 크기(칸 배수). 발판은 제자리에 두고 상체는 칸 위로 솟게 한다 */
const ART_SCALE = 1.32;
const WEATHER_LABEL = { clear: '맑음', rain: '비 · 궁병 약화', snow: '눈 · 기병 느림' };
/** 날씨별로 판 위에 얹는 색 (비는 차갑게, 눈은 하얗게) */
const WEATHER_TINT = { rain: ['#24364d', 0.2], snow: ['#e6eef8', 0.3] };
/** 아군 전체를 북돋거나 적 전체를 흔드는 고유 전법 (대상을 고르지 않고 제자리에서 쓴다) */
const TEAM_KINDS = ['army', 'debuff', 'heal', 'wall'];
const dist = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
const idxOf = (x, y) => y * BATTLE_WIDTH + x;
const keyOf = (x, y) => `${x},${y}`;
const cellHash = (x, y) => (((x + 3) * 73856093) ^ ((y + 7) * 19349663)) >>> 0;
/** 그 칸에서 i번째로 뽑는 난수(0~1). 칸마다 정해져 있어 화면을 다시 그려도 자리가 흔들리지 않는다 */
const pick = (h, i) => (Math.imul((h ^ Math.imul(i + 1, 0x9e3779b9)) >>> 0, 2654435761) >>> 0) / 4294967296;
/** 씌우그림(데칼): (cx, footY)가 그림의 발밑이 되도록 놓는다 */
const decal = (href, cx, footY, size) => `<image href="${href}" x="${(cx - size / 2).toFixed(1)}" y="${(footY - size * 0.9).toFixed(1)}" width="${size.toFixed(1)}" height="${size.toFixed(1)}" preserveAspectRatio="xMidYMid meet"/>`;
/** 네 조각을 거울처럼 이어 붙인 패턴. 가장자리끼리 맞닿아 이음새가 보이지 않는다 */
const mirrorPattern = (id, href, half) => `<pattern id="${id}" width="${half * 2}" height="${half * 2}" patternUnits="userSpaceOnUse">
  <image href="${href}" x="0" y="0" width="${half}" height="${half}" preserveAspectRatio="none"/>
  <image href="${href}" x="0" y="0" width="${half}" height="${half}" preserveAspectRatio="none" transform="translate(${half * 2},0) scale(-1,1)"/>
  <image href="${href}" x="0" y="0" width="${half}" height="${half}" preserveAspectRatio="none" transform="translate(0,${half * 2}) scale(1,-1)"/>
  <image href="${href}" x="0" y="0" width="${half}" height="${half}" preserveAspectRatio="none" transform="translate(${half * 2},${half * 2}) scale(-1,-1)"/>
</pattern>`;

export class BattleView {
  /**
   * @param {HTMLElement} root
   * @param {any} state
   * @param {any} battle
   * @param {{onFinished: (battle:any) => void, onToast: (msg:string, tone?:string) => void}} hooks
   */
  constructor(root, state, battle, hooks) {
    this.root = root;
    this.state = state;
    this.battle = battle;
    this.hooks = hooks;
    this.mode = 'move'; // move | attack | siege | duel | tactic
    this.selectedTactic = null;
    this.autoPlay = false;
    this.timer = null;
    this.activeUid = null; // 사람이 움직일 부대
    this.duel = null; // 일기토 결과 (이벤트)
    this.duelRequest = null; // 적장이 걸어 온 일기토
    /** @type {SVGElement|null} */
    this.svg = null;
    /** @type {SVGElement|null} */
    this.gFx = null;
    this.cam = { x: BOARD_W / 2, y: BOARD_H / 2, zoom: 1 };
    this.viewW = 0;
    this.viewH = 0;
    this.pointers = new Map();
    this.dragStart = null;
    this.pinchStart = null;
    this.moved = false;
    this.tapTarget = null;
    this.lastTap = null;
    this.prevPos = new Map(); // 직전 행동 직전의 부대 위치 (연출용)
    this.fxEvents = []; // 다음 렌더 뒤에 재생할 사건
    this.dayBanner = null;
    this.sideTab = 'units';
    this.tween = null;
    this.timers = []; // 연출용 지연 타이머
    this.abortArmed = false; // 회군 버튼을 한 번 누른 상태 (한 번 더 눌러야 물러난다)
    this.fieldAccepted = false; // 쳐나온 적군과의 야전을 받아들이기로 했다
    /** 지형 가림막 (물길·숲·언덕). 종류 → PNG 데이터 주소 */
    this._masks = {};
    // 좁은 화면에서 칸 크기를 화면에 맞춰 잡는 동안 true. 사용자가 직접 확대하면 끈다
    this._comfort = true;
    // 막 시작한 전투는 먼저 전황을 보여 주고 시작한다
    this.intro = battle.phase === 'active' && battle.events.length === 0 && !!playerSide(state, battle);
    // 일기토 창이 갑자기 뜰 때 초상이 빈 칸으로 보이지 않게 이 전투의 장수 초상을 미리 받아 둔다
    for (const u of battle.units || []) {
      const o = getOfficer(state, u.officerId);
      if (o) new Image().src = portraitImageFor(state, o);
    }
    this.render();
    // 화면을 다시 그릴 때마다 판 요소가 새로 만들어지므로, 깨지지 않는 바깥 요소의 크기 변화를 지켜본다
    this._resizeObserver = new ResizeObserver(() => this._resize());
    this._resizeObserver.observe(this.root);
    this._resize();
    this._kick();
  }

  destroy() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
    this._resizeObserver?.disconnect();
    if (this.tween) cancelAnimationFrame(this.tween);
  }

  /** 지금 사람이 움직일 수 있는 부대 */
  cur() {
    const b = this.battle;
    const pSide = playerSide(this.state, b);
    if (b.phase !== 'active' || b.active !== pSide) return null;
    const ready = sideUnits(b, pSide).filter((u) => !u.acted);
    if (!ready.length) return null;
    if (!ready.some((u) => u.uid === this.activeUid)) this.activeUid = ready[0].uid;
    return unitById(b, this.activeUid);
  }

  /** 컴퓨터 차례(또는 위임 중)를 한 걸씩 진행한다 */
  _kick() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const b = this.battle;
    if (b.phase !== 'active' || this.duel || this.duelRequest || this.intro) return;
    if (!this.autoPlay && b.active === playerSide(this.state, b)) return;
    this.timer = setTimeout(() => this._aiMove(), this.autoPlay ? 220 : 560);
  }

  _snapshot() {
    this.prevPos = new Map(this.battle.units.map((u) => [u.uid, { x: u.x, y: u.y }]));
  }

  _aiMove() {
    const b = this.battle;
    const before = b.events.length;
    this._snapshot();
    const r = aiStep(this.state, b);
    if (!r) {
      if (b.phase === 'active') {
        b.result = { winner: 'defender', how: 'stalemate' };
        b.phase = 'done';
      }
      this.render();
      return;
    }
    if (r.needsAccept) {
      if (this.autoPlay) act(this.state, b, { ...r, accept: true });
      else this.duelRequest = { from: r.uid, target: r.target };
    }
    this._consumeEvents(before);
    this.fxEvents = b.events.slice(before);
    this.render();
    if (!this.duelRequest) this._resumeAfterDuel();
  }

  /** 이번 행동으로 생긴 일기토 결과를 찾아 띄운다 */
  _consumeEvents(before) {
    for (const ev of this.battle.events.slice(before)) if (ev.type === 'duel') this.duel = ev;
  }

  _answerDuel(accept) {
    const b = this.battle;
    const req = this.duelRequest;
    this.duelRequest = null;
    const before = b.events.length;
    this._snapshot();
    act(this.state, b, { uid: req.from, kind: 'duel', target: req.target, accept });
    this._consumeEvents(before);
    this.fxEvents = b.events.slice(before);
    this.render();
    this._resumeAfterDuel();
  }

  /**
   * 일기토 결과 창이 떠 있으면 진행을 멈춘다. 직접 지휘 중에는 사람이 닫지만,
   * 위임 중에는 잠시 보여 주고 저절로 닫아 이어 간다
   */
  _resumeAfterDuel() {
    if (!this.duel) {
      this._kick();
      return;
    }
    if (!this.autoPlay) return;
    const shown = this.duel;
    this.timers.push(setTimeout(() => {
      if (this.duel !== shown) return;
      this.duel = null;
      this.render();
      this._kick();
    }, 2400));
  }

  _doPlayerAction(partial) {
    const u = this.cur();
    if (!u) return;
    const b = this.battle;
    const before = b.events.length;
    this._snapshot();
    const res = act(this.state, b, { uid: u.uid, ...partial });
    if (!res.ok) {
      this.hooks.onToast(res.reason || '실행할 수 없습니다.', 'bad');
      return;
    }
    this._consumeEvents(before);
    this.fxEvents = b.events.slice(before);
    this.mode = 'move';
    this.selectedTactic = null;
    this.render();
    if (!this.duel) this._kick();
  }

  /**
   * 지금 모드에서 부를 수 있는 대상 → 그곳에서 행동하기 위해 서야 할 칸.
   * 지형이 좋고 가까운 칸을 고른다. 대상이 사거리 안에 있으면 이동 없이 그 자리에서 행동한다.
   * @returns {Map<string, number>} "x,y" → 칸 번호
   */
  _planTargets(mode, tacticId) {
    const b = this.battle;
    const u = this.cur();
    const plan = new Map();
    if (!u) return plan;
    const reach = reachable(this.state, b, u);
    const cells = [...reach.keys()];
    const score = (i) => ((TERRAIN[tile(b, i % BATTLE_WIDTH, Math.floor(i / BATTLE_WIDTH))]?.def || 1) - 1) * 100 - reach.get(i).cost;
    const put = (key, i) => {
      if (!plan.has(key) || score(i) > score(plan.get(key))) plan.set(key, i);
    };
    const type = TROOP_TYPES[u.type];
    const enemies = sideUnits(b, u.side === 'attacker' ? 'defender' : 'attacker');
    const friends = sideUnits(b, u.side);
    const within = (list, minR, maxR) => {
      for (const t of list) for (const i of cells) {
        const d = dist(t.x, t.y, i % BATTLE_WIDTH, Math.floor(i / BATTLE_WIDTH));
        if (d >= minR && d <= maxR) put(keyOf(t.x, t.y), i);
      }
    };
    if (mode === 'attack') within(enemies, 1, type.range);
    else if (mode === 'duel') {
      if (u.lastDuelDay !== b.day) within(enemies.filter((e) => e.lastDuelDay !== b.day), 1, 1);
    } else if (mode === 'tactic') {
      // 고유 전법(결정타·저격·화공)은 제 사거리가 따로 있다 (src/data/tactics.js)
      const ut = tacticId ? UNIQUE_MAP[tacticId] : null;
      if (tacticId === 'charge') within(enemies, 1, 1);
      else if (tacticId === 'volley') within(enemies, 2, type.range);
      else if (tacticId === 'confuse') within(enemies, 1, 2);
      else if (tacticId === 'heal') within(friends, 0, 1);
      else if (tacticId === 'fire' || ut?.kind === 'fire') within(enemies, 1, 3);
      else if (ut) within(enemies, 1, ut.range || type.range);
      else if (tacticId === 'surprise' || tacticId === 'awe') within(enemies, 1, type.range);
    } else if (mode === 'climb' || mode === 'poseok') {
      // 운제·포석은 제자리에서 쓴다. 누를 수 있는 칸은 목표 그 자리다
      const spots = mode === 'climb' ? climbTargets(b, u) : poseokTargets(b, u);
      for (const p of spots) if (!(p.x === u.x && p.y === u.y)) plan.set(keyOf(p.x, p.y), idxOf(u.x, u.y));
    } else if (mode === 'siege') {
      for (const key of [...Object.keys(b.walls), ...Object.keys(b.gates)]) {
        const i = Number(key);
        const sx = i % BATTLE_WIDTH;
        const sy = Math.floor(i / BATTLE_WIDTH);
        const st = structureAt(b, sx, sy);
        if (!st || st.hp <= 0) continue;
        for (const c of cells) {
          if (Math.abs((c % BATTLE_WIDTH) - sx) + Math.abs(Math.floor(c / BATTLE_WIDTH) - sy) === 1) put(keyOf(sx, sy), c);
        }
      }
    }
    return plan;
  }

  // ───────────────────────── 카메라 ─────────────────────────
  /** 화면 1px당 판 좌표 비율의 역수: 확대율 1에서 판이 화면에 맞는 크기 */
  scale() {
    const base = Math.min(this.viewW / BOARD_W, this.viewH / BOARD_H) * 0.965;
    return Math.max(0.05, base) * this.cam.zoom;
  }

  _resize() {
    const wrap = this.root.querySelector('.battle-board-wrap');
    if (!wrap) return;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (w < 2 || h < 2) return;
    const first = !this._camReady;
    this.viewW = w;
    this.viewH = h;
    // 좁은 화면(모바일 세로)에서는 칸이 손가락으로 누를 만한 크기가 되게 시작부터 확대한다.
    // 사용자가 배율을 건드리기 전에는 화면 크기(가로·세로 전환, 시트 열림)가 바뀌어도 그 크기를 유지한다
    if (this._comfort) {
      // 배율을 뺀 밑바탕 축척으로 잰다 (scale()에는 지금 배율이 이미 들어 있어 그것으로 다시 재면 1배로 무너진다)
      const base = Math.max(0.05, Math.min(this.viewW / BOARD_W, this.viewH / BOARD_H) * 0.965);
      const z = clamp(46 / (CELL * base), 1, 2.4);
      if (first || Math.abs(z - this.cam.zoom) > 0.005) {
        this.cam.zoom = z;
        if (first) {
          const focus = this.cur() || this.battle.units[0];
          if (z > 1 && focus) {
            this.cam.x = focus.x * CELL + CELL / 2;
            this.cam.y = focus.y * CELL + CELL / 2;
          }
        }
      }
    }
    this._camReady = true;
    this._applyCamera();
  }

  _applyCamera() {
    if (!this.svg || this.viewW < 2) return;
    const s = this.scale();
    const k = 1 / s;
    const vw = this.viewW / s;
    const vh = this.viewH / s;
    this.cam.zoom = clamp(this.cam.zoom, 1, MAX_ZOOM);
    // 판보다 화면이 크면 판을 가운데 두고, 아니면 판 밖으로 나가지 않게 한다
    this.cam.x = vw >= BOARD_W ? BOARD_W / 2 : clamp(this.cam.x, vw / 2, BOARD_W - vw / 2);
    this.cam.y = vh >= BOARD_H ? BOARD_H / 2 : clamp(this.cam.y, vh / 2, BOARD_H - vh / 2);
    this.svg.setAttribute('viewBox', `${(this.cam.x - vw / 2).toFixed(2)} ${(this.cam.y - vh / 2).toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
    // 이름표는 화면 크기가 일정하도록 한다
    for (const node of this.svg.querySelectorAll('[data-k]')) {
      const el = /** @type {SVGGElement} */ (node);
      el.setAttribute('transform', `translate(${el.dataset.cx},${el.dataset.cy}) scale(${k.toFixed(4)})`);
    }
  }

  /** 화면 위의 한 점에 박힌 판 위치가 그대로 있도록 확대율을 바꾼다 */
  _zoomTo(zoom, anchor = { x: this.viewW / 2, y: this.viewH / 2 }) {
    this._comfort = false; // 이제부터 배율은 사용자가 정한다
    const s0 = this.scale();
    const wx = this.cam.x + (anchor.x - this.viewW / 2) / s0;
    const wy = this.cam.y + (anchor.y - this.viewH / 2) / s0;
    this.cam.zoom = clamp(zoom, 1, MAX_ZOOM);
    const s1 = this.scale();
    this.cam.x = wx - (anchor.x - this.viewW / 2) / s1;
    this.cam.y = wy - (anchor.y - this.viewH / 2) / s1;
    this._applyCamera();
  }

  /** 부대·대상이 화면에 다 들어오지 않으면 판을 그쪽으로 부드럽게 옮긴다 */
  _ensureVisible(points) {
    if (!points.length || this.viewW < 2) return;
    const s = this.scale();
    const vw = this.viewW / s;
    const vh = this.viewH / s;
    if (vw >= BOARD_W && vh >= BOARD_H) return;
    const pad = CELL * 1.2;
    const box = (list) => ({
      minX: Math.min(...list.map((p) => p.x * CELL + CELL / 2)) - pad,
      maxX: Math.max(...list.map((p) => p.x * CELL + CELL / 2)) + pad,
      minY: Math.min(...list.map((p) => p.y * CELL + CELL / 2)) - pad,
      maxY: Math.max(...list.map((p) => p.y * CELL + CELL / 2)) + pad,
    });
    let { minX, maxX, minY, maxY } = box(points);
    // 행동한 부대와 상대가 한 화면에 다 안 들어가면 (많이 확대했을 때) 행동한 부대 쪽을 지킨다
    if (maxX - minX > vw) ({ minX, maxX } = box([points[0]]));
    if (maxY - minY > vh) ({ minY, maxY } = box([points[0]]));
    const left = this.cam.x - vw / 2;
    const top = this.cam.y - vh / 2;
    let tx = this.cam.x;
    let ty = this.cam.y;
    // 화면 밖으로 나간 만큼 그쪽으로 중심을 옮긴다
    if (vw < BOARD_W) {
      if (minX < left) tx -= left - minX;
      else if (maxX > left + vw) tx += maxX - (left + vw);
      tx = clamp(tx, vw / 2, BOARD_W - vw / 2);
    }
    if (vh < BOARD_H) {
      if (minY < top) ty -= top - minY;
      else if (maxY > top + vh) ty += maxY - (top + vh);
      ty = clamp(ty, vh / 2, BOARD_H - vh / 2);
    }
    if (Math.abs(tx - this.cam.x) < 0.5 && Math.abs(ty - this.cam.y) < 0.5) return;
    this._tweenCam(tx, ty);
  }

  _tweenCam(tx, ty) {
    if (this.tween) cancelAnimationFrame(this.tween);
    const from = { x: this.cam.x, y: this.cam.y };
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 260);
      const e = 1 - Math.pow(1 - t, 3);
      this.cam.x = from.x + (tx - from.x) * e;
      this.cam.y = from.y + (ty - from.y) * e;
      this._applyCamera();
      this.tween = t < 1 ? requestAnimationFrame(step) : null;
    };
    this.tween = requestAnimationFrame(step);
  }

  // ───────────────────────── 그리기 ─────────────────────────
  /**
   * 지형 칸 하나로 뭉친 모양의 가림막(그림). 칸마다 원을 두고 이웃한 칸 사이는 두꺼운 선으로 이어
   * 모서리와 끝만 둥글린 다음, 가장자리에 잔물결을 넣어 자연스러운 물길·숲·언덕이 되게 한다.
   * 지형은 전투 중에 바뀌지 않으므로 한 번만 계산한다.
   * @returns {string} PNG 데이터 주소 (흰색, 불투명도 = 그 지형에 속하는 정도)
   */
  _maskFor(kind, cells) {
    this._masks ??= {};
    if (this._masks[kind]) return this._masks[kind];
    const step = 2; // 판 1단위당 표본 수
    const mw = Math.ceil(BOARD_W / step);
    const mh = Math.ceil(BOARD_H / step);
    // 칸마다 원. 반지름과 중심을 조금씩 다르게 해 직선 가장자리도 완전히 평평하지 않게 한다
    const discs = cells.map(({ x, y }) => {
      const h = cellHash(x, y);
      return { x: x * CELL + CELL / 2 + (pick(h, 30) - 0.5) * 8, y: y * CELL + CELL / 2 + (pick(h, 31) - 0.5) * 8, r: CELL * (0.66 + pick(h, 32) * 0.12), cx: x, cy: y };
    });
    const segs = [];
    for (let i = 0; i < discs.length; i++) {
      for (let j = i + 1; j < discs.length; j++) {
        if (Math.abs(discs[i].cx - discs[j].cx) + Math.abs(discs[i].cy - discs[j].cy) === 1) segs.push([discs[i], discs[j]]);
      }
    }
    const img = new Uint8ClampedArray(mw * mh * 4);
    for (let j = 0; j < mh; j++) {
      const py = j * step + step / 2;
      for (let i = 0; i < mw; i++) {
        const px = i * step + step / 2;
        let best = Infinity;
        for (const d of discs) {
          const ex = Math.abs(px - d.x);
          const ey = Math.abs(py - d.y);
          if (ex > d.r + step * 3 || ey > d.r + step * 3) continue;
          best = Math.min(best, Math.hypot(ex, ey) - d.r);
        }
        for (const [p, q] of segs) {
          if ((px < Math.min(p.x, q.x) - CELL || px > Math.max(p.x, q.x) + CELL || py < Math.min(p.y, q.y) - CELL || py > Math.max(p.y, q.y) + CELL)) continue;
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          const t = clamp(((px - p.x) * dx + (py - p.y) * dy) / (dx * dx + dy * dy), 0, 1);
          best = Math.min(best, Math.hypot(px - (p.x + dx * t), py - (p.y + dy * t)) - (p.r + q.r) / 2);
        }
        // 가장자리 잔물결
        best += 2.4 * Math.sin(px * 0.11 + py * 0.07) + 1.8 * Math.sin(py * 0.15 - px * 0.06 + 1.3);
        const a = clamp(0.5 - best / (step * 2), 0, 1);
        const o = (j * mw + i) * 4;
        img[o] = img[o + 1] = img[o + 2] = 255;
        img[o + 3] = Math.round(a * 255);
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = mw;
    canvas.height = mh;
    canvas.getContext('2d')?.putImageData(new ImageData(img, mw, mh), 0, 0);
    return (this._masks[kind] = canvas.toDataURL('image/png'));
  }

  /**
   * 판의 바닥. 한 장의 회화 지면 위에 강·숲·언덕을 이어진 모양으로 얹고 나무·바위·풀을 흩뿌린다.
   * 칸마다 같은 그림을 따로 깔면 확대했을 때 이불 조각처럼 보인다.
   * 같은 지형 칸은 서로 겹치는 원으로 이어 그려서 칸 경계가 드러나지 않는다 (누르는 칸은 정확히 격자대로 따로 둔다).
   */
  _tilesSvg() {
    const b = this.battle;
    const naval = b.kind === 'naval';
    const group = { water: [], forest: [], hill: [], fort: [] };
    const bridges = []; // 다리는 나무보다 아래, 성벽보다 아래
    const walls = [];
    const shadows = [];
    const flat = []; // 풀·작은 돌: 부대 발밑에 깔린다
    const tall = []; // 나무·바위·언덕: 아래쪽 것이 위쪽 것을 가린다
    const hits = [];
    const around = (x, y, t) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
      const nx = x + dx;
      const ny = y + dy;
      return nx >= 0 && ny >= 0 && nx < b.w && ny < b.h && tile(b, nx, ny) === t;
    });
    for (let y = 0; y < b.h; y++) {
      for (let x = 0; x < b.w; x++) {
        const t = tile(b, x, y);
        const st = structureAt(b, x, y);
        const px = x * CELL;
        const py = y * CELL;
        const key = keyOf(x, y);
        const h = cellHash(x, y);
        const isStructure = t === 'wall' || t === 'gate';
        const broken = isStructure && (!st || st.hp <= 0);
        const cx = px + CELL * (0.25 + pick(h, 0) * 0.5);
        const foot = py + CELL * (0.45 + pick(h, 1) * 0.3);
        if (t === 'water') group.water.push({ x, y });
        else if (t === 'bridge') {
          group.water.push({ x, y }); // 냇물은 다리 밑으로도 흐른다
        } else if (t === 'forest') group.forest.push({ x, y });
        else if (t === 'hill') group.hill.push({ x, y });
        if (t === 'castle' || t === 'hq' || isStructure) group.fort.push({ x, y });

        if (t === 'forest') {
          const n = 2 + (pick(h, 2) < 0.5 ? 1 : 0);
          for (let i = 0; i < n; i++) {
            const tx = px + CELL * (0.5 + (pick(h, 6 + i) - 0.5) * 0.8);
            const ty = py + CELL * (0.55 + (pick(h, 9 + i) - 0.5) * 0.6);
            tall.push({ y: ty + i * 0.37, svg: decal(DECAL_ART.forest[pick(h, 3 + i) < 0.55 ? 0 : 1], tx, ty, CELL * (1.0 + pick(h, 12 + i) * 0.4)) });
          }
          if (pick(h, 15) < 0.55) flat.push(decal(DECAL_ART.bush, cx, foot, CELL * (0.45 + pick(h, 16) * 0.25)));
        } else if (t === 'hill') {
          if (pick(h, 8) < 0.7) flat.push(decal(DECAL_ART.rock, px + CELL * (0.15 + pick(h, 9) * 0.7), py + CELL * (0.2 + pick(h, 10) * 0.65), CELL * (0.28 + pick(h, 11) * 0.16)));
          tall.push({ y: foot, svg: decal(pick(h, 2) < 0.5 ? DECAL_ART.hill : DECAL_ART.rock, cx, py + CELL * 0.72, CELL * (1.0 + pick(h, 3) * 0.3)) });
          if (pick(h, 4) < 0.5) tall.push({ y: foot + 0.3, svg: decal(DECAL_ART.rock, px + CELL * (0.2 + pick(h, 5) * 0.6), py + CELL * (0.15 + pick(h, 6) * 0.5), CELL * (0.45 + pick(h, 7) * 0.25)) });
        } else if (t === 'plain') {
          // 들판: 풀포기, 숲 가까이에는 덤불, 드물게 돌멩이
          const nearForest = around(x, y, 'forest');
          const r = pick(h, 2);
          const bushP = nearForest ? 0.24 : 0.07;
          if (r < 0.42) flat.push(decal(DECAL_ART.tuft, cx, foot, CELL * (0.3 + pick(h, 3) * 0.2)));
          else if (r < 0.42 + bushP) flat.push(decal(DECAL_ART.bush, cx, foot, CELL * (0.45 + pick(h, 4) * 0.25)));
          else if (r < 0.42 + bushP + 0.07) flat.push(decal(DECAL_ART.rock, cx, foot, CELL * (0.3 + pick(h, 5) * 0.18)));
        }
        if (broken) {
          // 무너진 성벽·성문은 돌무더기
          for (let i = 0; i < 3; i++) {
            const rx = px + CELL * (0.15 + pick(h, 17 + i) * 0.7);
            const ry = py + CELL * (0.3 + pick(h, 20 + i) * 0.6);
            tall.push({ y: ry, svg: decal(DECAL_ART.rock, rx, ry, CELL * (0.5 + pick(h, 23 + i) * 0.3)) });
          }
        }
        if (!broken && isStructure) {
          // 성벽은 불쭉 솟은 돌로: 윗면은 밝게, 아래·오른쪽은 그늘지게 한다
          const deco = t === 'gate'
            ? `<rect x="${px + 6}" y="${py + 5}" width="${CELL - 12}" height="${CELL - 10}" rx="2" fill="#15100c"/>
               <image href="${TILE_ART.bridge}" x="${px + 8}" y="${py + 7}" width="${CELL - 16}" height="${CELL - 14}" preserveAspectRatio="xMidYMid meet"/>
               <rect x="${px + 6}" y="${py + 5}" width="${CELL - 12}" height="${CELL - 10}" rx="2" fill="none" stroke="#e6c87a" stroke-width="1.2" opacity="0.85"/>
               <circle cx="${px + 12}" cy="${py + 12}" r="1.2" fill="#f3dba0"/><circle cx="${px + 12}" cy="${py + 36}" r="1.2" fill="#f3dba0"/>
               <circle cx="${px + 36}" cy="${py + 12}" r="1.2" fill="#f3dba0"/><circle cx="${px + 36}" cy="${py + 36}" r="1.2" fill="#f3dba0"/>`
            : '';
          walls.push(`<g data-tile="${key}" data-cell="${key}">${deco}
            <rect x="${px}" y="${py}" width="${CELL}" height="3" fill="rgba(255,240,205,0.34)"/>
            <rect x="${px}" y="${py}" width="2.5" height="${CELL}" fill="rgba(255,240,205,0.16)"/>
            <rect x="${px + CELL - 3}" y="${py}" width="3" height="${CELL}" fill="rgba(0,0,0,0.34)"/>
            <rect x="${px}" y="${py + CELL - 3}" width="${CELL}" height="3" fill="rgba(0,0,0,0.4)"/>
            <rect x="${px + 6}" y="${py + CELL - 8}" width="${CELL - 12}" height="4" rx="1.2" fill="rgba(12,9,6,0.85)"/>
            <rect x="${px + 6}" y="${py + CELL - 8}" width="${((CELL - 12) * Math.max(0, st.hp / st.max)).toFixed(1)}" height="4" rx="1.2" fill="${t === 'gate' ? '#e6c87a' : '#d9d2c2'}"/></g>`);
          shadows.push(`<rect x="${px + 3}" y="${py + CELL}" width="${CELL + 4}" height="6" fill="rgba(0,0,0,0.42)"/>
            <rect x="${px + CELL}" y="${py + 3}" width="5" height="${CELL + 3}" fill="rgba(0,0,0,0.3)"/>`);
        } else if (t === 'hq') {
          // 本陣 깃발. 부대가 서 있으면 글자를 빼서 미니어처와 겹쳐 보이지 않게 한다
          const taken = !!unitAt(b, x, y);
          walls.push(`<g data-tile="${key}" data-cell="${key}">
            <rect x="${px + 10}" y="${py + 9}" width="${CELL - 20}" height="${CELL - 18}" rx="4" fill="rgba(164,38,30,${taken ? 0.5 : 0.92})" stroke="#f3dba0" stroke-width="${taken ? 1 : 1.6}"/>
            ${taken ? '' : `<text x="${px + CELL / 2}" y="${py + CELL / 2 + 1}" text-anchor="middle" font-size="11.5" font-weight="900" fill="#fff5d6" font-family="var(--font-serif)">本</text>
            <text x="${px + CELL / 2}" y="${py + CELL / 2 + 13}" text-anchor="middle" font-size="11.5" font-weight="900" fill="#fff5d6" font-family="var(--font-serif)">陣</text>`}</g>`);
        } else if (t === 'bridge') {
          // 다리는 냇물과 직각으로 뻗은 널판. 둑 위까지 걸치도록 칸보다 길고 좁게 그린다
          const vertical = around(x, y, 'water');
          const ex = vertical ? 8 : 3;
          const ey = vertical ? 3 : 8;
          const ix = px - ex;
          const iy = py - ey;
          const iw = CELL + ex * 2;
          const ih = CELL + ey * 2;
          const rail = vertical
            ? `<rect x="${ix}" y="${iy}" width="${iw}" height="2.6" fill="#7a5430"/><rect x="${ix}" y="${iy + ih - 2.6}" width="${iw}" height="2.6" fill="#5a3a1e"/>`
            : `<rect x="${ix}" y="${iy}" width="2.6" height="${ih}" fill="#7a5430"/><rect x="${ix + iw - 2.6}" y="${iy}" width="2.6" height="${ih}" fill="#5a3a1e"/>`;
          bridges.push(`<g data-tile="${key}" data-cell="${key}">
            <rect x="${ix + 2}" y="${iy + 3}" width="${iw}" height="${ih}" fill="rgba(0,0,0,0.38)"/>
            <image href="${TILE_ART.bridge}" x="${ix}" y="${iy}" width="${iw}" height="${ih}" preserveAspectRatio="none"/>
            ${rail}${[[ix, iy], [ix + iw - 3, iy], [ix, iy + ih - 3], [ix + iw - 3, iy + ih - 3]].map(([qx, qy]) => `<rect x="${qx}" y="${qy}" width="3" height="3" fill="#e6c87a" opacity="0.8"/>`).join('')}</g>`);
        }
        if (!broken && !isStructure && t !== 'hq' && t !== 'bridge') hits.push(`<rect x="${px}" y="${py}" width="${CELL}" height="${CELL}" fill="transparent" data-tile="${key}" data-cell="${key}"/>`);
      }
    }
    // 지형마다 둥근 모양으로 이은 가림막. 바닥은 모두 같은 지면 그림이고 그 위에 색만 입힌다.
    // 물가·언덕은 솟은 느낌이 들도록 그림자를 아래·오른쪽으로 비껴 흐리게 깔고, 숲은 그늘만 어둡게 한다.
    let patches = '';
    const full = (fill) => `<rect x="0" y="0" width="${BOARD_W}" height="${BOARD_H}" fill="${fill}"/>`;
    const raised = (kind, list, inner, shadow) => {
      if (!list.length) return;
      const m = this._maskFor(kind, list);
      patches += `<defs><mask id="bt-m-${kind}" maskUnits="userSpaceOnUse" x="0" y="0" width="${BOARD_W}" height="${BOARD_H}">
          <image href="${m}" x="0" y="0" width="${BOARD_W}" height="${BOARD_H}"/></mask></defs>`;
      if (shadow) patches += `<g filter="url(#bt-soft)" opacity="0.75"><g mask="url(#bt-m-${kind})" transform="translate(2.5,4)">${full('#070a06')}</g></g>`;
      patches += `<g mask="url(#bt-m-${kind})">${inner}</g>`;
    };
    raised('water', group.water, `<g>${full('url(#bt-pat-water)')}${full('rgba(22,65,74,0.24)')}</g>`, true);
    raised('forest', group.forest, full('rgba(20,30,12,0.5)'), false);
    raised('hill', group.hill, `${full('rgba(150,110,58,0.36)')}${full('rgba(214,180,120,0.12)')}`, true);
    if (group.fort.length) {
      patches += `<path d="${group.fort.map(({ x, y }) => `M${x * CELL},${y * CELL}h${CELL}v${CELL}h${-CELL}z`).join('')}" fill="url(#bt-pat-stone)"/>`;
    }
    let grid = '';
    for (let x = 1; x < b.w; x++) grid += `M${x * CELL},0 V${BOARD_H}`;
    for (let y = 1; y < b.h; y++) grid += `M0,${y * CELL} H${BOARD_W}`;
    const tint = WEATHER_TINT[b.weather];
    // 해전: 왼쪽은 모두 바다(물 무늬가 그 위를 덮는다)이고 오른쪽 두 열만 지면 그림이 보이는 해안이다
    const shoreX = (b.w - 2) * CELL;
    return `<rect x="-400" y="-400" width="${BOARD_W + 800}" height="${BOARD_H + 800}" fill="${naval ? '#06141a' : '#0b0f16'}"/>
      <image href="${GROUND_ART}" x="0" y="0" width="${BOARD_W}" height="${BOARD_H}" preserveAspectRatio="xMidYMid slice"/>
      ${naval ? `<rect x="0" y="0" width="${shoreX}" height="${BOARD_H}" fill="#0c2b34"/>
      <rect x="${shoreX}" y="0" width="${CELL}" height="${BOARD_H}" fill="rgba(201,178,122,0.3)"/>
      <rect x="${shoreX}" y="0" width="2.5" height="${BOARD_H}" fill="rgba(230,214,170,0.55)"/>` : ''}
      <g data-role="terrain">${patches}${flat.join('')}</g>
      <g data-role="tall">${tall.sort((p, q) => p.y - q.y).map((o) => o.svg).join('')}</g>
      <path d="${grid}" fill="none" stroke="rgba(8,10,14,0.17)" stroke-width="1" vector-effect="non-scaling-stroke" pointer-events="none"/>
      <g data-role="structures">${bridges.join('')}${shadows.join('')}${walls.join('')}</g>
      ${tint ? `<rect x="0" y="0" width="${BOARD_W}" height="${BOARD_H}" fill="${tint[0]}" opacity="${tint[1]}" pointer-events="none"/>` : ''}
      <rect x="0" y="0" width="${BOARD_W}" height="${BOARD_H}" fill="url(#bt-light)" pointer-events="none"/>
      <g data-role="hit">${hits.join('')}</g>`;
  }

  /** 이동 가능 칸·행동 대상·서야 할 자리 */
  _highlightSvg(u, reach, plan, quickAttack, friendlyMode) {
    if (!u) return '';
    const out = [];
    for (let y = 0; y < this.battle.h; y++) {
      for (let x = 0; x < this.battle.w; x++) {
        const key = keyOf(x, y);
        const px = x * CELL;
        const py = y * CELL;
        const box = (fill, stroke, extra = '') => `<rect x="${px + 2}" y="${py + 2}" width="${CELL - 4}" height="${CELL - 4}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="1.5" vector-effect="non-scaling-stroke" ${extra}/>`;
        if (reach.has(idxOf(x, y)) && !(u.x === x && u.y === y) && this.mode === 'move') {
          out.push(box('rgba(87,212,236,0.13)', '#57d4ec'));
        } else if (plan.has(key)) {
          out.push(box(friendlyMode ? 'rgba(82,196,140,0.3)' : 'rgba(227,101,91,0.3)', friendlyMode ? '#52c48c' : '#ff6355'));
        } else if (quickAttack.has(key)) {
          out.push(box('none', '#ff6355', 'stroke-dasharray="5 4"'));
        } else if (plan.size && reach.has(idxOf(x, y)) && !(u.x === x && u.y === y) && this.mode !== 'move') {
          out.push(`<rect x="${px + 7}" y="${py + 7}" width="${CELL - 14}" height="${CELL - 14}" rx="4" fill="none" stroke="#f3dba0" stroke-width="1.3" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"/>`);
        }
      }
    }
    // 서야 할 자리로 가는 길
    const lines = [...plan].map(([key, i]) => {
      const tx = i % BATTLE_WIDTH;
      const ty = Math.floor(i / BATTLE_WIDTH);
      if (tx === u.x && ty === u.y) return '';
      return `<line x1="${u.x * CELL + CELL / 2}" y1="${u.y * CELL + CELL / 2}" x2="${tx * CELL + CELL / 2}" y2="${ty * CELL + CELL / 2}"
        stroke="${friendlyMode ? 'rgba(82,196,140,0.5)' : 'rgba(255,120,105,0.5)'}" stroke-width="1.6" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>`;
    }).join('');
    return `<g data-role="highlight" pointer-events="none">${out.join('')}${lines}</g>`;
  }

  /** 부대 이름표: 화면 크기가 일정하다 (병과 글자 · 장수 이름 · 병력 · 병력 비율) */
  _unitLabel(uu, f, type, isCur, isReady) {
    const w = 62;
    const h = 21;
    const pct = clamp(uu.troops / Math.max(1, uu.max), 0, 1);
    const cx = uu.x * CELL + CELL / 2;
    const cy = uu.y * CELL + CELL * 0.7;
    const badge = (txt, color) => `<circle cx="${w / 2 + 6}" cy="2" r="6" fill="${color}" stroke="#0b0e14" stroke-width="1"/><text x="${w / 2 + 6}" y="4.6" text-anchor="middle" font-size="7.5" font-weight="900" fill="#fff">${esc(txt)}</text>`;
    return `<g data-k data-cx="${cx}" data-cy="${cy}" data-cell="${keyOf(uu.x, uu.y)}" style="pointer-events:auto;cursor:pointer" transform="translate(${cx},${cy})">
      <rect x="${-w / 2}" y="0" width="${w}" height="${h}" rx="4" fill="rgba(10,13,19,0.9)" stroke="${isCur ? '#f3dba0' : f.color}" stroke-width="${isCur ? 1.6 : 1}"/>
      <circle cx="${-w / 2 + 9}" cy="${h / 2}" r="7.5" fill="${f.color}"/>
      <text x="${-w / 2 + 9}" y="${h / 2 + 3.2}" text-anchor="middle" font-size="8.5" font-weight="900" fill="#fff" font-family="var(--font-serif)">${esc(type.hanja)}</text>
      <text x="${-w / 2 + 19}" y="8.6" font-size="8.4" font-weight="700" fill="#f4ecd9">${esc(uu.name.slice(0, 4))}</text>
      <text x="${-w / 2 + 19}" y="17.2" font-size="8" font-weight="600" fill="#d3cab6">${fmtNum(uu.troops)}</text>
      <rect x="${w / 2 - 7}" y="3.5" width="4" height="${h - 7}" rx="1.5" fill="rgba(255,255,255,0.14)"/>
      <rect x="${w / 2 - 7}" y="${(3.5 + (h - 7) * (1 - pct)).toFixed(1)}" width="4" height="${((h - 7) * pct).toFixed(1)}" rx="1.5" fill="${pct > 0.45 ? '#6ad48b' : '#eb6152'}"/>
      ${isReady ? `<circle cx="${w / 2 + 6}" cy="2" r="2.8" fill="#f3dba0"/>` : ''}
      ${uu.confused > 0 ? badge('?', '#8a56b0') : uu.holding ? badge('守', '#3a6f8f') : ''}
    </g>`;
  }

  _unitsSvg(u, pSide) {
    const b = this.battle;
    const naval = b.kind === 'naval';
    // 아래쪽 부대가 위쪽 부대를 가리도록 행 순서로 그린다
    const list = b.units.filter((uu) => !uu.gone && uu.troops > 0).sort((a, c) => a.y - c.y || a.x - c.x);
    const bodies = [];
    const ships = [];
    const labels = [];
    for (const uu of list) {
      const px = uu.x * CELL;
      const py = uu.y * CELL;
      const f = FACTIONS[uu.side === 'attacker' ? b.attacker : b.defender] || FACTIONS.neutral;
      const type = TROOP_TYPES[uu.type] || TROOP_TYPES.infantry;
      const isCur = !!u && uu.uid === u.uid;
      const isReady = uu.side === pSide && !uu.acted && !isCur;
      // 공격군(왼쪽)은 오른쪽을, 수비군은 왼쪽을 바라보도록 그림을 좌우로 뒤집는다
      const mirror = uu.side === 'attacker';
      if (naval) {
        // 해전: 부대는 배 위에 선다. 배 그림은 오른쪽을 향하므로 수비군만 뒤집는다. 갑판(그림의 57% 지점)을 부대 발밑에 맞춘다
        const size = CELL * 2.5;
        ships.push(`<g data-unit="${uu.uid}" style="transform:translate(${px}px,${py}px);pointer-events:none;opacity:${uu.acted ? 0.72 : 1}">
          <ellipse cx="${CELL / 2}" cy="${CELL * 0.98}" rx="${CELL * 1.05}" ry="${CELL * 0.14}" fill="rgba(2,10,14,0.5)"/>
          <g ${uu.side === 'defender' ? `transform="translate(${CELL},0) scale(-1,1)"` : ''}>
            <image href="${SHIP_ART}" x="${(CELL / 2 - size / 2).toFixed(1)}" y="${(CELL * 0.86 - size * 0.57).toFixed(1)}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet" style="filter:drop-shadow(0 3px 4px rgba(0,0,0,0.75))"/>
          </g>
        </g>`);
      }
      bodies.push(`<g data-unit="${uu.uid}" data-cell="${keyOf(uu.x, uu.y)}" style="transform:translate(${px}px,${py}px);cursor:pointer;opacity:${uu.acted ? 0.72 : 1}">
        ${isCur ? `<ellipse cx="${CELL / 2}" cy="${CELL * 0.86}" rx="${CELL * (naval ? 1.0 : 0.52)}" ry="${CELL * (naval ? 0.26 : 0.2)}" fill="none" stroke="#f3dba0" stroke-width="2" stroke-dasharray="6 4" class="bu-cur"/>` : ''}
        ${naval ? '' : `<ellipse cx="${CELL / 2}" cy="${CELL * 0.8}" rx="${CELL * 0.62}" ry="${CELL * 0.4}" fill="url(#bt-pool)"/>`}
        ${naval ? `<ellipse cx="${CELL / 2}" cy="${CELL * 0.95}" rx="${CELL * 0.88}" ry="${CELL * 0.13}" fill="none" stroke="${f.color}" stroke-width="1.6" vector-effect="non-scaling-stroke" opacity="0.85"/>` : `<ellipse cx="${CELL / 2}" cy="${CELL * 0.86}" rx="${CELL * 0.43}" ry="${CELL * 0.15}" fill="${f.color}" opacity="0.42"/>
        <ellipse cx="${CELL / 2}" cy="${CELL * 0.86}" rx="${CELL * 0.43}" ry="${CELL * 0.15}" fill="none" stroke="${f.color}" stroke-width="1.3" vector-effect="non-scaling-stroke"/>`}
        <g transform="translate(${CELL / 2},${CELL * 0.86}) scale(${naval ? 0.62 : 1}) translate(${-CELL / 2},${-CELL * 0.86})"><g ${mirror ? `transform="translate(${CELL},0) scale(-1,1)"` : ''}>
          <image href="${unitArt(uu.type)}" x="${-CELL * 0.16}" y="${-CELL * 0.42}" width="${CELL * ART_SCALE}" height="${CELL * ART_SCALE}" preserveAspectRatio="xMidYMid meet" style="filter:drop-shadow(0 0 3px rgba(255,236,190,0.55)) drop-shadow(0 2px 2px rgba(0,0,0,0.75))"/>
        </g></g>
      </g>`);
      labels.push(this._unitLabel(uu, f, type, isCur, isReady));
    }
    // 이름표는 다른 부대의 그림에 가려지지 않도록 모든 부대 위에 얹는다
    return `<g data-role="ships">${ships.join('')}</g><g data-role="units">${bodies.join('')}</g><g data-role="unit-labels" pointer-events="none">${labels.join('')}</g>`;
  }

  /** 이 부대가 쓸 수 있는 전법과 그 쓰는 방식. 고유 전법과 병기는 못 쓸 때도 이유와 함께 보여 준다 */
  _tacticList(u) {
    return availableTactics(this.state, this.battle, u).filter((t) => t.id !== 'hold').map((t) => {
      const ut = t.unique ? t : null;
      const how = t.gear ? t.id : ut && TEAM_KINDS.includes(ut.kind) ? 'self' : ut?.kind === 'ram' ? 'siege' : 'tactic';
      return { ...t, how };
    });
  }

  /** 전투 결과 한 줄 */
  _howText() {
    const b = this.battle;
    const k = b.kind || 'siege';
    const atkWon = b.result.winner === 'attacker';
    if (k === 'siege') return { hq: '본진 함락', storm: '수비군 궤멸 · 성 안 진입', rout: '공격군 궤멸', timeout: '기한 내 함락 실패' }[b.result.how] || b.result.how;
    if (b.result.how === 'timeout') return k === 'field' ? '기한 내 결착 — 수비군이 성으로 물러나고 포위가 이어진다' : '기한 내 돌파 실패 — 함대가 물러난다';
    return k === 'naval' ? (atkWon ? '적 함대 격파 · 상륙' : '원정 함대 격파') : (atkWon ? '출격한 적군 격파' : '원정군 격파');
  }

  /** 조작 패널 (활성 부대 카드 · 행동 버튼 · 전법) */
  _controlHtml(u, pSide) {
    const b = this.battle;
    const state = this.state;
    if (b.phase !== 'active') {
      const won = b.result.winner === pSide;
      const mine = b.units.filter((x) => x.side === pSide);
      const atkLoss = mine.reduce((s, x) => s + x.kills, 0);
      // 물러나 살아남은 병력은 잃은 것이 아니므로 순수한 전투 피해만 센다
      const myLoss = mine.reduce((s, x) => s + Math.max(0, x.max - x.troops), 0);
      const goes = b.kind !== 'siege' && b.result.winner === 'attacker';
      return `<div class="battle-result ${won ? 'won' : 'lost'}">
        <div class="seal-badge">${won ? '大捷' : '敗戰'}</div>
        <h3 class="serif">${won ? '승리' : '패배'}</h3>
        <p>${esc(this._howText())} · ${Math.min(b.day, b.maxDay)}일째</p>
        ${goes ? '<p class="muted">살아남은 병력은 그대로 성을 에워싼다.</p>' : ''}
        <div class="br-stats"><span>격파 <b>${fmtNum(atkLoss)}</b></span><span>피해 <b>${fmtNum(myLoss)}</b></span></div>
        <button type="button" class="btn-primary" data-battle-finish>${goes ? '곧바로 포위전으로' : '전투 결과 확정'}</button>
      </div>`;
    }
    if (!u) {
      return `<div class="card battle-wait">${this.autoPlay ? '위임: 컴퓨터가 전투를 진행하고 있습니다…' : '상대 부대가 움직이는 중입니다…'}</div>`;
    }
    const off = getOfficer(state, u.officerId);
    const f = FACTIONS[u.side === 'attacker' ? b.attacker : b.defender] || FACTIONS.neutral;
    const tInfo = TROOP_TYPES[u.type];
    const siege = b.kind === 'siege';
    const all = u.confused > 0 ? [] : this._tacticList(u);
    // 보조 전법은 쓸 수 있을 때만 보이고, 고유 전법과 병기는 항상 보이며 못 쓰면 이유를 단다
    const special = all.filter((t) => t.unique || t.gear);
    const generic = all.filter((t) => !t.unique && !t.gear && t.usable && this._planTargets(t.how, t.id).size);
    const why = (t) => {
      if (!t.usable) return t.reason || '지금은 쓸 수 없습니다';
      if (t.how === 'self') return '';
      if (this._planTargets(t.how, t.id).size) return '';
      return { siege: '바로 옆에 부술 성문·성벽이 없습니다', climb: '서 있는 성벽 바로 옆으로 붙어야 합니다', poseok: '거리 1~3 안에 때릴 곳이 없습니다' }[t.how] || '사거리 안에 대상이 없습니다';
    };
    const chip = (t) => {
      const blocked = why(t);
      const uses = u.gearUses?.[t.id];
      return `<button type="button" class="btn-sm bt-chip${t.unique ? ' unique' : ''}${t.gear ? ' gear' : ''}${this.mode === t.how && this.selectedTactic === t.id ? ' btn-primary' : ''}" data-tactic="${t.id}" ${blocked ? 'disabled' : ''} title="${esc(t.desc)}${blocked ? ` — ${esc(blocked)}` : ''}">${t.hanja ? `<span class="hanja serif">${esc(t.hanja)}</span>` : ''}${esc(t.name)}${t.unique ? `<small>${u.cd > 0 ? `${u.cd}일 뒤` : `재사용 ${t.cd}일`}</small>` : uses != null && uses < 90 ? `<small>×${uses}</small>` : ''}</button>`;
    };
    const hint = {
      move: '청색 칸으로 이동하거나 점선 안의 적을 눌러 공격합니다. 다른 아군 부대를 눌러 바꿀 수 있습니다.',
      attack: '붉은 칸의 적을 누르면 그에 맞는 자리로 이동한 뒤 공격합니다.',
      siege: '붉은 칸의 성문·성벽을 눌러 공성합니다. 성문이 열려야 성 안으로 들어갈 수 있습니다.',
      duel: '붉은 칸의 적장에게 일기토를 신청합니다. 거절당할 수도 있습니다.',
      tactic: '표시된 대상을 눌러 전법을 씁니다.',
      climb: '성벽 너머 빈 칸을 누르면 운제를 걸고 그곳으로 넘어갑니다. 한 번만 쓸 수 있습니다.',
      poseok: '거리 1~3 안의 칸을 누르면 포석으로 그곳과 주변을 때립니다. 성벽 뒤의 적도 맞습니다.',
    }[this.mode];
    const pct = clamp(u.troops / Math.max(1, u.max), 0, 100);
    const buff = u.buff || {};
    const buffTags = [
      buff.atk ? `<span class="tag ${buff.atk > 0 ? 'good' : 'bad'}">공격 ${buff.atk > 0 ? '+' : ''}${Math.round(buff.atk * 100)}% · ${buff.days}일</span>` : '',
      buff.def ? `<span class="tag ${buff.def > 0 ? 'good' : 'bad'}">받는 피해 ${buff.def > 0 ? '−' : '+'}${Math.round(Math.abs(1 / (1 + buff.def) - 1) * 100)}% · ${buff.days}일</span>` : '',
      buff.move ? `<span class="tag ${buff.move > 0 ? 'good' : 'bad'}">이동 ${buff.move > 0 ? '+' : ''}${buff.move} · ${buff.days}일</span>` : '',
    ].join('');
    const gearTags = (u.gear || []).map((id) => `<span class="tag gold">${esc(GEAR[id].hanja)} ${esc(GEAR[id].name)}${u.gearUses?.[id] != null && u.gearUses[id] < 90 ? ` ×${u.gearUses[id]}` : ''}</span>`).join('');
    const canRetreat = u.side === 'attacker' || !siege;
    return `
      <div class="bu-card" style="--fc:${f.color}">
        <div class="bu-card-art"><img src="${unitArt(u.type)}" alt="${esc(tInfo.name)}" loading="lazy"/></div>
        <div class="bu-card-main">
          <div class="bu-card-head">
            <div class="officer-portrait">${off ? renderPortrait(state, off, { size: 40 }) : ''}</div>
            <div style="min-width:0">
              <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                <strong class="serif" style="font-size:15px">${esc(u.name)}</strong>
                <span class="tag ${tInfo.elite ? 'elite' : ''}">${esc(tInfo.name)} <span class="muted" style="font-weight:400">${esc(tInfo.hanja)}</span></span>
              </div>
              <div class="muted" style="font-size:11.5px;margin-top:1px">${esc(f.name)}군${off ? ` · 무력 ${stat(state, off, 'war')} · 지력 ${stat(state, off, 'int')}` : ''}</div>
            </div>
          </div>
          ${buffTags || gearTags ? `<div class="bu-tags">${buffTags}${gearTags}</div>` : ''}
          <div class="bu-bars">
            <div class="bu-bar"><span>병력</span><div class="stat-bar"><div class="stat-fill" style="width:${pct.toFixed(1)}%;background:${pct > 45 ? 'var(--good)' : 'var(--bad)'}"></div></div><b>${fmtNum(u.troops)}</b><span class="muted">/${fmtNum(u.max)}</span></div>
            <div class="bu-bar"><span>사기</span><div class="stat-bar"><div class="stat-fill high" style="width:${Math.round(u.morale)}%"></div></div><b>${Math.round(u.morale)}</b></div>
            <div class="bu-bar"><span>훈련</span><div class="stat-bar"><div class="stat-fill" style="width:${Math.round(u.training)}%"></div></div><b>${Math.round(u.training)}</b></div>
          </div>
        </div>
      </div>
      ${u.confused > 0 ? '<div class="text-bad" style="font-size:12.5px;margin-top:6px">혼란에 빠져 이번 턴은 움직이지 못합니다. [대기]하십시오.</div>' : `<div class="battle-hint">${hint}</div>`}
      <div class="battle-actions">
        <button type="button" data-bmode="move" class="${this.mode === 'move' ? 'active' : ''}">이동</button>
        <button type="button" data-bmode="attack" class="${this.mode === 'attack' ? 'active' : ''}" ${this._planTargets('attack').size ? '' : 'disabled'}>공격</button>
        ${siege ? `<button type="button" data-bmode="siege" class="${this.mode === 'siege' ? 'active' : ''}" ${this._planTargets('siege').size ? '' : 'disabled'}>공성</button>` : ''}
        <button type="button" data-bmode="duel" class="${this.mode === 'duel' ? 'active' : ''}" ${this._planTargets('duel').size ? '' : 'disabled'}>일기토</button>
        <button type="button" data-bact="hold">대기</button>
        <button type="button" data-bact="retreat" class="btn-dark" ${canRetreat ? '' : 'disabled'} title="${u.side === 'attacker' ? '물러난 부대는 출발 성으로 돌아갑니다' : siege ? '수비군은 물러날 곳이 없습니다' : '성·항구로 물러나 남은 병력을 지킵니다'}">${u.side === 'attacker' ? '퇴각' : b.kind === 'naval' ? '항구로' : '성으로'}</button>
      </div>
      ${all.length ? `<div class="battle-tactics">
        <div class="battle-sub">전법 <span class="muted">고유 전법·병기는 제각각 재사용 대기 · 나머지는 이틀</span></div>
        <div class="battle-chips">${special.map(chip).join('')}${generic.map(chip).join('')}</div>
      </div>` : ''}
    `;
  }

  /** 양쪽 부대 목록 */
  _armyHtml(side, pickable) {
    const b = this.battle;
    return sideUnits(b, side).map((a) => {
      const f = FACTIONS[a.side === 'attacker' ? b.attacker : b.defender] || FACTIONS.neutral;
      const type = TROOP_TYPES[a.type] || TROOP_TYPES.infantry;
      const pickAttrs = pickable ? ` data-pick-unit="${a.uid}" role="button" tabindex="0"` : '';
      return `<div class="ba-row${a.acted ? ' acted' : ''}"${pickAttrs} style="--fc:${f.color}">
        <img src="${unitArt(a.type)}" alt="${esc(type.name)}" loading="lazy"/>
        <div class="ba-main"><div class="ba-name">${esc(a.name)} <span class="muted">${esc(type.hanja)}</span></div>
          <div class="ba-bar"><i style="width:${(clamp(a.troops / Math.max(1, a.max), 0, 1) * 100).toFixed(1)}%"></i></div></div>
        <div class="ba-num"><b>${fmtNum(a.troops)}</b><span class="muted">사기 ${Math.round(a.morale)}</span></div>
      </div>`;
    }).join('') || '<div class="muted" style="font-size:12px">없음</div>';
  }

  render() {
    const state = this.state;
    const b = this.battle;
    const pSide = playerSide(state, b);
    const u = this.cur();
    const myTurn = !!u && !this.autoPlay && !this.intro;
    const reach = myTurn ? reachable(state, b, u) : new Map();
    const plan = myTurn ? this._planTargets(this.mode, this.selectedTactic) : new Map();
    const quickAttack = myTurn && this.mode === 'move' ? this._planTargets('attack') : new Map();
    const tacticInfo = this.mode === 'tactic' ? TACTICS[this.selectedTactic] : null;
    const friendlyMode = !!(tacticInfo && tacticInfo.friendly);

    const atkF = FACTIONS[b.attacker];
    const defF = FACTIONS[b.defender];
    const atkTroops = sideUnits(b, 'attacker').reduce((s, x) => s + x.troops, 0);
    const defTroops = sideUnits(b, 'defender').reduce((s, x) => s + x.troops, 0);
    const share = atkTroops + defTroops > 0 ? atkTroops / (atkTroops + defTroops) : 0.5;
    const cityName = CITIES[b.to]?.def.name || b.to;
    const kind = BATTLE_KINDS[b.kind || 'siege'];
    const wall = b.kind === 'siege' ? WALL_TIERS[b.wallTier] : null;
    const formTag = (side) => {
      const f = FORMATIONS[b.form?.[side]];
      return f ? `<span class="bt-tag" style="--fc:${(side === 'attacker' ? atkF : defF).color}"><span class="hanja serif">${esc(f.hanja)}</span>${esc(f.name)}</span>` : '';
    };
    const prevActive = this._lastActiveUid;
    if (u) this._lastActiveUid = u.uid;

    this.root.innerHTML = `<div class="battle-screen">
      <div class="battle-top">
        <div class="bt-title">
          <strong class="serif">${esc(cityName)} ${kind.name}</strong>
          <span class="bt-sub">${b.day} / ${b.maxDay}일 · ${WEATHER_LABEL[b.weather] || esc(b.weather)} · 군량 ${fmtNum(b.provisions)}</span>
          <div class="bt-tags">${formTag('attacker')}<span class="muted">對</span>${formTag('defender')}${wall ? `<span class="bt-tag wall">성벽 ${esc(wall.name)} <span class="muted">${esc(wall.hanja)}</span></span>` : ''}</div>
        </div>
        <div class="bt-power">
          <span class="bt-side" style="--fc:${atkF.color}"><i></i>${esc(atkF.name)}군 <b>${fmtNum(atkTroops)}</b></span>
          <div class="bt-bar"><div class="bt-bar-a" style="width:${(share * 100).toFixed(1)}%;--fc:${atkF.color}"></div><div class="bt-bar-d" style="--fc:${defF.color}"></div></div>
          <span class="bt-side def" style="--fc:${defF.color}"><b>${fmtNum(defTroops)}</b> ${esc(defF.name)}군<i></i></span>
        </div>
        <div class="bt-actions">
          ${b.phase === 'active' ? `<button type="button" class="btn-sm ${this.autoPlay ? 'btn-gold' : 'btn-dark'}" data-toggle-auto>${this.autoPlay ? '직접 지휘' : '위임'}</button>` : ''}
          <button type="button" class="btn-sm btn-dark battle-zoom-btn" data-bzoom="out" title="축소">−</button>
          <button type="button" class="btn-sm btn-dark battle-zoom-btn" data-bzoom="in" title="확대">+</button>
          <button type="button" class="btn-sm btn-dark battle-zoom-btn" data-bzoom="fit" title="전체 판">全</button>
        </div>
      </div>
      <div class="battle-main">
        <div class="battle-board-wrap">
          <svg class="battle-svg" preserveAspectRatio="none" role="img" aria-label="전술 전투 격자">
            <defs>
              <clipPath id="bt-clip"><rect x="0" y="0" width="${BOARD_W}" height="${BOARD_H}" rx="4"/></clipPath>
              ${mirrorPattern('bt-pat-water', TILE_ART.water, CELL * 2)}
              ${mirrorPattern('bt-pat-stone', TILE_ART.castle, CELL * 1.5)}
              <filter id="bt-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
              <radialGradient id="bt-pool" cx="50%" cy="50%" r="50%">
                <stop offset="0" stop-color="#fff3d2" stop-opacity="0.26"/><stop offset="0.6" stop-color="#fff3d2" stop-opacity="0.1"/><stop offset="1" stop-color="#fff3d2" stop-opacity="0"/>
              </radialGradient>
              <radialGradient id="bt-light" cx="38%" cy="32%" r="78%">
                <stop offset="0" stop-color="#fff6dc" stop-opacity="0.14"/><stop offset="0.42" stop-color="#fff6dc" stop-opacity="0"/>
                <stop offset="0.7" stop-color="#05080a" stop-opacity="0"/><stop offset="1" stop-color="#05080a" stop-opacity="0.38"/>
              </radialGradient>
            </defs>
            <g data-role="camera">
              <g clip-path="url(#bt-clip)" data-role="board">${this._tilesSvg()}${this._highlightSvg(u, reach, plan, quickAttack, friendlyMode)}${this._unitsSvg(u, pSide)}</g>
              <rect x="0.5" y="0.5" width="${BOARD_W - 1}" height="${BOARD_H - 1}" rx="4" fill="none" stroke="rgba(212,175,100,0.55)" stroke-width="1.4" vector-effect="non-scaling-stroke" pointer-events="none"/>
              <g data-role="fx" pointer-events="none"></g>
            </g>
          </svg>
          <div class="battle-day" data-role="day"></div>
        </div>
        <aside class="battle-side" data-tab="${this.sideTab}">
          <div class="battle-side-tabs">
            <button type="button" data-bside="units" class="${this.sideTab === 'units' ? 'active' : ''}">지휘</button>
            <button type="button" data-bside="log" class="${this.sideTab === 'log' ? 'active' : ''}">기록</button>
          </div>
          <div class="battle-side-body">
            <div class="battle-pane pane-units" data-pane="units">
              <div data-role="control">${this._controlHtml(u, pSide)}</div>
              <div class="battle-armies">
                <div class="battle-army"><div class="battle-sub"><i style="background:${atkF.color}"></i>${esc(atkF.name)} <span class="tag" style="padding:0 5px">攻</span></div>${this._armyHtml('attacker', pSide === 'attacker')}</div>
                <div class="battle-army"><div class="battle-sub"><i style="background:${defF.color}"></i>${esc(defF.name)} <span class="tag" style="padding:0 5px">守</span></div>${this._armyHtml('defender', pSide === 'defender')}</div>
              </div>
            </div>
            <div class="battle-pane pane-log" data-pane="log">
              <div class="battle-sub">전투 기록</div>
              <div class="battle-log">${b.messages.slice().reverse().slice(0, 60).map((m) => `<div class="battle-log-line">${esc(m)}</div>`).join('')}</div>
            </div>
          </div>
        </aside>
      </div>
      ${this.intro ? this._introHtml(atkF, defF, atkTroops, defTroops, cityName, pSide) : ''}
      ${this.duel ? this._duelResultHtml() : ''}
      ${this.duelRequest ? this._duelRequestHtml() : ''}
    </div>`;

    this.svg = this.root.querySelector('.battle-svg');
    this.gFx = this.root.querySelector('[data-role="fx"]');
    this._resize();
    this._bind();
    const fx = this.fxEvents;
    this.fxEvents = [];
    if (fx.length) this._playFx(fx);
    if (this.dayBanner) {
      const el = this.root.querySelector('[data-role="day"]');
      el.textContent = this.dayBanner;
      el.classList.add('show');
      const banner = this.dayBanner;
      this.dayBanner = null;
      setTimeout(() => { if (el.isConnected) { el.classList.remove('show'); if (el.textContent === banner) el.textContent = ''; } }, 1700);
    }
    // 새로 내 차례가 된 부대가 화면 밖이면 찾아간다
    if (u && u.uid !== prevActive) this._ensureVisible([{ x: u.x, y: u.y }]);
  }

  /** 전투 시작 알림 (전황·목표·진형·조작 요령). 수비군(사람)의 출격 결정과 원정군(사람)의 야전 회피 결정도 여기서 한다 */
  _introHtml(atkF, defF, atkTroops, defTroops, cityName, pSide) {
    const b = this.battle;
    const kind = BATTLE_KINDS[b.kind || 'siege'];
    const isAtk = pSide === 'attacker';
    const mine = isAtk ? atkF : defF;
    const enemy = isAtk ? defF : atkF;
    const eliteOf = (fid) => (Object.values(TROOP_TYPES).find((t) => t.elite === fid) || TROOP_TYPES.infantry).id;
    const side = (f, label, troops, fid, mirror) => `<div class="bi-side" style="--fc:${f.color}">
        <div class="bi-art${mirror ? ' mirror' : ''}"><img src="${b.kind === 'naval' ? SHIP_ART : unitArt(eliteOf(fid))}" alt="" /></div>
        <div class="bi-label">${label}</div>
        <strong class="serif">${esc(f.name)}군</strong>
        <span>병력 <b>${fmtNum(troops)}</b></span>
      </div>`;
    const wall = b.kind === 'siege' ? WALL_TIERS[b.wallTier] : null;
    const mySide = isAtk ? 'attacker' : 'defender';
    const enemyForm = FORMATIONS[b.form?.[isAtk ? 'defender' : 'attacker']];
    // decide: 사람 수비군의 출격 결정(sortie) · 쳐나온 적과의 야전을 받을지(field)
    const decide = b.sortie === 'ask' ? 'sortie' : b.sortie === 'yes' && isAtk && !this.fieldAccepted ? 'field' : null;
    const formChips = FORMATION_IDS.map((id) => {
      const f = FORMATIONS[id];
      const edge = enemyForm && f.beats === enemyForm.id ? '상성 우위' : enemyForm?.beats === id ? '상성 불리' : '';
      return `<button type="button" class="btn-sm bi-form-chip${b.form?.[mySide] === id ? ' btn-primary' : ''}" data-bform="${id}" title="${esc(f.desc)}${edge ? ` · ${edge}` : ''}"><span class="hanja serif">${esc(f.hanja)}</span>${esc(f.name)}${edge ? `<small>${edge}</small>` : ''}</button>`;
    }).join('');
    return `<div class="battle-intro">
      <div class="bi-box">
        <div class="bi-eyebrow">${esc(kind.hanja)}</div>
        <h2 class="bi-title serif">${esc(cityName)} ${kind.name}</h2>
        <div class="bi-vs">
          ${side(atkF, '攻', atkTroops, b.attacker, true)}
          <div class="bi-seal serif">對</div>
          ${side(defF, '守', defTroops, b.defender, false)}
        </div>
        <p class="bi-role"><i style="background:${mine.color}"></i>${esc(mine.name)}군을 지휘합니다${decide ? '' : ` · ${isAtk ? kind.atkGoal : kind.defGoal}`} (${b.maxDay}일)</p>
        ${wall ? `<p class="bi-wall">성벽 <b>${esc(wall.name)}</b> <span class="hanja serif">${esc(wall.hanja)}</span> <span class="muted">${esc(wall.desc)} · 방어 ${Math.round(b.city.defense)}</span></p>` : ''}
        ${b.messages.length ? `<p class="bi-notes">${b.messages.map((m) => esc(m)).join(' · ')}</p>` : ''}
        ${decide === 'sortie' ? `<div class="bi-choice">
            <p>적군이 ${esc(cityName)} 앞에 이르렀다. 성문을 열고 들판에서 맞설까, 성벽을 지킬까?</p>
            <div class="bi-actions">
              <button type="button" class="btn-primary" data-sortie="yes">출격한다<small>야전 · 이기면 포위를 막는다. 지면 성벽 없이 싸운 병력이 그대로 남는다</small></button>
              <button type="button" class="btn-dark" data-sortie="no">성을 지킨다<small>공방전 · ${esc(wall?.name || '성벽')}의 도움을 받는다</small></button>
            </div>
            <div class="bi-actions"><button type="button" class="btn-sm btn-dark" data-intro="auto">위임 (컴퓨터 지휘 · 성을 지킨다)</button></div>
          </div>` : ''}
        ${decide === 'field' ? `<div class="bi-choice">
            <p><b>적군이 성문을 열고 쳐나왔다!</b> 들판에서 맞설까, 싸우지 않고 곧바로 포위할까?</p>
            <div class="bi-actions">
              <button type="button" class="btn-primary" data-decline="fight">맞서 싸운다<small>야전 · 이기면 승기를 안고 포위한다. 지면 원정이 무너진다</small></button>
              <button type="button" class="btn-dark" data-decline="siege">포위한다<small>공방전 · 적 사기 +10, 아군 사기 −10</small></button>
            </div>
          </div>` : ''}
        ${decide ? '' : `<div class="bi-form">
            <div class="bi-form-row"><span class="bi-form-label" style="--fc:${mine.color}">${esc(mine.name)} 진형</span><div class="battle-chips">${formChips}</div></div>
            <div class="bi-form-row"><span class="bi-form-label" style="--fc:${enemy.color}">${esc(enemy.name)} 진형</span><span class="bi-enemy-form"><span class="hanja serif">${esc(enemyForm?.hanja || '')}</span> ${esc(enemyForm?.name || '')} <span class="muted">${esc(enemyForm?.desc || '')}</span></span></div>
            <p class="bi-tip">진형은 학익진이 봉시진을, 봉시진이 장사진을, 장사진이 학익진을 이긴다(상성을 이기면 유리). 시작하면 바꾸지 못한다.</p>
          </div>
          <p class="bi-tip">부대를 누르고 <b>이동·공격·${b.kind === 'siege' ? '공성·' : ''}일기토·전법</b>을 고른 뒤 칸을 누릅니다. 휠·핀치·두 번 탭으로 확대하고 끌어서 판을 돌립니다.</p>
          <div class="bi-actions">
            <button type="button" class="btn-primary" data-intro="start">전투 시작</button>
            <button type="button" class="btn-dark" data-intro="auto">위임 (컴퓨터 지휘)</button>
            ${isAtk ? `<button type="button" class="btn-sm ${this.abortArmed ? 'btn-abort' : 'btn-dark'}" data-abort>${this.abortArmed ? '한 번 더 누르면 회군 · 병력은 돌아가고 군량은 잃는다' : '회군'}</button>` : ''}
          </div>`}
      </div>
    </div>`;
  }

  _duelSide(u) {
    const o = u ? getOfficer(this.state, u.officerId) : null;
    const f = u ? FACTIONS[u.side === 'attacker' ? this.battle.attacker : this.battle.defender] || FACTIONS.neutral : FACTIONS.neutral;
    return u ? `<div class="duel-fighter" style="--fc:${f.color}">
        <div class="duel-unit"><img src="${unitArt(u.type)}" alt="" /></div>
        <div class="officer-portrait lg" style="margin: 4px auto">${o ? renderPortrait(this.state, o, { size: 84 }) : ''}</div>
        <strong class="serif">${esc(u.name)}</strong>
        <span class="muted" style="font-size:11px">${esc(f.name)}군 · 무력 ${o ? stat(this.state, o, 'war') : '-'}</span>
      </div>` : '';
  }

  _duelResultHtml() {
    const d = this.duel;
    const a = unitById(this.battle, d.a);
    const dd = unitById(this.battle, d.d);
    const winner = d.winner === 'a' ? a : d.winner === 'd' ? dd : null;
    return `<div class="modal-backdrop">
      <div class="modal-box paper-panel battle-duel">
        <div class="modal-head"><h3 class="modal-title">일기토 (一騎討)</h3></div>
        <div class="modal-body">
          <div class="duel-stage">
            ${this._duelSide(a)}
            <div class="duel-vs">對</div>
            ${this._duelSide(dd)}
          </div>
          <div class="card duel-rounds">
            ${(d.rounds || []).map((r) => `<div style="padding:3px 0">
              <span class="muted" style="margin-right:6px">${r.r}합</span>${esc(r.text)}
              <div class="stat-bar" style="margin-top:2px"><div class="stat-fill" style="width:${Math.max(0, r.hpA)}%"></div></div>
              <div class="stat-bar"><div class="stat-fill high" style="width:${Math.max(0, r.hpB)}%"></div></div>
            </div>`).join('')}
          </div>
          <p class="duel-outcome" style="font-size:13.5px;margin:10px 0 0">${winner == null ? '두 장수가 말을 돌렸다. 무승부다.' : `<b>${esc(winner.name)}</b>${josa(winner.name, '이가')} 일기토에서 이겼다.${d.loserDead ? ' 패한 장수는 그 자리에서 쓰러졌다.' : ''}`}</p>
        </div>
        <div class="modal-foot"><button type="button" class="btn-primary" data-close-duel>전투 계속</button></div>
      </div>
    </div>`;
  }

  _duelRequestHtml() {
    const from = unitById(this.battle, this.duelRequest.from);
    const target = unitById(this.battle, this.duelRequest.target);
    return `<div class="modal-backdrop">
      <div class="modal-box paper-panel battle-duel">
        <div class="modal-head"><h3 class="modal-title">적장의 일기토 신청</h3></div>
        <div class="modal-body">
          <div class="duel-stage">
            ${this._duelSide(from)}
            <div class="duel-vs">對</div>
            ${this._duelSide(target)}
          </div>
          <p class="duel-outcome" style="text-align:center"><b>${esc(from?.name || '적장')}</b>${josa(from?.name || '적장', '이가')} <b>${esc(target?.name || '아군 장수')}</b>에게 일기토를 신청했습니다. 거절하면 사기가 조금 떨어집니다.</p>
        </div>
        <div class="modal-foot">
          <button type="button" data-duel-answer="no">거절한다</button>
          <button type="button" class="btn-primary" data-duel-answer="yes">응한다</button>
        </div>
      </div>
    </div>`;
  }

  // ───────────────────────── 연출 ─────────────────────────
  /** 이번 행동의 사건을 판 위로 재생한다 */
  _playFx(events) {
    const b = this.battle;
    const k = 1 / this.scale();
    const gFx = this.gFx;
    if (!gFx) return;
    const svg = this.svg;
    const art = (uid) => svg.querySelector(`[data-unit="${uid}"] image`);
    const live = (uid) => {
      const uu = unitById(b, uid);
      return uu && !uu.gone && uu.troops > 0 ? { x: uu.x, y: uu.y } : this.prevPos.get(uid) || null;
    };
    const centre = (p) => ({ x: p.x * CELL + CELL / 2, y: p.y * CELL + CELL / 2 });
    const mk = (tag, attrs, parent = gFx) => {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [key, v] of Object.entries(attrs)) el.setAttribute(key, v);
      parent.appendChild(el);
      return el;
    };
    const later = (fn, ms) => {
      const id = setTimeout(fn, ms);
      this.timers.push(id);
    };
    /** 떠오르는 글자 (피해·회복·상태) */
    const floatText = (x, y, text, color, size = 12, delay = 0) => later(() => {
      const t = mk('text', {
        x, y: y - 8 * k, 'text-anchor': 'middle', 'font-size': size * k, 'font-weight': '900', fill: color,
        stroke: '#080a0f', 'stroke-width': 3.2 * k, 'paint-order': 'stroke', 'font-family': 'var(--font-serif)',
      });
      t.textContent = text;
      t.animate([
        { opacity: 0, transform: `translate(0px,${10 * k}px)` },
        { opacity: 1, transform: `translate(0px,${-2 * k}px)`, offset: 0.18 },
        { opacity: 1, transform: `translate(0px,${-12 * k}px)`, offset: 0.62 },
        { opacity: 0, transform: `translate(0px,${-24 * k}px)` },
      ], { duration: 1050, easing: 'ease-out', fill: 'forwards' });
    }, delay);
    /** 공격군이 휘두르듯 앞으로 덤벼들었다 돌아온다 */
    const lunge = (uid, toward, amount = 0.32) => {
      const el = art(uid);
      const p = live(uid);
      const q = live(toward);
      if (!el || !p || !q) return;
      const dx = (q.x - p.x) * CELL * amount;
      const dy = (q.y - p.y) * CELL * amount;
      el.animate([
        { transform: 'translate(0px,0px)' },
        { transform: `translate(${dx}px,${dy}px)`, offset: 0.36 },
        { transform: 'translate(0px,0px)' },
      ], { duration: 430, easing: 'ease-in-out' });
    };
    const flash = (uid, strong = false) => {
      const el = art(uid);
      el?.animate([
        { filter: 'brightness(1)' },
        { filter: strong ? 'brightness(2.6) saturate(0.3)' : 'brightness(2) saturate(0.5)', offset: 0.22 },
        { filter: 'brightness(0.82)', offset: 0.58 },
        { filter: 'brightness(1)' },
      ], { duration: strong ? 560 : 440 });
    };
    /** 화살: 사거리로 쏘는 부대가 쏜 화살이 표적까지 날아간다 */
    const arrows = (fromUid, toUid) => {
      const p = live(fromUid);
      const q = live(toUid);
      if (!p || !q) return;
      const a = centre(p);
      const c = centre(q);
      const ang = (Math.atan2(c.y - a.y, c.x - a.x) * 180) / Math.PI;
      for (let i = 0; i < 6; i++) {
        later(() => {
          const el = mk('path', { d: 'M-10,0 L0,0', stroke: '#f3dba0', 'stroke-width': 1.5 * k, 'stroke-linecap': 'round' });
          const jx = (Math.random() - 0.5) * 14 * k;
          el.animate([
            { transform: `translate(${a.x + jx}px,${a.y - 16 * k}px) rotate(${ang})`, opacity: 0 },
            { opacity: 1, offset: 0.12 },
            { transform: `translate(${c.x + jx}px,${c.y - 10 * k}px) rotate(${ang})`, opacity: 0 },
          ], { duration: 330, easing: 'ease-in', fill: 'forwards' });
        }, i * 45);
      }
    };
    /** 무너진 부대가 연기가 되어 사라진다 */
    const ghost = (uid, label) => {
      const p = this.prevPos.get(uid);
      const uu = unitById(b, uid);
      if (!p || !uu) return;
      const c = centre(p);
      const img = mk('image', { href: unitArt(uu.type), x: p.x * CELL - CELL * 0.16, y: p.y * CELL - CELL * 0.42, width: CELL * ART_SCALE, height: CELL * ART_SCALE, preserveAspectRatio: 'xMidYMid meet' });
      img.animate([{ opacity: 0.9 }, { opacity: 0, transform: `translate(0px,${8 * k}px)` }], { duration: 800, easing: 'ease-out', fill: 'forwards' });
      for (let i = 0; i < 6; i++) {
        const x0 = c.x + (Math.random() - 0.5) * 26 * k;
        const y0 = c.y + 6 * k;
        const r = (5 + Math.random() * 5) * k;
        const el = mk('circle', { cx: x0, cy: y0, r, fill: '#1b1f28', opacity: 0.6 });
        el.animate([
          { opacity: 0.6, transform: 'translate(0px,0px)' },
          { opacity: 0, transform: `translate(${(Math.random() - 0.5) * 16 * k}px,${-(18 + Math.random() * 16) * k}px)` },
        ], { duration: 900 + Math.random() * 300, easing: 'ease-out', fill: 'forwards' });
      }
      floatText(c.x, c.y - 10 * k, label, '#f3dba0', 13);
    };
    /** 성벽·성문이 맞아 흔들리고 돌가루가 일어난다 */
    const hitStructure = (x, y, big) => {
      const img = svg.querySelector(`[data-tile="${keyOf(x, y)}"] image`);
      img?.animate([
        { transform: 'translate(0px,0px)' },
        { transform: `translate(${2 * k}px,${-1.5 * k}px)` },
        { transform: `translate(${-2 * k}px,${1.5 * k}px)` },
        { transform: 'translate(0px,0px)' },
      ], { duration: big ? 520 : 300 });
      const cx = x * CELL + CELL / 2;
      const cy = y * CELL + CELL / 2;
      for (let i = 0; i < (big ? 9 : 5); i++) {
        const x0 = cx + (Math.random() - 0.5) * 30 * k;
        const y0 = cy + (Math.random() - 0.5) * 20 * k;
        const dx = (Math.random() - 0.5) * 30 * k;
        const dy = -(16 + Math.random() * 22) * k;
        const el = mk('circle', { cx: x0, cy: y0, r: (4 + Math.random() * 6) * k, fill: '#cdbfa3', opacity: 0.55 });
        el.animate([
          { opacity: 0.55, transform: 'translate(0px,0px)' },
          { opacity: 0, transform: `translate(${dx}px,${dy}px)` },
        ], { duration: 700 + Math.random() * 400, easing: 'ease-out', fill: 'forwards' });
      }
      if (big) {
        this.root.querySelector('.battle-board-wrap')?.animate?.([
          { transform: 'translate(0,0)' }, { transform: `translate(${3 * k}px,${-2 * k}px)` }, { transform: `translate(${-3 * k}px,${2 * k}px)` }, { transform: 'translate(0,0)' },
        ], { duration: 380 });
      }
    };
    /** 부대 발밑에서 퍼지는 고리 (회복·방어) */
    const ring = (uid, color) => {
      const p = live(uid);
      if (!p) return;
      const c = centre(p);
      const g = mk('g', {});
      mk('ellipse', { cx: 0, cy: CELL * 0.36, rx: CELL * 0.3, ry: CELL * 0.11, fill: 'none', stroke: color, 'stroke-width': 2.4 * k }, g);
      g.animate([
        { opacity: 0.95, transform: `translate(${c.x}px,${c.y}px) scale(1)` },
        { opacity: 0, transform: `translate(${c.x}px,${c.y}px) scale(2.6)` },
      ], { duration: 640, easing: 'ease-out', fill: 'forwards' });
    };

    /** 포석의 돌: 부대에서 목표까지 포물선으로 날아간다 */
    const lob = (uid, to) => {
      const p = live(uid);
      if (!p) return;
      const a = centre(p);
      const c = centre(to);
      const el = mk('circle', { cx: 0, cy: 0, r: 4.4 * k, fill: '#8e8474', stroke: '#2a241c', 'stroke-width': 1 * k });
      el.animate([
        { transform: `translate(${a.x}px,${a.y - 14 * k}px)`, opacity: 0 },
        { transform: `translate(${(a.x + c.x) / 2}px,${Math.min(a.y, c.y) - 44 * k}px)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${c.x}px,${c.y - 4 * k}px)`, opacity: 1 },
      ], { duration: 300, easing: 'linear', fill: 'forwards' });
      later(() => el.remove(), 420);
    };
    /** 불기둥·돌가루가 위로 솟는다 */
    const burst = (x, y, color, n) => {
      for (let i = 0; i < n; i++) {
        const el = mk('circle', { cx: x + (Math.random() - 0.5) * 22 * k, cy: y + (Math.random() - 0.5) * 8 * k, r: (3 + Math.random() * 5) * k, fill: color, opacity: 0.85 });
        el.animate([
          { opacity: 0.85, transform: 'translate(0px,0px) scale(1)' },
          { opacity: 0, transform: `translate(${(Math.random() - 0.5) * 14 * k}px,${-(20 + Math.random() * 22) * k}px) scale(0.4)` },
        ], { duration: 650 + Math.random() * 350, easing: 'ease-out', fill: 'forwards' });
      }
    };

    const focus = [];
    for (const ev of events) {
      const actor = ev.uid ? live(ev.uid) : null;
      if (actor) focus.push(actor);
      if (ev.target) { const t = live(ev.target); if (t) focus.push(t); }
      if (ev.type === 'move' && ev.path?.length > 1) {
        const el = svg.querySelector(`[data-unit="${ev.uid}"]`);
        el?.animate(ev.path.map((p) => ({ transform: `translate(${p.x * CELL}px,${p.y * CELL}px)` })), { duration: 85 * (ev.path.length - 1) + 60, easing: 'linear' });
      } else if (ev.type === 'attack') {
        const p = live(ev.uid);
        const q = live(ev.target);
        if (!p || !q) continue;
        const ranged = dist(p.x, p.y, q.x, q.y) > 1;
        // 전법 글자. 고유 전법은 한자를 크고 붉은 금색으로
        const unique = !!ev.label;
        const tactic = ev.label || (ev.tactic ? { charge: '突', volley: '矢', surprise: '奇', awe: '威' }[ev.tactic] : null);
        if (ranged) arrows(ev.uid, ev.target);
        else lunge(ev.uid, ev.target, ev.tactic === 'charge' ? 0.42 : unique ? 0.5 : 0.3);
        later(() => flash(ev.target, ev.tactic === 'charge' || unique), ranged ? 260 : 140);
        later(() => floatText(centre(q).x, centre(q).y - 6 * k, `-${fmtNum(ev.dmg)}`, '#ff6b5e', ev.tactic ? 14 : 12), ranged ? 300 : 170);
        if (tactic) floatText(centre(p).x, centre(p).y - 34 * k, tactic, unique ? '#ffd27a' : '#f3dba0', unique ? 19 : 15, 40);
      } else if (ev.type === 'counter') {
        const q = live(ev.target);
        if (!q) continue;
        lunge(ev.uid, ev.target, 0.24);
        later(() => flash(ev.target), 120);
        floatText(centre(q).x, centre(q).y - 2 * k, `반격 -${fmtNum(ev.dmg)}`, '#f0a250', 11, 160);
      } else if (ev.type === 'structure') {
        hitStructure(ev.x, ev.y, ev.broken);
        floatText(ev.x * CELL + CELL / 2, ev.y * CELL + CELL / 2, ev.broken ? '붕괴!' : `-${fmtNum(ev.dmg)}`, '#ffd27a', ev.broken ? 14 : 12, 120);
        if (ev.broken) floatText(ev.x * CELL + CELL / 2, ev.y * CELL + CELL / 2 - 18 * k, '길이 열렸다', '#f3dba0', 11, 420);
        if (ev.label) floatText(ev.x * CELL + CELL / 2, ev.y * CELL + CELL / 2 - 30 * k, ev.label, '#ffd27a', 19, 60);
      } else if (ev.type === 'destroy' || ev.type === 'rout' || ev.type === 'retreat') {
        ghost(ev.uid, ev.type === 'destroy' ? '궤멸' : ev.type === 'rout' ? '흩어짐' : '퇴각');
      } else if (ev.type === 'heal') {
        const q = live(ev.target);
        if (!q) continue;
        ring(ev.target, '#6ad48b');
        floatText(centre(q).x, centre(q).y - 8 * k, `+${fmtNum(ev.heal)}`, '#6ad48b', 13, 80);
        // 아군 전체 회복(고유 전법): 나머지 대상에도 고리가 차례로 퍼진다
        (ev.targets || []).forEach((t, i) => { if (t !== ev.target) later(() => ring(t, '#6ad48b'), 120 + i * 70); });
      } else if (ev.type === 'confuse') {
        const q = live(ev.target);
        if (!q) continue;
        floatText(centre(q).x, centre(q).y - 10 * k, ev.success ? '혼란!' : '간파됨', ev.success ? '#c9a7ff' : '#b9af9a', 13, 120);
      } else if (ev.type === 'hold') {
        const p = live(ev.uid);
        if (!p) continue;
        ring(ev.uid, '#f3dba0');
        floatText(centre(p).x, centre(p).y - 10 * k, '방어', '#f3dba0', 12, 60);
      } else if (ev.type === 'duelRefused') {
        const q = live(ev.target);
        if (!q) continue;
        floatText(centre(q).x, centre(q).y - 10 * k, '거절', '#b9af9a', 12, 80);
      } else if (ev.type === 'message') {
        const p = live(ev.uid);
        if (p) floatText(centre(p).x, centre(p).y - 10 * k, ev.text.length > 12 ? `${ev.text.slice(0, 12)}…` : ev.text, '#d3cab6', 11, 60);
      } else if (ev.type === 'fire') {
        // 불화살과 포석: 목표에 불기둥·돌가루 (포석은 돌이 포물선으로 날아간다)
        const q = live(ev.target);
        if (!q) continue;
        const c = centre(q);
        const at = ev.stone ? 280 : 120;
        if (ev.stone) lob(ev.uid, q);
        later(() => { burst(c.x, c.y, ev.stone ? '#cdbfa3' : '#ff8a3c', ev.stone ? 8 : 12); flash(ev.target, !ev.stone); }, at);
        later(() => floatText(c.x, c.y - 6 * k, `-${fmtNum(ev.dmg)}`, ev.stone ? '#ffd27a' : '#ff9a5c', 13), at + 40);
      } else if (ev.type === 'climb') {
        svg.querySelector(`[data-unit="${ev.uid}"]`)?.animate(ev.path.map((p) => ({ transform: `translate(${p.x * CELL}px,${p.y * CELL}px)` })), { duration: 520, easing: 'ease-in-out' });
        const p = live(ev.uid);
        if (p) floatText(centre(p).x, centre(p).y - 40 * k, '梯 운제', '#f3dba0', 14, 200);
      } else if (ev.type === 'buff') {
        // 고유 전법: 법인 글자가 뜨고 대상마다 고리가 퍼진다 (강화는 금색, 약화는 보라)
        const p = live(ev.uid);
        if (p) floatText(centre(p).x, centre(p).y - 36 * k, ev.label, ev.good ? '#ffd27a' : '#c9a7ff', 19, 60);
        (ev.targets || []).forEach((t, i) => later(() => ring(t, ev.good ? '#f3dba0' : '#c9a7ff'), 140 + i * 70));
      } else if (ev.type === 'buffEnd') {
        ring(ev.uid, '#b9af9a');
      } else if (ev.type === 'relief') {
        const p = live(ev.uid);
        if (!p) continue;
        ring(ev.uid, '#6ad48b');
        floatText(centre(p).x, centre(p).y - 14 * k, '지원군 도착', '#6ad48b', 14, 100);
      } else if (ev.type === 'repair') {
        svg.querySelector(`[data-tile="${keyOf(ev.x, ev.y)}"]`)?.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }, { opacity: 0.5 }, { opacity: 1 }], { duration: 700 });
        floatText(ev.x * CELL + CELL / 2, ev.y * CELL + CELL / 2, '수리', '#6ad48b', 12, 120);
      } else if (ev.type === 'day') {
        this.dayBanner = `${ev.day}일차 · ${WEATHER_LABEL[ev.weather] || ev.weather}`;
      }
    }
    this._ensureVisible(focus);
  }

  // ───────────────────────── 조작 ─────────────────────────
  _bind() {
    const toggleAuto = this.root.querySelector('[data-toggle-auto]');
    toggleAuto?.addEventListener('click', () => {
      this.autoPlay = !this.autoPlay;
      this.render();
      this._kick();
    });
    this.root.querySelectorAll('[data-bzoom]').forEach((el) => el.addEventListener('click', () => {
      const m = el.getAttribute('data-bzoom');
      if (m === 'in') this._zoomTo(this.cam.zoom * 1.35);
      else if (m === 'out') this._zoomTo(this.cam.zoom / 1.35);
      else this._zoomTo(1);
    }));
    this.root.querySelectorAll('[data-bside]').forEach((el) => el.addEventListener('click', () => {
      this.sideTab = el.getAttribute('data-bside') || 'units';
      this.render();
    }));
    this.root.querySelector('[data-battle-finish]')?.addEventListener('click', () => {
      this.destroy();
      this.hooks.onFinished(this.battle);
    });
    this.root.querySelectorAll('[data-intro]').forEach((el) => el.addEventListener('click', () => {
      this.autoPlay = el.getAttribute('data-intro') === 'auto';
      this.intro = false;
      this.render();
      this._kick();
    }));
    this.root.querySelector('[data-close-duel]')?.addEventListener('click', () => {
      this.duel = null;
      this.render();
      this._kick();
    });
    this.root.querySelectorAll('[data-duel-answer]').forEach((el) => {
      el.addEventListener('click', () => this._answerDuel(el.getAttribute('data-duel-answer') === 'yes'));
    });

    const svg = this.svg;
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      // 눌린 요소를 먼저 적어 둔다. setPointerCapture를 쓰면 click의 대상이 svg로 바뀌기 때문이다.
      this.tapTarget = e.target;
      // 판을 직접 끌기 시작하면 자동 화면 이동을 멈춘다
      if (this.tween) {
        cancelAnimationFrame(this.tween);
        this.tween = null;
      }
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 활성 포인터가 없으면 생략 */ }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.moved = false;
      if (this.pointers.size === 1) {
        this.dragStart = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y };
      } else if (this.pointers.size === 2) {
        const pts = [...this.pointers.values()];
        const rect = svg.getBoundingClientRect();
        const mid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
        const s = this.scale();
        this.pinchStart = {
          dist: Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)),
          zoom: this.cam.zoom,
          world: { x: this.cam.x + (mid.x - this.viewW / 2) / s, y: this.cam.y + (mid.y - this.viewH / 2) / s },
        };
      }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2 && this.pinchStart) {
        const pts = [...this.pointers.values()];
        const rect = svg.getBoundingClientRect();
        const mid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
        const d = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
        this._comfort = false;
        this.cam.zoom = clamp(this.pinchStart.zoom * (d / this.pinchStart.dist), 1, MAX_ZOOM);
        const s = this.scale();
        this.cam.x = this.pinchStart.world.x - (mid.x - this.viewW / 2) / s;
        this.cam.y = this.pinchStart.world.y - (mid.y - this.viewH / 2) / s;
        this.moved = true;
        this._applyCamera();
        return;
      }
      if (this.pointers.size === 1 && this.dragStart) {
        const dx = e.clientX - this.dragStart.x;
        const dy = e.clientY - this.dragStart.y;
        if (!this.moved && Math.hypot(dx, dy) > 6) this.moved = true;
        if (!this.moved) return;
        const s = this.scale();
        this.cam.x = this.dragStart.cx - dx / s;
        this.cam.y = this.dragStart.cy - dy / s;
        this._applyCamera();
      }
    });
    const endPtr = (/** @type {PointerEvent} */ e) => {
      // 눌렀다 그대로 뗀 경우만 탭으로 친다 (끌기·핀치는 탭이 아니다)
      const isTap = e.type !== 'pointercancel' && !this.moved && this.pointers.size === 1 && !!this.tapTarget;
      const tapped = this.tapTarget;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchStart = null;
      if (this.pointers.size === 0) {
        this.dragStart = null;
        this.tapTarget = null;
        if (isTap) this._handleTap(tapped, e);
      }
    };
    svg.addEventListener('pointerup', endPtr);
    svg.addEventListener('pointercancel', endPtr);
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      const pinch = e.ctrlKey || e.metaKey;
      const factor = pinch ? 1 - Math.max(-0.4, Math.min(0.4, e.deltaY * 0.9)) : e.deltaY > 0 ? 0.85 : 1.18;
      this._zoomTo(this.cam.zoom * factor, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    }, { passive: false });
    svg.addEventListener('contextmenu', (e) => e.preventDefault());

    // 시작 창의 결정들: 진형·출격·야전 회피·회군
    const side = playerSide(this.state, this.battle);
    this.root.querySelectorAll('[data-bform]').forEach((el) => el.addEventListener('click', () => {
      const r = setFormation(this.state, this.battle, side, el.getAttribute('data-bform'));
      if (!r.ok) this.hooks.onToast(r.reason || '고를 수 없는 진형입니다.', 'bad');
      this.render();
    }));
    this.root.querySelectorAll('[data-sortie]').forEach((el) => el.addEventListener('click', () => {
      const r = chooseSortie(this.state, this.battle, el.getAttribute('data-sortie') === 'yes');
      if (!r.ok) this.hooks.onToast(r.reason || '지금은 고를 수 없습니다.', 'bad');
      this.render();
    }));
    this.root.querySelectorAll('[data-decline]').forEach((el) => el.addEventListener('click', () => {
      if (el.getAttribute('data-decline') === 'siege') {
        const r = declineField(this.state, this.battle);
        if (!r.ok) this.hooks.onToast(r.reason || '지금은 바꿀 수 없습니다.', 'bad');
      }
      this.fieldAccepted = true;
      this.render();
    }));
    this.root.querySelector('[data-abort]')?.addEventListener('click', () => {
      // 잘못 눌러 회군하는 일이 없도록 두 번 눌러야 한다
      if (!this.abortArmed) {
        this.abortArmed = true;
        this.render();
        return;
      }
      const r = abortAttack(this.state, this.battle);
      if (!r.ok) {
        this.abortArmed = false;
        this.hooks.onToast(r.reason || '물러날 수 없습니다.', 'bad');
        this.render();
        return;
      }
      this.destroy();
      this.hooks.onFinished(this.battle);
    });

    if (this.duel || this.duelRequest || this.intro) return;
    const u = this.cur();
    if (!u || this.autoPlay) return;

    this.root.querySelectorAll('[data-bmode]').forEach((el) => {
      el.addEventListener('click', () => {
        this.mode = el.getAttribute('data-bmode');
        this.selectedTactic = null;
        this.render();
      });
    });
    this.root.querySelectorAll('[data-tactic]').forEach((el) => {
      el.addEventListener('click', () => {
        const tid = el.getAttribute('data-tactic');
        const cur = this.cur();
        const info = cur ? this._tacticList(cur).find((t) => t.id === tid) : null;
        if (!info) return;
        if (!info.usable) {
          this.hooks.onToast(`${info.name}: ${info.reason || '지금은 쓸 수 없습니다.'}`, 'bad');
          return;
        }
        // 아군·적 전체를 향한 고유 전법은 제자리에서 바로 쓴다. 나머지는 대상을 고르는 방식(tactic·siege·climb·poseok)으로 넘어간다
        if (info.how === 'self') this._doPlayerAction({ kind: 'tactic', tactic: tid });
        else {
          this.mode = info.how;
          this.selectedTactic = tid;
          this.render();
        }
      });
    });
    this.root.querySelectorAll('[data-bact]').forEach((el) => {
      el.addEventListener('click', () => {
        const kind = el.getAttribute('data-bact');
        if (kind === 'hold') this._doPlayerAction({ kind: 'tactic', tactic: 'hold' });
        else this._doPlayerAction({ kind });
      });
    });
    const pick = (uid) => {
      this.activeUid = uid;
      this.mode = 'move';
      this.render();
    };
    this.root.querySelectorAll('[data-pick-unit]').forEach((node) => {
      const el = /** @type {HTMLElement} */ (node);
      el.addEventListener('click', () => pick(el.getAttribute('data-pick-unit')));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(el.getAttribute('data-pick-unit')); } });
    });
  }

  /** 판을 탭(클릭)했다: 두 번 탭이면 확대하고, 아니면 눌린 칸에 맞춰 행동한다 */
  _handleTap(rawTarget, /** @type {PointerEvent} */ e) {
    const target = /** @type {Element} */ (rawTarget);
    if (!(target instanceof Element) || !this.svg.contains(target)) return;
    const rect = this.svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const now = performance.now();
    if (this.lastTap && now - this.lastTap.t < 320 && Math.hypot(this.lastTap.x - px, this.lastTap.y - py) < 26) {
      this.lastTap = null;
      this._zoomTo(this.cam.zoom > 1.6 ? 1 : 2.3, { x: px, y: py });
      return;
    }
    this.lastTap = { t: now, x: px, y: py };

    const cellEl = target.closest('[data-cell]');
    if (!cellEl) return;
    const [x, y] = cellEl.getAttribute('data-cell').split(',').map(Number);
    const b = this.battle;
    const cur = this.cur();
    if (!cur || this.autoPlay) return;
    const key = keyOf(x, y);
    const here = unitAt(b, x, y);
    if (here && here.side === cur.side && !here.acted && here.uid !== cur.uid) {
      this.activeUid = here.uid;
      this.mode = 'move';
      this.render();
      return;
    }
    const plan = this.mode === 'move' ? this._planTargets('attack') : this._planTargets(this.mode, this.selectedTactic);
    if (plan.has(key)) {
      const i = plan.get(key);
      const to = { x: i % BATTLE_WIDTH, y: Math.floor(i / BATTLE_WIDTH) };
      if (this.mode === 'siege') this._doPlayerAction({ kind: 'siege', to, targetTile: { x, y }, tactic: this.selectedTactic || undefined });
      else if (this.mode === 'tactic') this._doPlayerAction({ kind: 'tactic', to, tactic: this.selectedTactic, target: here ? here.uid : null });
      else if (this.mode === 'climb' || this.mode === 'poseok') this._doPlayerAction({ kind: 'tactic', tactic: this.selectedTactic, targetTile: { x, y } });
      else if (this.mode === 'attack' || this.mode === 'duel') this._doPlayerAction({ kind: this.mode, to, target: here.uid });
      else this._doPlayerAction({ kind: 'attack', to, target: here.uid });
      return;
    }
    const reach = reachable(this.state, b, cur);
    if (this.mode === 'move' && reach.has(idxOf(x, y)) && !(x === cur.x && y === cur.y)) {
      this._doPlayerAction({ kind: 'move', to: { x, y } });
    }
  }
}
