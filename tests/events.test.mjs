import test from 'node:test';
import assert from 'node:assert/strict';
import {drawEvent,isUnfinishedEvent,isVoidedScore,pickLimitUpPlayer,pickLimitUpPlayers,limitUpEventId,waterGhostEventId} from '../events.mjs';
import {fmtTotal,players,eventCards,settleDay,limitUpLedger} from '../rules.mjs';

const date = '2026-12-01';
const ids = players.map(player=>player.id);
const seal = (id,status='sealed')=>({id,status});
const half = status=>seal('event-half-totals',status);
const fixedRandom = (...values)=>()=>values.shift();
function record(id,points,options={}) {
  return {id,saved:true,match:{date},results:points.map((final,i)=>({id:ids[i],final})),...options};
}
function totals(rounds) {
  return Object.fromEntries(settleDay(rounds,date).totals.map(({id,total})=>[id,total]));
}

test('金色事件固定 20%，總榜牌與漲停均可抽中',()=>{
  assert.equal(eventCards.length,10);
  assert.ok(!eventCards.some(({id})=>['first-loser','match-first-loser','late-third','match-late-third'].includes(id)));
  assert.equal(drawEvent(eventCards,fixedRandom(0.20)),null);
  for (const [index,card] of eventCards.entries()) {
    const expected=seal(card.id);
    if (card.effectVersion) expected.effectVersion=card.effectVersion;
    assert.deepEqual(drawEvent(eventCards,fixedRandom(0.1999,(index+0.5)/eventCards.length)),expected);
  }
  assert.deepEqual(drawEvent([eventCards[0]],fixedRandom(0.1999,0)),half('sealed'));
});

test('舊金色第二名是頭號輸家：已抽到的紀錄仍按當日總榜扣分',()=>{
  const prior=record('prior',[20,0,15,0,0]);
  const current=record('current',[5,4,3,2,1],{event:seal('first-loser')});
  assert.deepEqual(totals([prior,current]),{duck:25,protein:18,trade:4,bun:2,granny:1});
  current.event.status='done';
  assert.deepEqual(totals(JSON.parse(JSON.stringify([prior,current]))),{duck:25,protein:15,trade:4,bun:2,granny:1});
});

test('校正回歸只在翻牌後對整張榜折半，保留小數與本場缺席者',()=>{
  const early = record('early',[3,1,2,0,-3]);
  const four = record('four',[4,3,1.5,1.5],{event:half('sealed')});
  assert.deepEqual(totals([early,four]),{duck:7,trade:4,protein:3.5,bun:1.5,granny:-3});
  four.event.status='done';
  assert.deepEqual(totals([early,four]),{duck:3.5,trade:2,protein:1.75,bun:0.75,granny:-1.5});
  assert.deepEqual(settleDay([early,four],date).eventChangesByRound.get('four').at(-1),{
    id:'granny',name:players[4].name,before:-3,after:-1.5
  });
  assert.equal(fmtTotal(0.125),'0.125');
});

test('總榜按順序處理多次折半與後續得分，重整重算不會重複折半',()=>{
  const first = record('first',[5,4,3,2,1],{event:half('done')});
  const unrelated = record('other-date',[10,10,10,10,10],{match:{date:'2026-12-02'}});
  const second = record('second',[1,2,3,4,5],{event:half('done')});
  const later = record('later',[1,1,1,1,1]);
  const rounds = [first,unrelated,second,later];
  const expected = {duck:2.75,trade:3,protein:3.25,bun:3.5,granny:3.75};
  assert.deepEqual(totals(rounds),expected);
  assert.deepEqual(totals(JSON.parse(JSON.stringify(rounds))),expected);
  assert.deepEqual(totals(rounds),expected);
});

