// 역사 사건. 해와 달이 맞고 조건을 갖추면 한 번만 일어난다. 사연은 state.pending.news에 쌓여 턴 시작 화면에 뜬다.
// 사람이 맡은 나라에는 두세 갈래 중에서 고르는 선택형 사건(CHOICES)도 있다. 결정만 state에 저장하고 효과는 여기 정의에서 찾아 적용한다.
import {
  rnd, rndInt, rndChance, rndPick, log, getCity, getOfficer, officersOfFaction, officersInCity,
  citiesOf, atWar, allied, relation, adjustRelation, makeAlliance, breakAlliance, declareWar, syncRuler,
  FACTIONS, FACTION_IDS, CITIES,
} from './state.js';
import { intelState } from './intel.js';
import { canAppoint, rankHolders } from './state.js';
import { rankList } from '../data/ranks.js';
import { clamp } from '../core/util.js';
import { addTie, breakTie, onTieDeath } from './ties.js';

const alive = (s, f) => !!(s.factions[f] && s.factions[f].alive);
const has = (s, id, f) => {
  const o = s.officers[id];
  return !!(o && o.status === 'active' && (!f || o.faction === f));
};
function news(state, item) {
  const text = `[${item.title}] ${item.text}`;
  // 모르는 성에 일어난 일(역병·해적)은 그 나라 안에서만 끝난다. 일 자체는 그대로 일어난다
  if (item.city && intelState(state, item.city) === 'unknown') {
    log(state, text, 'event', item.faction);
    return;
  }
  state.pending.news = state.pending.news || [];
  state.pending.news.push(item);
  // 역사 사건은 누구나 듣는 소식이고, 아군·동맹·밀정이 있는 성의 일은 플레이어 앞으로 적힌다
  const mine = item.faction === state.player || item.faction == null;
  log(state, text, 'event', item.city || mine ? state.player : null);
}
/** 그날의 선택이 생사를 가르는 인물은 사람이 고를 때까지 자연사하지 않는다 */
function postponeDeath(s, o) {
  if (!o || o.status !== 'active') return;
  o.death = s.turn.year + 20;
  o.deathMonth = 12;
}
function die(s, o) {
  if (!o || o.status !== 'active') return;
  onTieDeath(s, o);
  o.status = 'dead';
  o.city = null;
  o.rank = null;
  o.deathYear = s.turn.year;
}

