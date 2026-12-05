// 도시 간 연결. 육로는 인접 도시로만 이동·공격 가능하고, 해로는 양쪽 모두 항구일 때 사용한다.
export const ROUTES = [
  // 고구려
  ['pyongyang', 'gungnae'], ['pyongyang', 'daehaeng'], ['pyongyang', 'songak'], ['pyongyang', 'hanju'],
  ['gungnae', 'jolbon'], ['gungnae', 'ogol'], ['gungnae', 'daehaeng'], ['gungnae', 'malgal'],
  ['jolbon', 'ogol'], ['jolbon', 'malgal'], ['jolbon', 'buyeo'],
  ['ogol', 'baekam'], ['ogol', 'daehaeng'], ['ogol', 'yoosung'],
  ['daehaeng', 'bisa'], ['daehaeng', 'baekam'],
  ['bisa', 'baekam'], ['bisa', 'ansi'],
  ['baekam', 'ansi'], ['baekam', 'yoosung'],
  ['ansi', 'yoosung'], ['ansi', 'yeongju'],
  ['yoosung', 'sinseong'], ['yoosung', 'yeongju'],
  ['sinseong', 'yeongju'],
  // 당
  ['yeongju', 'pyeongju'], ['yeongju', 'georan'],
  ['pyeongju', 'yuju'], ['pyeongju', 'georan'],
  ['yuju', 'jejusa'],
  ['jejusa', 'milju'], ['jejusa', 'deungju'],
  ['milju', 'deungju'],
  // 백제
  ['saebi', 'ungjin'], ['saebi', 'garim'], ['saebi', 'mujin'], ['saebi', 'geuyeol'], ['saebi', 'bisabeol'], ['saebi', 'daeya'],
  ['ungjin', 'songak'], ['ungjin', 'hanju'], ['ungjin', 'guwon'], ['ungjin', 'garim'],
  ['songak', 'hanju'], ['songak', 'garim'],
  ['garim', 'mujin'],
  ['mujin', 'geuyeol'], ['mujin', 'bisabeol'],
  ['geuyeol', 'daeya'], ['geuyeol', 'bisabeol'], ['geuyeol', 'daegaya'],
  ['daeya', 'geumgwan'], ['daeya', 'geumseong'], ['daeya', 'daegaya'],
  // 신라 (대가야는 562년부터 신라의 땅)
  ['geumseong', 'geumgwan'], ['geumseong', 'guwon'], ['geumseong', 'hasulla'],
  ['hanju', 'guwon'], ['hanju', 'sakju'],
  ['guwon', 'sakju'], ['guwon', 'hasulla'],
  ['sakju', 'hasulla'],
  ['daegaya', 'geumgwan'], ['daegaya', 'bisabeol'],
  // 왜 (혼슈 서부)
  ['asuka', 'naniwa'], ['asuka', 'kii'], ['naniwa', 'kii'],
  // 재야
  ['buyeo', 'malgal'],
  ['malgal', 'heuksu'],
  ['georan', 'sinseong'],
];

/** 해로 (양쪽 도시가 항구여야 한다) */
export const SEA_ROUTES = [
  ['deungju', 'bisa'],
  ['deungju', 'garim'],
  ['deungju', 'geumgwan'],
  ['pyeongju', 'bisa'],
  ['deungju', 'pyongyang'],
  ['hanju', 'garim'],
  ['hasulla', 'daehaeng'],
  ['milju', 'mujin'],
  // 우산(울릉도·독도): 이사부가 하슬라에서 출항했다
  ['hasulla', 'usan'],
  // 왜로 건너는 바닷길
  ['tsukushi', 'geumgwan'],
  ['tsukushi', 'garim'],
  ['tsukushi', 'deungju'],
  ['tsukushi', 'naniwa'],
  ['tsukushi', 'kii'],
  ['kii', 'milju'],
  // 탐라
  ['tamra', 'garim'],
  ['tamra', 'mujin'],
];
