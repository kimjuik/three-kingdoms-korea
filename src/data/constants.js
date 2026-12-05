// 게임 전체에서 공유하는 상수. 수치 밸런스는 이 파일 하나에서 조정한다.

export const GAME_VERSION = 3;
export const SAVE_KEY_PREFIX = 'samguksido_save_';

export const MAX_STAT = 100;
export const MAX_TROOPS_PER_UNIT = 10000;
export const MAX_UNITS_PER_SIDE = 5;
export const MAX_MOVE_OFFICERS = 5;
export const BATTLE_DAYS = 20;
export const BATTLE_W = 15;
export const BATTLE_H = 13;

/** 식량 소모: 병사 1명이 한 달에 먹는 양 */
export const FOOD_PER_TROOP = 0.02;
/** 징병 비용: 병사 10명당 금 1 */
export const GOLD_PER_RECRUIT = 0.1;
/** 병사 상한: 인구 대비 비율 */
export const TROOP_CAP_RATIO = 0.22;
/** 수확월 */
export const HARVEST_MONTH = 7;
/** 수확 계수: 농업치 × 계수 × 치안 */
export const HARVEST_FACTOR = 10;
/** 월 수입 계수: 상업치 × 계수 × 치안 */
export const TAX_FACTOR = 0.6;
/** 군량: 병사 1명이 하루 먹는 양 */
export const PROVISIONS_PER_TROOP_PER_DAY = 0.02;

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    name: '쉬움',
    desc: '적 세력의 발전이 더디고 공격이 소극적입니다.',
    aiIncome: 0.75,
    aiRecruit: 0.8,
    aiAggro: 0.7,
    aiBattle: 0.9,
  },
  normal: {
    id: 'normal',
    name: '보통',
    desc: '표준 난이도.',
    aiIncome: 1,
    aiRecruit: 1,
    aiAggro: 1,
    aiBattle: 1,
  },
  hard: {
    id: 'hard',
    name: '어려움',
    desc: '적 세력이 더 빠르게 성장하며 끊임없이 쳐들어옵니다.',
    aiIncome: 1.3,
    aiRecruit: 1.3,
    aiAggro: 1.35,
    aiBattle: 1.08,
  },
};

export const STAT_KEYS = /** @type {const} */ (['lead', 'war', 'int', 'pol', 'cha']);
export const STAT_NAMES = /** @type {const} */ ({ lead: '통솔', war: '무력', int: '지력', pol: '정치', cha: '매력' });

export const CITY_STAT_NAMES = /** @type {const} */ ({
  pop: '인구',
  troops: '병사',
  training: '훈련',
  morale: '사기',
  agri: '농업',
  trade: '상업',
  defense: '방어',
  order: '치안',
});

/** 병종 상성: attacker → defender → 배율 */
export const TROOP_TYPES = /** @type {const} */ ({
  infantry: {
    id: 'infantry',
    name: '보병',
    hanja: '步',
    move: 3,
    range: 1,
    desc: '균형 잡힌 기본 병종. 숲·언덕 이동이 유리하고 성벽 공격에도 제 성능을 낸다.',
  },
  archer: {
    id: 'archer',
    name: '궁병',
    hanja: '弓',
    move: 3,
    range: 3,
    desc: '거리 3까지 사격. 반격을 받지 않지만 근접전에 약하다.',
  },
  cavalry: {
    id: 'cavalry',
    name: '기병',
    hanja: '騎',
    move: 5,
    range: 1,
    desc: '기동력이 뛰어나고 돌격 위력이 크다. 숲·언덕에서는 느려진다.',
  },
  spear: {
    id: 'spear',
    name: '창병',
    hanja: '槍',
    move: 4,
    range: 1,
    desc: '기병을 저지하는 창 부대. 대기병 보너스.',
  },
});
/**
 * 세력별 특수 병과. elite 세력의 장수만 편성할 수 있다 (조건은 state.js canFormType).
 * cls: 창병의 대(對)기병 보너스를 받는 'cav'인지, 혼란 등 보병 계열 규칙을 받는 'inf'인지.
 */
