// 장수의 말. 판에 그렁그렁 적힌 글자가 아니라 사람의 목소리로 게임을 채운다 (소리는 내지 않는다 — 글로만 한다).
//   ACCEPT_LINES  명을 받을 때 하는 말 (ui/orderCard.js). 명령의 성격에 따라 갈래를 나누고, 장수의 사정에 따라 세 가지 마음으로 고른다
//   RULER_LINES   천하 소식(전투·함락) 곁에 임금이 붙이는 한마디 (ui/modals.js)
export const ACCEPT_GROUP = /** @type {Record<string, string>} */ ({
  farm: 'develop', trade: 'develop', repair: 'develop',
  patrol: 'military', train: 'military', levy: 'military', gear: 'military',
  search: 'personnel', recruit: 'personnel',
  scheme: 'scheme', spy: 'scheme',
  diplomacy: 'diplomacy',
  market: 'logistics',
  move: 'move',
});

/** 그 일에 재능이 보이는 장수는 나선다 */
export const ACCEPT_TALENT = /** @type {Record<string, string>} */ ({
  farm: 'farm', trade: 'trade', repair: 'build', train: 'drill', levy: 'recruit', scheme: 'scheme', spy: 'scheme', gear: 'siege',
});

/** normal 평소 · eager 나서는 마음 · reluctant 마불금 */
export const ACCEPT_LINES = {
  develop: {
    normal: [
      '농사는 나라의 근본입니다. 명을 받들겠습니다.',
      '이달 안으로 밭골을 모두 살피겠습니다.',
      '백성이 굶주리는 일은 없게 하겠습니다.',
    ],
    eager: [
      '마침 잘 부르셨습니다. 제가 직접 나가겠습니다.',
      '이 일이라면 누구보다 자신이 있습니다.',
      '올해는 풍년이 들겠사옵니다.',
    ],
    reluctant: ['…그리 하겠습니다.', '명이시라면 어찌 아니 받들겠습니까.', '알겠습니다. 다만 마음이 내키지는 않습니다.'],
  },
  military: {
    normal: [
      '병사들을 가다듬어 그날을 준비하겠습니다.',
      '훈련은 배신하지 않는 법입니다. 받들겠습니다.',
      '이달 안에 군을 바로잡겠습니다.',
    ],
    eager: [
      '드디어 제 몸 쓸 날이 왔군요. 맡겨 주십시오!',
      '병사들의 사기가 하늘을 찌릅니다.',
      '저를 보내신 것을 후회하지 않으시리다.',
    ],
    reluctant: ['…알겠습니다.', '명이라면 받들겠습니다.', '그리 하지요. 어차피 제 목숨은 나라의 것입니다.'],
  },
  personnel: {
    normal: [
      '이 땅에 숨은 인재를 찾아 보겠습니다.',
      '인재를 얻는 것이 열 성을 얻는 것보다 낫습니다.',
      '귀를 기울여 찾아뵙겠습니다.',
    ],
    eager: [
      '이 근처에 쓸 만한 인물이 있다는 소문을 들었습니다.',
      '제가 직접 찾아뵙겠습니다.',
    ],
    reluctant: ['…찾아 보겠습니다.', '그리 하지요.'],
  },
  scheme: {
    normal: [
      '소리 없이 처리하겠습니다.',
      '그림자처럼 다녀 오겠습니다.',
      '새도 지나가는 소리를 내지 않게 하겠습니다.',
    ],
    eager: [
      '이런 일은 제가 가장 잘합니다.',
      '차질 없게 준비하겠습니다.',
    ],
    reluctant: ['…다녀 오겠습니다.', '그리 하라시면 그리 하겠습니다.'],
  },
  diplomacy: {
    normal: [
      '부절을 들고 그 나라로 가겠습니다.',
      '말로 얻는 성도 있는 법입니다.',
      '그 임금의 뜻을 떠보아 오겠습니다.',
    ],
    eager: [
      '제 입이면 그 임금도 움직일 수 있습니다.',
      '기꺼이 가겠습니다.',
    ],
    reluctant: ['…다녀 오겠습니다.', '명을 받들겠습니다.'],
  },
  move: {
    normal: [
      '길을 떠나겠습니다. 이달이 끝나기 전에 그 성에 닿겠습니다.',
      '수송대를 거느리고 가겠습니다.',
      '짐을 잡아 떠나겠습니다. 걸음이 빠르지는 못합니다.',
    ],
    eager: [
      '그 길은 제가 누구보다 잘 압니다. 한 포대도 잃지 않겠습니다.',
      '마침 그쪽으로 가는 길입니다. 맡겨 주십시오.',
    ],
    reluctant: ['…떠나겠습니다.', '짐이 무겁지만 명이라면 가겠습니다.'],
  },
  logistics: {
    normal: [
      '장터를 살피고 곡식을 모아 오겠습니다.',
      '값을 잘 헤아려 오겠습니다.',
      '창고를 비우지 않게 조심하겠습니다.',
    ],
    eager: [
      '지금이야말로 살 때입니다.',
      '제가 보기엔 좋은 값입니다.',
    ],
    reluctant: ['…그리 하겠습니다.', '알겠습니다.'],
  },
};

