// 국책. 계절마다 두 가지까지만 고를 수 있고 저마다 얻는 것과 잃는 것이 있다 (engine/policy.js).
// mod는 더하고 빼는 비율이다: harvest 0.25는 수확 +25%, tax -0.15는 세수 -15%.
//   harvest 수확량 · tax 세수 · farmGain/tradeGain/repairGain 개발 효과 · patrolGain 순찰 효과 · trainGain 훈련 효과
//   levyCost 징병 비용(-0.3은 30% 싸다) · levyAmount 모집량 · marketBuy 식량 사는 값 · recruitChance 등용 성공률(더하기)
//   search 수색 · diplomacy 외교 · upkeep 병사의 식량 소모 · exp 경험 · cavAtk/archerAtk/navalAtk 병과 위력
//   castleDef 성내 방어 · siege 공성 위력 · provUse 군량 소모
// flags: noWinter 겨울 원정의 불이익이 없다 · noSeaLoss 해로의 풍랑으로 병력을 잃지 않는다 · seaSupply 해로 보급이 육로만큼 빠르다
//        boneRelax 한 단계 아래 골품까지 임명할 수 있다 · boneStrict 골품의 서열을 엄격히 지킨다 (engine/houses.js)
export const POLICY_SLOTS = 2;

/** rare: 컴퓨터는 사정이 있을 때만 고른다 (engine/policy.js planPolicy)
 * @type {Array<{id:string, name:string, hanja:string, good:string, bad:string, desc:string, mod:Record<string,number>, flags?:string[], faction?:string, conflict?:string[], rare?:boolean}>} */