/** @type {Array<{id:string, year:number, month:number, title:string, when:(s:any)=>boolean, run:(s:any)=>void}>} */
export const EVENTS = [
  {
    id: 'isshi', year: 645, month: 6, title: '이사이의 변과 다이카 개신',
    when: (s) => alive(s, 'wa'),
    run(s) {
      // 왜의 군주가 사람이면 그날의 결정을 사람에게 맡긴다
      if (s.player === 'wa' && !s.officers.soga_iruka?.deathYear) {
        pushChoice(s, 'isshi');
        // 이루카와 에미시의 목숨은 그 선택이 정한다. 유언을 고를 때까지 이달의 자연사를 미룬다
        postponeDeath(s, s.officers.soga_iruka);
        postponeDeath(s, s.officers.soga_emishi);
        return;
      }
      die(s, s.officers.soga_iruka);
      die(s, s.officers.soga_emishi);
      for (const c of citiesOf(s, 'wa')) {
        c.order = Math.min(100, c.order + 12);
        c.morale = Math.min(100, c.morale + 8);
        c.gold += 400;
      }
      const no = s.officers.nakanooe;
      if (no && no.status === 'active') { no.loyalty = 100; no.rank = 1; }
      syncRuler(s);
      news(s, { title: '이사이의 변과 다이카 개신', tone: 'event', faction: 'wa', officers: ['nakanooe', 'fujiwara_kamatari', 'soga_iruka'],
        text: '나카노오에 황자와 중신 가마타리가 궁 앞에서 소가 이루카를 주살하고 소가씨의 집을 불태웠다. 왕위는 고토쿠 천황에게 옮겨가고, 다이카 개신이 시작되었다.' });
    },
  },
  {
    id: 'taizong_retreat', year: 645, month: 10, title: '당태종의 퇴각',
    when: (s) => alive(s, 'tang') && alive(s, 'goguryeo') && atWar(s, 'tang', 'goguryeo') && s.cities.ansi.owner === 'goguryeo',
    run(s) {
      for (const c of citiesOf(s, 'tang')) {
        c.morale = Math.max(10, c.morale - 12);
        c.food = Math.round(c.food * 0.8);
      }
      adjustRelation(s, 'tang', 'goguryeo', 10);
      if (s.player === 'goguryeo' && has(s, 'yang_manchun', 'goguryeo') && s.cities.ansi.owner === 'goguryeo') pushChoice(s, 'ansi_honor');
      news(s, { title: '안시성 앞에서 물러나는 당군', tone: 'event', faction: s.player, officers: ['taizong', 'yang_manchun'],
        text: '안시성주 양만춘은 60일에 걸친 공격을 버텼다. 성벽이 무너진 틈을 놓치고 추위와 보급난이 닥치자 태종은 발에 병을 얻은 채 군을 돌렸다. 요동의 산성은 끝내 함락되지 않았다.' });
    },
  },
  {
    id: 'chunchu_tang', year: 648, month: 9, title: '김춘추의 입당',
    when: (s) => alive(s, 'silla') && alive(s, 'tang') && !atWar(s, 'silla', 'tang') && has(s, 'kim_chunchu', 'silla'),
    run(s) {
      adjustRelation(s, 'silla', 'tang', 20);
      news(s, { title: '김춘추, 당에 들어가다', tone: 'diplomacy', faction: 'silla', officers: ['kim_chunchu', 'taizong'],
        text: '김춘추가 당 태종을 알현하고 관작과 비단을 받아 돌아왔다. 고구려를 어떻게 묶을지가 오랜 물레방아 앞에서 오갔다.' });
    },
  },
  {
    id: 'baekje_ultimatum', year: 660, month: 3, title: '당, 백제를 노리다',
    when: (s) => s.scenarioId === 's645' && alive(s, 'tang') && alive(s, 'baekje') && alive(s, 'silla') && s.turn.year === 660,
    run(s) {
      if (s.player !== 'tang' && !allied(s, 'tang', 'baekje')) {
        declareWar(s, 'tang', 'baekje', '백제 정벌');
        s.factions.tang.aggressionMod += 6;
      }
      if (s.player !== 'silla' && s.player !== 'tang' && !atWar(s, 'silla', 'tang')) makeAlliance(s, 'silla', 'tang', 120);
      if (s.player === 'silla' && !atWar(s, 'silla', 'tang')) {
        s.pending.decisions.push({ type: 'proposeWar', from: 'tang', target: 'baekje', title: '나당 동맹', text: '당이 사신을 보내 "백제를 함께 치자"고 했다. 응하면 동맹이 맺어지고 백제와 전쟁이 시작된다.' });
      }
      news(s, { title: '나당의 밀약', tone: 'diplomacy', faction: s.player, officers: ['su_dingfang', 'kim_chunchu', 'uija'],
        text: '신라가 당에 사신을 보내 "백제를 치는 일이 하루가 급하다"고 호소했고, 당은 소정방을 신구도행군대총관으로 삼아 함대를 등주에 모으기 시작했다.' });
    },
  },
  {
    id: 'baekgang', year: 663, month: 8, title: '백강의 전투',
    when: (s) => alive(s, 'wa') && alive(s, 'baekje') && allied(s, 'wa', 'baekje') && (atWar(s, 'wa', 'tang') || atWar(s, 'wa', 'silla')),
    run(s) {
      s.flags.waAidBaekje = 18;
      const t = s.cities.tsukushi;
      if (t && t.owner === 'wa') { t.troops += 8000; t.food += 4000; t.morale = Math.min(100, t.morale + 10); }
      news(s, { title: '백강(白江)에 집결하는 왜선', tone: 'event', faction: 'wa', officers: ['kamitsukenu_wakako', 'echi_takitsu', 'liu_rengui'],
        text: '왜는 천여 척의 배에 병사를 실어 백제 부흥군을 도왔다. 그러나 백강 어귀에서 당군의 화공에 함대가 불타며 대패했다. (게임에서는 왜의 원군이 쓰쿠시에 도착한다)' });
    },
  },
  {
    id: 'silla_tang_war', year: 670, month: 3, title: '나당 전쟁의 시작',
    when: (s) => alive(s, 'tang') && alive(s, 'silla') && !atWar(s, 'tang', 'silla'),
    run(s) {
      if (allied(s, 'tang', 'silla')) breakAlliance(s, 'tang', 'silla');
      if (s.player !== 'tang') {
        declareWar(s, 'tang', 'silla', '나당 전쟁');
        s.factions.tang.aggressionMod += 6;
      }
      news(s, { title: '당, 신라에 칼을 겨누다', tone: 'diplomacy', faction: s.player, officers: ['li_zhi', 'munmu', 'kim_yusin'],
        text: '당은 옛 백제 땅에 웅진도독부를 두어 다스리려 했고, 신라는 그 땅을 제 것으로 여겼다. 마침내 당군이 웅진·비사성을 공격하면서 나당 전쟁이 시작되었다.' });
    },
  },
  {
    id: 'maeso', year: 676, month: 10, title: '매소성 전투',
    when: (s) => alive(s, 'silla') && alive(s, 'tang') && atWar(s, 'silla', 'tang'),
    run(s) {
      s.factions.silla.aggressionMod += 6;
      for (const c of citiesOf(s, 'silla')) c.morale = Math.min(100, c.morale + 6);
      news(s, { title: '매소성의 대승', tone: 'event', faction: 'silla', officers: ['kim_yusin'],
        text: '신라군이 매소성에서 당군을 크게 무찌르고 한강 유역을 되찾았다. 당은 조선반도의 도독부를 평양으로 물렸다.' });
    },
  },
];

/** 달마다 무작위로 일어나는 자연재해와 풍년 */
function randomEvents(state) {
  const m = state.turn.month;
  const y = state.turn.year;
  if (m === 3 && rndChance(state, 0.08)) {
    state.flags.famineYear = y;
    news(state, { title: '가뭄', tone: 'bad', faction: state.player, officers: [], text: '봄비가 오지 않아 밭이 갈라졌다. 올해 수확은 평년의 절반가량에 그칠 것이다.' });
  } else if (m === 3 && rndChance(state, 0.08)) {
    state.flags.bumperYear = y;
    news(state, { title: '풍년', tone: 'good', faction: state.player, officers: [], text: '비와 해가 알맞아 올해 수확은 평년보다 세 성(成) 더할 것으로 보인다.' });
  }
  const all = Object.values(state.cities);
  const name = (c) => CITIES[c.id].def.name;
  if (rndChance(state, 0.015)) {
    const c = rndPick(state, all);
    c.pop = Math.round(c.pop * 0.94);
    c.troops = Math.round(c.troops * 0.92);
    news(state, { title: '역병', tone: 'bad', faction: c.owner, officers: [], city: c.id, text: `${name(c)}에 역병이 돌아 인구와 병사가 줄었다.` });
  }
  if (rndChance(state, 0.015)) {
    const ports = all.filter((c) => CITIES[c.id].def.port && c.owner !== 'neutral');
    if (ports.length) {
      const c = rndPick(state, ports);
      c.gold = Math.round(c.gold * 0.85);
      c.order = Math.max(0, c.order - 8);
      news(state, { title: '해적의 습격', tone: 'bad', faction: c.owner, officers: [], city: c.id, text: `해적이 ${name(c)}의 항구를 습격해 재물을 약탈했다.` });
    }
  }
  // 재야의 인재가 스스로 찾아온다
  if (rndChance(state, 0.05)) {
    const hidden = Object.values(state.officers).filter((o) => o.status === 'hidden' && state.cities[o.city] && state.cities[o.city].owner === state.player);
    if (hidden.length) {
      const o = rndPick(state, hidden);
      o.status = 'active';
      o.faction = null;
      news(state, { title: '객(客)이 찾아오다', tone: 'good', faction: state.player, officers: [o.id], city: o.city, text: `${o.name}(${o.hanja})이(가) ${CITIES[o.city].def.name}에 나타나 관직을 구하고 있다.` });
    }
  }
}

