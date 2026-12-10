import {isVoidedScore, boardEvents, legacyBoardEvent, workflowReversals, limitUpEventId, limitUpTargets, limitUpTurns, limitUpMultiplier, waterGhostEventId} from './events.mjs?v=daily-card-pool';

export const players = [
  { id: 'duck', name: '南山鴨霸天王', color: 'brick' },
  { id: 'trade', name: '內線交易大師', color: 'ochre' },
  { id: 'protein', name: '補充蛋白質', color: 'olive' },
  { id: 'bun', name: '踩包子', color: 'plum' },
  { id: 'granny', name: '你阿嬤卡好', color: 'slate' }
];

export const fields = {
  rating: '遊戲評分', kills: '擊殺', deaths: '死亡', assists: '助攻',
  gold: '總經濟', damage: '對英雄傷害', taken: '承受英雄傷害',
  control: '控制效果', heal: '治療量', tower: '對塔傷害'
};

export const groups = {
  overview: ['rating', 'kills', 'deaths', 'assists', 'gold'],
  stats: ['damage', 'taken'],
  team: ['control', 'heal', 'tower']
};

export const groupNames = { overview: '總覽', stats: '數據', team: '團隊' };
export const categoryNames = { skill: '實力卡', fun: '趣味卡', chaos: '混亂卡' };
export const dateInTaipei = () => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Taipei'}).format(new Date());
export const boardKey = (date, example) => example ? 'example-'+date : date;

export function restoreDailyDraws({dailyDraws = {}, rounds = [], additionalScores = {}, historyReroll}) {
  const draws = new Map(Object.entries(dailyDraws).map(([key, ids]) => [key, new Set(ids)]));
  function restore(round) {
    if (!round?.match?.date) return;
    const key = boardKey(round.match.date, round.match.example);
    if (!draws.has(key)) draws.set(key, new Set());
    const ids = draws.get(key);
    const workflows = round.workflows ?? [];
    for (const id of [round.cardId, round.rerollId, ...(round.tried ?? []),
      round.reversalId, round.reversalSnapshot?.id, round.rerollReversalId, round.event?.id,
      ...workflows.map(workflow => workflow.id)]) {
      if (id) ids.add(id);
    }
    restore(round.event?.draft);
    for (const workflow of workflows) restore(workflow.draft);
  }
  for (const round of [...rounds, ...Object.values(additionalScores), historyReroll]) restore(round);
  return Object.fromEntries([...draws].map(([key, ids]) => [key, [...ids]]));
}
const number = new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 2});
export const fmt = value => Number.isFinite(value) ? number.format(value) : '—';
const totalNumber = new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 8});
export const fmtTotal = value => totalNumber.format(value);
export const scoringVersion = 6;

export const scoringRows = match => match.rows.filter(row => !match.scoringIds || match.scoringIds.includes(row.id));

function card(id, category, name, rule, fields, unit, measure, direction = 1, punch = '', tieBreak) {
  return {id, category, name, rule, fields: fields.split(' '), unit, measure, direction, punch, tieBreak};
}
const rank = (rows, value, field) => {
  const above = rows.filter(row => row[field] > value).length;
  const equal = rows.filter(row => row[field] === value).length;
  return 1 + above + (equal - 1) / 2;
};
const share = (row, rows, field) => {
  const total = rows.reduce((sum, item) => sum + item[field], 0);
  return total > 0 ? 100 * row[field] / total : 0;
};
export function participationRate(row,match) {
  if(![row.kills,row.assists,match.teamKills].every(Number.isFinite)) return null;
  return match.teamKills>0 ? 100*(row.kills+row.assists)/match.teamKills : 0;
}
export function expectedKills(row,rows,match) {
  if(!Number.isFinite(match.teamKills)||!rows.every(item=>Number.isFinite(item.damage))) return null;
  const teamDamage=rows.reduce((sum,item)=>sum+item.damage,0);
  return teamDamage>0 && match.teamKills>0 ? match.teamKills*row.damage/teamDamage : null;
}
const legacyLastHit=card('last-hit','fun','尾刀小王子','對英雄傷害 ÷ 擊殺，越低越前。零擊殺排在最後。','damage kills','',p=>p.kills ? p.damage/p.kills : Infinity,-1,'每顆頭各自花了多少輸出？');
const roundedShare=(row,rows,field)=>{
  const total=rows.reduce((sum,item)=>sum+item[field],0);
  return total>0 ? Math.round(1000*row[field]/total)/10 : 0;
};
const balancedShare=(row,rows)=>{
  const output=share(row,rows,'damage');
  const taken=share(row,rows,'taken');
  return output+taken>0 ? (2*output*taken)/(output+taken) : 0;
};
// Retired cards are still used when reading or recalculating existing scores.
const retiredCards = [
  card('both','fun','文武雙全','2 × 輸出占比 × 承傷占比 ÷（輸出占比＋承傷占比）。數值越高越前。兩項合計為 0 時以 0 計。','damage taken','%',balancedShare,1,'能打也能扛，兩邊都要有。'),
  card('balance','fun','陰陽平衡','輸出占比與承傷占比差距最小者優先。','damage taken',' 個百分點差距',(p,r)=>Math.abs(share(p,r,'damage')-share(p,r,'taken')),-1,'把輸出和挨打的占比放上天平，誰最不偏心？'),
  card('tower-main','fun','塔才是本體','對塔傷害占比 − 對英雄傷害占比，差值越高越前。','tower damage',' 個百分點',(p,r)=>share(p,r,'tower')-share(p,r,'damage'),1,'隊友在打團，就你在打塔')
];

