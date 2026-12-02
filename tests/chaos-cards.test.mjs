import assert from 'node:assert/strict';
import test from 'node:test';
import {eligibleCards, pickUnluckyField, recordedResults, settle, unluckyRule} from '../rules.mjs';

const rows = [
  {damage:59925,taken:90515,kills:7,deaths:7,assists:7,gold:12030,rating:8.29,tower:450},
  {damage:90095,taken:5100,kills:7,deaths:3,assists:7,gold:4051,rating:14,tower:100},
  {damage:0,taken:0,kills:7,deaths:3,assists:2,gold:0,rating:6.9,tower:450},
  {damage:125,taken:951,kills:0,deaths:0,assists:0,gold:989,rating:12.09,tower:0},
  {damage:179,taken:60,kills:3,deaths:7,assists:2,gold:357,rating:4.5,tower:500}
].map((stats,index) => ({id:String(index),name:String(index),...stats}));
const match = {rows};
const four = {...match,scoringIds:['0','1','2','3']};
const ids = ['imperial-nine-five','copy-paste','rewind-ledger','decimal-revolt','unlucky-draw'];
const points = results => results.map(({id,value,base}) => [id,value,base]);

test('95至尊逐位計數，59,925 和 90,515 共出現 7 次', () => {
  assert.deepEqual(points(settle(match,'imperial-nine-five')),[['0',7,5],['1',4,4],['3',3,3],['4',1,2],['2',0,1]]);
});

test('複製貼上依同值出現次數排序，包含全零、並列及四人場', () => {
  assert.deepEqual(points(settle(match,'copy-paste')),[['0',3,4.5],['3',3,4.5],['1',2,3],['2',1,1.5],['4',1,1.5]]);
  assert.deepEqual(points(settle(four,'copy-paste')),[['0',3,3.5],['3',3,3.5],['1',2,2],['2',1,1]]);
});

test('倒帶查帳倒讀原始整數，12,030 倒讀為 3,021，零仍是零', () => {
  assert.deepEqual(points(settle(match,'rewind-ledger')),[['0',3021,5],['1',1504,4],['3',989,3],['4',753,2],['2',0,1]]);
});

test('小數點造反只取第一位，8.29 比 2，14 與 12.09 都比 0', () => {
  assert.deepEqual(points(settle(match,'decimal-revolt')),[['2',9,5],['4',5,4],['0',2,3],['1',0,1.5],['3',0,1.5]]);
});

test('抽到算你倒楣的三個等距機率區間只各取得一次亂數', () => {
  const intervals = [[0,'kills'],[1/3-0.001,'kills'],[1/3,'assists'],[2/3-0.001,'assists'],[2/3,'tower'],[0.999,'tower']];
  for (const [draw,field] of intervals) {
    let calls=0;
    assert.equal(pickUnluckyField('unlucky-draw',() => { calls++; return draw; }),field);
    assert.equal(calls,1);
  }
  assert.equal(pickUnluckyField('roll-call',() => assert.fail('老師點名不取欄位亂數')),undefined);
  assert.equal(unluckyRule('assists'),'本局比助攻最少');
});

test('保存的抽中欄位在讀回戰報後用同一欄低分優先結算', () => {
  const round = {match,cardId:'unlucky-draw',unluckyField:'assists'};
  assert.deepEqual(points(recordedResults(JSON.parse(JSON.stringify(round)))),[['3',0,5],['2',2,3.5],['4',2,3.5],['0',7,1.5],['1',7,1.5]]);
  assert.deepEqual(points(recordedResults({...round,match:four,unluckyField:'tower'})),[['3',0,4],['1',100,3],['0',450,1.5],['2',450,1.5]]);
  assert.deepEqual(recordedResults({...round,unluckyField:undefined}),[]);
  assert.deepEqual(recordedResults({...round,unluckyField:'deaths'}),[]);
});

test('三張總覽牌可用基本牌池，隨機項目三欄皆齊全才可抽', () => {
  const newCards = (game,overviewOnly) => eligibleCards(game,overviewOnly).filter(card=>ids.includes(card.id)).map(card=>card.id);
  assert.deepEqual(newCards(match,false),ids);
  assert.deepEqual(newCards(match,true),ids.slice(1,4));
  for (const field of ['kills','assists','tower']) {
    const incomplete = {...four,rows:rows.map((row,index)=>index===4 ? {...row,[field]:null} : row)};
    assert.ok(!newCards(incomplete,false).includes('unlucky-draw'),field);
    assert.deepEqual(recordedResults({match:incomplete,cardId:'unlucky-draw',unluckyField:'assists'}),[]);
  }
});

test('誤餐費180把未超額者排前，兩組分別依距離排序，並列平分', () => {
  const game = {
    teamKills:100,
    rows:rows.map((row,index)=>({
      ...row,kills:20,assists:[40,38,41,42,38][index],
      gold:1,damage:1,taken:1,control:1,heal:1,tower:1
    }))
  };
  const cardId = 'meal-allowance';
  assert.deepEqual(points(settle(game,cardId)),[['0',180,5],['1',178,3.5],['4',178,3.5],['2',181,2],['3',182,1]]);
  const selectedFour = {...game,scoringIds:['0','1','2','3']};
  assert.deepEqual(points(settle(selectedFour,cardId)),[['0',180,4],['1',178,3],['2',181,2],['3',182,1]]);
  assert.ok(eligibleCards(game).some(card=>card.id===cardId));
  assert.ok(!eligibleCards(game,true).some(card=>card.id===cardId));
  const missing = {...game,rows:game.rows.map((row,index)=>index===4?{...row,heal:null}:row)};
  assert.ok(!eligibleCards(missing).some(card=>card.id===cardId));
});