/** 이 달의 사건을 모두 처리한다 */
export function runEvents(state) {
  const y = state.turn.year;
  const m = state.turn.month;
  for (const e of EVENTS) {
    const key = `ev_${e.id}`;
    if (state.flags[key] || e.year !== y || e.month !== m) continue;
    if (!e.when(state)) continue;
    state.flags[key] = true;
    e.run(state);
  }
  randomEvents(state);
  choiceEvents(state);
  dilemma(state);
}

// ───────────────────────── 선택형 사건 ─────────────────────────
const ko = (n) => Math.round(n).toLocaleString('ko-KR');
const myCities = (s) => citiesOf(s, s.player);
/** 나라의 중심 성: 수도, 빼앗겼으면 가장 큰 성 */
function seat(s) {
  const cap = FACTIONS[s.player]?.capital;
  const cs = myCities(s);
  return cap && s.cities[cap]?.owner === s.player ? s.cities[cap] : cs.slice().sort((a, b) => (b.pop + b.troops) - (a.pop + a.troops))[0];
}
const moraleAll = (s, d) => { for (const c of myCities(s)) c.morale = clamp(c.morale + d, 0, 100); };
/** @param {(o:any) => boolean} [pred] */
const loyaltyAll = (s, d, pred = () => true) => {
  for (const o of officersOfFaction(s, s.player)) if (pred(o)) o.loyalty = clamp(o.loyalty + d, 0, 100);
};
const aliveIn = (s, id, f) => has(s, id, f);
/** 관등을 올린다. 정원이 찼거나 골품이 맞지 않으면 충성만 올린다 */
/**
 * 약속한 자리로 올린다 (사건이 약속한 관등 상승은 지켜진다).
 * 정원이 차 있으면 그 자리에서 가장 덜한 이와 자리를 바꾸고, 골품 따위로 못 오르는 자리면 한 자리 아래를 찾는다
 */
function promote(s, o, rank) {
  if (!o || o.status !== 'active') return;
  const cur = o.rank ?? rankList(o.faction).length - 1;
  const worth = (x) => x.loyalty + x.lead + x.war + x.int + x.pol + x.cha;
  for (let r = Math.max(1, Math.min(rank, cur - 1)); r < cur; r++) {
    const chk = canAppoint(s, o, r);
    if (chk.ok) { o.rank = r; break; }
    if (!chk.reason.startsWith('정원')) continue;
    const weakest = rankHolders(s, o.faction, r).sort((a, b) => worth(a) - worth(b))[0];
    if (weakest) { weakest.loyalty = clamp(weakest.loyalty - 6, 0, 100); weakest.rank = cur; o.rank = r; break; }
  }
  o.loyalty = clamp(o.loyalty + 8, 0, 100);
}

/**
 * 선택형 사건의 정의. options의 run은 결과 말을 돌려준다.
 * can: 고를 수 있는 조건(금이 모자라는 등) — 돌려주는 글이 이유가 된다
 */
