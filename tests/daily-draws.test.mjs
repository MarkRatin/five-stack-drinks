import test from 'node:test';
import assert from 'node:assert/strict';
import {boardKey, restoreDailyDraws} from '../rules.mjs';

test('每日牌池會合併同日不同局、舊重骰、反轉與事件紀錄',()=>{
  const match={date:'2026-12-10'};
  const previousDay={date:'2026-12-09'};
  const example={...match,example:true};
  const expiredDrafts={ [boardKey(match.date)]:['paid-card','cancelled-reversal'] };
  const state={
    dailyDraws:expiredDrafts,
    rounds:[
      {match,cardId:'star',tried:['tank','star'],reversalId:'reverse',event:{id:'event-half-totals',status:'sealed'}},
      {match,cardId:'damage',rerollId:'kills',rerollReversalId:'swap',workflows:[{id:'event-void-score',status:'done'}]},
      {match:previousDay,cardId:'star',reversalId:'reverse'},
      {match:example,cardId:'assists'}
    ],
    additionalScores:{play:{match,cardId:'gold'}},
    historyReroll:{match,rerollId:'tower'},
  };
  assert.deepEqual(restoreDailyDraws(state),{
    '2026-12-10':['paid-card','cancelled-reversal','star','tank','reverse','event-half-totals','damage','kills','swap','event-void-score','gold','tower'],
    '2026-12-09':['star','reverse'],
    'example-2026-12-10':['assists']
  });
  assert.deepEqual(expiredDrafts[match.date],['paid-card','cancelled-reversal']);
});

test('每日牌池會找回加賽草稿和改期對局，保留原日期已揭曉的牌',()=>{
  const draft={match:{date:'2026-12-11'},cardId:'gold',reversalSnapshot:{id:'team-double'}};
  const state={
    dailyDraws:{'2026-12-10':['star']},
    rounds:[{match:draft.match,cardId:'star',workflows:[{id:'event-extra-score',status:'pending',draft}]}]
  };
  const restored=restoreDailyDraws(state);
  assert.deepEqual(restored,{
    '2026-12-10':['star'],
    '2026-12-11':['star','event-extra-score','gold','team-double']
  });
  assert.deepEqual(restoreDailyDraws({...state,dailyDraws:JSON.parse(JSON.stringify(restored))}),restored);
});