const mealAllowanceLimit = 180;
const mealAllowanceFields = ['gold','damage','taken','control','heal','tower'];
const compareMealAllowances = (a, b) => a<=mealAllowanceLimit && b<=mealAllowanceLimit ? b-a : a-b;

const unluckyCardId = 'unlucky-draw';
export const unluckyFields = Object.freeze(['kills', 'assists', 'tower']);
const wholeDigits = value => Math.trunc(value).toLocaleString('en-US',{useGrouping:false});
const firstDecimalDigit = value => Number(/^\d+\.(\d)\d*$/.exec(String(value))?.[1] ?? 0);
function repeatedKda({kills,deaths,assists}) {
  if (kills===deaths && deaths===assists) return 3;
  return kills===deaths || kills===assists || deaths===assists ? 2 : 1;
}
function brotherStandInDistance(player, _rows, match) {
  const participants = scoringRows(match);
  const lowestRating = Math.min(...participants.map(row => row.rating));
  if (player.rating === lowestRating) return -1; // 排在差距為 0 的其他成員之後。
  const lowestRated = participants.filter(row => row.rating === lowestRating);
  return Math.min(...lowestRated.map(row =>
    Math.abs(player.kills - row.kills) +
    Math.abs(player.deaths - row.deaths) +
    Math.abs(player.assists - row.assists)
  ));
}
export const unluckyRule = field => unluckyFields.includes(field) ? `本局比${fields[field]}最少` : '';