/**
 * 이긴 나라의 임금이 소식 곁에 붙이는 한마디. key는 장수 id.
 *   siege  성을 함락했을 때   defense  쳐들어온 원정군을 물리쳤을 때
 * 여기에 없는 임금(뒤를 이은 임금 등)은 GENERIC_RULER_LINES로
 */
export const RULER_LINES = /** @type {Record<string, { siege: string[], defense: string[] }>} */ ({
  yeon_gaesomun: {
    siege: ['명동을 뻗치고 서쪽을 보라. 요동은 우리의 것이다.', '당의 큰소리는 바람 앞의 먼지다.'],
    defense: ['안시성이 증명했다. 우리의 성은 당군도 못 부순다.', '성을 지키는 것은 돌이 아니라 마음이다.'],
  },
  bojang: {
    siege: ['막리지의 공이다. 그 뜻을 받들어 나라를 일으키라.'],
    defense: ['온 나라가 힘을 합하면 어찌 지키지 못하겠는가.'],
  },
  uija: {
    siege: ['백제의 창끝은 지나가는 곳마다 길이 된다.', '비와 강을 건너서도 백제의 깃발은 흩날린다.'],
    defense: ['물러가라. 이 성은 백제의 땅이다.', '쳐들어온 만큼 돌려보냈다.'],
  },
  seondeok: {
    siege: ['여자의 나라를 얕보던 자들, 이제 보겠는가.'],
    defense: ['화랑도가 지켰다. 그 충의를 잊지 않겠다.'],
  },
  kim_chunchu: {
    siege: ['나라를 다스리는 것은 검이 아니라 사람이다. 사람을 얻었다.', '한강은 우리의 것이다.'],
    defense: ['김유신이 있다. 나는 걱정하지 않는다.'],
  },
  taizong: {
    siege: ['고구려가 항복하기를 기다리지 않겠다.', '짐의 군사는 물처럼 흘러 들어갔다.'],
    defense: ['짐이 보낸 장수가 헛되지 않다.', '변방의 장수에게 그 뜻을 전하라.'],
  },
  li_zhi: {
    siege: ['아버지의 뜻을 짐이 이룬다.'],
    defense: ['변방의 장수에게 그 뜻을 전하라.'],
  },
  kogyoku: {
    siege: ['바다 건너의 소식이 아름답구나.'],
    defense: ['서쪽 하늘이 밝다.'],
  },
});

export const GENERIC_RULER_LINES = {
  siege: ['천하는 힘 있는 자의 것이다.', '성을 잃는 것은 사람을 잃는 것보다 가볍다. 얻는 것은 그보다 무겁다.'],
  defense: ['지킨 성이 취한 성보다 값지다.', '오늘의 승리를 병사들에게 돌린다.'],
};

/** 그 나라의 소식을 대신 말하는 이. 고구려는 연개소문이 조정에 있는 동안 임금 대신 말한다 */
export const VOICE_OF = /** @type {Record<string, string>} */ ({ goguryeo: 'yeon_gaesomun' });
