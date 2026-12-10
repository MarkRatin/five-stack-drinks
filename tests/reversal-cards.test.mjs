import test from 'node:test';
import assert from 'node:assert/strict';
import {drawEvent} from '../events.mjs';
import {sample, settle, settleDay, reversals, reversalDetails, recordedResults, drawReversal, eligibleReversals, eligibleEvents, eventCards, players} from '../rules.mjs';

const ids = players.map(player=>player.id);
const date = '2026-11-25';
const reversal = reversalDetails;
function match({ratings=[10,9,8,7,6], assists=[0,0,0,0,0], count=5}={}) {
  const game = sample();
  game.rows = game.rows.map((row,index)=>({...row,rating:ratings[index],assists:assists[index]}));
  if (count===4) game.scoringIds=ids.slice(0,4);
  return game;
}
const settleCard = (game,id) => settle(game,'star',id,reversal(id));
function savedRound(id, scores, card=null) {
  return {id,saved:true,match:{date},results:scores.map((final,index)=>({id:ids[index],final})),
    reversalId:card?.id ?? null,reversalSnapshot:card};
}
const totals = result => Object.fromEntries(result.totals.map(({id,total})=>[id,total]));

test('命運逆轉並列者平分倒轉後所占名次的分數',()=>{
  const five=settleCard(match({ratings:[10,9,9,7,6]}),'reverse');
  assert.deepEqual(five.map(({rank,base,final})=>[rank,base,final]),
    [[1,5,1],[2,3.5,2.5],[2,3.5,2.5],[4,2,4],[5,1,5]]);
  const four=settleCard(match({ratings:[10,10,8,7,6],count:4}),'reverse');
  assert.deepEqual(four.map(({rank,final})=>[rank,final]),[[1,1.5],[1,1.5],[3,3],[4,4]]);
  const tiedGroups=settleCard(match({ratings:[10,10,8,7,7]}),'reverse');
  assert.deepEqual(tiedGroups.map(row=>row.final),[1.5,1.5,3,4.5,4.5]);
  assert.deepEqual(settleCard(match({ratings:[7,7,7,7,7]}),'reverse').map(row=>row.final),[3,3,3,3,3]);
});

test('命運逆轉無並列時照常反轉，重新讀取也保留並列配分',()=>{
  assert.deepEqual(settleCard(match(),'reverse').map(row=>row.final),[1,2,3,4,5]);
  assert.deepEqual(settleCard(match({count:4}),'reverse').map(row=>row.final),[1,2,3,4]);
  const game=match({ratings:[10,9,9,7,6]});
  const saved={saved:true,match:game,cardId:'star',reversalId:'reverse'};
  assert.deepEqual(recordedResults(saved).map(row=>row.final),[1,2.5,2.5,4,5]);
  const snapshot=JSON.parse(JSON.stringify(reversal('reverse')));
  assert.deepEqual(recordedResults({...saved,reversalSnapshot:snapshot}).map(row=>row.final),[1,2.5,2.5,4,5]);
});

test('傷敵1000自損1000只比較擊殺死亡差距，四人和五人都允許並列',()=>{
  const game=match();
  game.rows.forEach((row,index)=>Object.assign(row,{kills:[8,2,5,1,1][index],deaths:[9,3,7,5,6][index]}));
  assert.deepEqual(settle(game,'two-for-one').slice(0,2).map(({rank,final})=>[rank,final]),[[1,4.5],[1,4.5]]);
  assert.deepEqual(settle(game,'two-for-one',null,null,5).slice(0,2).map(({rank,final})=>[rank,final]),[[1,5],[2,4]]);
  game.scoringIds=ids.slice(0,4);
  assert.deepEqual(settle(game,'two-for-one').slice(0,2).map(({rank,final})=>[rank,final]),[[1,3.5],[1,3.5]]);
});

test('雙號取餐：五人及四人的原始名次配分',()=>{
  assert.deepEqual(settleCard(match(),'even-number-pickup').map(row=>row.final),[5,5,3,3,1]);
  assert.deepEqual(settleCard(match({count:4}),'even-number-pickup').map(row=>row.final),[4,4,2,2]);
});

test('雙號取餐：並列者平分佔用名次的反轉後配分',()=>{
  const five=settleCard(match({ratings:[10,9,9,7,7]}),'even-number-pickup');
  assert.deepEqual(five.map(row=>row.final),[5,4,4,2,2]);
  const four=settleCard(match({ratings:[10,10,8,7,6],count:4}),'even-number-pickup');
  assert.deepEqual(four.map(row=>row.final),[4,4,2,2]);
});