export const cards = [
  card('star','skill','真正的大腿','遊戲評分最高者優先。','rating','',p=>p.rating,1,'這場誰扛著全隊走？讓結算評分來認證。'),
  card('kills','skill','殺戮機器','擊殺越多越前。','kills',' 殺',p=>p.kills,1,'擊殺播報響了一整場，怎麼又是你的名字？'),
  card('damage','skill','人形砲台','對英雄傷害越高越前。','damage','',p=>p.damage,1,'對面一露頭，你就開始刷傷害數字。'),
  card('tank','skill','血肉長城','承受英雄傷害越高越前。','taken','',p=>p.taken,1,'對面的技能特效，你用血條看完了。'),
  card('assists','skill','最佳工具人','助攻越多越前。','assists',' 助攻',p=>p.assists,1,'隊友的擊殺精華裡，最常出現的配角是你。'),
  card('gold','skill','資本主義','總經濟越高越前。','gold','',p=>p.gold,1,'隊友在看戰績，你在看存款。'),
  card('tower','skill','拆遷大隊','對塔傷害越高越前。','tower','',p=>p.tower,1,'對面的塔還在，拆遷大隊就還沒下班。'),
  card('attendance','skill','無所不在','參團率最高者優先。參團率＝（擊殺＋助攻）÷ 全隊擊殺。','kills assists','%', (p,r,m)=>participationRate(p,m) ?? 0,1,'哪裡有人頭，哪裡就有你的出勤紀錄。'),
  card('live','skill','死神不要我','死亡最少者優先。','deaths',' 次',p=>p.deaths,-1,'死神一整場都在點名，你最少被叫回泉水。'),
  card('last-hit-share','fun','尾刀小王子','實際擊殺 −（全隊擊殺 × 對英雄傷害占比），差值越高越前。有擊殺者優先。','damage kills',' 顆',(p,r,m)=>{
    const expected=expectedKills(p,r,m);
    if(expected===null) return 0;
    return p.kills>0 ? p.kills-expected : -Infinity;
  },1,'按你打的傷害，這場多收了幾顆頭？'),
  card('miracle','fun','經濟奇蹟','輸出占比 − 經濟占比，差值越高越前。','damage gold',' 個百分點',(p,r)=>share(p,r,'damage')-share(p,r,'gold'),1,'領的是小資預算，打出來的是大哥傷害。'),
  card('broke','fun','沒錢也能扛','承傷占比 − 經濟占比，差值越高越前。','taken gold',' 個百分點',(p,r)=>share(p,r,'taken')-share(p,r,'gold'),1,'隊上沒給多少預算，對面倒是給足了傷害。'),
  card('budget-clinic','fun','平價診所','治療占比 − 經濟占比，差值越高越前。全隊治療量為 0 時，治療占比以 0 計。','heal gold',' 個百分點',(p,r)=>share(p,r,'heal')-share(p,r,'gold'),1,'診所預算不多，補血服務卻沒有在打折。'),
  card('teamfight-opener','fun','團戰開路','隊內控制效果占比＋隊內助攻占比，總和越高越前。全隊某項合計為 0 時，該項占比以 0 計。','control assists','%',(p,r)=>share(p,r,'control')+share(p,r,'assists'),1,'我先把人留住，接下來看你們的。'),
  card('hit-and-run','fun','打完就走','隊內對英雄傷害占比 − 隊內承傷占比，差值越高越前。全隊某項合計為 0 時，該項占比以 0 計。','damage taken',' 個百分點',(p,r)=>share(p,r,'damage')-share(p,r,'taken'),1,'傷害打完，對面回頭只看到我的背影。'),
  card('all-five-pass','fun','五科都過線','對英雄傷害、承傷、控制效果、治療、對塔傷害五項，隊內占比達 20% 各算過一科。過線科目越多越前。全隊某項合計為 0 時，該項不過線。','damage taken control heal tower',' 科',
    (p,r)=>['damage','taken','control','heal','tower'].filter(field=>share(p,r,field)>=20).length,1,'五科都及格，老師想當你也找不到理由。'),
  card('human-punching-bag','fun','人形沙包','隊內承傷占比 − 隊內對英雄傷害占比，差值越高越前。全隊某項合計為 0 時，該項占比以 0 計。','taken damage',' 個百分點',(p,r)=>share(p,r,'taken')-share(p,r,'damage'),1,'對面整場都在輸出，你整場都在簽收。'),
  card('vampire','fun','吸血鬼','對英雄傷害占比 × 治療占比，再開平方根。數值越高越前。','damage heal','%',(p,r)=>Math.sqrt(share(p,r,'damage')*share(p,r,'heal')),1,'一邊打人，一邊補血，戰績表上兩邊都要有。'),
  card('one-cut','fun','廉價勞工','助攻減擊殺，差值越大越前。','assists kills','',p=>p.assists-p.kills,1,'團戰出勤全勤，人頭獎金都發給別人。'),
  card('survival','fun','極限求生','（擊殺＋助攻）÷（死亡＋1），數值越高越前。','kills assists deaths',' 次',p=>(p.kills+p.assists)/(p.deaths+1),1,'團戰要有你的份，陣亡名單能少一筆是一筆。'),
  card('all-damage','fun','傷害都我打','對英雄傷害 ÷（擊殺＋1），數值越高越前。','kills damage','',p=>p.damage/(p.kills+1),1,'傷害打滿，頭都沒了。'),
  card('charity','chaos','慈善事業家','死亡最多者優先。','deaths',' 次',p=>p.deaths,1,'對面的經濟，有一部分是你贊助的。'),
  card('poor','fun','窮得只剩技術','（輸出占比＋承傷占比＋治療占比）÷ 3 − 經濟占比，差值越高越前。全隊某項數值為 0 時，該項占比以 0 計。','damage taken heal gold',' 個百分點',(p,r)=>(share(p,r,'damage')+share(p,r,'taken')+share(p,r,'heal'))/3-share(p,r,'gold'),1,'經濟不多，輸出、承傷和治療還是努力貢獻。'),
  card('destiny','chaos','命中注定','死亡次數最接近 3 的人優先。','deaths',' 次差距',p=>Math.abs(p.deaths-3),-1,'死神的幸運數字是 3，少死或多死都差一點。'),
  card('mean','chaos','中庸之道','輸出占比最接近 20% 的人優先。','damage',' 個百分點差距',(p,r)=>Math.abs(share(p,r,'damage')-20),-1,'全隊輸出切五份，誰打得最剛好？'),
  card('one-for-zero','fun','一換零公司','死亡 − 擊殺，差值越大越前。','deaths kills',' 次',p=>p.deaths-p.kills,1,'每次說要換一個，回泉水的都是你。'),
  card('tourist','chaos','觀光客','戰績上的參團率越低越前。','kills assists','%',(p,r,m)=>participationRate(p,m) ?? 0,-1,'「有啊，我有到。」相簿裡全是風景照。'),
  card('gear-display','fun','裝備展示間','經濟占比 − 對塔傷害占比，差值越大越前。','gold tower',' 個百分點',(p,r)=>share(p,r,'gold')-share(p,r,'tower'),1,'裝備出了一整套，對面的塔還在原地。'),
  card('leaky-health','fun','血條漏水','死亡占比 − 承傷占比，差值越大越前。全隊零死亡時同分。','deaths taken',' 個百分點',(p,r)=>r.some(row=>row.deaths>0)?share(p,r,'deaths')-share(p,r,'taken'):0,1,'全隊挨打有份，回泉水怎麼特別有你的份？'),
  card('receipt-lottery','chaos','發票對獎','總經濟末兩碼越接近 88 越前。','gold',' 點差距',p=>Math.abs(p.gold%100-88),-1,'你最接近中獎的一次'),
  card('meal-allowance','chaos','誤餐費180','經濟、輸出、承傷、控場、治療、對塔六項隊內占比，加上參團率。合計不超過 180% 者優先，越接近 180% 越前。超過 180% 的人排在後面，超得越少越前。','kills assists '+mealAllowanceFields.join(' '),'%',
    (p,rows,match)=>mealAllowanceFields.reduce((sum,field)=>sum+share(p,rows,field),participationRate(p,match) ?? 0),
    compareMealAllowances,'蘇總最多就給180，不能再更高了'),
  card('clock-out','fun','誰最接近30歲？','擊殺、死亡和助攻的總和越接近 30 越前。','kills deaths assists',' 次差距',p=>Math.abs(p.kills+p.deaths+p.assists-30),-1,'生日不用填，這場的 KDA 幫你報年齡。'),
  card('two-for-one','fun','傷敵1000自損1000','擊殺和死亡的差距越小越前。差距相同者並列。','kills deaths',' 次差距',p=>Math.abs(p.kills-p.deaths),-1,'拿一顆頭，還一顆頭。'),
  card('operator-zero','chaos','客服請按 0','控制效果、治療量、對塔傷害三欄中，數字 0 越多越前。','control heal tower',' 個零',
    p=>[p.control,p.heal,p.tower].filter(value=>value===0).length,1,'您撥打的三項服務，有兩項無人接聽。'),
  card('too-long','chaos','戰績太長不看','擊殺、死亡、助攻的數字總位數越少越前。每個 0 算一位，斜線不算。','kills deaths assists',' 位數',
    p=>String(p.kills).length+String(p.deaths).length+String(p.assists).length,-1,'請用一句話交代這局。你連戰績都寫得好精簡。'),
  card('roll-call','chaos','老師點名','隨機點一位計分玩家當第一名。依戰績從上往下排，到底接回最上面，跳過非計分玩家。','rating',' 順位',
    (p,rows,match,start)=>{
      const seats=scoringRows(match);
      return (seats.indexOf(p)-start%seats.length+seats.length)%seats.length+1;
    },-1,'老師只看座位表。剛剛那波五殺，下課再講。'),
  card('imperial-nine-five','chaos','95至尊','數對英雄傷害與承受英雄傷害原始整數中出現的 9 和 5。每個算 1，合計越高越前。','damage taken',' 個',
    p=>(wholeDigits(p.damage)+wholeDigits(p.taken)).match(/[95]/g)?.length ?? 0,1,'戰績上這麼多九跟五，叫我一聲陛下不過分吧？'),
  card('copy-paste','chaos','複製貼上','三欄擊殺、死亡、助攻相同得 3，兩欄相同得 2，三欄各異得 1。數字越高越前。','kills deaths assists',' 欄',
    repeatedKda,1,'這三欄是你填的，還是你複製貼上的？'),
  card('rewind-ledger','chaos','倒帶查帳','把總經濟的整數倒著讀，再當作整數比較。倒讀後數字越大越前。','gold','',
    p=>Number([...wholeDigits(p.gold)].reverse().join('')),1,'收據拿反了。等等，你怎麼突然最有錢？'),
  card('decimal-revolt','chaos','小數點造反','只比遊戲評分的小數點後第一位，數字越大越前。整數的小數位算 0。','rating','',
    p=>firstDecimalDigit(p.rating),1,'評分前面那幾個字太大了，本局只看小字。'),
  card(unluckyCardId,'chaos','抽到算你倒楣','揭曉時從擊殺、助攻、對塔傷害等機率抽出一欄。抽中項目數字越小越前。',unluckyFields.join(' '),'',
    (p,rows,match,start,field)=>p[field],-1,'你最好祈禱，等等抽的不是你最擅長的那欄。'),
  card('brother-stand-in','chaos','剛剛是我弟在玩','遊戲評分最低者墊底。其餘人比較與墊底者的擊殺、死亡、助攻，三項差距相加。若多人墊底，比最接近的那份戰績。差距越大，名次越前。','rating kills deaths assists','',brotherStandInDistance,1,'你說剛剛是你弟在玩。那他怎麼連隔壁那台也有打？'),
  card('perfect-ten','chaos','十全十美','結算評分最接近 10.0 的人優先。','rating',' 分差距',p=>Math.abs(p.rating-10),-1,'評分太高也會考過頭。'),
  card('full-kda','fun','三元及第','取擊殺、死亡、助攻的最小值，這個值越高越前。','kills deaths assists','',p=>Math.min(p.kills,p.deaths,p.assists),1,'三科都得交卷，連陣亡那科都不能空白。'),
  card('overtime','fun','無薪加班','每一萬經濟換到的擊殺加助攻越多越前。','gold kills assists',' 次／萬經濟',p=>p.gold ? 10000*(p.kills+p.assists)/p.gold : 0,1,'薪水還沒發，團戰已經打完了。'),
  card('quiet','fun','默默上班','評分名次減參團率名次，差值越大越前。','rating kills assists',' 名',(p,r)=>rank(r,p.rating,'rating')-rank(r.map(o=>({joined:o.kills+o.assists})),p.kills+p.assists,'joined'),1,'團戰幾乎都有你，結算評分記得你嗎？'),
  card('freeze','skill','禁止走動','控制效果越高越前。','control','',p=>p.control,1,'你們在玩傳說，對面在等角色解凍。'),
  card('doctor','skill','急診室主任','治療量越高越前。','heal','',p=>p.heal,1,'打一場，順便開了一間醫院。'),
  card('borrowed','fun','血條是借來的','承受英雄傷害 ÷（死亡＋1），越高越前。','taken deaths','',p=>p.taken/(p.deaths+1),1,'對面灌了那麼多傷害，你怎麼還活著？'),
  card('field-er','fun','戰地急診','隊內治療占比 − 隊內死亡占比 × 30%，結果越高越前。全隊零死亡時，死亡占比算 0%。','heal deaths',' 個百分點',(p,r)=>share(p,r,'heal')-share(p,r,'deaths')*0.3,1,'你是南丁格爾？')
];