export const CHOICES = {
  isshi: {
    title: '이사이(乙巳)의 변',
    text: '나카노오에 황자와 중신 가마타리가 삼한에서 바쳐 온 조공 앞에 매복했다. 소가 이루카를 치려는 날이다. 왕은 어찌하겠는가?',
    officers: ['nakanooe', 'fujiwara_kamatari', 'soga_iruka'],
    options: [
      {
        id: 'back', label: '거병을 받들어 소가씨를 친다', detail: '소가 이루카·에미시 처형. 나카노오에·가마타리 충성 100, 치안 +12, 사기 +8, 금 +400',
        run(s) {
          die(s, s.officers.soga_iruka);
          die(s, s.officers.soga_emishi);
          for (const c of citiesOf(s, 'wa')) { c.order = Math.min(100, c.order + 12); c.morale = Math.min(100, c.morale + 8); c.gold += 400; }
          const no = s.officers.nakanooe;
          if (aliveIn(s, 'nakanooe', 'wa')) { no.loyalty = 100; promote(s, no, 1); }
          if (aliveIn(s, 'fujiwara_kamatari', 'wa')) { s.officers.fujiwara_kamatari.loyalty = 100; promote(s, s.officers.fujiwara_kamatari, 2); }
          if (aliveIn(s, 'soga_kurayamada', 'wa')) s.officers.soga_kurayamada.loyalty = Math.min(100, s.officers.soga_kurayamada.loyalty + 10);
          syncRuler(s);
          log(s, '나카노오에 황자가 소가 이루카를 주살하고 다이카 개신을 시작했다.', 'event', 'wa');
          return '궁 앞에서 이루카가 베어지고 소가씨의 집이 불탔다. 왕위는 고토쿠 천황에게 옮겨가고, 나카노오에와 가마타리가 새 정치를 연다. 다이카 개신의 시작이다.';
        },
      },
      {
        id: 'soga', label: '소가 이루카의 손을 들어준다', detail: '가마타리·쿠라야마다 처형. 나카노오에 부상·충성 −20. 치안 −8',
        run(s) {
          die(s, s.officers.fujiwara_kamatari);
          die(s, s.officers.soga_kurayamada);
          const no = s.officers.nakanooe;
          if (aliveIn(s, 'nakanooe', 'wa')) { no.injury = Math.max(no.injury, 30); no.loyalty = clamp(no.loyalty - 20, 0, 100); }
          if (aliveIn(s, 'soga_iruka', 'wa')) { s.officers.soga_iruka.loyalty = 100; promote(s, s.officers.soga_iruka, 1); }
          for (const c of citiesOf(s, 'wa')) c.order = Math.max(0, c.order - 8);
          log(s, '소가 이루카가 거병을 누르고 권력을 지켰다.', 'event', 'wa');
          return '거병은 실패했다. 소가씨의 권세는 그대로이지만 조정은 얼어붙고, 황자는 상처와 굴욕을 안은 채 물러났다.';
        },
      },
      {
        id: 'mercy', label: '피를 보지 않겠다 — 양쪽을 다스린다', detail: '아무도 죽지 않는다. 나카노오에·가마타리·이루카 충성 −10, 치안 −4, 금 −200',
        run(s) {
          for (const id of ['nakanooe', 'fujiwara_kamatari', 'soga_iruka']) if (aliveIn(s, id, 'wa')) s.officers[id].loyalty = clamp(s.officers[id].loyalty - 10, 0, 100);
          for (const c of citiesOf(s, 'wa')) c.order = Math.max(0, c.order - 4);
          if (seat(s)) seat(s).gold = Math.max(0, seat(s).gold - 200);
          log(s, '이사이의 변은 왕의 중재로 피를 보지 않고 끝났다.', 'event', 'wa');
          return '왕이 둘 사이에 섰다. 칼은 거두었으나 두 패는 서로를 노려보고 있고, 나라는 여전히 소가씨의 손안에 있다.';
        },
      },
    ],
  },
  ansi_honor: {
    title: '안시성주의 공',
    text: '당태종의 60일 공격을 버텨낸 양만춘. 그 공은 나라를 구한 공이다. 연개소문은 이를 어떻게 다루는가?',
    officers: ['yang_manchun', 'yeon_gaesomun'],
    options: [
      {
        id: 'honor', label: '대막리지에 준하는 영예를 내린다', detail: '양만춘 관등 상승·충성 100, 온 나라 사기 +8. 연개소문 충성 −12',
        run(s) {
          promote(s, s.officers.yang_manchun, 2);
          if (aliveIn(s, 'yang_manchun', 'goguryeo')) s.officers.yang_manchun.loyalty = 100;
          if (aliveIn(s, 'yeon_gaesomun', 'goguryeo')) s.officers.yeon_gaesomun.loyalty = clamp(s.officers.yeon_gaesomun.loyalty - 12, 0, 100);
          moraleAll(s, 8);
          return '양만춘의 이름이 온 나라에 퍼졌다. 백성들은 그를 영웅이라 불렀고, 연개소문은 표정을 감춘 채 잔을 내려놓았다.';
        },
      },
      {
        id: 'reward', label: '금과 비단을 내린다 (금 500)', detail: '금 −500, 양만춘 충성 +12',
        can: (s) => (seat(s)?.gold >= 500 ? null : '금이 500만큼 없습니다.'),
        run(s) {
          seat(s).gold -= 500;
          if (aliveIn(s, 'yang_manchun', 'goguryeo')) s.officers.yang_manchun.loyalty = clamp(s.officers.yang_manchun.loyalty + 12, 0, 100);
          return '좋은 말과 비단, 금 오백이 안시성으로 보내졌다. 성주는 감히 받들었다.';
        },
      },
      {
        id: 'none', label: '공은 나라의 것이라 이른다', detail: '양만춘 충성 −15, 연개소문 충성 +5',
        run(s) {
          if (aliveIn(s, 'yang_manchun', 'goguryeo')) s.officers.yang_manchun.loyalty = clamp(s.officers.yang_manchun.loyalty - 15, 0, 100);
          if (aliveIn(s, 'yeon_gaesomun', 'goguryeo')) s.officers.yeon_gaesomun.loyalty = clamp(s.officers.yeon_gaesomun.loyalty + 5, 0, 100);
          return '성주에게는 위로의 편지 한 통이 갔다. 안시성의 성벽은 여전히 견고했지만, 그 마음은 조금 싸늘해졌다.';
        },
      },
    ],
  },
  yeon_brothers: {
    title: '연씨 형제',
    text: '대막리지 연개소문이 세상을 떠났다. 장남 연남생과 차남 연남건이 뒤를 이으려 한다. 형제의 다툼이 나라를 갈라놓을 수 있다.',
    officers: ['yeon_gaesomun', 'yeon_namsaeng', 'yeon_namgeon'],
    options: [
      {
        id: 'first', label: '장남 연남생을 후계로 삼는다', detail: '연남생 관등 상승·충성 100. 연남건 충성 −25',
        run(s) {
          promote(s, s.officers.yeon_namsaeng, 2);
          if (aliveIn(s, 'yeon_namsaeng', 'goguryeo')) s.officers.yeon_namsaeng.loyalty = 100;
          if (aliveIn(s, 'yeon_namgeon', 'goguryeo')) s.officers.yeon_namgeon.loyalty = clamp(s.officers.yeon_namgeon.loyalty - 25, 0, 100);
          return '장남이 아버지의 자리를 이었다. 동생 남건은 읍을 지키며 그 자리를 가만히 노려보았다.';
        },
      },
      {
        id: 'second', label: '차남 연남건을 믿는다', detail: '연남건 관등 상승·충성 100. 연남생 충성 −30',
        run(s) {
          promote(s, s.officers.yeon_namgeon, 3);
          if (aliveIn(s, 'yeon_namgeon', 'goguryeo')) s.officers.yeon_namgeon.loyalty = 100;
          if (aliveIn(s, 'yeon_namsaeng', 'goguryeo')) s.officers.yeon_namsaeng.loyalty = clamp(s.officers.yeon_namsaeng.loyalty - 30, 0, 100);
          return '용맹한 차남이 대막리지의 검을 받았다. 형 남생은 국내성으로 물러나 마음을 접지 못했다.';
        },
      },
      {
        id: 'reconcile', label: '형제를 화해시킨다 (금 500)', detail: '금 −500. 두 형제 충성 +10',
        can: (s) => (seat(s)?.gold >= 500 ? null : '금이 500만큼 없습니다.'),
        run(s) {
          seat(s).gold -= 500;
          for (const id of ['yeon_namsaeng', 'yeon_namgeon']) if (aliveIn(s, id, 'goguryeo')) s.officers[id].loyalty = clamp(s.officers[id].loyalty + 10, 0, 100);
          return '종친들이 모여 형제의 손을 잡게 했다. 금 오백이 회의 자리에 흘렀고, 두 사람은 얼굴에 웃음을 얹었다. 당분간은.';
        },
      },
    ],
  },
  gyebaek_vow: {
    title: '계백의 결사대',
    text: '계백이 부복해 아뢴다. "신하가 충의를 다하는 길은 하나뿐입니다. 결사대 오천을 주시면 적의 선봉을 꺾겠나이다." 신라의 대군이 국경에 모여든다.',
    officers: ['gyebaek'],
    options: [
      {
        id: 'send', label: '오천 결사대를 보낸다', detail: '신라의 가장 큰 성 병력 대폭 감소, 온 나라 사기 +8. 계백은 전사할 수 있다 (45%)',
        run(s) {
          strikeCity(s, 'silla', 0.4, 8000);
          moraleAll(s, 8);
          const g = s.officers.gyebaek;
          if (rndChance(s, 0.45)) {
            die(s, g);
            log(s, '계백이 결사대를 이끌고 적진에 뛰어들어 전사했다.', 'event', 'baekje');
            return '계백은 네 번 싸우고 네 번 이기고는 마지막 언덕에서 쓰러졌다. 오천은 하나가 되어 돌아오지 않았다. 적의 선봉은 무너졌다.';
          }
          if (aliveIn(s, 'gyebaek', 'baekje')) {
            g.loyalty = 100;
            g.injury = Math.max(g.injury, 20);
            if (!g.traits.includes('awe')) g.traits.push('awe');
          }
          return '계백은 적선을 네 번 꺾고 살아 돌아왔다. 그 이름은 신라 병사들의 악몽이 되었다. (특기 위압을 얻었다)';
        },
      },
      {
        id: 'limit', label: '나가되 살아 돌아오라 명한다', detail: '적 타격은 절반. 계백 부상 3개월, 충성 +5, 사기 +4',
        run(s) {
          strikeCity(s, 'silla', 0.2, 4000);
          moraleAll(s, 4);
          const g = s.officers.gyebaek;
          if (aliveIn(s, 'gyebaek', 'baekje')) { g.injury = Math.max(g.injury, 25); g.loyalty = clamp(g.loyalty + 5, 0, 100); }
          return '계백은 미소 지었다. "각오는 되었으나 명을 어길 수 없나이다." 그는 적선을 두 번 꺾고 상투를 풀어 붕대를 감은 채 돌아왔다.';
        },
      },
      {
        id: 'hold', label: '성을 지키게 한다', detail: '계백 충성 −10, 온 나라 사기 −5',
        run(s) {
          if (aliveIn(s, 'gyebaek', 'baekje')) s.officers.gyebaek.loyalty = clamp(s.officers.gyebaek.loyalty - 10, 0, 100);
          moraleAll(s, -5);
          return '"죽을 자리마저 빼앗으시옵니까." 계백은 조용히 물러났다. 장수들의 눈빛이 흐려졌다.';
        },
      },
    ],
  },
  yusin_pact: {
    title: '김유신의 딸',
    text: '김춘추가 김유신을 찾아가 머물기를 청한다. "나라가 어지러우니 장군의 힘을 빌리고자 합니다. 서로 자식을 맞바꾸어 인연을 맺으면 두 집의 뜻이 하나가 되겠나이다." 김유신이 대답을 기다린다.',
    officers: ['kim_chunchu', 'kim_yusin'],
    options: [
      {
        id: 'accept', label: '사돈을 맺어 맹약한다', detail: '금 200 · 두 사람 충성 +10 · 두 사람은 사돈이 된다 (같은 성에서 함께 일하면 성과 +10%, 전장에서 곁에 있으면 공격 +10%)',
        can: (s) => {
          const c = seat(s);
          return c && c.gold >= 200 ? null : '수도에 금 200이 있어야 합니다.';
        },
        run(s) {
          seat(s).gold -= 200;
          addTie(s, 'kim_chunchu', 'kim_yusin', 'inlaw', '648년 봄, 김춘추가 김유신의 딸을 맞아 사돈을 맺었다. 왕과 장군의 손이 삼한을 하나로 모았다.');
          for (const id of ['kim_chunchu', 'kim_yusin']) {
            if (aliveIn(s, id, 'silla')) s.officers[id].loyalty = Math.min(100, s.officers[id].loyalty + 10);
          }
          return '혼례 날, 김유신이 딸의 손을 김춘추에게 쥐여 주며 말했다. "삼한이 하나가 되는 날까지 이 몸은 아랫목의 힘이 되겠나이다." 두 집의 뜻이 하나가 되었다.';
        },
      },
      {
        id: 'decline', label: '아직은 아니다', detail: '김유신 충성 −6 · 두 사람은 인연을 맺지 않는다',
        run(s) {
          breakTie(s, 'kim_chunchu', 'kim_yusin');
          if (aliveIn(s, 'kim_yusin', 'silla')) s.officers.kim_yusin.loyalty = Math.max(0, s.officers.kim_yusin.loyalty - 6);
          return '김춘추는 빈 손으로 돌아왔다. 김유신은 그 뒷모습을 오래 바라보았다. 두 집 사이에 벽이 하나 섰다.';
        },
      },
    ],
  },
  seongchung_will: {
    title: '성충의 유언',
    text: '간언하다 옥에 갇힌 성충이 굶어가며 마지막으로 아뢴다. "황산벌과 백강(白江)을 굳게 지키십시오. 적은 물길로 옵니다."',
    officers: ['seongchung', 'uija'],
    options: [
      {
        id: 'heed', label: '유언을 받들어 방비를 굳힌다', detail: '사비·웅진·가림·대야 방어 +60. 계백 충성 −5. 성충은 숨을 거둔다',
        run(s) {
          for (const id of ['saebi', 'ungjin', 'garim', 'daeya']) if (s.cities[id]?.owner === 'baekje') s.cities[id].defense = Math.min(999, s.cities[id].defense + 60);
          if (aliveIn(s, 'gyebaek', 'baekje')) s.officers.gyebaek.loyalty = clamp(s.officers.gyebaek.loyalty - 5, 0, 100);
          if (aliveIn(s, 'seongchung', 'baekje')) die(s, s.officers.seongchung);
          s.flags.seongchungHeeded = true;
          return '왕은 옥문을 열었으나 성충은 이미 숨을 거둔 뒤였다. 유언대로 황산벌과 백강에 목책과 돌이 쌓였다.';
        },
      },
      {
        id: 'free', label: '풀어주어 다시 등용한다 (금 200)', detail: '금 −200. 성충 살아남아 충성 100, 모든 장수 충성 +3',
        can: (s) => (seat(s)?.gold >= 200 ? null : '금이 200만큼 없습니다.'),
        run(s) {
          seat(s).gold -= 200;
          const c = s.officers.seongchung;
          if (aliveIn(s, 'seongchung', 'baekje')) { c.loyalty = 100; c.injury = Math.max(c.injury, 6); c.rank = Math.min(c.rank ?? 99, 3); }
          loyaltyAll(s, 3);
          return '왕이 친히 옥문을 열었다. 성충은 예를 올리고 충신이 되어 돌아왔다. 간언이 살아 있는 나라는 무너지지 않는다.';
        },
      },
      {
        id: 'scorn', label: '말을 물리치고 돌아보지 않는다', detail: '성충의 죽음. 지력 70 이상인 장수 충성 −8',
        run(s) {
          if (aliveIn(s, 'seongchung', 'baekje')) die(s, s.officers.seongchung);
          loyaltyAll(s, -8, (o) => o.int >= 70);
          return '성충은 옥에서 목숨을 끊었다. "내 무덤 앞을 지나는 날 알게 될 것이다." 신하들은 고개를 숙였고, 아무도 왕의 눈을 보지 못했다.';
        },
      },
    ],
  },
  taizong_legacy: {
    title: '태종의 유조',
    text: '당 태종이 붕어했다. 유조는 짧았다. "요동의 일을 어찌할 것인가는 네 뜻에 맡긴다." 새 황제는 군을 돌릴 것인가, 원정을 이을 것인가.',
    officers: ['taizong', 'li_zhi', 'li_shiji'],
    options: [
      {
        id: 'continue', label: '원정을 이어간다', detail: '영주 병력 +8,000 · 식량 +8,000. 온 나라 치안 −4',
        run(s) {
          const y = s.cities.yeongju;
          if (y?.owner === 'tang') { y.troops += 8000; y.food += 8000; y.morale = clamp(y.morale + 6, 0, 100); }
          for (const c of citiesOf(s, 'tang')) c.order = clamp(c.order - 4, 0, 100);
          if (aliveIn(s, 'li_zhi', 'tang')) s.officers.li_zhi.loyalty = 100;
          return '새 황제는 선제의 뜻을 받들었다. 영주의 군영은 다시 들끓었고, 백성들의 한숨은 깊어졌다.';
        },
      },
      {
        id: 'rest', label: '군을 돌려 백성을 쉬게 한다', detail: '유주 금 +1,500, 온 나라 치안 +6. 영주 병력 −5,000',
        run(s) {
          const y = s.cities.yuju;
          if (y?.owner === 'tang') y.gold += 1500;
          const f = s.cities.yeongju;
          if (f?.owner === 'tang') f.troops = Math.max(1000, f.troops - 5000);
          for (const c of citiesOf(s, 'tang')) c.order = clamp(c.order + 6, 0, 100);
          return '원정군이 해산하고 쟁기와 소가 밭으로 돌아갔다. 요동의 성들은 그동안 더 높아졌다.';
        },
      },
    ],
  },
  loot: {
    title: '함락된 고을',
    text: '{city}성이 함락되었다. 군사들은 약탈을 기다리고, 백성들은 집안에 숨어 떨고 있다.',
    officers: [],
    options: [
      {
        id: 'allow', label: '사흘 동안 약탈을 허한다', detail: '금 +1,200. 인구 −6%, 치안은 바닥, 매력 80 이상인 장수 충성 −5',
        run(s, city) {
          city.gold += 1200;
          city.pop = Math.round(city.pop * 0.94);
          city.order = Math.min(city.order, 12);
          loyaltyAll(s, -5, (o) => o.cha >= 80);
          return '병사들이 고을을 휩쓸고 지나갔다. 창고는 비었고 금고는 차올랐다. 백성들은 왕의 깃발을 저주하며 문을 닫았다.';
        },
      },
      {
        id: 'discipline', label: '군율을 세운다 — 약탈하는 자를 벤다', detail: '치안 +12. 결사·돌격 특기 장수 충성 −4',
        run(s, city) {
          city.order = clamp(city.order + 12, 0, 100);
          loyaltyAll(s, -4, (o) => o.traits.includes('valor') || o.traits.includes('charge'));
          return '약탈한 병사의 목이 성문 앞에 걸렸다. 군은 술렁였으나 고을은 조용해졌고, 백성들은 조심스레 문을 열었다.';
        },
      },
      {
        id: 'comfort', label: '군량을 풀어 백성을 어루만진다', detail: '금 −600 · 식량 −1,000. 치안 +18, 인구 +2%, 모든 장수 충성 +3',
        can: (s, city) => (city.gold >= 600 && city.food >= 1000 ? null : '금 600과 식량 1,000이 있어야 합니다.'),
        run(s, city) {
          city.gold -= 600;
          city.food -= 1000;
          city.order = clamp(city.order + 18, 0, 100);
          city.pop = Math.round(city.pop * 1.02);
          loyaltyAll(s, 3);
          return '성문 앞에 죽 솥이 걸렸다. 백성들이 하나둘 모여들었고, 그날 밤 고을에는 웃음소리가 돌았다.';
        },
      },
    ],
  },
  famine_relief: {
    title: '굶주린 백성',
    text: '{city}의 창고가 비어 간다. 유민이 늘고 도적이 들끓기 시작했다.',
    officers: [],
    options: [
      {
        id: 'open', label: '창고를 연다', detail: '식량 −1,500. 치안 +12, 인구 +2%',
        can: (s, city) => (city.food >= 1500 ? null : '식량이 1,500만큼 없습니다.'),
        run(s, city) {
          city.food -= 1500;
          city.order = clamp(city.order + 12, 0, 100);
          city.pop = Math.round(city.pop * 1.02);
          return '관아 앞에 죽 솥이 오르고 백성이 살아났다. "임금님이 우리를 잊지 않으셨다."';
        },
      },
      {
        id: 'force', label: '호족에게 곡식을 바치게 한다', detail: '식량 +1,200, 금 −300. 치안 −3',
        run(s, city) {
          city.food += 1200;
          city.gold = Math.max(0, city.gold - 300);
          city.order = clamp(city.order - 3, 0, 100);
          return '호족들이 마지못해 곳간을 열었다. 백성은 살았으나 호족들의 얼굴에서 웃음이 사라졌다.';
        },
      },
      {
        id: 'ignore', label: '내버려 둔다', detail: '치안 −10, 인구 −4%',
        run(s, city) {
          city.order = clamp(city.order - 10, 0, 100);
          city.pop = Math.round(city.pop * 0.96);
          return '아무 일도 하지 않았다. 길에 굶은 시체가 늘고 살아남은 이들은 다른 성으로 떠났다.';
        },
      },
    ],
  },
  refugees: {
    title: '유민(流民)이 몰려오다',
    text: '전란을 피한 백성이 {city} 성문 밖에 무릎을 꿇고 있다. 저들 속에는 좋은 장정도 많다.',
    officers: [],
    options: [
      {
        id: 'accept', label: '모두 받아들인다', detail: '인구 +6,000. 식량 −1,200, 치안 −5',
        run(s, city) {
          city.pop += 6000;
          city.food = Math.max(0, city.food - 1200);
          city.order = clamp(city.order - 5, 0, 100);
          return '성문이 열렸다. 유민들은 눈물을 흘리며 들어와 빈 밭과 폐가를 메웠다.';
        },
      },
      {
        id: 'enlist', label: '장정은 군에 넣고 나머지는 보낸다', detail: '병력 +1,500, 인구 +2,000. 식량 −600, 치안 −3',
        run(s, city) {
          city.troops += 1500;
          city.pop += 2000;
          city.food = Math.max(0, city.food - 600);
          city.order = clamp(city.order - 3, 0, 100);
          city.training = Math.round((city.training * city.troops + 20 * 1500) / (city.troops + 1500));
          return '장정들이 깃발 아래 섰다. 배를 채운 그들은 검을 든 채 성벽에 올랐다.';
        },
      },
      {
        id: 'turn', label: '성문을 닫는다', detail: '치안 +2. 매력 80 이상인 장수 충성 −4',
        run(s, city) {
          city.order = clamp(city.order + 2, 0, 100);
          loyaltyAll(s, -4, (o) => o.cha >= 80);
          return '성문은 닫혔고 유민은 다른 길을 찾아 떠났다. 인자를 자랑하던 신하들 중 왕을 바라보지 않는 이가 있었다.';
        },
      },
    ],
  },
  bandits: {
    title: '도적의 무리',
    text: '{city} 주변에 도적이 들끓고 백성들이 떠나고 있다. 지금의 치안은 {order}다.',
    officers: [],
    options: [
      {
        id: 'troops', label: '군을 보내 소탕한다', detail: '금 −200. 치안 +12',
        can: (s, city) => (city.gold >= 200 ? null : '금이 200만큼 없습니다.'),
        run(s, city) {
          city.gold -= 200;
          city.order = clamp(city.order + 12, 0, 100);
          return '토벌군이 산길을 훑고 돌아왔다. 도적의 목이 걸리고 장터에 다시 사람이 모였다.';
        },
      },
      {
        id: 'local', label: '토호에게 맡긴다', detail: '금 +100. 치안 −5, 인구 −2%',
        run(s, city) {
          city.gold += 100;
          city.order = clamp(city.order - 5, 0, 100);
          city.pop = Math.round(city.pop * 0.98);
          return '토호가 사병을 풀어 도적을 쫓았다. 그러나 그는 이제 고을의 백성을 제 백성처럼 부리기 시작했다.';
        },
      },
    ],
  },
};