test('第二名是頭號輸家：扣當局第 2 名 3 分，當日總榜只加結算後的分數',()=>{
  const id='match-first-loser';
  const game=match();
  const current=settleCard(game,id);
  assert.deepEqual(current.map(row=>row.final),[5,1,3,2,1]);
  assert.deepEqual(settleCard(match({count:4}),id).map(row=>row.final),[4,0,2,1]);
  const prior=savedRound('prior',[20,0,15,0,0]);
  const next={id:'next',saved:true,match:{...game,date},cardId:'star',reversalId:id,reversalSnapshot:reversal(id)};
  const result=settleDay(JSON.parse(JSON.stringify([prior,next])),date);
  assert.deepEqual(totals(result),{duck:25,protein:18,bun:2,trade:1,granny:1});
  assert.equal(result.bonusesByRound.has('next'),false);
  const oldPurple={...next,reversalId:'first-loser',reversalSnapshot:null};
  assert.deepEqual(totals(settleDay([prior,oldPurple],date)),{duck:25,protein:15,trade:4,bun:2,granny:1});
});

test('第二名是頭號輸家：並列占到第 2 名時，平分 3 分扣分並維持並列',()=>{
  const id='match-first-loser';
  const five=settleCard(match({ratings:[10,9,9,7,6]}),id);
  assert.deepEqual(five.map(({rank,base,final})=>[rank,base,final]),
    [[1,5,5],[2,3.5,2],[2,3.5,2],[4,2,2],[5,1,1]]);
  const four=settleCard(match({count:4,ratings:[10,10,8,7,6]}),id);
  assert.deepEqual(four.map(({rank,base,final})=>[rank,base,final]),
    [[1,3.5,2],[1,3.5,2],[3,2,2],[4,1,1]]);
});

test('33來遲：四人和五人局的第 3 名加 2 分，並列時平分',()=>{
  const id='match-late-third';
  assert.deepEqual(settleCard(match(),id).map(row=>row.final),[5,4,5,2,1]);
  assert.deepEqual(settleCard(match({count:4}),id).map(row=>row.final),[4,3,4,1]);
  assert.deepEqual(settleCard(match({ratings:[10,9,9,7,6]}),id).map(({rank,base,final})=>[rank,base,final]),
    [[1,5,5],[2,3.5,4.5],[2,3.5,4.5],[4,2,2],[5,1,1]]);
  assert.deepEqual(settleCard(match({count:4,ratings:[10,9,8,8,6]}),id).map(({rank,base,final})=>[rank,base,final]),
    [[1,4,4],[2,3,3],[3,1.5,2.5],[3,1.5,2.5]]);
});

test('33來遲：新反轉加給當局第 3 名，舊金牌仍加給當日總榜第 3 名',()=>{
  const id='match-late-third';
  const game=match();
  const prior=savedRound('prior',[20,0,15,0,10]);
  const next={id:'next',saved:true,match:{...game,date},cardId:'star',reversalId:id,reversalSnapshot:reversal(id)};
  const result=settleDay(JSON.parse(JSON.stringify([prior,next])),date);
  assert.deepEqual(totals(result),{duck:25,protein:20,granny:11,trade:4,bun:2});
  assert.equal(result.bonusesByRound.has('next'),false);
  const oldEvent={...next,reversalId:null,reversalSnapshot:null,event:{id:'late-third',status:'done'}};
  assert.deepEqual(totals(settleDay([prior,oldEvent],date)),{duck:25,protein:18,granny:13,trade:4,bun:2});
});

test('好人有好報：助攻最多者加 2，未參與計分者不列入',()=>{
  const five=settleCard(match({assists:[1,2,12,4,0]}),'good-deeds');
  assert.deepEqual(five.map(row=>row.final),[5,4,5,2,1]);
  const four=settleCard(match({assists:[1,10,2,3,99],count:4}),'good-deeds');
  assert.deepEqual(four.map(row=>row.final),[4,5,2,1]);
});

test('好人有好報：並列最多平分 2 分，全員零助攻不加分',()=>{
  for (const count of [4,5]) {
    for (let winners=1;winners<=count;winners++) {
      const assists=ids.map((_,index)=>index<winners?10:0);
      const tied=settleCard(match({count,assists}),'good-deeds');
      for (const [index,row] of tied.entries()) {
        const bonus=index<winners?2/winners:0;
        assert.ok(Math.abs(row.final-(count-index+bonus))<1e-7);
      }
    }
  }
  assert.deepEqual(settleCard(match(),'good-deeds').map(row=>row.final),[5,4,3,2,1]);
  const incomplete=match({assists:[1,2,3,4,5]});
  delete incomplete.rows[2].assists;
  assert.deepEqual(settleCard(incomplete,'good-deeds'),[]);
});

test('領先要繳稅：先入帳，再把超過 3 分的差距扣除',()=>{
  const before=savedRound('before',[10,8,5,4,2]);
  const current=savedRound('current',[5,2,3,1,4],reversal('leader-tax'));
  const result=settleDay([before,current],date);
  assert.deepEqual(totals(result),{[ids[0]]:13,[ids[1]]:10,[ids[2]]:8,[ids[4]]:6,[ids[3]]:5});
  assert.deepEqual(result.bonusesByRound.get('current'),[{id:ids[0],name:players[0].name,bonus:-2}]);
});