// Unversioned records were drawn using these rules, including pending draws.
const previousRules = {
  miracle:{measure:(p,r)=>roundedShare(p,r,'damage')-roundedShare(p,r,'gold')},
  broke:{measure:(p,r)=>roundedShare(p,r,'taken')-roundedShare(p,r,'gold')},
  vampire:{rule:'經濟占比減輸出占比，差距越大越前。',fields:['gold','damage'],
    measure:(p,r)=>roundedShare(p,r,'gold')-roundedShare(p,r,'damage'),punch:''},
  both:{rule:'輸出占比加承傷占比，加總越高越前。',
    measure:(p,r)=>roundedShare(p,r,'damage')+roundedShare(p,r,'taken'),punch:''},
  survival:{rule:'擊殺加助攻減死亡，數值越高越前。',unit:'',measure:p=>p.kills+p.assists-p.deaths},
  'all-damage':{rule:'擊殺名次減輸出名次，差距越大越前。',unit:' 名',
    measure:(p,r)=>rank(r,p.kills,'kills')-rank(r,p.damage,'damage')},
  mean:{measure:(p,r)=>Math.abs(roundedShare(p,r,'damage')-20)},
  balance:{measure:(p,r)=>Math.abs(roundedShare(p,r,'damage')-roundedShare(p,r,'taken'))},
  'two-for-one':{rule:'擊殺和死亡的差距越小越前。',tieBreak:null},
  'tower-main':{measure:(p,r)=>roundedShare(p,r,'tower')-roundedShare(p,r,'damage')},
  'field-er':{measure:(p,r)=>Math.min(roundedShare(p,r,'heal'),roundedShare(p,r,'taken'))}
};