/** 적 나라의 가장 큰 성의 병력을 줄인다 (결사대의 타격) */
function strikeCity(s, fid, rate, cap) {
  const t = citiesOf(s, fid).sort((a, b) => b.troops - a.troops)[0];
  if (!t) return;
  const lost = Math.min(cap, Math.round(t.troops * rate));
  t.troops = Math.max(0, t.troops - lost);
  t.morale = clamp(t.morale - 6, 0, 100);
  log(s, `${FACTIONS[fid].name}의 ${CITIES[t.id].def.name}이(가) 백제 결사대의 기습을 받아 병사 ${ko(lost)}명을 잃었다.`, 'battle', fid === s.player ? s.player : 'baekje');
}

/**
 * 사람 앞에 선택형 사건을 놓는다. 같은 달에 같은 사건은 두 번 놓이지 않는다.
 * @returns {boolean} 놓였는가
 */
export function pushChoice(state, id, extra = {}) {
  const def = CHOICES[id];
  if (!def || !state.player) return false;
  const list = (state.pending.decisions = state.pending.decisions || []);
  const fired = (state.flags.choiceFired = state.flags.choiceFired || {});
  if (fired[id] === state.turn.no || list.some((d) => d.type === 'choice' && d.id === id && d.turn === state.turn.no)) return false;
  fired[id] = state.turn.no;
  const city = extra.city ? CITIES[extra.city]?.def.name : '';
  const target = extra.city ? state.cities[extra.city] : null;
  const fill = (t) => t.replace('{city}', city).replace('{order}', target ? String(Math.round(target.order)) : '');
  list.push({
    type: 'choice', id, turn: state.turn.no,
    title: def.title, text: fill(def.text), officers: def.officers || [], city: extra.city || null,
    options: def.options.map(({ id: oid, label, detail }) => ({ id: oid, label, detail })),
  });
  return true;
}

