// 인물 관계. 두 사람 사이에 이미 놓인 인연이다.
//   kind  맹약(盟)·사돈(姻)·의형(義)·은인(恩) — 함께 성에 있으면 일이 잘 풀리고 충성이 흔들리지 않으며, 전장에서 곁에 있으면 서로 북돋는다
//         라이벌(競)·원수(怨) — 함께 성에 있으면 일이 더디고 충성이 떨어져 떠나기 쉽고, 전장에서 마주치면 더 세게 친다
//   from  그 해부터 해당하는 인연 (비워 두면 처음부터). 사람이 맡은 나라에서는 선택형 사건으로 먼저 맺을 수도 있다 (engine/events.js)
// 두 사람이 그 시나리오에 없는 인연은 아무 일도 일으키지 않는다.
export const TIE_KINDS = {
  pact: { id: 'pact', name: '맹약', hanja: '盟', sign: 1 },
  inlaw: { id: 'inlaw', name: '사돈', hanja: '姻', sign: 1 },
  sworn: { id: 'sworn', name: '의형', hanja: '義', sign: 1 },
  grace: { id: 'grace', name: '은인', hanja: '恩', sign: 1 },
  rival: { id: 'rival', name: '라이벌', hanja: '競', sign: -1 },
  feud: { id: 'feud', name: '원수', hanja: '怨', sign: -1 },
};

export const TIES = [
  // 신라
  { a: 'kim_chunchu', b: 'kim_yusin', kind: 'inlaw', from: 648,
    text: '김춘추가 김유신의 딸을 맞아 사돈을 맺었다. 왕과 장군의 손이 삼한을 하나로 모았다.' },
  { a: 'kim_chunchu', b: 'alcheon', kind: 'grace',
    text: '알천이 왕위를 김춘추에게 양보했다. "임금의 자리는 성골이 잇는다"던 그 한마디에 김춘추가 왕이 되었다.' },
  { a: 'kim_yusin', b: 'munmu', kind: 'pact', from: 660,
    text: '김법민과 김유신은 나당과 손잡고 백제를 무너뜨린 뒤 삼한을 하나로 모으기로 뜻을 같이했다.' },
  // 고구려
  { a: 'bojang', b: 'yeon_gaesomun', kind: 'feud',
    text: '연개소문이 영류왕을 시해하고 보장왕을 옹립했다. 왕은 허수아비로 남기를 원치 않는다.' },
  { a: 'yeon_gaesomun', b: 'yang_manchun', kind: 'feud',
    text: '연개소문이 성주들을 순행할 때 안시성주 양만춘은 성문을 닫고 맞지 않았다. 그러나 안시성을 지킬 이는 그뿐이다.' },
  { a: 'yeon_gaesomun', b: 'go_yeonsu', kind: 'feud',
    text: '고연수는 연개소문을 두려워하면서도 섬기지 않는다. 당군이 물밀 듯이 오면 먼저 마음이 흔들린다.' },
  { a: 'yeon_namsaeng', b: 'yeon_namgeon', kind: 'feud', from: 666,
    text: '연개소문이 죽자 장남 연남생과 동생 연남건이 서로를 의심한다. 형제의 의리는 이미 곤궁하다.' },
  // 백제
  { a: 'uija', b: 'seongchung', kind: 'feud',
    text: '성충은 거듭 간언하다 옥에 갇혔다. 의자왕은 그 입을 틀어막았지만 그 눈은 여전히 두렵다.' },
  { a: 'uija', b: 'gyebaek', kind: 'grace',
    text: '계백은 왕이 아끼는 장수다. 왕의 뜻이 어디에 있든 그는 앞장선다.' },
  { a: 'gyebaek', b: 'seongchung', kind: 'pact',
    text: '계백과 성충은 오랜 벗이다. 한 사람은 칼로, 한 사람은 말로 나라를 지킨다.' },
  { a: 'gyebaek', b: 'heukchi', kind: 'rival',
    text: '계백과 흑치상지는 서로의 무예를 인정하면서도 한 길 위에 서려는 두 자루의 검이다.' },
  { a: 'uija', b: 'heukchi', kind: 'feud', from: 659,
    text: '왕은 흑치상지를 믿지 않아 가두었다가 나라가 위태해져서야 꺼내 주었다.' },
  // 당
  { a: 'taizong', b: 'li_shiji', kind: 'grace',
    text: '당태종은 이적의 수염을 잘라 자기 약에 넣었다. 이적은 목숨으로 갚기를 맹세했다.' },
  { a: 'li_shiji', b: 'xue_rengui', kind: 'grace',
    text: '안시성에서 설인귀가 흰 갑옷을 입고 먼저 뛰어들자 이적이 아뢰었다. "살린 것은 설인귀입니다."' },
  { a: 'su_dingfang', b: 'li_shiji', kind: 'rival',
    text: '소정방과 이적은 당의 두 원훈이다. 누가 먼저 공을 세우는가를 두고 서로 시기한다.' },
  // 왜
  { a: 'kogyoku', b: 'nakanooe', kind: 'pact',
    text: '고교쿠 천황과 나카노오에 황자는 모자이자 한패다.' },
  { a: 'nakanooe', b: 'fujiwara_kamatari', kind: 'sworn',
    text: '나카노오에 황자와 중신 가마타리는 마하의 자리에서 춤을 추며 뜻을 같이했다. 의형제로 맺어진 인연이다.' },
  { a: 'soga_emishi', b: 'soga_iruka', kind: 'pact',
    text: '소가 에미시와 이루카는 부자다. 소가씨의 권세를 둘이 함께 쥐고 있다.' },
  { a: 'soga_iruka', b: 'nakanooe', kind: 'feud',
    text: '이루카는 상자 황자를 죽였다. 나카노오에 황자는 그 죄를 꼭 갚으려 한다.' },
  { a: 'soga_iruka', b: 'soga_kurayamada', kind: 'feud',
    text: '쿠라야마다노 마로는 이루카가 몰래 부친 밀서를 황자에게 흘렸다.' },
  { a: 'soga_iruka', b: 'fujiwara_kamatari', kind: 'feud',
    text: '가마타리는 이루카의 주살을 꾀한다. 이루카는 그 눈빛을 흘겨본다.' },
];