export const POLICIES = [
  {
    id: 'nongbon', name: '농본', hanja: '農', good: '7월 수확 +25%', bad: '세수 −15%',
    desc: '농사를 나라의 근본으로 삼아 밭 가는 데 백성과 관리의 힘을 모은다.', mod: { harvest: 0.25, tax: -0.15 }, conflict: ['sangup'],
  },
  {
    id: 'sangup', name: '상업', hanja: '商', good: '세수 +25% · 식량 사는 값 +15%', bad: '농업 개발 −30%',
    desc: '장시를 열고 상인을 불러들여 재화를 모은다. 밭은 절로 뒷전이 된다.', mod: { tax: 0.25, marketBuy: 0.15, farmGain: -0.3 }, conflict: ['nongbon'],
  },
  {
    id: 'gunbi', name: '군비', hanja: '軍', good: '훈련 효과 +50%', bad: '세수 −10%',
    desc: '병기와 군율에 재물을 쏟아 부어 군을 다듬는다.', mod: { trainGain: 0.5, tax: -0.1 },
  },
  {
    id: 'jingbyeong', name: '징병', hanja: '兵', good: '징병 비용 −30% · 모집량 +15%', bad: '순찰 효과 −40%',
    desc: '장정을 널리 모아 병사를 삼는다. 마을은 비고 치안은 허해진다.', mod: { levyCost: -0.3, levyAmount: 0.15, patrolGain: -0.4 },
  },
  {
    id: 'chuksung', name: '축성', hanja: '築', good: '보수 효과 +60% · 성내 방어 +15%', bad: '세수 −10%',
    desc: '돌과 흙을 나르게 하여 성곽을 높이고 두껍게 한다.', mod: { repairGain: 0.6, castleDef: 0.15, tax: -0.1 },
  },
  {
    id: 'gujae', name: '구재', hanja: '才', good: '등용 성공률 +20% · 수색 +50%', bad: '훈련 효과 −20%',
    desc: '인재를 구하는 일을 으뜸에 놓고 벼슬과 대접을 아끼지 않는다.', mod: { recruitChance: 0.2, search: 0.5, trainGain: -0.2 },
  },
  {
    id: 'gyeongma', name: '경마', hanja: '騎', good: '기병 위력 +15%', bad: '병사 식량 소모 +15%',
    desc: '말을 기르고 기사를 뽑아 기병을 키운다. 말과 사람이 함께 먹는다.', mod: { cavAtk: 0.15, upkeep: 0.15 },
  },
  {
    id: 'sugun', name: '수군', hanja: '水', good: '해로 원정 손실 없음 · 해전 위력 +15% · 해로 보급 빠름', bad: '보수 효과 −25%',
    desc: '배를 짜고 뱃사공을 모아 바다를 장악한다.', mod: { navalAtk: 0.15, repairGain: -0.25 }, flags: ['noSeaLoss', 'seaSupply'],
  },
  {
    id: 'oegyo', name: '외교', hanja: '使', good: '외교 효과 +50% · 등용 성공률 +10%', bad: '훈련 효과 −15%',
    desc: '사신을 곳곳에 보내 혼자 서지 않게 한다. 군사 훈련은 한풀 꺾인다.', mod: { diplomacy: 0.5, recruitChance: 0.1, trainGain: -0.15 },
  },
  {
    id: 'geungeom', name: '근검', hanja: '儉', good: '병사 식량 소모 −30%', bad: '모집량 −15%',
    desc: '아껴 쓰고 사치를 멀리 한다. 군량은 덜 들지만 장정들의 마음도 함께 줄어든다.', mod: { upkeep: -0.3, levyAmount: -0.15 },
  },

  // ── 세력 고유의 국책 ──
  {
    id: 'sansen', name: '산성 방비', hanja: '山', faction: 'goguryeo', good: '성내 방어 +25% · 겨울 원전의 불이익 없음', bad: '세수 −15%',
    desc: '산성을 굳게 지키고 겨울 추위를 익숙하게 견디는 고구려의 지혜. 침입한 적은 얼어붙은 들판에서 지친다.', mod: { castleDef: 0.25, tax: -0.15 }, flags: ['noWinter'],
  },
  {
    id: 'haesang', name: '서해 상권', hanja: '海', faction: 'baekje', good: '항구 수입 +35% · 해전 위력 +20%', bad: '농업 개발 −20%',
    desc: '서해의 무역로를 움켜쥔 백제. 배와 재물이 함께 들어온다.', mod: { portIncome: 0.35, navalAtk: 0.2, farmGain: -0.2 },
  },
  {
    id: 'hwarang', name: '화랑도', hanja: '花', faction: 'silla', good: '훈련 효과 +40% · 경험 +50%', bad: '세수 −10%',
    desc: '젊은 화랑들을 산과 들로 보내 몸과 뜻을 단련한다. 장수들은 빨리 자란다.', mod: { trainGain: 0.4, exp: 0.5, tax: -0.1 },
  },
  {
    id: 'golpum_relax', name: '골품 완화', hanja: '寬', faction: 'silla', rare: true, good: '한 단계 아래 골품까지 임명 · 등용 성공률 +10% · 육두품 이하 가문의 신뢰 상승', bad: '성골·진골 가문의 신뢰 하락 · 세수 −5%',
    desc: '재주가 있으면 신분을 가리지 않고 등용한다. 낮은 골품의 인재가 길을 열지만 진골 귀족은 얼굴을 찌푸린다.', mod: { recruitChance: 0.1, tax: -0.05 }, flags: ['boneRelax'], conflict: ['golpum_strict'],
  },
  {
    id: 'golpum_strict', name: '골품 엄수', hanja: '嚴', faction: 'silla', rare: true, good: '성골·진골 가문의 신뢰 상승 · 성내 방어 +10%', bad: '육두품 이하 가문의 신뢰 하락 · 등용 성공률 −10%',
    desc: '골품의 서열을 엄격히 지킨다. 귀족들은 안심하지만 낮은 신분의 인재는 뜻을 접는다.', mod: { castleDef: 0.1, recruitChance: -0.1 }, flags: ['boneStrict'], conflict: ['golpum_relax'],
  },
  {
    id: 'wonjeong', name: '원정', hanja: '征', faction: 'tang', good: '공성 위력 +30% · 군량 소모 −25%', bad: '세수 −10%',
    desc: '국력을 쏟아 부어 먼 나라를 치는 원정을 준비한다. 공성 병기와 수송이 따른다.', mod: { siege: 0.3, provUse: -0.25, tax: -0.1 },
  },
  {
    id: 'gyorin', name: '교린', hanja: '隣', faction: 'wa', good: '외교 효과 +50% · 등용 성공률 +10%', bad: '보수 효과 −20%',
    desc: '바다 건너 이웃 나라와 사신을 주고받아 문물과 병서를 얻는다.', mod: { diplomacy: 0.5, recruitChance: 0.1, repairGain: -0.2 },
  },
  {
    id: 'bongsang', name: '부상 궁시', hanja: '弓', faction: 'wa', good: '궁병 위력 +25%', bad: '징병 비용 +20%',
    desc: '동쪽 끝 나라의 활 쏘기. 활 시위를 당기는 손이 많아질수록 밭을 가는 손은 줄어든다.', mod: { archerAtk: 0.25, levyCost: 0.2 },
  },
];

export const POLICY_MAP = Object.fromEntries(POLICIES.map((p) => [p.id, p]));