test('水鬼卡翻開後交換本筆入帳後的榜尾兩人，包含本局缺席者',()=>{
  const prior = record('prior',[8,6,4,1,-2]);
  const round = record('four',[4,3,2,1],{event:seal(waterGhostEventId)});
  assert.deepEqual(totals([prior,round]),{duck:12,trade:9,protein:6,bun:2,granny:-2});
  round.event.status='done';
  const settled = settleDay([prior,round],date);
  assert.deepEqual(settled.eventChangesByRound.get('four'),[
    {id:'granny',name:players[4].name,before:-2,after:2},
    {id:'bun',name:players[3].name,before:2,after:-2}
  ]);
  assert.deepEqual(totals([prior,round]),{duck:12,trade:9,protein:6,granny:2,bun:-2});
  const future = record('later',[1,1,1,1,1]);
  const reloaded = JSON.parse(JSON.stringify([prior,round,future]));
  assert.deepEqual(totals(reloaded),{duck:13,trade:10,protein:7,granny:3,bun:-1});
});

test('舊版水鬼卡重算時沿用榜上排列的交換規則',()=>{
  const event = seal(waterGhostEventId,'done');
  const tiedLast = record('tied-last',[5,4,3,2,2],{event});
  assert.deepEqual(totals([tiedLast]),{duck:5,trade:4,protein:3,bun:2,granny:2});
  assert.deepEqual(settleDay([tiedLast],date).eventChangesByRound.get('tied-last'),[]);
  const tiedSecondLast = record('tied-second-last',[5,4,2.5,2.5,1],{event});
  assert.deepEqual(totals([tiedSecondLast]),{duck:5,trade:4,protein:2.5,granny:2.5,bun:1});
});

test('新版水鬼卡交換兩組不同的榜尾分數，並列者一起交換',()=>{
  const card=eventCards.find(({id})=>id===waterGhostEventId);
  const event=drawEvent([card],fixedRandom(0,0));
  const above=record('above',[11,10,6,6,1],{event});
  assert.deepEqual(totals([above]),{duck:11,trade:10,protein:6,bun:6,granny:1});
  event.status='done';
  assert.deepEqual(totals([above]),{duck:11,trade:10,granny:6,protein:1,bun:1});
  assert.deepEqual(settleDay([above],date).eventChangesByRound.get('above').map(({before,after})=>[before,after]),
    [[1,6],[6,1],[6,1]]);
  const both=record('both',[11,6,6,1,1],{event});
  assert.deepEqual(totals([both]),{duck:11,bun:6,granny:6,trade:1,protein:1});
  const four=record('four',[11,6,1,1],{event});
  assert.deepEqual(totals(JSON.parse(JSON.stringify([four]))),{duck:11,protein:6,bun:6,trade:1});
  const allTied=record('all-tied',[3,3,3,3],{event});
  assert.deepEqual(settleDay([allTied],date).eventChangesByRound.get('all-tied'),[]);
});

test('舊金色33來遲在翻牌後按四、五人總榜加 2 分，並列占到第 3 名則平分',()=>{
  const four = record('four',[4,3,2,1],{event:seal('late-third')});
  assert.equal(totals([four]).protein,2);
  four.event.status='done';
  assert.equal(totals([four]).protein,4);
  const five = record('five',[5,3.5,3.5,2,1],{event:seal('late-third','done')});
  const {eventBonusesByRound}=settleDay([five],date);
  assert.deepEqual(eventBonusesByRound.get('five').map(({id,bonus})=>[id,bonus]),[['trade',1],['protein',1]]);
  assert.deepEqual(totals([five]),{duck:5,trade:4.5,protein:4.5,bun:2,granny:1});
});

test('新版大翻盤按當日榜尾加 5、3 分，四人、五人與並列都適用',()=>{
  const card=eventCards.find(card=>card.id==='big-comeback');
  const event=drawEvent([card],fixedRandom(0,0));
  const four=record('four',[10,8,6,4],{event});
  assert.deepEqual(totals([four]),{duck:10,trade:8,protein:6,bun:4});
  event.status='done';
  assert.deepEqual(totals([four]),{duck:10,trade:8,protein:9,bun:9});
  const five=record('five',[12,10,8,6,4],{event});
  assert.deepEqual(settleDay([five],date).eventBonusesByRound.get('five').map(({id,bonus})=>[id,bonus]),
    [['bun',3],['granny',5]]);
  const tie=record('tie',[12,10,8,4,4],{event});
  assert.deepEqual(settleDay([tie],date).eventBonusesByRound.get('tie').map(({id,bonus})=>[id,bonus]),
    [['bun',4],['granny',4]]);
  const legacy=record('legacy',[12,10,8,6,4],{event:seal(card.id,'done')});
  assert.deepEqual(totals([legacy]),{duck:12,trade:10,protein:8,bun:8,granny:7});
});