/** 보여 줄 수 있는 선택지와 막힌 이유. 없는 선택지는 아예 나오지 않는다 */
export function choiceOptions(state, decision) {
  const def = CHOICES[decision?.id];
  if (!def) return [];
  const city = decision.city ? state.cities[decision.city] : null;
  return def.options.map((o) => {
    const why = o.can ? o.can(state, city) : null;
    return { id: o.id, label: o.label, detail: o.detail, disabled: !!why, reason: why || '' };
  });
}

/** 선택형 사건의 결정을 적용한다. 결과 말을 돌려준다 */
export function resolveChoice(state, optionId) {
  const d = state.pending.decisions[0];
  const def = d?.type === 'choice' ? CHOICES[d.id] : null;
  if (!def) return { ok: false, reason: '선택형 사건이 아닙니다.' };
  const opt = def.options.find((o) => o.id === optionId);
  if (!opt) return { ok: false, reason: '없는 선택입니다.' };
  const city = d.city ? state.cities[d.city] : null;
  const why = opt.can ? opt.can(state, city) : null;
  if (why) return { ok: false, reason: why };
  state.pending.decisions.shift();
  const text = opt.run(state, city) || '';
  log(state, `[${def.title}] ${text}`, 'event', state.player);
  return { ok: true, msgs: [text], title: def.title, choice: opt.label };
}

