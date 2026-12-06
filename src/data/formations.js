// 진형(陣形). 전투가 시작되기 전에 한쪽마다 하나를 고른다. 저마다 좋은 점이 있고 상성이 있다.
//   학익진 > 봉시진 > 장사진 > 학익진 (상성을 이기면 피해 +15%). 방원진은 상성이 없다.
// mod는 engine/war.js가 읽는 배율의 기준이다.
//   포위 보너스는 (1 + surround)배가 된다. move 이동 보정 · taken 받는 피해 (+는 불리) · charge 돌격 위력 · counterTaken 받는 반격 (+는 불리)
export const FORMATIONS = {
  hakik: {
    id: 'hakik', name: '학익진', hanja: '鶴翼', beats: 'bongsi',
    desc: '학이 날개를 펼치듯 양옆으로 에운다. 적을 둘러싼 아군이 많을수록 유리하다 (포위 보너스 두 배).',
    mod: { surround: 1 }, // 포위 보너스 두 배
  },
  jangsa: {
    id: 'jangsa', name: '장사진', hanja: '長蛇', beats: 'hakik',
    desc: '길게 늘어서 빠르게 움직인다. 모든 부대 이동 +1. 대신 받는 피해 +10%.',
    mod: { move: 1, taken: 0.1 },
  },
  bongsi: {
    id: 'bongsi', name: '봉시진', hanja: '鋒矢', beats: 'jangsa',
    desc: '화살촉처럼 한 점으로 돌진한다. 돌격 위력 +30%. 받는 반격 +20%.',
    mod: { charge: 0.3, counterTaken: 0.2 },
  },
  bangwon: {
    id: 'bangwon', name: '방원진', hanja: '方圓',
    desc: '둥글게 모여 막아선다. 받는 피해 −20%. 이동 −1.',
    mod: { taken: -0.2, move: -1 },
  },
};
export const FORMATION_IDS = Object.keys(FORMATIONS);

/** 두 진형의 상성. a가 d를 이기면 1, 지면 -1, 없으면 0 */
export function formationEdge(aId, dId) {
  if (!aId || !dId) return 0;
  if (FORMATIONS[aId]?.beats === dId) return 1;
  if (FORMATIONS[dId]?.beats === aId) return -1;
  return 0;
}
