import test from 'node:test';
import assert from 'node:assert/strict';
import {drawEvent,isUnfinishedEvent,isVoidedScore} from '../events.mjs';
import {fmtTotal,players,reversals,settleDay} from '../rules.mjs';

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

test('金色事件固定 20%，三張等機率，計分牌耗盡後仍可抽折半',()=>{
  assert.equal(drawEvent(true,fixedRandom(0.20)),null);
  for (const [value,id] of [[0,'event-extra-score'],[0.45,'event-void-score'],[0.85,'event-half-totals']]) {
    assert.deepEqual(drawEvent(true,fixedRandom(0.1999,value)),seal(id));
  }
  assert.deepEqual(drawEvent(false,fixedRandom(0.1999,0)),half('sealed'));
  assert.equal(drawEvent(false,fixedRandom(0.20)),null);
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

test('33來遲適用四、五人，並列占到第 3 名平分，先加分再折半',()=>{
  const reversal=reversals.find(card=>card.id==='late-third');
  assert(reversal);
  const four = record('four',[4,3,2,1],{reversalId:reversal.id,event:half('done')});
  assert.deepEqual(totals([four]),{duck:2,trade:1.5,protein:2,bun:0.5});
  const five = record('five',[5,3.5,3.5,2,1],{reversalSnapshot:reversal});
  const {bonusesByRound}=settleDay([five],date);
  assert.deepEqual(bonusesByRound.get('five').map(({id,bonus})=>[id,bonus]),[['trade',1],['protein',1]]);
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