const version2Rules = {
  vampire:{rule:'經濟占比 −（輸出占比＋承傷占比）÷ 2。數值越高越前。',fields:['gold','damage','taken'],
    unit:' 個百分點',measure:(p,r)=>share(p,r,'gold')-(share(p,r,'damage')+share(p,r,'taken'))/2,punch:'資源都吃了，輸出和承傷交給隊友。'},
  'leaky-health':{category:'chaos',rule:'承傷占比 − 輸出占比，差值越大越前。',fields:['taken','damage'],
    measure:(p,r)=>share(p,r,'taken')-share(p,r,'damage'),punch:'血條一直扣，退回去的傷害倒是很客氣。'},
  balance:{category:'chaos'},
  'one-for-zero':{category:'chaos'},
  'gear-display':{category:'chaos'},
  'clock-out':{category:'chaos'},
  'perfect-ten':{category:'fun'},
  freeze:{category:'fun'},
  doctor:{category:'fun'}
};

const version3Rules = {
  'field-er':{rule:'治療占比和承傷占比取較低的一項。例：治療 30%、承傷 10%，得 10%。數字越高越前。',
    fields:['heal','taken'],unit:'%',measure:(p,r)=>Math.min(share(p,r,'heal'),share(p,r,'taken')),punch:'比誰一邊扛得住，一邊還有餘力救人。'}
};

const version4Rules = {
  poor:{category:'chaos',rule:'總經濟最低者優先。',fields:['gold'],unit:'',measure:p=>p.gold,direction:-1,punch:'打開裝備商店，最富有的東西是願望清單。'}
};

const version5Rules = {
  'two-for-one':{rule:'擊殺和死亡差距越小越前。差距相同時，擊殺較多者優先。',tieBreak:p=>p.kills}
};

function findCard(id,version) {
  if(id===legacyLastHit.id) return legacyLastHit;
  const current=cards.find(item=>item.id===id) ?? retiredCards.find(item=>item.id===id);
  if(!current || version>=scoringVersion) return current;
  return {...current,...version5Rules[id],...(version<=4?version4Rules[id]:null),...(version<=3?version3Rules[id]:null),
    ...(version<=2?version2Rules[id]:null),...(version===1?previousRules[id]:null)};
}

const basePoints = [5,4,3,2,1];

// Keep the original ID and rule for saved gold events and older reversal records.
const legacyFirstLoser = {
  id: 'first-loser',
  name: '第二名是頭號輸家',
  dailyBonuses: [0,-3,0,0,0],
  description: '本局積分入帳後，當日總榜第 2 名扣 3 分。',
  punch: '差一點就是第一名，結果先收到扣分通知。',
  pointsNote: '四人局、五人局皆適用，以當時完整的總榜判定。並列者平分所占名次的扣分。'
};

const legacyLateThird = {
  id: 'late-third',
  name: '33來遲',
  dailyBonuses: [0,0,2,0,0],
  description: '本筆積分入帳後，當日總榜第 3 名加 2 分。',
  punch: '我不是遲到，我是壓軸領獎。',
  pointsNote: '四人局、五人局皆適用。共同占到第 3 名的並列者平分這 2 分。'
};
const retiredDailyCards = [legacyFirstLoser, legacyLateThird];

function playerBonusCard(playerId, name, punch) {
  const player = players.find(player => player.id === playerId);
  return {
    id: `player-bonus-${playerId}`,
    name,
    dailyEffect: {type:'player-bonus', playerId, points:3},
    description: `本局積分入帳後，${player.name}的當日總分加 3 分。`,
    punch,
    pointsNote: '四人局、五人局皆適用。指定隊友本局有計分，或先前已入當日總榜時，此牌可抽。'
  };
}