test('領先要繳稅：剛好 3 分、榜首並列及小數差距',()=>{
  for (const scores of [[10,7,5,4,3],[10,10,5,4,3]]) {
    const result=settleDay([savedRound('current',scores,reversal('leader-tax'))],date);
    assert.deepEqual(result.bonusesByRound.get('current'),[]);
    assert.equal(totals(result)[ids[0]],10);
  }
  const result=settleDay([savedRound('current',[10.5,7,5,4,3],reversal('leader-tax'))],date);
  assert.equal(totals(result)[ids[0]],10);
  assert.equal(result.bonusesByRound.get('current')[0].bonus,-0.5);
});

test('領先要繳稅：四人場也檢查不在本局計分的當日榜首',()=>{
  const before=savedRound('before',[0,0,0,0,12]);
  const current=savedRound('current',[4,3,2,1],reversal('leader-tax'));
  const result=settleDay([before,current],date);
  assert.equal(totals(result)[ids[4]],7);
  assert.deepEqual(result.bonusesByRound.get('current'),[{id:ids[4],name:players[4].name,bonus:-5}]);
});

test('反轉快照經序列化後仍可重算，舊反轉牌的配分不變',()=>{
  const game=match({assists:[1,2,3,9,0]});
  const snapshot=JSON.parse(JSON.stringify(reversal('good-deeds')));
  assert.deepEqual(settle(game,'star','good-deeds',snapshot).map(row=>row.final),[5,4,3,4,1]);
  const tax=JSON.parse(JSON.stringify(reversal('leader-tax')));
  assert.equal(totals(settleDay([savedRound('saved',[10,4,3,2,1],tax)],date))[ids[0]],7);
  assert.deepEqual(settleCard(match({count:4}),'small-comeback').map(row=>row.final),[4,3,3,3]);
});

test('反轉卡觸發機率為 50%，新卡都可被抽中',()=>{
  assert.notEqual(drawReversal(()=>0.499999),null);
  assert.equal(drawReversal(()=>0.5),null);
  assert.equal(drawReversal(()=>0,[]),null);
  assert.equal(reversals.length,13);
  assert.ok(!reversals.some(card=>card.dailyEffect||card.dailyBonuses));
  assert.equal(eligibleReversals(false).length,11);
  for (const id of ['match-first-loser','match-late-third','good-deeds','even-number-pickup','event-extra-score','event-void-score']) {
    const index=reversals.findIndex(card=>card.id===id);
    let count=0;
    assert.equal(drawReversal(()=>count++===0 ? 0 : (index+0.1)/reversals.length),id);
  }
});

test('指定隊友反轉：只給固定對象當日總分加 3，當局原分與並列照舊',()=>{
  for (const {id,name} of players) {
    const card = reversal(`player-bonus-${id}`);
    const snapshot = JSON.parse(JSON.stringify(card));
    const current = savedRound('current',[3,3,3,3,3],snapshot);
    assert.deepEqual(settleCard(match(),card.id),settleCard(match(),null));
    const {bonusesByRound,...result} = settleDay([current],date);
    assert.deepEqual(bonusesByRound.get('current'),[{id,name,bonus:3}]);
    assert.deepEqual(totals(result),Object.fromEntries(ids.map(playerId=>[playerId,playerId===id?6:3])));
  }
});

test('指定隊友事件：四人局檢查缺席者是否先前已入同一個當日榜',()=>{
  const game = {...match({count:4}),date};
  const granny = eventCards.find(card=>card.id==='player-bonus-granny');
  const prior = savedRound('prior',[5,4,3,2,1]);
  assert.equal(eligibleEvents(game).includes(granny),false);
  assert.equal(eligibleEvents(game,[{...prior,saved:false}]).includes(granny),false);
  assert.equal(eligibleEvents(game,[{...prior,match:{date:'2026-11-24'}}]).includes(granny),false);
  assert.equal(eligibleEvents(game,[{...prior,match:{date,example:!game.example}}]).includes(granny),false);

  prior.match.example = game.example;
  const pool = eligibleEvents(game,[prior]);
  const drawRoll = (pool.indexOf(granny)+0.5)/pool.length;
  let rolls = [0.19,drawRoll];
  const event = drawEvent(pool,()=>rolls.shift());
  assert.equal(event.id,granny.id);
  assert.equal(drawEvent(pool,()=>0.20),null);

  const current = {...savedRound('current',[4,3,2,1]),event:{...event,status:'done'}};
  assert.equal(totals(settleDay([prior,current],date)).granny,1.2);
  assert.equal(totals(settleDay([current],date)).granny,undefined);
  assert.equal(totals(settleDay([prior,{...current,event:{...current.event,status:'sealed'}}],date)).granny,1);
});