Object.assign(TROOP_TYPES, {
  gaema: {
    id: 'gaema', name: '개마무사', hanja: '鎧', move: 4, range: 1, elite: 'goguryeo', cls: 'cav',
    req: '특기 기병, 또는 통솔 70 이상',
    desc: '사람과 말을 모두 갑옷으로 감싼 고구려의 중기병. 원거리 피해 -45%, 받는 반격 절반, 돌격 위력 +50%.',
  },
  saulabi: {
    id: 'saulabi', name: '사울아비', hanja: '衛', move: 3, range: 1, elite: 'baekje', cls: 'inf',
    req: '왕경에서만 편성, 충성 80 이상',
    desc: '왕경을 지키는 백제의 친위 보병. 성안에서 받는 피해 -30%, 반격 +60%, 사기가 40 아래로 내려가지 않는다.',
  },
  hwarang: {
    id: 'hwarang', name: '화랑', hanja: '花', move: 4, range: 1, elite: 'silla', cls: 'inf',
    req: '나이 45 이하인 장수 (화랑은 젊은 나이에 수련한다)',
    desc: '산과 들에서 수련한 신라의 젊은 전사. 혼란에 걸리지 않고 시작 사기 +20, 옆 아군의 사기를 매일 회복시킨다. 숲·언덕에서 공격 +20%.',
  },
  hyeongab: {
    id: 'hyeongab', name: '현갑기병', hanja: '玄', move: 6, range: 1, elite: 'tang', cls: 'cav',
    req: '특기 기병, 품계가 상서·대총관 이상 (황제도 직접 이끈다)',
    desc: '태종이 직접 이끄는 검은 갑옷의 당 정예 기병. 기동력이 가장 높고, 사기가 자기보다 낮은 적에게 피해 +20%.',
  },
  musha: {
    id: 'musha', name: '무사', hanja: '武', move: 4, range: 1, elite: 'wa', cls: 'inf',
    req: '특기 일기토·결사·돌격 가운데 하나',
    desc: '씨족을 지키는 왜의 전사로 훗날 사무라이의 전신. 방패와 창으로 받아치는 반격 +80%, 일기토 +10.',
  },
});
export const ELITE_TYPES = Object.values(TROOP_TYPES).filter((t) => t.elite).map((t) => t.id);
export const BASE_TYPE_IDS = ['infantry', 'archer', 'cavalry', 'spear'];

export const TROOP_TYPE_IDS = Object.keys(TROOP_TYPES);

/** 특수 병과 편성에 필요한 도시 훈련도 */
export const ELITE_TRAINING = 60;

/** 병종 상성 (공격자가 수비자를 상대할 때의 배율) */
const MATCH_BASIC = {
  infantry: { archer: 1.15, cavalry: 0.95 },
  archer: { infantry: 0.9, cavalry: 0.95 },
  cavalry: { infantry: 1.2, archer: 1.3, spear: 0.7 },
  spear: { archer: 1.15, cavalry: 1.35 },
};
/** 수비 쪽 병종이 받는 피해 배율 */
const MATCH_DEF = {
  gaema: { archer: 0.55, spear: 1.15, infantry: 0.8, cavalry: 0.85 },
  hyeongab: { archer: 0.7, spear: 1.15 },
  saulabi: { cavalry: 0.9 },
  hwarang: {},
  musha: { cavalry: 0.95 },
};
/** 공격 쪽 병종의 위력 배율 */
const MATCH_ATK = {
  gaema: { infantry: 1.2, archer: 1.3, spear: 0.8 },
  hyeongab: { infantry: 1.25, archer: 1.3, spear: 0.75 },
  saulabi: { infantry: 1.1, archer: 1.15 },
  hwarang: { infantry: 1.1, archer: 1.15 },
  musha: { infantry: 1.12, archer: 1.15 },
};
export const TYPE_MATCHUP = {};
for (const a of TROOP_TYPE_IDS) {
  TYPE_MATCHUP[a] = {};
  for (const d of TROOP_TYPE_IDS) {
    TYPE_MATCHUP[a][d] = (MATCH_ATK[a]?.[d] ?? MATCH_BASIC[a]?.[d] ?? 1) * (MATCH_DEF[d]?.[a] ?? 1);
  }
}