const originalReversals = [
  {id:'chosen',name:'天選之人',points:[2,4,5,3,1], description:'當局原始第 3 名拿下當局最高分。', punch:'前兩名還在比誰強，第三名已經被叫去領獎。'},
  {id:'reverse',name:'命運逆轉',points:[1,2,3,4,5], description:'當局的積分順序整張翻過來。', punch:'排行榜倒著念，原本墊底的人突然站上第一。'},
  {id:'swap',name:'首尾互換',points:[1,4,3,2,5], description:'當局第 1 名和最後一名交換分數，其他名次照原分。', punch:'第一名跟最後一名換座位，中間的人請坐好。'},
  {id:'team-double',name:'全隊加倍',points:basePoints.map(points=>points*2), description:'所有計分成員的當局基本分都乘以 2。', punch:'全隊都抽中雙倍券，這場每個人都領兩份。'},
  {
    id: 'big-comeback',
    name: '大翻盤',
    dailyBonuses: [0,0,0,2,3],
    description: '本局積分入帳後，當日總榜最後一名加 3 分，倒數第二名加 2 分。',
    punch: '總榜後段收到追分券，前排先別急著慶祝。',
    pointsNote: '四人局、五人局皆適用，以當時完整的總榜判定。並列者平分所占名次的加分。'
  },
  {
    id: 'match-first-loser',
    name: legacyFirstLoser.name,
    points: [5,1,3,2,1],
    fourPlayerPoints: [4,0,2,1],
    description: '當局原始第 2 名從這筆基本分扣 3 分。並列占到第 2 名時，該組平分這 3 分的扣分。',
    punch: legacyFirstLoser.punch
  },
  legacyFirstLoser,
  {id:'empty-promise',name:'你懂我意思？',points:[0,0,0,0,0],description:'這次所有計分成員都得 0 分。',punch:'分數開得天花亂墜，兌現的時候，支票竟然是空白的。'},
  {id:'small-comeback',name:'小翻盤',points:[5,4,3,3,3], description:'當局最後一名加 2 分，倒數第二名加 1 分。', punch:'這局後兩名有安慰獎，越後面補得越多。'},
  {
    id: 'mirror-coronation',
    name: '倒影加冕',
    description: '當局最後一名追平原第一名實拿的基本分。若末位並列，並列者都追平。',
    punch: '鏡前是小兵，鏡裡已經戴上王冠。',
    pointsNote: '無並列時，依原始名次配分。五人局 5／4／3／2／5 分。四人局 4／3／2／4 分。'
  },
  {
    id: 'leader-tax',
    name: '領先要繳稅',
    dailyEffect: {type:'limit-lead',maxLead:3},
    description: '當局積分入帳後，若總榜第一名領先第二名超過 3 分，從第一名扣掉全部超出的分數；差距在 3 分以內照原分。',
    punch: '三分以內免稅，超出的全部上繳。',
    pointsNote: '四人局、五人局皆適用，以當時完整的總榜判定。'
  },
  {
    id: 'good-deeds',
    name: '好人有好報',
    matchBonus: {field:'assists',points:2},
    description: '本局計分成員中，助攻最多的人加 2 分；並列最多者平分這 2 分。全員零助攻時照原分。',
    punch: '人頭讓給你，老天有看到。',
    pointsNote: '依本局人數發基本分。五人局 5／4／3／2／1 分。四人局 4／3／2／1 分。助攻獎勵皆為 2 分。'
  },
  {id:'even-number-pickup',name:'雙號取餐',points:[5,5,3,3,1], description:'當局原始第 2 名、第 4 名各加 1 分；並列者平分佔用名次的反轉後配分。', punch:'請 2 號、4 號取餐。1 號，你的還在做。'},
  {
    id: 'match-late-third',
    name: legacyLateThird.name,
    points: [5,4,5,2,1],
    fourPlayerPoints: [4,3,4,1],
    description: '當局原始第 3 名在這筆基本分加 2 分。並列占到第 3 名時，該組平分這 2 分。',
    punch: legacyLateThird.punch
  },
  legacyLateThird,
  playerBonusCard('trade','台北PM TEAM的艾瑞克','台北團隊核准，三分直接入帳。'),
  playerBonusCard('granny','KEN掐拿卡','瞄準了，掐住了，三分拿到了。'),
  playerBonusCard('duck','我是LEO，你可以叫我MARK','名字可以換，這三分記我帳上。'),
  playerBonusCard('protein','楊士德瑞克卡','頭盔戴好，龍幫你把三分守住。'),
  playerBonusCard('bun','蓋布瑞爾卡','這封信只有一個收件人，裡面裝了三分。')
];

export const isDailyReversal = reversal => Boolean(reversal?.dailyBonuses || reversal?.dailyEffect);

const multiplierPunches = {
  trade:'台北團隊核准，今天的業績乘以 1.2。',
  granny:'瞄準了，掐住了，今天的總分放大了。',
  duck:'名字可以換，今天的總分給我放大。',
  protein:'頭盔戴好，龍幫你把今天的分數放大。',
  bun:'這封信只有一個收件人，裡面裝了今天總分的加成。'
};

function currentDailyCard(card) {
  if (card.id==='big-comeback') {
    return {
      ...card,
      effectVersion:2,
      dailyBonuses:[0,0,0,3,5],
      description:'本筆積分入帳後，當日總榜最後一名加 5 分，倒數第二名加 3 分。'
    };
  }
  if (card.dailyEffect?.type!=='player-bonus') return card;
  const {playerId}=card.dailyEffect;
  const player=players.find(item=>item.id===playerId);
  return {
    ...card,
    effectVersion:2,
    dailyEffect:{type:'player-multiplier',playerId,multiplier:1.2},
    description:`本筆積分入帳後，${player.name}目前的當日總分乘以 1.2。`,
    punch:multiplierPunches[playerId],
    pointsNote:`${card.pointsNote} 乘算後保留小數。`
  };
}

export const reversals = [...originalReversals.filter(card=>!isDailyReversal(card)), ...workflowReversals];
export const eventCards = [...boardEvents, ...originalReversals.filter(card=>isDailyReversal(card) && !retiredDailyCards.includes(card)).map(currentDailyCard)];
export const reversalDetails = id => reversals.find(card=>card.id===id) ?? originalReversals.find(card=>card.id===id);
export function eventDetails(event) {
  const retired = retiredDailyCards.find(card=>card.id===event?.id);
  if (retired) return retired;
  const current=eventCards.find(card=>card.id===event?.id);
  // Event records saved before a rule update have no effectVersion.
  if (current?.effectVersion && !event.effectVersion) return legacyBoardEvent(event.id) ?? reversalDetails(event.id);
  return current;
}

export function eligibleReversals(hasRemainingCards) {
  return hasRemainingCards ? reversals : reversals.filter(card=>!workflowReversals.includes(card));
}

export function eligibleEvents(match, earlierRounds = []) {
  const eligiblePlayers = new Set(scoringRows(match).map(row=>row.id));
  for (const round of earlierRounds) {
    if (!round.saved || isVoidedScore(round) || round.match.date !== match.date || Boolean(round.match.example) !== Boolean(match.example)) continue;
    for (const result of recordedResults(round)) eligiblePlayers.add(result.id);
  }
  return eventCards.filter(({dailyEffect})=>!dailyEffect?.playerId || eligiblePlayers.has(dailyEffect.playerId));
}

const hasCardData = (item,match,overviewOnly=false) => item.fields.every(field =>
  (!overviewOnly || groups.overview.includes(field)) && match.rows.every(row=>Number.isFinite(row[field])));
