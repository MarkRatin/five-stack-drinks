export const eventChance = 0.2;

export const eventCards = [
  {
    id: 'event-extra-score',
    name: '加賽券',
    description: '用同一場戰績再抽一張計分卡，完成一筆加賽後才可登記下一局。',
    punch: '結帳先等等。這張券還能多打一回。',
    pointsNote: '加賽照常抽反轉。確認加賽入帳後，再判定一次金色事件。'
  },
  {
    id: 'event-void-score',
    name: '這局不算！',
    description: '撤回剛入帳的那一筆與它的反轉效果。用同一場戰績重抽計分卡及反轉，再補回原筆。',
    punch: '剛剛那張作廢。換一張，重來！',
    pointsNote: '作廢的牌在本場仍算抽過。補回原筆時沿用這次的事件判定。'
  },
  {
    id: 'event-half-totals',
    name: '校正回歸',
    description: '當日總榜所有人的目前總分減半，包含本局沒上場但當日已入榜的人。',
    punch: '今天的努力都算數，先算一半。',
    pointsNote: '保留折半後的小數。之後新入帳的分數照原值加入。'
  }
];

export function drawEvent(hasRemainingCards, random = Math.random) {
  if (random() >= eventChance) return null;
  const pool = hasRemainingCards ? eventCards : eventCards.filter(card=>card.id==='event-half-totals');
  return {id:pool[Math.floor(random()*pool.length)].id, status:'sealed'};
}

export const isVoidedScore = round => round.event?.id==='event-void-score' && round.event.status==='pending';
export const isUnfinishedEvent = round => round.saved && ['sealed','pending'].includes(round.event?.status);