/**
 * 자연사를 앞둔 인물 가운데 마지막 순간을 사람의 선택으로 남겨 둔 이가 있다.
 * 간언하다 옥에 갇힌 성충이 굶어가는 달이다. 선택형 사건을 놓고 죽음은 미룬다 — 살릴지는 선택지가 정한다
 * @returns {boolean} 죽음을 미루었는가
 */
export function deferDeath(state, o) {
  if (o.id !== 'seongchung' || o.faction !== 'baekje' || state.player !== 'baekje') return false;
  if (state.flags.choiceFired?.seongchung_will != null) return false;
  if (!pushChoice(state, 'seongchung_will')) return false;
  postponeDeath(state, o);
  return true;
}

/** 도시를 빼앗았다. 사람이 빼앗은 고을이 크면 약탈을 어떻게 할지 묻는다 */
export function onCityCaptured(state, battle) {
  const city = state.cities[battle.to];
  if (!city || battle.attacker !== state.player || city.pop < 60000 || !rndChance(state, 0.5)) return false;
  return pushChoice(state, 'loot', { city: battle.to });
}

/** 장수가 병상에서 눈을 감았을 때. 사람의 나라 군주가 죽으면 뒷일을 묻는 사건이 있다 */
export function onOfficerDied(state, o) {
  if (o.id === 'yeon_gaesomun' && state.player === 'goguryeo' && has(state, 'yeon_namsaeng', 'goguryeo') && has(state, 'yeon_namgeon', 'goguryeo')) pushChoice(state, 'yeon_brothers');
  if (o.id === 'taizong' && state.player === 'tang') pushChoice(state, 'taizong_legacy');
}

