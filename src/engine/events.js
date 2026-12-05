// 역사 사건. 해와 달이 맞고 조건을 갖추면 한 번만 일어난다. 사연은 state.pending.news에 쌓여 턴 시작 화면에 뜬다.
import {
  rnd, rndInt, rndChance, rndPick, log, getCity, getOfficer, officersOfFaction, officersInCity,
  citiesOf, atWar, allied, relation, adjustRelation, makeAlliance, breakAlliance, declareWar, syncRuler,
  FACTIONS, FACTION_IDS, CITIES,
} from './state.js';
import { intelState } from './intel.js';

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
function die(s, o) {
  if (!o || o.status !== 'active') return;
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
}
