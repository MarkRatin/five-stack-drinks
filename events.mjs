export const eventChance = 0.2;
export const limitUpEventId = 'event-limit-up';
export const waterGhostEventId = 'event-water-ghost';
export const limitUpTurns = 3;
export const limitUpMultiplier = 1.5;

export const workflowReversals = [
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
    description: '作廢這筆計分卡。用同一場戰績重抽計分卡和反轉，再補回原本這一筆。',
    punch: '剛剛那張作廢。換一張，重來！',
    pointsNote: '四人局、五人局皆適用。作廢的牌在本場仍算抽過，補回原筆後才完成這次計分。'
  }
];

export const boardEvents = [
  {
    id: 'event-half-totals',
    name: '校正回歸',
    description: '當日總榜所有人的目前總分減半，包含本局沒上場但當日已入榜的人。',
    punch: '今天的努力都算數，先算一半。',
    pointsNote: '保留折半後的小數。之後新入帳的分數照原值加入。'
  },
  {
    id: limitUpEventId,
    name: '連三天漲停',
    description: '鎖定當日總榜最後一名。接下來三筆有他參與的新計分，當局分數各加 50%。',
    punch: '今天跌到谷底，接下來三筆直接鎖漲停。',
    pointsNote: '同場加算與加賽各算一筆，可跨日使用。並列墊底隨機選一人。再抽中同一人就多三筆，每筆加成仍為 50%。'
  },
  {
    id: waterGhostEventId,
    name: '水鬼卡',
    description: '本筆計分入帳後，將當日總榜最後一名和倒數第二名的累積分數對調。',
    punch: '我都沉底了，上面那位下來陪我。',
    pointsNote: '四人局、五人局都看完整當日總榜。以榜上最下面兩列為準，兩人同分時分數照舊。'
  }
];

export function drawEvent(pool, random = Math.random) {
  if (!pool.length || random() >= eventChance) return null;
  const {id,effectVersion} = pool[Math.floor(random()*pool.length)];
  return {id,status:'sealed',...(effectVersion ? {effectVersion} : {})};
}

export const pendingWorkflow = round => round?.workflows?.find(item=>item.status==='pending')
  ?? (round?.event?.status==='pending' ? round.event : null);
export const isVoidedScore = round => pendingWorkflow(round)?.id==='event-void-score';
export const isUnfinishedEvent = round => round.saved && (round.event?.status==='sealed' || Boolean(pendingWorkflow(round)));

export function pickLimitUpPlayer(ranking, random = Math.random) {
  const last = ranking.at(-1);
  if (!last) return null;
  const tied = ranking.filter(player=>player.total===last.total);
  return tied.length === 1 ? last.id : tied[Math.floor(random()*tied.length)].id;
}