/** 해마다 정해진 달에 사람의 나라에 찾아오는 선택형 사건 */
function choiceEvents(state) {
  const y = state.turn.year;
  const m = state.turn.month;
  // 사돈은 사람이 맺는다 (컴퓨터의 신라에서는 648년부터 저절로 맺어진다 — data/ties.js)
  if (m === 3 && y === 648 && state.player === 'silla' && has(state, 'kim_chunchu', 'silla') && has(state, 'kim_yusin', 'silla')) pushChoice(state, 'yusin_pact');
  if (m === 7 && y === 660 && state.player === 'baekje' && has(state, 'gyebaek', 'baekje') && alive(state, 'silla') && atWar(state, 'baekje', 'silla')) {
    // 황산벌의 결사대는 사람의 결정이다. 결정 전에 세상을 뜨지 않게 한다
    if (pushChoice(state, 'gyebaek_vow')) postponeDeath(state, state.officers.gyebaek);
  }
}

/** 사정이 맞는 아군 성 하나를 골라 진형 사건을 놓는다 (한 달에 하나까지) */
function dilemma(state) {
  if (!state.player || rndChance(state, 1 - 0.1)) return;
  const cs = myCities(state);
  if (!cs.length) return;
  const hungry = cs.filter((c) => c.food < c.troops * 0.02 * 3).sort((a, b) => a.food - b.food)[0];
  const lawless = cs.filter((c) => c.order < 45).sort((a, b) => a.order - b.order)[0];
  if (hungry && pushChoice(state, 'famine_relief', { city: hungry.id })) return;
  if (lawless && pushChoice(state, 'bandits', { city: lawless.id })) return;
  pushChoice(state, 'refugees', { city: rndPick(state, cs).id });
}
