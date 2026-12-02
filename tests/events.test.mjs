import test from 'node:test';
import assert from 'node:assert/strict';
import {drawEvent,isUnfinishedEvent,isVoidedScore,pickLimitUpPlayer,limitUpEventId} from '../events.mjs';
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
  assert.equal(eventCards.length,11);
  assert.equal(drawEvent(eventCards,fixedRandom(0.20)),null);
  for (const [index,card] of eventCards.entries()) {
    assert.deepEqual(drawEvent(eventCards,fixedRandom(0.1999,(index+0.5)/eventCards.length)),seal(card.id));
  }
  assert.deepEqual(drawEvent([eventCards[0]],fixedRandom(0.1999,0)),half('sealed'));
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

test('金色33來遲在翻牌後按四、五人總榜加 2 分，並列占到第 3 名則平分',()=>{
  const four = record('four',[4,3,2,1],{event:seal('late-third')});
  assert.equal(totals([four]).protein,2);
  four.event.status='done';
  assert.equal(totals([four]).protein,4);
  const five = record('five',[5,3.5,3.5,2,1],{event:seal('late-third','done')});
  const {eventBonusesByRound}=settleDay([five],date);
  assert.deepEqual(eventBonusesByRound.get('five').map(({id,bonus})=>[id,bonus]),[['trade',1],['protein',1]]);
  assert.deepEqual(totals([five]),{duck:5,trade:4.5,protein:4.5,bun:2,granny:1});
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

test('漲停只從總榜最後一名抽選，並列的每一人都有機會',()=>{
  const ranking=[{id:'duck',total:5},{id:'bun',total:2},{id:'granny',total:2}];
  assert.equal(pickLimitUpPlayer(ranking,fixedRandom(0.49)),'bun');
  assert.equal(pickLimitUpPlayer(ranking,fixedRandom(0.5)),'granny');
  assert.equal(pickLimitUpPlayer(ranking.slice(0,2),()=>assert.fail('單獨墊底不必抽選')),'bun');
  assert.equal(pickLimitUpPlayer([]),null);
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