export const eligibleCards = (match, overviewOnly = false) => cards.filter(item=>hasCardData(item,match,overviewOnly));

const choose = (array, random) => array[Math.floor(random() * array.length)];
export const pickUnluckyField = (cardId,random = Math.random) => cardId===unluckyCardId ? choose(unluckyFields,random) : undefined;
export const reversalChance = 0.5;
export const drawReversal = (random = Math.random, pool = reversals) => pool.length && random() < reversalChance ? choose(pool, random).id : null;

export function cardDetails(id,version=scoringVersion) {
  const card = findCard(id,version);
  if (!card) return null;
  const {name, category, rule, unit, punch} = card;
  return {id, name, category, rule, unit, punch};
}

const rounded = value => Number.isFinite(value) ? Math.round(value * 1e8) / 1e8 : value;
const average = (points, start, end) => points.slice(start,end).reduce((sum, value) => sum + value, 0) / (end-start);
export function settle(match, cardId, reversalId, reversalSnapshot,version=scoringVersion,rollCallStart=0,unluckyField) {
  const item = findCard(cardId,version);
  const reversal = reversalSnapshot ?? reversalDetails(reversalId);
  if (!item || !hasCardData(item,match)) return [];
  if (item.id===unluckyCardId && !unluckyFields.includes(unluckyField)) return [];
  const participants = scoringRows(match);
  if (reversal?.matchBonus && !participants.every(row=>Number.isFinite(row[reversal.matchBonus.field]))) return [];
  const points = Array.from({length:participants.length}, (_, index) => participants.length - index);
  let reversalPoints = reversal?.points;
  if (participants.length === 4 && reversal?.id) {
    const variants = {chosen:[1,3,4,2],reverse:[1,2,3,4],swap:[1,3,2,4],
      'team-double':[8,6,4,2],'empty-promise':[0,0,0,0],'small-comeback':[4,3,3,3],
      'even-number-pickup':[4,4,2,2]};
    reversalPoints = reversal.fourPlayerPoints ?? variants[reversal.id] ?? reversalPoints;
  }
  const compare = typeof item.direction==='function' ? item.direction : (a,b)=>(b-a)*item.direction;
  const results = participants.map(row=>({id:row.id,name:row.name,value:rounded(item.measure(row,match.rows,match,rollCallStart,unluckyField)),tie:item.tieBreak?.(row) ?? 0}))
    .sort((a,b)=>a.value===b.value ? b.tie-a.tie : compare(a.value,b.value));
  let start = 0;
  while (start < results.length) {
    let end = start + 1;
    while (end < results.length && results[end].value===results[start].value && results[end].tie===results[start].tie) end++;
    const base = average(points, start, end);
    const final = reversalPoints ? average(reversalPoints, start, end) : base;
    for (const entry of results.slice(start,end)) Object.assign(entry, {rank:start+1,base,final});
    start = end;
  }
  if (reversal?.id === 'mirror-coronation' && results.length) {
    const firstPlacePoints = results[0].base;
    const lastPlaceRank = results.at(-1).rank;
    for (const entry of results.slice(lastPlaceRank - 1)) {
      entry.final = firstPlacePoints;
    }
  } else if (reversal?.matchBonus && participants.length) {
    const {field,points:bonus} = reversal.matchBonus;
    const maximum = Math.max(...participants.map(row=>row[field]));
    if (maximum > 0) {
      const winners = new Set(participants.filter(row=>row[field]===maximum).map(row=>row.id));
      for (const entry of results) if (winners.has(entry.id)) entry.final=rounded(entry.final+bonus/winners.size);
    }
  }
  return results.map(({tie,...result})=>result);
}

export function recordedResults(round) {
  return round.results ?? settle(round.match, round.cardId, round.reversalId, round.reversalSnapshot, round.scoringVersion ?? 1, round.rollCallStart, round.unluckyField);
}

const rankTotals = totals => Object.values(totals)
  .map(player=>({...player,total:rounded(player.total)}))
  .sort((a,b)=>b.total-a.total);

function applyDailyReversal(round, reversal, totals) {
  if (reversal.dailyEffect?.type === 'player-bonus') {
    const {playerId,points} = reversal.dailyEffect;
    const player = totals[playerId];
    if (!player) return [];
    player.total = rounded(player.total + points);
    return [{id:player.id,name:player.name,bonus:points}];
  }

  const ranking = rankTotals(totals);
  if (reversal.dailyEffect?.type === 'limit-lead') {
    if (ranking.length < 2) return [];
    const excess = rounded(ranking[0].total-ranking[1].total-reversal.dailyEffect.maxLead);
    if (excess <= 0) return [];
    const {id,name} = ranking[0];
    totals[id].total = rounded(totals[id].total-excess);
    return [{id,name,bonus:-excess}];
  }

  const bonuses = reversal.id === 'big-comeback' && (reversal.effectVersion || round.match.scoringIds)
    ? ranking.map((_, index) => reversal.dailyBonuses.at(index-ranking.length) ?? 0)
    : reversal.dailyBonuses;
  const awards = [];
  let start = 0;
  while (start < ranking.length) {
    let end = start + 1;
    while (end < ranking.length && ranking[end].total===ranking[start].total) end++;
    const bonus = average(bonuses,start,end);
    if (bonus !== 0) {
      for (const {id,name} of ranking.slice(start,end)) {
        totals[id].total += bonus;
        awards.push({id,name,bonus});
      }
    }
    start = end;
  }
  return awards;
}

