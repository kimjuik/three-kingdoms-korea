// 가문·파벌. 나라마다 몇 개의 가문이 있고 저마다 조정에서의 영향력(관등·태수 자리로 잰 몫)과 신뢰(임금을 얼마나 따르는가)가 있다 (engine/houses.js).
//   match  장수의 출신(origin)에 이 글자가 들어 있으면 그 가문이다. 먼저 적은 가문이 먼저이다
//   bone   신라의 골품으로 가리는 가문
//   royal  임금은 이 가문에 속한다
//   lowBone / highBone  신라에서 골품 국책(완화·엄수)으로 신뢰가 오르거나 내려가는 가문
// 그 어느 가문에도 들지 않는 장수는 _rest(그 밖)로 간다.
export const HOUSES = {
  goguryeo: {
    yeon: { name: '연씨 문중', hanja: '淵', match: ['연씨'],
      desc: '연개소문을 필두로 대막리지 자리를 차지한 집안. 왕을 대신해 나라를 움직인다.' },
    go: { name: '왕족 고씨', hanja: '高', match: ['고씨', '왕족'], royal: true,
      desc: '주몽의 핏줄. 왕과 왕족이다. 연씨에게 실권을 내주었으나 이름만은 나라의 임금이다.' },
    _rest: { name: '지방 장수·호족', hanja: '將',
      desc: '성주·장수·말갈 추장·승려처럼 조정의 가문에 속하지 않은 이들이다. 안시성주 양만춘도 여기 있다.' },
  },
  baekje: {
    buyeo: { name: '왕족 부여씨', hanja: '扶餘', match: ['부여씨'], royal: true,
      desc: '백제의 왕실. 왕의 아들들이 요직을 맡는다.' },
    daesung: { name: '대성팔씨', hanja: '八', match: ['대성팔씨', '계백의 친족'],
      desc: '사(沙)·연(燕)·협(協)·해(解)·진(眞)·국(國)·목(木)·임(苧)의 여덟 집안. 왕실과 혼인하며 벼슬을 독점한 귀족이다.' },
    heukchi: { name: '흑치씨 문중', hanja: '黑', match: ['흑치씨'],
      desc: '서쪽 변경의 무인 집안. 무예는 뛰어나나 중앙의 귀족은 그들을 낮추어 본다.' },
    _rest: { name: '관료·승려·장수', hanja: '臣',
      desc: '특정한 가문에 속하지 않은 관료와 승려, 장수들이다.' },
  },
  silla: {
    seonggol: { name: '성골 왕실', hanja: '聖', bone: ['seonggol'], royal: true, highBone: true,
      desc: '왕비와 왕이 나오는 가장 높은 골품. 그 수가 얇아져 간다.' },
    gaya: { name: '가야 왕실 후예', hanja: '伽倻', match: ['대가야 왕실 후예'],
      desc: '김유신의 집안. 대가야의 왕손으로 신라에 귀화해 무공으로 이름을 떨쳤다.' },
    jingol_kim: { name: '진골 김씨', hanja: '金', match: ['진골 김씨', '가야계 김씨'], highBone: true,
      desc: '경주 김씨의 진골. 대신과 장군을 가장 많이 배출하는 집안이다.' },
    jingol_other: { name: '진골 박씨·설씨', hanja: '眞', match: ['진골 박씨', '진골 설씨'], highBone: true,
      desc: '박·설 씨의 진골. 김씨에 버금가는 오래된 귀족이다.' },
    low: { name: '육두품 이하', hanja: '六', bone: ['yukdupum', 'odupum', 'sadupum', 'pyeongmin'], lowBone: true,
      desc: '재주가 있어도 아찬(6등)을 넘지 못하는 신분들. 김유신의 부장 비장·임존도 여기 있다.' },
    _rest: { name: '그 밖의 신라인', hanja: '新', desc: '골품으로 가리지 않은 이들이다.' },
  },
  tang: {
    zongshi: { name: '종실·외척', hanja: '宗', match: ['종실', '황태자', '외척'], royal: true,
      desc: '이당(李唐)의 황족과 장손씨 같은 외척. 조정의 으뜸자리를 나눈다.' },
    gongsin: { name: '원훈·번장', hanja: '功', match: ['국공', '총관', '도독', '철륵족', '돌궐 왕족'],
      desc: '개국공신과 이민족 출신 장수들. 전공으로 세운 집안이라 문벌을 얕본다.' },
    hanin: { name: '한인 재상·문사', hanja: '寒', match: ['한인', '문사', '남조 귀족', '수리 관료'],
      desc: '문벌이 낮은 데서 올라온 재상과 문사들. 재주로 뜻을 편다.' },
    _rest: { name: '장안의 장군', hanja: '將',
      desc: '장안을 중심으로 한 무관들. 변방과 수군, 기술관까지 포함된다.' },
  },
  wa: {
    soga: { name: '소가씨', hanja: '蘇', match: ['소가씨'],
      desc: '에미시·이루카 부자가 대신 자리를 독점한 집안. 왕족보다 힘이 세다.' },
    ozoku: { name: '왕족', hanja: '王', match: ['왕족'], royal: true,
      desc: '천황의 일가. 소가씨의 그늘에서 왕권을 되찾으려 한다.' },
    nakatomi: { name: '중신씨(후지와라씨)', hanja: '藤', match: ['후지와라'],
      desc: '가마타리의 집안. 조정의 신관 집안에서 시작해 왕권과 손을 잡았다.' },
    _rest: { name: '지방 호족·도래인', hanja: '豪',
      desc: '아베·아즈미·기·오토모 같은 연(連)·군(君)·미야츠코(造)와 백계 도래인들이다.' },
  },
};
