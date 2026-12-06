// 공성 병기. 도시의 [병기 제작]으로 만들어 두었다가 출진할 때 실고 간다. 한 번 쓰면 남지 않는다.
//   chukcha 축차(衝車) · unje 운제(雲梯) · poseok 포석(抛石)
export const GEAR = {
  chukcha: {
    id: 'chukcha', name: '축차', hanja: '衝', cost: 400, uses: 3,
    desc: '바퀴 단 통나무로 성문·성벽을 들이받는다. 공성 피해 2.5배. 세 번 쓰면 부서진다.',
  },
  unje: {
    id: 'unje', name: '운제', hanja: '梯', cost: 300, uses: 1,
    desc: '성벽에 기대고 오르는 사다리. 한 부대가 성벽을 넘어 성 안으로 들어간다 (한 번).',
  },
  poseok: {
    id: 'poseok', name: '포석', hanja: '砲', cost: 600, uses: 99,
    desc: '돌을 멀리 던지는 기계. 거리 3 안의 한 지점과 그 주변을 때린다. 성벽 뒤의 부대도 맞고 성벽·성문 피해 2배. 쓴 뒤 이틀 기다린다.',
  },
};
export const GEAR_IDS = Object.keys(GEAR);
/** 한 성에 쌓아 둘 수 있는 병기의 수 (종류마다) */
export const GEAR_STOCK_MAX = 3;
/** 포석으로 때릴 수 있는 거리 */
export const POSEOK_RANGE = 3;