test('新版指定隊友牌只將目標入帳後的總分乘 1.2，保留小數與歷史版本',()=>{
  for (const {id,name} of players) {
    const card=eventCards.find(card=>card.id===`player-bonus-${id}`);
    const event=drawEvent([card],fixedRandom(0,0));
    const prior=record('prior',[3,3,3,3,3]);
    const current=record('current',[3,3,3,3,3],{event});
    assert.equal(totals([prior,current])[id],6);
    event.status='done';
    const reloaded=JSON.parse(JSON.stringify([prior,current]));
    assert.deepEqual(settleDay(reloaded,date).eventChangesByRound.get('current'),[{id,name,before:6,after:7.2}]);
    assert.deepEqual(totals(reloaded),Object.fromEntries(ids.map(player=>[player,player===id?7.2:6])));
    current.event=seal(card.id,'done');
    assert.equal(totals([prior,current])[id],9);
  }
  const card=eventCards.find(card=>card.id==='player-bonus-duck');
  const event={...drawEvent([card],fixedRandom(0,0)),status:'done'};
  assert.equal(totals([record('negative',[-2.5,3,2,1,0],{event})]).duck,-3);
  assert.equal(totals([record('zero',[0,3,2,1,0],{event})]).duck,0);
});

test('作廢暫時排除原筆與反轉，補回後只納入替換後的分數',()=>{
  const first=record('first',[4,3,2,1]);
  const draft=record('draft',[4,3,2,1],{matchId:first.id,reversalId:'late-third',event:seal('event-void-score')});
  assert.equal(isUnfinishedEvent(draft),true);
  assert.equal(isVoidedScore(draft),false);
  assert.deepEqual(totals([first,draft]),{duck:8,trade:6,protein:6,bun:2});
  draft.event.status='pending';
  assert.equal(isVoidedScore(draft),true);
  assert.deepEqual(totals([first,draft]),totals([first]));
  assert.equal(settleDay([first,draft],date).bonusesByRound.has(draft.id),false);
  const replaced={...draft,reversalId:null,results:record('replacement',[1,2,3,4]).results,event:{...draft.event,status:'done'}};
  assert.equal(isUnfinishedEvent(replaced),false);
  assert.deepEqual(totals([first,replaced]),{duck:5,trade:5,protein:5,bun:5});
});

const limitUp = (playerId,status='done')=>({...seal(limitUpEventId,status),playerId});

test('舊版漲停從並列最低分玩家中抽選一人',()=>{
  const ranking=[{id:'duck',total:5},{id:'bun',total:2},{id:'granny',total:2}];
  assert.equal(pickLimitUpPlayer(ranking,fixedRandom(0.49)),'bun');
  assert.equal(pickLimitUpPlayer(ranking,fixedRandom(0.5)),'granny');
  assert.equal(pickLimitUpPlayer(ranking.slice(0,2),()=>assert.fail('單獨墊底不必抽選')),'bun');
  assert.equal(pickLimitUpPlayer([]),null);
});

test('新版漲停將額度給翻牌當下所有最低分玩家，按個人參與的計分扣除',()=>{
  const card=eventCards.find(({id})=>id===limitUpEventId);
  const event=drawEvent([card],fixedRandom(0,0));
  const opening=record('opening',[11,10,6,2,2],{event});
  event.playerIds=pickLimitUpPlayers(settleDay([opening],date).totals);
  assert.deepEqual(event.playerIds,['bun','granny']);
  assert.deepEqual(pickLimitUpPlayers([]),[]);
  assert.deepEqual(pickLimitUpPlayers(settleDay([record('tie',[3,3,3,3])],date).totals),ids.slice(0,4));
  assert.equal(limitUpLedger([opening]).remaining.size,0);
  event.status='done';
  const four=record('four',[5,4,3,2]);
  const tomorrow=record('tomorrow',[5,4,3,4,6],{match:{date:'2026-12-02'}});
  const ledger=limitUpLedger(JSON.parse(JSON.stringify([opening,four,tomorrow])));
  assert.deepEqual([...ledger.remaining],[['bun',1],['granny',2]]);
  assert.deepEqual(ledger.bonusesByRound.get('four').map(({id,after})=>[id,after]),[['bun',3]]);
  assert.deepEqual(ledger.bonusesByRound.get('tomorrow').map(({id,after})=>[id,after]),[['bun',6],['granny',9]]);
});