export function limitUpLedger(rounds) {
  const remaining = new Map();
  const bonusesByRound = new Map();
  for (const round of rounds) {
    if (!round.saved || isVoidedScore(round)) continue;
    const results = recordedResults(round);
    if (!results.length) continue;
    const bonuses = [];
    for (const row of results) {
      const left = remaining.get(row.id);
      if (!left) continue;
      remaining.set(row.id, left-1);
      bonuses.push({id:row.id,name:row.name,before:row.final,after:rounded(row.final*limitUpMultiplier),remaining:left-1});
    }
    if (bonuses.length) bonusesByRound.set(round.id, bonuses);

    const event = round.event;
    if (event?.id===limitUpEventId && event.status==='done') {
      for (const id of limitUpTargets(event)) {
        remaining.set(id, (remaining.get(id) ?? 0)+limitUpTurns);
      }
    }
  }
  return {remaining,bonusesByRound};
}

function swapBottomTotals(totals, groupSwap) {
  const ranking = rankTotals(totals);
  const last = ranking.at(-1);
  if (!last) return [];
  const next = groupSwap ? ranking.findLast(row=>row.total>last.total) : ranking.at(-2);
  if (!next || next.total===last.total) return [];
  const targets = groupSwap
    ? [...ranking.filter(row=>row.total===last.total),...ranking.filter(row=>row.total===next.total)]
    : [last,next];
  const lastTotal = groupSwap ? last.total : totals[last.id].total;
  const nextTotal = groupSwap ? next.total : totals[next.id].total;
  return targets.map(({id,name,total:before})=>{
    totals[id].total = before===last.total ? nextTotal : lastTotal;
    return {id,name,before,after:rounded(totals[id].total)};
  });
}

export function settleDay(rounds, date) {
  const bonusesByRound = new Map();
  const eventChangesByRound = new Map();
  const eventBonusesByRound = new Map();
  const limitUp = limitUpLedger(rounds);
  const totals = {};
  for (const round of rounds) {
    if (!round.saved || round.match.date!==date || isVoidedScore(round)) continue;
    const results = recordedResults(round);
    if (!results.length) continue;
    for (const result of results) {
      const player = players.find(item => item.id === result.id);
      if (!player) continue;
      totals[player.id] ??= {...player, total:0};
      const boosted = limitUp.bonusesByRound.get(round.id)?.find(bonus=>bonus.id===player.id);
      totals[player.id].total += boosted?.after ?? result.final;
    }

    const reversal = round.reversalSnapshot ?? reversalDetails(round.reversalId);
    if (reversal?.dailyBonuses || ['player-bonus','limit-lead'].includes(reversal?.dailyEffect?.type)) {
      bonusesByRound.set(round.id,applyDailyReversal(round,reversal,totals));
    }
    if (round.event?.status!=='done') continue;
    const event = eventDetails(round.event);
    if (event?.dailyEffect?.type==='player-multiplier') {
      const {playerId,multiplier} = event.dailyEffect;
      const player = totals[playerId];
      const changes = [];
      if (player) {
        const before = rounded(player.total);
        player.total = rounded(before*multiplier);
        changes.push({id:player.id,name:player.name,before,after:player.total});
      }
      eventChangesByRound.set(round.id,changes);
    } else if (isDailyReversal(event)) {
      eventBonusesByRound.set(round.id,applyDailyReversal(round,event,totals));
    }
    if (round.event.id==='event-half-totals') {
      const changes = Object.values(totals).map(player=>{
        const before = rounded(player.total);
        player.total = rounded(before/2);
        return {id:player.id,name:player.name,before,after:player.total};
      });
      eventChangesByRound.set(round.id,changes);
    }
    if (round.event.id===waterGhostEventId) {
      eventChangesByRound.set(round.id,swapBottomTotals(totals,Boolean(event?.effectVersion)));
    }
  }
  return {totals:rankTotals(totals),bonusesByRound,eventChangesByRound,eventBonusesByRound,limitUp};
}

export const dailyTotals = (rounds,date) => settleDay(rounds,date).totals;

const sampleHeroes = {duck:'瑟斐斯',trade:'馬洛斯',protein:'提米',bun:'蘇',granny:'伊耿士'};
export function backfillKnownHeroes(match) {
  const missing=match.rows.filter(row=>row.hero===undefined || row.hero===null);
  if(!missing.length) return false;

  const reference=sample();
  if(!match.example) {
    const sameMatch=match.date===reference.date && match.time===reference.time &&
      match.teamKills===reference.teamKills && match.rows.length===reference.rows.length &&
      reference.rows.every(expected=>{
        const row=match.rows.find(item=>item.id===expected.id);
        return row && groups.overview.every(field=>row[field]===expected[field]);
      });
    if(!sameMatch) return false;
  }

  let changed=false;
  for(const row of missing) {
    if(!Object.hasOwn(sampleHeroes,row.id)) continue;
    row.hero=sampleHeroes[row.id];
    changed=true;
  }
  return changed;
}

export function sample() {
  const stats = [
    [7.1,5,9,17,26306,148906,194144,22968,47617,235],
    [12.4,10,5,14,24322,394667,334377,4752,215413,2971],
    [8.0,4,9,25,20823,135047,233778,43230,119217,0],
    [8.9,10,6,14,29150,283305,109215,0,26875,5247],
    [4.6,8,16,12,20003,198771,210026,23496,31539,2343]
  ];
  return {date:'2026-11-25',time:'13:35',teamKills:37,side:'left',example:true,
    rows: players.map((p,i) => ({...p, hero:sampleHeroes[p.id], ...Object.fromEntries(Object.keys(fields).map((key,j)=>[key,stats[i][j]]))}))};
}

export function blankMatch() {
  return {date:dateInTaipei(),time:'',teamKills:null,side:'left',example:false,rows:players.map(p=>({...p}))};
}