/** 지형 */
export const TERRAIN = /** @type {const} */ ({
  plain: { id: 'plain', name: '평지', move: 1, def: 1 },
  forest: { id: 'forest', name: '숲', move: 2, def: 1.2 },
  hill: { id: 'hill', name: '언덕', move: 2, def: 1.3 },
  water: { id: 'water', name: '물', move: 99, def: 1 },
  bridge: { id: 'bridge', name: '다리', move: 1, def: 0.9 },
  wall: { id: 'wall', name: '성벽', move: 99, def: 1 },
  gate: { id: 'gate', name: '성문', move: 1, def: 1, gate: true },
  castle: { id: 'castle', name: '성내', move: 1, def: 1.25 },
  hq: { id: 'hq', name: '본진', move: 1, def: 1.3, hq: true },
});

/** 성내/본진 방어 보너스는 도시 방어치에 따라 추가된다 */
export const CASTLE_DEF_PER_100 = 0.02;

/** 특기 */
export const TRAITS = /** @type {const} */ ({
  cavalry: { id: 'cavalry', name: '기병', hanja: '騎', desc: '기병 부대의 공격력 +20%, 평지 이동 +1' },
  archer: { id: 'archer', name: '궁병', hanja: '弓', desc: '궁병 부대의 사격 위력 +25%' },
  spear: { id: 'spear', name: '창병', hanja: '槍', desc: '창병 부대의 공격력 +25%' },
  siege: { id: 'siege', name: '공성', hanja: '砲', desc: '성문·성벽 파괴 위력 +60%' },
  navy: { id: 'navy', name: '수군', hanja: '水', desc: '해로 공격 시 병력 손실이 없고 항구 도시 방어 시 공격력 +15%' },
  scheme: { id: 'scheme', name: '책략', hanja: '計', desc: '계략 성공률 +25%' },
  defend: { id: 'defend', name: '수성', hanja: '守', desc: '수비 시 받는 피해 -15%' },
  awe: { id: 'awe', name: '위압', hanja: '威', desc: '사기가 자신보다 낮은 적에게 피해 +15%' },
  valor: { id: 'valor', name: '결사', hanja: '決', desc: '병력이 30% 이하일 때 공격력 +40%' },
  charge: { id: 'charge', name: '돌격', hanja: '突', desc: '돌격 위력 +30%' },
  duel: { id: 'duel', name: '일기토', hanja: '單', desc: '일기토 확률 증가, 일기토 능력 +15' },
  farm: { id: 'farm', name: '농업', hanja: '農', desc: '농업 개발 효과 +50%' },
  trade: { id: 'trade', name: '상업', hanja: '商', desc: '상업 발전 효과 +50%' },
  build: { id: 'build', name: '축성', hanja: '築', desc: '방어 보수 효과 +50%' },
  recruit: { id: 'recruit', name: '징병', hanja: '兵', desc: '징병 시 치안 하락 절반, 병력 +10%' },
  drill: { id: 'drill', name: '훈련', hanja: '鍊', desc: '훈련 효과 +50%' },
  charm: { id: 'charm', name: '인덕', hanja: '德', desc: '등용 성공률 +20%, 순찰 효과 +30%' },
  diplomat: { id: 'diplomat', name: '외교', hanja: '使', desc: '외교 효과 +30%' },
  heal: { id: 'heal', name: '의술', hanja: '醫', desc: '전투 중 매일 아군 부대 사기 소폭 회복, 치료 전법 사용 가능' },
  lore: { id: 'lore', name: '학문', hanja: '學', desc: '수색 결과 향상' },
  scout: { id: 'scout', name: '첩보', hanja: '諜', desc: '적 계략에 대한 방어 +, 이동 시 소모 없음' },
});
export const TRAIT_IDS = Object.keys(TRAITS);

/** 능력치 등급 표시 */
export function statGrade(v) {
  if (v >= 95) return 'S';
  if (v >= 85) return 'A';
  if (v >= 70) return 'B';
  if (v >= 55) return 'C';
  if (v >= 40) return 'D';
  return 'E';
}

export const MONTH_NAMES = [
  '정월',
  '2월',
  '3월',
  '4월',
  '5월',
  '6월',
  '7월',
  '8월',
  '9월',
  '10월',
  '동달',
  '섣달',
];
export const SEASONS = ['봄', '봄', '봄', '여름', '여름', '여름', '가을', '가을', '가을', '겨울', '겨울', '겨울'];

/** 계절 효과: 여름(6~8월) 징병 효율 저하, 겨울(11~1월) 전투 사기 저하 등 */
export function seasonOf(month) {
  return SEASONS[month - 1];
}