test('漲停只加成鎖定玩家後續三筆，可同局加算或跨日，缺席保留額度',()=>{
  const sealed=record('opening',[5,4,3,2,1],{event:limitUp('granny','sealed')});
  const award={...sealed,event:limitUp('granny')};
  const absent=record('absent',[4,3,2,1]);
  const one=record('one',[5,4,3,2,4],{matchId:award.id});
  const two=record('two',[5,4,3,2,2],{matchId:award.id});
  const tomorrow='2026-12-02';
  const three=record('three',[5,4,3,2,3],{match:{date:tomorrow}});
  const four=record('four',[5,4,3,2,6],{match:{date:tomorrow}});
  assert.equal(limitUpLedger([sealed,one]).bonusesByRound.size,0);
  assert.equal(limitUpLedger([award,absent]).remaining.get('granny'),3);
  const rounds=[award,absent,one,two,three,four];
  const replay=settleDay(JSON.parse(JSON.stringify(rounds)),tomorrow);
  assert.deepEqual([...replay.limitUp.bonusesByRound].map(([key,[item]])=>[key,item.before,item.after,item.remaining]),
    [['one',4,6,2],['two',2,3,1],['three',3,4.5,0]]);
  assert.equal(replay.totals.find(row=>row.id==='granny').total,10.5);
  assert.equal(totals(rounds).granny,10);
});

test('作廢暫時保留漲停額度，補回原筆後按反轉後分數重算，仍只用一筆',()=>{
  const award=record('award',[5,4,3,2,1],{event:limitUp('granny')});
  const draft=record('draft',[5,4,3,2,1],{event:seal('event-void-score','pending')});
  const replaced=record('draft',[10,8,6,4,2],{event:seal('event-void-score','done')});
  assert.equal(limitUpLedger([award,draft]).remaining.get('granny'),3);
  assert.equal(totals([award,draft]).granny,1);
  const restored=settleDay([award,replaced],date);
  assert.equal(restored.limitUp.remaining.get('granny'),2);
  assert.equal(restored.limitUp.bonusesByRound.get('draft')[0].after,3);
  assert.equal(restored.totals.find(row=>row.id==='granny').total,4);
});

test('漲停先加當局分數，總榜反轉與校正回歸按加成後的總榜計算',()=>{
  const award=record('award',[10,5,4,3,1],{event:limitUp('granny')});
  const next=record('next',[3,2,3,1,4],{reversalId:'late-third',event:half('done')});
  const result=settleDay([award,next],date);
  assert.deepEqual(result.bonusesByRound.get('next').map(({id,bonus})=>[id,bonus]),[['trade',2/3],['protein',2/3],['granny',2/3]]);
  assert.equal(result.totals.find(row=>row.id==='granny').total,3.83333334);
});

test('同一人再抽中漲停，多三筆額度，每筆只乘一次 1.5',()=>{
  const award=record('award',[5,4,3,2,1],{event:limitUp('granny')});
  const second=record('second',[5,4,3,2,2],{event:limitUp('granny')});
  const ledger=limitUpLedger([award,second]);
  assert.equal(ledger.remaining.get('granny'),5);
  assert.equal(ledger.bonusesByRound.get('second')[0].after,3);
});


test('紫色作廢期間跳過總榜和加成，補回原筆後只計一次',()=>{
  const prior=record('prior',[5,4,3,2,1]);
  const round=record('new',[4,3,2,1],{workflows:[seal('event-void-score','pending')]});
  assert.equal(isUnfinishedEvent(round),true);
  assert.equal(isVoidedScore(round),true);
  assert.deepEqual(totals([prior,round]),totals([prior]));
  round.workflows[0].status='done';
  round.results=record('replacement',[1,2,3,4]).results;
  assert.equal(isUnfinishedEvent(round),false);
  assert.deepEqual(totals([prior,round]),{duck:6,trade:6,protein:6,bun:6,granny:1});
});
