// 시나리오 정의. 두 시나리오는 같은 도시·장수 데이터를 다른 국면에서 시작한다.

/**
 * @typedef {Object} Scenario
 * @property {string} id
 * @property {string} name
 * @property {string} subtitle
 * @property {number} year
 * @property {number} month
 * @property {string} desc
 * @property {Record<string,string>} [owners] 도시 소속 오버라이드
 * @property {Array<[string,string,number]>} relations 초기 관계(0~100)
 * @property {Array<[string,string]>} wars 개전 상태
 * @property {Array<[string,string]>} alliances 동맹 상태
 * @property {Record<string,{city:string}>} [officerMoves]
 */

export const SCENARIOS = [
  {
    id: 's645',
    name: '안시성의 노래',
    subtitle: '645년 · 당태종의 고구려 원정',
    year: 645,
    month: 4,
    desc: '당 태종 이세민이 15만 대군을 이끌고 요하를 건넜다. 연개소문은 요동의 산성들로 이를 맞고, 백제는 틈을 타 신라를 몰아붙이며, 신라의 김춘춘는 당과 손잡을 계획을 세운다. 삼한의 운명이 갈리는 해.',
    owners: {},
    relations: [
      ['tang', 'goguryeo', 0],
      ['tang', 'baekje', 35],
      ['tang', 'silla', 55],
      ['goguryeo', 'baekje', 70],
      ['goguryeo', 'silla', 10],
      ['baekje', 'silla', 5],
      ['wa', 'baekje', 75],
      ['wa', 'silla', 45],
      ['wa', 'tang', 40],
      ['wa', 'goguryeo', 35],
    ],
    wars: [
      ['tang', 'goguryeo'],
      ['goguryeo', 'silla'],
      ['baekje', 'silla'],
    ],
    alliances: [['goguryeo', 'baekje'], ['wa', 'baekje']],
    officerMoves: {},
  },
  {
    id: 's660',
    name: '나당의 대역공',
    subtitle: '660년 · 백제 멸망의 전야',
    year: 660,
    month: 3,
    desc: '김춘춘은 왕이 되어 당과 굳게 손잡았고, 소정방의 대함대가 등주에서 출항을 기다린다. 의자왕은 여전히 사비의 궁전에 머물고, 계백은 황산벌에서 운명을 직감한다. 바다 건너 왜는 부여풍을 왕으로 받들어 군사를 일으킨다. 백제의 마지막 해가 시작된다.',
    owners: {
      daeya: 'silla',
    },
    relations: [
      ['tang', 'goguryeo', 0],
      ['tang', 'baekje', 0],
      ['tang', 'silla', 90],
      ['goguryeo', 'baekje', 75],
      ['goguryeo', 'silla', 5],
      ['baekje', 'silla', 0],
      ['wa', 'baekje', 85],
      ['wa', 'silla', 10],
      ['wa', 'tang', 5],
      ['wa', 'goguryeo', 30],
    ],
    wars: [
      ['tang', 'goguryeo'],
      ['tang', 'baekje'],
      ['goguryeo', 'silla'],
      ['baekje', 'silla'],
    ],
    alliances: [
      ['goguryeo', 'baekje'],
      ['silla', 'tang'],
      ['wa', 'baekje'],
    ],
    officerMoves: {
      heukchi: { city: 'ungjin' },
      gyebaek: { city: 'saebi' },
    },
  },
];

export const SCENARIO_IDS = SCENARIOS.map((s) => s.id);
export function getScenario(id) {
  return SCENARIOS.find((s) => s.id === id) || SCENARIOS[0];
}
