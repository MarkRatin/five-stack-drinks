import {players, fields, groups, groupNames, categoryNames, cards, reversals, eventCards, eventDetails, reversalDetails, eligibleEvents, dateInTaipei, fmt, fmtTotal, eligibleCards,
  drawReversal, reversalChance, scoringRows, cardDetails, settle, recordedResults, dailyTotals, settleDay, limitUpLedger, isDailyReversal, eligibleReversals, blankMatch, sample, backfillKnownHeroes, participationRate, expectedKills, scoringVersion, unluckyRule, boardKey, restoreDailyDraws} from './rules.mjs?v=daily-card-pool';
import {workflowReversals, pendingWorkflow, eventChance, drawEvent, isUnfinishedEvent, isVoidedScore, limitUpEventId, limitUpTargets, pickLimitUpPlayer, pickLimitUpPlayers} from './events.mjs?v=daily-card-pool';
import {recognizeBatch} from './ocr.mjs?v=played-heroes';
import {tarotArt} from './tarot.mjs?v=match-late-third';
import {animateScoreDraw, animateReversalDraw, closeDrawAnimation} from './draw/ritual.mjs?v=daily-card-pool';

const icons = {
  upload:'<path d="M12 16V4m-4 4 4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  photo:'<rect x="3.5" y="4" width="17" height="16" rx="2"/><circle cx="9" cy="9" r="1.4"/><path d="m5 17 4-4 3 2 4-5 4 5"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  back:'<path d="M19 12H5m6-6-6 6 6 6"/>',
  cards:'<rect x="7" y="3" width="12" height="17" rx="2"/><path d="m16 20-9.3 1.3a2 2 0 0 1-2.3-1.7L2.8 8.4a2 2 0 0 1 1.6-2.3L7 5.7M13 7v8m-4-4h8"/>',
  rankArrow:'<path d="M12 19V5m-5 5 5-5 5 5"/>',
  rankNew:'<path d="M12 6v12M6 12h12"/>',
  flame:'<path d="M12 21.5a6.4 6.4 0 0 1-6.5-6.2c0-2 1-4 2.8-5.6-.1 1.6.5 2.9 1.3 3.4 1.6-2.2 2.4-5.3 1.7-8.7C15.1 6.5 18 10.5 18 14.9c0 3.7-2.5 6.6-6 6.6Z" fill="currentColor" stroke="none"/><path d="M12 19.8c-1.5 0-2.4-1-2.4-2.2 0-1.1.7-2.4 2-3.4.1 1 .6 1.6 1.1 1.9.4-.4.6-1.1.5-1.9 1.1.9 1.6 2 1.6 3.2 0 1.4-1.1 2.4-2.8 2.4Z" fill="#ffc277" stroke="none"/>',
  cup:'<path d="M5 8h15l-2 12H8L5 8Zm8 0 2-5h4M7 13h11"/>',
  book:'<path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 1 1 0-4h12V6M5 18V6a2 2 0 0 1 2-2m2 4h6m-6 4h5"/>'
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${icons[name] || ''}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const playerAvatars = {
  duck:'art/avatar-duck.jpg',
  trade:'art/avatar-trade.jpg?v=gray',
  protein:'art/avatar-protein.jpg?v=crayon',
  bun:'art/avatar-bun.jpg',
  granny:'art/avatar-granny.jpg'
};
const root = document.querySelector('#view');
const live = document.querySelector('#announce');
const key = 'five-stack-demo-v1';
const emptyStore = () => ({rounds:[],tiebreak:{},activeId:null,additionalScores:{play:null,history:null},historyReroll:null});
let state = emptyStore();
let storageIssue = '';
try { const raw = localStorage.getItem(key); if(raw) state = {...state,...JSON.parse(raw)}; }
catch { storageIssue='瀏覽器儲存暫時無法讀取。請避免關閉頁面，以免試玩紀錄遺失。'; }
state.dailyDraws = restoreDailyDraws(state);
function persist() {
  try { localStorage.setItem(key,JSON.stringify(state)); }
  catch { storageIssue='瀏覽器無法保存這次試玩紀錄。本頁仍可使用，關閉後可能遺失。'; }
}
let heroMetadataMigrated=false;
for(const round of state.rounds) if(backfillKnownHeroes(round.match)) heroMetadataMigrated=true;
if(heroMetadataMigrated) persist();
const storedMatch = state.rounds.find(round=>round.id===state.activeId)?.match;
let match = storedMatch ? structuredClone(storedMatch) : null;
let activeId = state.activeId;
let historyDate = [...new Set(state.rounds.filter(round=>round.saved).map(round=>round.match.date))].sort().at(-1) || dateInTaipei();
let historyStatsGroup = 'overview';
let historyDraft = null;
let historyMessage = '';
const additionalScores = state.additionalScores;
let deckFilter = 'all';
let matchStatsGroup = 'overview';
let uploads = [];
let status = '';
let tone = '';
let stage = '';
let busy = false;
let review = Boolean(activeId);
let edit = Boolean(activeId && !state.rounds.find(round=>round.id===activeId)?.saved);
let overviewOnly = false;
let sideOverride = null;
let rosterReview = false;
let uncertain = new Set();
let freshEventId = null;
let openingEventId = null;
let pendingRankMotion;

const activeRound = () => state.rounds.find(item => item.id === activeId);
const unfinishedEvent = () => state.rounds.find(isUnfinishedEvent);
const savedOn = date => state.rounds.filter(round=>round.saved&&round.match.date===date);
const matchId = round => round?.matchId ?? round?.id;
const matchRounds = round => state.rounds.filter(item=>matchId(item)===matchId(round));
const matchScores = round => matchRounds(round).filter(item=>item.saved);
function remainingCards(pool, current) {
  const used = new Set(state.dailyDraws[boardKey(current.date,current.example)]);
  return pool.filter(card=>!used.has(card.id));
}
function remainingScoreCards(current, onlyOverview) {
  return remainingCards(eligibleCards(current,onlyOverview),current);
}
const remainingRoundCards = (round, current = round.match) => remainingScoreCards(current,round.overviewOnly);
function rememberDayCard(current, cardId) {
  const ids = state.dailyDraws[boardKey(current.date,current.example)] ??= [];
  if (!ids.includes(cardId)) ids.push(cardId);
}
const leagueRounds = example => state.rounds.filter(round=>round.saved&&Boolean(round.match.example)===example);
const boardRounds = (date,example) => leagueRounds(example).filter(round=>round.match.date===date);
function earlierRounds(round) {
  const index = round.saved ? state.rounds.findIndex(item=>item.id===round.id) : -1;
  return index === -1 ? state.rounds : state.rounds.slice(0,index);
}
const signed = () => match && validMatch(match);
const route = () => {
  const view = location.hash.slice(1).split('?')[0];
  return ['history','deck'].includes(view) ? view : 'play';
};
const historyQuery = () => new URLSearchParams(location.hash.split('?')[1]);
const historyHref = (date, id) => {
  const params = new URLSearchParams({date});
  if(id) params.set('round',id);
  return `#history?${params}`;
};
const viewedRound = () => {
  if(route()!=='history') return null;
  const id=historyQuery().get('round');
  return savedOn(historyDate).find(round=>round.id===id);
};
const pendingInPlay = round => {
  const active=activeRound();
  return matchId(active)===matchId(round) && (edit || Boolean(active?.rerollId) || additionalScores.play?.matchId===matchId(round));
};
const announce = text => { live.textContent=text; };
const today = () => dateInTaipei();
const day = () => match?.date || today();
const show = value => String(value).replaceAll('-',' / ');
const panelHead = (title,body='') => `<div class="panel-head"><div><h2>${title}</h2>${body?`<p>${body}</p>`:''}</div></div>`;
const eventChanceText = `${Math.round(eventChance*100)}%`;
const button = (text,act,style='secondary',extra='') => `<button type="button" class="btn ${style}" data-action="${act}" ${extra}>${text}</button>`;
const notice = () => status ? `<p class="notice ${tone}" role="status">${esc(status)}</p>` : '';
function updateStatus(text, good=false) { status=text; tone=good?'good':''; announce(text); }
function syncActive(id) { activeId=id; state.activeId=id; }
const roundCardId = round => round?.rerollId || round?.cardId;
const roundScoring=round=>round.rerollId ? round.rerollVersion ?? 1 : round.scoringVersion ?? 1;
const reversalRevealed=round=>round.rerollId ? (round.rerollRevealed ?? round.revealed) : round.revealed;
const roundReversal = round => round.reversalSnapshot ?? reversalDetails(round.reversalId);
function selectedReversal(round) {
  // A pending reroll saved before this feature still uses its original reversal.
  if(round.rerollId && Object.hasOwn(round,'rerollReversalId')) {
    return reversalDetails(round.rerollReversalId);
  }
  return roundReversal(round);
}
function activeCard() {
  const round=activeRound();
  if(!round) return null;
  return round.rerollId ? cardDetails(round.rerollId,roundScoring(round)) : round.cardSnapshot ?? cardDetails(round.cardId,roundScoring(round));
}
const selectedRollCallStart = round => round.rerollId ? round.rerollCallStart : round.rollCallStart;
const selectedUnluckyField = round => round.rerollId ? round.rerollUnluckyField : round.unluckyField;
function calculate(round,currentMatch) {
  const reversal=selectedReversal(round);
  return settle(currentMatch,roundCardId(round),reversal?.id,reversal,roundScoring(round),selectedRollCallStart(round),selectedUnluckyField(round));
}
const reversalChanceText = new Intl.NumberFormat('zh-TW', {style:'percent'}).format(reversalChance);
const exhaustedDayNote = '這個對局日期符合戰績條件的計分卡都抽過了。';

function matchSignature(value) {
  if(value.example) return 'example-2026-11-25';
  if(value.date && value.time && Number.isInteger(value.teamKills)) return `${value.date}T${value.time}:${value.teamKills}`;
  return '';
}

function validMatch(value) {
  const base = groups.overview.every(key=>value.rows.every(row=>Number.isFinite(row[key])&&row[key]>=0));
  const selected = scoringRows(value);
  const completeRoster = [4,5].includes(selected.length) &&
    new Set(selected.map(row=>row.id)).size === selected.length;
  const teamKills = value.rows.reduce((sum,row)=>sum+(row.kills || 0),0);
  return base && completeRoster && /^\d{4}-\d\d-\d\d$/.test(value.date) &&
    Number.isInteger(value.teamKills) && value.teamKills===teamKills &&
    value.rows.every(row=>row.kills+row.assists<=teamKills && row.rating<=20);
}
function issues(current = match) {
  if(!current) return '';
  if(!current.date) return '請確認對局日期。';
  if(![4,5].includes(scoringRows(current).length)) return '請勾選本局參與計分的四位或五位玩家。';
  if(new Set(scoringRows(current).map(row=>row.id)).size!==scoringRows(current).length) return '參與計分的玩家不能重複。';
  if(!groups.overview.every(key=>current.rows.every(row=>Number.isFinite(row[key])&&row[key]>=0))) return '請補齊五位玩家的總覽數字。';
  const sum = current.rows.reduce((total,row)=>total+row.kills,0);
  if(!Number.isInteger(current.teamKills)||sum!==current.teamKills) return `五人擊殺合計 ${sum}，請與畫面上的全隊擊殺核對。`;
  if(current.rows.some(row=>row.kills+row.assists>sum||row.rating>20)) return '請核對評分和擊殺／助攻。';
  return '';
}

function scorePanel(date, example=Boolean(match?.example), {heading, allowTieBreak=true} = {}) {
  const games=boardRounds(date,example).filter(round=>!isVoidedScore(round));
  const matches=new Set(games.map(matchId)).size;
  const count=`${matches} 局${games.length>matches?` · ${games.length} 筆計分`:''}`;
  const {totals:ranking,limitUp}=settleDay(leagueRounds(example),date);
  const activeBoosts=route()==='play' ? players.filter(player=>limitUp.remaining.get(player.id)>0) : [];
  const scoreKey=boardKey(date,example);
  const last=ranking.length ? ranking.filter(p=>p.total===ranking.at(-1).total) : [];
  const agreed=last.find(row=>row.id===state.tiebreak[scoreKey]);
  const current=date===today();
  const summary=!ranking.length?'入帳後，這裡會更新當日成員的累積分。'
    : last.length>1 && !agreed ? '並列墊底 · 待加賽'
      : `${current?'目前飲料贊助商':'飲料贊助商'} · ${(agreed || last[0]).name}`;
  const rows=ranking.length?ranking:(match?.date===date ? scoringRows(match) : players);
  return `<section class="panel" aria-labelledby="score-heading">
    <div class="score-head"><div class="panel-head"><div><h2 id="score-heading">${heading ?? (example?'範例排行榜':current?'今日排行榜':'當日排行榜')}</h2><p>已入帳 ${count}${example?' · 試玩範例':''}</p></div><span class="score-date">${esc(show(date))}</span></div></div>
    <ol class="score-list" data-score-board="${esc(scoreKey)}">${rows.map((player,index)=>{
      const rank=ranking.length ? 1+rows.filter(row=>row.total>player.total).length : String(index+1).padStart(2,'0');
      const image=playerAvatars[player.id];
      const avatar=image ? `<img class="initial-image" src="${image}" alt="" width="30" height="30">` : esc(player.name[0]);
      const remaining=limitUp.remaining.get(player.id);
      const status=remaining>0 ? `漲停加成，剩 ${remaining} 筆` : '';
      return `<li${ranking.length?` data-score-player="${esc(player.id)}" data-score-rank="${rank}"`:''}><span class="rank">${rank}</span><span class="initial ${player.color}" aria-hidden="true">${avatar}${status?`<span class="limit-up-flame" title="${esc(status)}">${icon('flame')}</span>`:''}</span><span class="score-label">${esc(player.name)}${status?`<span class="sr-only">，${esc(status)}</span>`:''}</span><span class="points">${ranking.length?fmtTotal(player.total):'—'}</span></li>`;
    }).join('')}</ol>
    <div class="score-note">${icon('cup')}${esc(summary)}</div>
    ${activeBoosts.length?`<div class="score-note limit-up-progress">${icon('cards')}<div><strong>漲停加成</strong><br>${activeBoosts.map(({id,name})=>`${esc(name)} · 剩 ${limitUp.remaining.get(id)} 筆`).join('、')}</div></div>`:''}
    ${allowTieBreak&&last.length>1?`<div class="pad"><label class="field">加賽後請客的人<select data-tie-date="${esc(scoreKey)}"><option value="">待加賽</option>${last.map(row=>`<option value="${row.id}" ${agreed?.id===row.id?'selected':''}>${esc(row.name)}</option>`).join('')}</select></label></div>`:''}</section>`;
}
const statViews = {
  overview:[['K／D／A',row=>[row.kills,row.deaths,row.assists].every(Number.isFinite)?[row.kills,row.deaths,row.assists].join('/'):null],
    ['評分',row=>Number.isFinite(row.rating)?row.rating.toFixed(1):null],['經濟',row=>row.gold]],
  stats:[['輸出',row=>row.damage],['承傷',row=>row.taken],['參團率',(row,current)=>{
    const rate=participationRate(row,current);
    return rate===null ? null : `${fmt(Math.round(rate*10)/10)}%`;
  }]],
  team:[['控制',row=>row.control],['治療',row=>row.heal],['塔傷',row=>row.tower]]
};
const showStat = value => typeof value==='string' ? value : fmt(value);

function matchStatsPanel(current=match, group=matchStatsGroup, historical=false) {
  const title=`<div class="panel-head match-stats-head"><h2 id="match-stats-title">${historical?'五人戰績':'本局戰績'}</h2>`+
    (current?.time&&!historical?`<span class="score-date">${esc(current.time)}</span>`:'')+'</div>';
  if(!current) return `<section id="match-stats" class="panel match-stats" aria-labelledby="match-stats-title">${title}<p class="match-stats-empty">上傳截圖後可查看五人的本局數據。</p></section>`;
  const metrics=statViews[group];
  const readouts=current.rows.map(row=>({row,values:metrics.map(([,measure])=>measure(row,current))}));
  const hasValues=readouts.some(({values})=>values.some(value=>typeof value==='string'||Number.isFinite(value)));
  return `<section id="match-stats" class="panel match-stats" aria-labelledby="match-stats-title">
    ${title}
    <div class="filter match-stats-tabs" role="group" aria-label="戰績資料分類">
      ${Object.entries(groupNames).map(([id,label])=>button(label,'match-stats-view',id===group?'secondary selected':'secondary',`data-stats-group="${id}" aria-pressed="${id===group}"`)).join('')}
    </div>
    ${hasValues ? `<table aria-label="${groupNames[group]}戰績">
      <thead><tr><th scope="col">玩家</th>${metrics.map(([label])=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
      <tbody>${readouts.map(({row,values})=>`<tr><th scope="row"><span class="match-stats-name">${esc(current.scoringIds && !current.scoringIds.includes(row.id) ? '非計分玩家' : row.name)}</span>${row.hero?`<span class="played-hero">${esc(row.hero)}</span>`:''}</th>${values.map(value=>`<td>${esc(showStat(value))}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>` : `<p class="match-stats-empty">這局尚未記錄${groupNames[group]}資料。</p>`}
  </section>`;
}
function header(title,subtitle,meta='') {
  return `<div class="hero"><div><h1 id="view-title" tabindex="-1">${title}</h1><p>${subtitle}</p></div>${meta}</div>`;
}
function getSlot(group) {
  return uploads.find(file=>file.kind===group && file.read) || uploads.find(file=>file.kind===group);
}
function uploadPanel() {
  const sampleMode=match?.example;
  return `<section class="panel pad" aria-labelledby="upload-h">
    <div class="panel-head"><div><h2 id="upload-h">上傳本局戰績</h2><p>從相簿或檔案一次選取同一局的三張截圖。</p></div></div>
    <div id="drop" class="drop"><span class="drop-pict">${icon('upload')}</span>
      <div class="drop-copy"><strong>放入戰績截圖</strong><p>支援多選或拖曳 PNG、JPG、WebP</p></div>
      ${button('選擇截圖','pick','primary', busy?'disabled':'')}
      <input id="photos" aria-label="選擇戰績截圖" type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" multiple hidden>
    </div>
    <div class="slots">${Object.entries(groupNames).map(([group,name])=>{
      const file=getSlot(group);
      const ready=sampleMode || file?.read;
      return `<div class="slot ${ready?'done':''}">${icon(ready?'check':'photo')}<span><strong>${name}</strong><small>${sampleMode?'範例已載入':file?.read?'已讀取':file?'等候辨識':'待上傳'}</small></span></div>`;
    }).join('')}</div>
    ${busy?`<div class="progress" role="status"><span>${esc(stage)}</span><progress aria-label="辨識截圖中"></progress></div>`:''}
    ${uploads.filter(file=>file.manual).map(item=>`<label class="field" style="margin-top:10px">指定圖別 · ${esc(item.file.name)}<select data-kind="${esc(item.file.name)}"><option value="">選擇畫面</option>${Object.entries(groupNames).map(([id,label])=>`<option value="${id}" ${item.override===id?'selected':''}>${label}</option>`).join('')}</select></label>`).join('')}
    ${notice()}
    <div class="actions tail">${button(`${icon('cards')} 載入試玩範例`,'sample','soft',busy?'disabled':'')}
    ${!busy&&uploads.length ? button('重新辨識','retry') : ''}
    ${!busy&&!match&&!uploads.length ? button('手動輸入','manual','soft') : ''}
    </div>
  </section>`;
}
function modeCount() { return match ? remainingScoreCards(match,overviewOnly).length : 0; }
function lastHitMetric(result,player,current) {
  if(!player || !Number.isFinite(result.value)) return '零擊殺';
  const baseline=expectedKills(player,current.rows,current);
  const difference=`${result.value>0?'+':''}${fmt(result.value)} 顆`;
  return baseline===null ? difference : `${difference}<small class="metric-baseline">${fmt(player.kills)} 殺 · 預估 ${fmt(baseline)}</small>`;
}
function reversalText(reversal, currentMatch) {
  if (!reversal || scoringRows(currentMatch).length !== 4) return reversal?.description;
  const descriptions = {
    chosen:'當局原始第 3 名拿下當局最高分，其餘依序得 1／3／2 分。',
    reverse:'當局四人的積分順序倒過來，依序得 1／2／3／4 分。',
    swap:'當局第 1 名與第 4 名交換分數，其餘照原分。',
    'team-double':'四人的當局基本分都乘以 2。',
    'small-comeback':'當局最後一名加 2 分，倒數第二名加 1 分。',
    'empty-promise':'這次計分四人都得 0 分。'
  };
  return descriptions[reversal.id] ?? reversal.description;
}
function reversalNotice(round,reversal,results,currentMatch,preview) {
  if(!reversalRevealed(round)) return '<p class="subtle result-no-reversal">當局基本分已算好，按「抽取反轉卡」揭曉命運。</p>';
  if(!reversal) return `<p class="subtle result-no-reversal">${round.rerollId?'這次重骰':'這次計分'}未觸發反轉。</p>`;

  let bonuses = '';
  if(isDailyReversal(reversal) && results.length) {
    const prior = earlierRounds(round).filter(item=>Boolean(item.match.example)===Boolean(currentMatch.example));
    const current = {...round, event:null, workflows:[], match:currentMatch, results, saved:true, reversalId:reversal.id, reversalSnapshot:reversal};
    const awards = settleDay([...prior,current],currentMatch.date).bonusesByRound.get(round.id) ?? [];
    const label = preview ? '確認入帳時的當日總榜調整' : '當日總榜調整';
    if(awards.length) bonuses = `<p class="reversal-bonuses">${label} · ${awards.map(({name,bonus})=>`${esc(name)} ${bonus>0?'+':''}${fmt(bonus)} 分`).join('、')}</p>`;
    else if(reversal.dailyEffect) bonuses = `<p class="reversal-bonuses">${label} · 無需調整</p>`;
  }

  const scope = isDailyReversal(reversal) ? '影響當日總榜' : '影響當局積分';
  return `<div class="reversal tarot-reversal tarot-reversal-note">${tarotArt(reversal.id)}<div><p>反轉牌 · <strong>${esc(reversal.name)}</strong><br><strong>${scope}</strong><br>${esc(reversalText(reversal,currentMatch))}</p>${bonuses}</div></div>`;
}
const workflowCard = id => workflowReversals.find(card=>card.id===id);
function limitUpNames(event) {
  const targets=limitUpTargets(event);
  return players.filter(({id})=>targets.includes(id)).map(({name})=>name);
}
function workflowDetail(round, workflow) {
  if (workflow.status==='skipped') return '<p>當日可抽的計分卡已用完，保留原計分。</p>';
  const {originalCard,addedRoundId} = workflow;
  if (originalCard) return `<p>${esc(originalCard)}已作廢${workflow.status==='pending'?'，待重抽':'，已用新牌補回這筆計分'}。</p>`;
  if (addedRoundId) {
    const added=state.rounds.find(item=>item.id===addedRoundId);
    return `<p>加賽已入帳。<a href="${historyHref(added?.match.date ?? round.match.date,addedRoundId)}">查看加賽戰報</a></p>`;
  }
  return '';
}
function eventNotice(round) {
  if (!round.event || round.event.status==='sealed') return '';
  const card=eventDetails(round.event) ?? workflowCard(round.event.id);
  if (!card) return '';
  const dayResult=settleDay(leagueRounds(Boolean(round.match.example)),round.match.date);
  const changes=dayResult.eventChangesByRound.get(round.id);
  let detail = workflowDetail(round,round.event);
  if (changes) {
    detail=changes.length
      ? `<p>${changes.map(({name,before,after})=>`${esc(name)} ${fmtTotal(before)} → ${fmtTotal(after)}`).join('、')}</p>`
      : '<p>當日總分照舊。</p>';
  } else if (isDailyReversal(card)) {
    const awards=dayResult.eventBonusesByRound.get(round.id) ?? [];
    detail=awards.length
      ? `<p>${awards.map(({name,bonus})=>`${esc(name)} ${bonus>0?'+':''}${fmtTotal(bonus)} 分`).join('、')}</p>`
      : '<p>當日總分照舊。</p>';
  }
  if (card.id===limitUpEventId) {
    const names=limitUpNames(round.event);
    if (names.length) detail=`<p><strong>${esc(names.join('、'))}</strong>${names.length>1?'各':''}取得 3 筆漲停加成。</p>`;
  }
  return `<div class="event-notice"><div class="tarot-frame tarot-event event-thumbnail">${tarotArt(card.id)}</div>
    <div><strong>事件卡 · ${esc(card.name)}</strong><p>${esc(card.description)}</p>${detail}</div></div>`;
}
function workflowNotices(round) {
  return (round.workflows ?? []).filter(workflow=>['done','skipped'].includes(workflow.status)).map(workflow=>{
    const card=workflowCard(workflow.id);
    return `<div class="reversal tarot-reversal tarot-reversal-note">${tarotArt(card.id)}<div><strong>反轉牌 · ${esc(card.name)}</strong>${workflowDetail(round,workflow)}</div></div>`;
  }).join('');
}
function resultPanel(round,card,currentMatch,results,actions,preview,scoreLabel='') {
    if (isVoidedScore(round) && !round.rerollId) return `<section class="panel pad" aria-labelledby="result-h"><h2 id="result-h" tabindex="-1">原計分已作廢</h2>${eventNotice(round)}</section>`;
    const reversal=selectedReversal(round);
    const revealed=reversalRevealed(round);
    const displayReversal=revealed&&reversal;
    const example=Boolean(currentMatch.example);
    const source=preview ? [...earlierRounds(round).filter(item=>Boolean(item.match.example)===example),
      {...round,match:currentMatch,results,saved:true,event:null,workflows:[]}] : leagueRounds(example);
    const boosts=revealed ? limitUpLedger(source).bonusesByRound.get(round.id) ?? [] : [];
    const revealedRule=card.id==='unlucky-draw' ? unluckyRule(selectedUnluckyField(round)) : '';
    const playersById = new Map(currentMatch.rows.map(row=>[row.id,row]));
    const isBrotherCard=card.id==='brother-stand-in';
    const closestToLast=isBrotherCard ? results.findLast(row=>row.value>=0)?.value : undefined;
    const singleLastPlayer=isBrotherCard && results.filter(row=>row.value<0).length===1;
    const displayCardMetric = row => {
      if (card.id==='last-hit-share') return lastHitMetric(row,playersById.get(row.id),currentMatch);
      if (isBrotherCard) {
        if (row.value<0) return '評分墊底';
        return `戰績差 ${fmt(row.value)}`;
      }
      return esc(Number.isFinite(row.value)?fmt(row.value)+card.unit:'零擊殺');
    };
    const renderPlayerNote = row => {
      const hero=esc(playersById.get(row.id)?.hero||'未記錄英雄');
      if (closestToLast===undefined) return hero;
      if (row.value<0 ? !singleLastPlayer : row.value!==closestToLast) return hero;
      return `${hero} · 疑似同一個弟弟`;
    };
    const isReroll=Boolean(round.rerollId);

    return `<section class="panel pad" id="result" aria-labelledby="result-h">
      <div class="result-intro">
        <div class="tarot-frame tarot-${esc(card.category)} result-tarot" data-card-id="${esc(card.id)}">${tarotArt(card.id)}</div>
        <div class="result-intro-copy">
          <span class="subtle">${scoreLabel||(isReroll?'重骰待確認':round.saved?'已入帳':'本局結果')}</span>
          <h2 id="result-h" tabindex="-1">${esc(card.name)}</h2>
          <p class="result-rule">${esc(categoryNames[card.category])} · ${esc(revealedRule || card.rule)}</p>
          ${card.punch?`<p class="subtle">${esc(card.punch)}</p>`:''}
        </div>
      </div>
      ${isReroll&&round.saved&&!isVoidedScore(round)?'<p class="notice">確認更新後才會替換已入帳的分數。</p>':''}
      ${currentMatch.rows.some(row=>!row.hero)&&!preview?'<p class="subtle result-no-reversal">這局有未記錄的英雄，可在「更正戰績」補填。</p>':''}
      ${round.saved&&!preview&&round.workflows?.some(workflow=>workflow.id===reversal?.id) ? '' : reversalNotice(round,reversal,results,currentMatch,preview)}
      ${round.saved?eventNotice(round)+workflowNotices(round):''}
      ${boosts.length?`<div class="limit-up-notice">${boosts.map(({name,before,after,remaining})=>
        `<p>漲停 +50% · ${esc(name)} ${fmtTotal(before)} → ${fmtTotal(after)} 分 · 本筆入帳後剩 ${remaining} 筆</p>`).join('')}</div>`:''}
      ${results.length ? `<div class="score-result">${results.map(row=>{
        const boost=boosts.find(item=>item.id===row.id);
        const final=boost?.after ?? (displayReversal?row.final:row.base);
        return `<div class="result-row"><span class="rank">${row.rank}</span><span class="result-player"><span class="score-label">${esc(row.name)}</span><span class="played-hero">${renderPlayerNote(row)}</span></span><span class="detail">${displayCardMetric(row)}</span><span class="points">${displayReversal&&row.base!==row.final?`<span class="detail"><del>${fmt(row.base)}</del></span>`:''}${boost?fmtTotal(final):fmt(final)} 分</span></div>`;
      }).join('')}</div>`:'<p class="notice">原本抽中的卡需要完整數字，請先更正戰績。</p>'}
      ${actions}
    </section>`;
}
function drawPanel() {
  const round=activeRound();
  if(additionalScores.play&&additionalScores.play.matchId===matchId(round)) return additionalScorePanel(additionalScores.play);
  const card=activeCard();
  if(card) {
    const isReroll=Boolean(round.rerollId);
    const preview=!round.saved||edit||isReroll;
    const results=preview ? calculate(round,match) : recordedResults(round);
    const hasCards=remainingRoundCards(round,match).length>0;
    const canReroll=signed()&&hasCards;
    const saveLabel=round.saved?(isReroll?'以這張更新本局':'儲存更正'):'確認入帳';
    const saveAction=!reversalRevealed(round) ? button('抽取反轉卡','reveal','primary')
      : (!round.saved||edit||isReroll ? button(saveLabel,'save','primary',!results.length||!signed()?'disabled':'') : '');
    const scoreIndex=round.saved ? matchScores(round).findIndex(item=>item.id===round.id)+1 : 0;
    const actions=`<div class="actions">${saveAction}
      ${round.saved&&!edit&&!isReroll?button('再計分一次','additional-start','primary',!hasCards||busy?'disabled':''):''}
      ${button('再骰一張','reroll','secondary',!canReroll||busy?'disabled':'')}
      ${isReroll?button('回到原本那張','cancel-reroll','soft'):''}
      ${round.saved&&!isReroll?button('登記下一局','next','secondary'):''}
      ${!edit?button('更正戰績','edit','soft'):''}</div>
      <p class="subtle">${hasCards?`重骰可替換這筆計分，反轉觸發率為 ${reversalChanceText}。`:exhaustedDayNote}</p>`;
    return resultPanel(round,card,match,results,actions,preview,scoreIndex&&!preview?`第 ${scoreIndex} 次計分 · 已入帳`:'');
  }
  const count=modeCount();
  return `<section class="panel draw-panel" aria-labelledby="draw-h">
    <div><h2 id="draw-h">翻開命運牌</h2><p>${signed() && review ? (count ? `本局有 ${count} 張可抽的計分卡。` : exhaustedDayNote) : '確認本局戰績後，讓牌決定這場比什麼。'}</p>
    <div class="actions">${button(`${icon('cards')} ${signed()&&review?'翻開本局計分卡':'等待戰績確認'}`,'draw','primary',(!signed()||!review||busy||!count)?'disabled':'')}</div>
    <p class="subtle">五人 5／4／3／2／1 · 四人 4／3／2／1 · 反轉機率 ${reversalChanceText}</p></div>
    <div class="cardback" aria-hidden="true">${tarotArt('back','back-emblem')}</div>
  </section>`;
}
function additionalScorePanel(round) {
  const cardId=roundCardId(round);
  const card=cardDetails(cardId,roundScoring(round));
  const results=calculate(round,round.match);
  const canReroll=remainingRoundCards(round).length>0;
  const num=matchScores(round).length+1;
  const actions=`<div class="actions">
    ${!reversalRevealed(round)?button('抽取反轉卡','additional-reveal','primary'):button('確認新增積分','additional-save','primary',results.length?'':'disabled')}
    ${button('再骰一張','additional-reroll','secondary',canReroll?'':'disabled')}
    ${button('取消新增計分','additional-cancel','soft')}
  </div><p class="subtle">確認後，這筆積分會和前面的計分一起算入排行榜。</p>${canReroll?'':`<p class="subtle">${exhaustedDayNote}</p>`}`;
  return resultPanel(round,card,round.match,results,actions,true,`第 ${num} 次計分 · 待確認`);
}
function eventPlay(round) {
  const {match:currentMatch}=round;
  const sealed=round.event?.status==='sealed';
  const event=sealed?round.event:pendingWorkflow(round);
  const purple=event!==round.event;
  const card=eventDetails(event) ?? workflowCard(event.id);
  const arriving=sealed&&freshEventId===round.id;
  if (arriving) freshEventId=null;
  const startLabel=event.id==='event-extra-score'?'開打加賽':'重新抽牌';
  const draft=event.draft ?? (round.rerollId?round:null);
  const hasCards=sealed || Boolean(draft) || remainingRoundCards(round).length>0;
  let drawResult='';
  if (draft) {
    const newCard=cardDetails(roundCardId(draft),roundScoring(draft));
    const results=calculate(draft,currentMatch);
    const actions=`<div class="actions">${reversalRevealed(draft)
      ? button('確認入帳','event-confirm','primary',results.length?'':'disabled')
      : button('抽取反轉卡','event-reversal','primary')}</div>`;
    drawResult=resultPanel(draft,newCard,currentMatch,results,actions,true,event.draft?'加賽計分 · 待確認':'重抽計分 · 待確認');
  }
  const panel=sealed
    ? `<section class="event-stage ${arriving?'event-arrival':''}" aria-labelledby="event-heading">
        <h2 id="event-heading">金色事件出現了</h2>
        <div class="gold-entry">
          <button class="gold-reveal-button" id="event-action" type="button" data-action="event-reveal"
            aria-label="翻開事件牌"${openingEventId===round.id?' aria-disabled="true"':''}>
            <span class="gold-flip" aria-hidden="true">
              <span class="gold-sealed tarot-frame tarot-event">
                <span class="gold-seal">${icon('cards')}</span><span>翻開事件牌</span>
              </span>
              <span class="gold-open-face tarot-frame tarot-event">
                ${tarotArt(card.id)}<span class="gold-open-title">${esc(card.name)}</span>
              </span>
            </span>
          </button>
        </div>
      </section>`
    : `<section class="event-stage event-open${purple?' reversal-workflow':''}" aria-labelledby="event-heading">
        <div class="tarot-frame tarot-${purple?'reversal':'event'} event-face">${tarotArt(card.id)}</div>
        <div><h2 id="event-heading" tabindex="-1">${esc(card.name)}</h2>
        <p class="event-punch">${esc(card.punch)}</p><p>${esc(card.description)}</p>
        ${draft?'':hasCards?button(startLabel,'event-draw','primary','id="event-action"'):
          `<p>${exhaustedDayNote}</p>${button('保留原計分並繼續','event-skip','primary','id="event-action"')}`}
        </div>
      </section>`;
  const back=route()==='history'
    ? `<a class="btn soft" href="${historyHref(currentMatch.date)}">${icon('back')} 返回當日對局</a>`
    : '';
  return `${back}${header('本局計分',sealed?'當局積分已入帳。':purple?'完成反轉後可登記下一局。':'完成事件後可登記下一局。')}
    <div class="grid"><div class="stack">${panel}${drawResult}</div>
    <aside class="stack">${scorePanel(currentMatch.date,Boolean(currentMatch.example))}${matchStatsPanel(currentMatch)}</aside></div>`;
}
function numberField(label,key,value,bad=false) {
  return `<label class="field">${esc(label)}<input data-field="${esc(key)}" type="number" min="0" step="${key.endsWith('rating')?'0.1':'1'}" inputmode="${key.endsWith('rating')?'decimal':'numeric'}" value="${esc(value??'')}" ${bad?'aria-invalid="true"':''}></label>`;
}
function editor(current=match,historical=false) {
  if(!current || (!historical&&!edit&&review)) return '';
  const okOverview = groups.overview.every(key=>current.rows.every(row=>Number.isFinite(row[key])));
  const groupsToShow = historical || current.showAll || current.example || uploads.some(file=>['stats','team'].includes(file.kind))
    ? Object.keys(fields) : groups.overview;
  const errorText=issues(current);
  const currentCard=historical||activeCard();
  const needsReview=key=>!historical&&uncertain.has(key);
  return `<section class="panel pad" id="review" tabindex="-1">
    ${historical?panelHead('更正這局戰績','儲存後會重新計算這局的積分和當日排行榜。'):panelHead('核對五人戰績', current.example?'試玩範例 · 勾選本局計分成員後確認。':rosterReview?'請確認隊伍、五列玩家順序及本局計分成員，再檢查標出的欄位。':'勾選本局參與計分的四位或五位玩家，並核對全隊數據。')}
    <p class="subtle">未勾選者不參與本局排名；五列數據仍用於全隊占比計算。</p>
    <div class="fixgrid fields-top">
      <label class="field">對局日期<input type="date" data-field="date" value="${esc(current.date)}"></label>
      <label class="field">對局時間<input type="time" data-field="time" value="${esc(current.time)}"></label>
      ${numberField('全隊擊殺','teamKills',current.teamKills,needsReview('teamKills'))}
      ${!historical&&!current.example&&uploads.length?`<label class="field">隊伍<select id="side"><option value="left" ${current.side==='left'?'selected':''}>左隊</option><option value="right" ${current.side==='right'?'selected':''}>右隊</option></select></label>`:''}
    </div>
    ${current.rows.map((row,i)=>{
      const bad=groupsToShow.some(key=>needsReview(`${i}.${key}`)||(!Number.isFinite(row[key])&&groups.overview.includes(key)));
      return `<div><label class="participant-check"><input type="checkbox" data-participant="${i}" ${!current.scoringIds||current.scoringIds.includes(row.id)?'checked':''}> ${esc(row.name)}參與本局計分</label><details class="person" data-player="${i}" ${bad?'open':''}><summary>${esc(row.name)} <span class="played-hero">${esc(row.hero||'未記錄英雄')}</span> <span>${[row.kills,row.deaths,row.assists].every(Number.isFinite)?`${row.kills}／${row.deaths}／${row.assists}`:''}</span></summary>
      ${!historical && rosterReview && current.detectedNames?.[i] ? `<p class="subtle">截圖辨識名稱 · ${esc(current.detectedNames[i])}</p>` : ''}
    <div class="fixgrid"><label class="field">對應玩家<select data-field="${i}.id">${players.map(p=>`<option value="${p.id}" ${row.id===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label><label class="field">使用英雄<input type="text" data-field="${i}.hero" value="${esc(row.hero||'')}" maxlength="24" placeholder="輸入英雄名稱"></label>${groupsToShow.map(key=>numberField(fields[key],`${i}.${key}`,row[key],needsReview(`${i}.${key}`))).join('')}</div></details></div>`;
    }).join('')}
    <p id="review-error" class="notice" ${errorText?'':'hidden'}>${esc(errorText)}</p>
    <div class="actions">
    ${historical?button('儲存更正','history-save','primary')+button('取消更正','history-cancel','soft'):button(currentCard?'套用更正':'確認戰績','confirm','primary',busy?'disabled':'')}
    ${!currentCard?button('僅用總覽開始','overview-only','secondary',okOverview&&!busy?'':'disabled'):''}
    ${!current.showAll&&groupsToShow.length<10?button('顯示進階數字','extra','soft'):''}
    </div>
  </section>`;
}
function play() {
  const round=activeRound();
  const matchIds=[...new Set(boardRounds(day(),Boolean(match?.example)).map(matchId))];
  const number=matchIds.indexOf(matchId(round))+1 || matchIds.length+1;
  const step=round?.saved&&!edit&&!round.rerollId&&!additionalScores.play?'這局已入帳，可再計分或登記下一局。':'在這裡處理目前這局的戰績和積分。';
  return `${header('本局計分',step,`<div class="hero-meta"><strong>第 ${number} 局</strong>${esc(show(day()))}</div>`)}
    <div class="grid"><div class="stack">
    ${activeRound()?.saved&&!edit ? '' : uploadPanel()}
    ${editor()}
    ${drawPanel()}
    </div><aside class="stack">${scorePanel(day())}
    ${matchStatsPanel()}
    <section class="panel pad rules-inline"><details><summary>計分規則</summary><ul>
    <li>三張圖開完整牌池，也可選擇只用總覽。</li><li>同一個對局日期內，每張計分卡、反轉卡和事件卡各抽一次。重骰、加賽及作廢重抽共用當日牌池。</li><li>五人依序得 5／4／3／2／1 分，四人依序得 4／3／2／1 分；同分者平分名次積分。</li><li>有反轉卡可抽時，每次觸發率為 ${reversalChanceText}。</li>
    <li>有金色事件卡可抽時，每筆新計分入帳後有 ${eventChanceText} 機率觸發事件。</li>
    </ul></details><a class="quick" href="#deck">${icon('book')} 查看 ${cards.length+reversals.length+eventCards.length} 張牌的規則</a></section>
    </aside></div>`;
}
function history() {
  const round=viewedRound();
  if(round) return historyDetail(round);
  const dates=[...new Set(state.rounds.filter(item=>item.saved).map(item=>item.match.date))].sort().reverse();
  const rounds=savedOn(historyDate);
  const matches=rounds.filter(item=>!item.matchId);
  return `${header('歷史戰績','按日期查看當日總分、抽到的卡和反轉結果。')}
  <div class="grid"><section class="panel pad">
    ${panelHead('當日對局')}
    <div class="filter">
      <label class="field history-date">日期<input class="filter-date" id="history-date" type="date" value="${esc(historyDate)}"></label>
      ${dates.length? `<label class="field history-date">有紀錄的日期<select id="history-recent"><option value="">選擇已記錄日期</option>${dates.map(date=>`<option value="${date}" ${date===historyDate?'selected':''}>${show(date)}</option>`).join('')}</select></label>`:''}
    </div>
    ${historyQuery().has('round')?'<p class="notice" role="status">找不到這場對局，可從下方重新選擇。</p>':''}
    <div class="history-list">${matches.length?matches.map((round,i)=>{
      const count=matchScores(round).length;
      const card=round.cardSnapshot ?? cardDetails(round.cardId,round.scoringVersion ?? 1);
      const reversal=roundReversal(round);
      return `<div class="history-row"><div><strong>第 ${i+1} 局 · ${count>1?`${count} 筆計分`:esc(card?.name)}</strong><p class="subtle">${esc(round.match.time||'未記時間')}${round.match.example?' · 試玩範例':''}${count===1&&reversal?` · 反轉 ${esc(reversal.name)}`:''}</p></div><a class="btn secondary" href="${historyHref(historyDate,round.id)}" aria-label="查看戰報，第 ${i+1} 局">查看戰報</a></div>`;
    }).join(''):'<p class="empty">這天還沒有已入帳的對局。</p>'}</div>
  </section><aside>${scorePanel(historyDate,rounds.length>0&&rounds.every(round=>round.match.example))}</aside></div>`;
}
function historyDetail(round) {
  const index=[...new Set(savedOn(historyDate).map(matchId))].indexOf(matchId(round))+1;
  const scores=matchScores(round);
  const scoreTabs=scores.length>1?`<div class="filter history-score-tabs" role="group" aria-label="這場的計分紀錄">
    ${scores.map((item,i)=>`<a class="btn secondary${item.id===round.id?' selected':''}" href="${historyHref(historyDate,item.id)}" ${item.id===round.id?'aria-current="page"':''}>第 ${i+1} 次計分</a>`).join('')}
    </div>`:'';
  const draft=historyDraft;
  const isReroll=Boolean(draft?.rerollId);
  const pending=unfinishedEvent();
  const canEdit=!pending&&!pendingInPlay(round);
  const results=isReroll ? calculate(draft,round.match) : recordedResults(round);
  const card=isReroll ? cardDetails(draft.rerollId,roundScoring(draft)) : round.cardSnapshot ?? cardDetails(round.cardId,round.scoringVersion ?? 1);
  const hasCards=remainingRoundCards(round).length>0;
  const canReroll=validMatch(round.match)&&hasCards;
  let actions='';
  if(isReroll){
    actions=`<div class="actions">${!reversalRevealed(draft)?button('抽取反轉卡','history-reveal','primary'):button('以這張更新紀錄','history-save','primary',results.length?'':'disabled')}
      ${button('再骰一張','history-reroll','secondary',canReroll?'':'disabled')}${button('取消重骰','history-cancel','soft')}</div>`;
  } else if(!draft&&canEdit){
    actions=`<div class="actions">${button('再計分一次','additional-start','primary',!canReroll||busy?'disabled':'')}${button('再骰一張','history-reroll','secondary',canReroll?'':'disabled')}${button('更正戰績','history-edit','soft')}</div>`;
  } else if(!canEdit&&!pending){
    actions='<p class="notice">這局在本局有尚未確認的變更。<a href="#play">回本局繼續編修</a></p>';
  }
  if(canEdit&&(!draft||isReroll)) actions+=`<p class="subtle">${hasCards?`重骰會重新判定反轉，觸發率為 ${reversalChanceText}。`:exhaustedDayNote}</p>`;
  const displayRound={...(isReroll?draft:round),revealed:isReroll?draft.revealed:true,rerollId:isReroll?draft.rerollId:null};
  return `<div class="history-detail-head">
    <a class="btn soft" href="${historyHref(historyDate)}">${icon('back')} 返回當日對局</a>
    ${header(`第 ${index} 局戰報`,`<time datetime="${esc(historyDate)}">${esc(show(historyDate))}</time>${round.match.time?` · ${esc(round.match.time)}`:''}${round.match.example?' · 試玩範例':''}`)}
    </div>
    <div class="grid"><div class="stack">
    ${scoreTabs}
    ${historyMessage?`<p class="notice good" role="status">${esc(historyMessage)}</p>`:''}
    ${draft?.editing?editor(draft.match,true):''}
    ${additionalScores.history?additionalScorePanel(additionalScores.history):card?resultPanel(displayRound,card,round.match,results,actions,isReroll):`<section class="panel pad">${panelHead('計分結果','這場紀錄的計分卡已無法讀取。')}${actions}</section>`}
    </div><aside class="stack">${scorePanel(historyDate,Boolean(round.match.example),{heading:'當日總積分',allowTieBreak:false})}${matchStatsPanel(round.match,historyStatsGroup,true)}</aside></div>`;
}
const illustratedDeckFaces = {
  star: { frameBounds: [26, 77, 540, 862], ornamentTop: 7, titlePath: 'M 76 506 Q 249 461 425 506' },
  reverse: { frameBounds: [27, 71, 522, 868], ornamentTop: 2, titlePath: 'M 70 514 Q 248 465 429 514' },
  'event-water-ghost': { frameBounds: [36, 103, 530, 845], ornamentTop: 9, titlePath: 'M 76 511 Q 250 466 426 511', copyBreakAfter: '我都沉底了，' },
  destiny: { frameBounds: [20, 135, 521, 891], ornamentTop: 20, titlePath: 'M 65 548 Q 243 511 425 548', copyBreakAfter: '死神的幸運數字是 3，' },
  'last-hit-share': { frameBounds: [22, 76, 546, 869], ornamentTop: 7, titlePath: 'M 65 516 Q 250 451 435 516', copyBreakAfter: '按你打的傷害，' },
  'team-double': { frameBounds: [40, 25, 635, 887], ornamentTop: 0, titlePath: 'M 81 517 Q 250 450 420 517', copyBreakAfter: '全隊都抽中雙倍券，', imageWidth: 675 },
  doctor: { frameBounds: [46, 121, 514, 828], ornamentTop: 48, titlePath: 'M 65 510 Q 250 460 435 510', copyBreakAfter: '打一場，' },
  'imperial-nine-five': { frameBounds: [56, 162, 507, 826], ornamentTop: 42, titlePath: 'M 65 522 Q 250 483 435 522', copyBreakAfter: '戰績上這麼多九跟五，' },
  'event-limit-up': { frameBounds: [66, 117, 500, 826], ornamentTop: 47, titlePath: 'M 65 515 Q 250 452 435 515', copyBreakAfter: '今天跌到谷底，' },
  'match-first-loser': { frameBounds: [79, 140, 540, 862], ornamentTop: 4, titlePath: 'M 104 578 Q 265 526 426 578', copyBreakAfter: '差一點就是第一名，', imageWidth: 584 },
  'human-punching-bag': { frameBounds: [44, 69, 537, 803], ornamentTop: 2, titlePath: 'M 79 528 Q 245 484 411 528', copyBreakAfter: '對面整場都在輸出，', imageWidth: 600 },
  'meal-allowance': { frameBounds: [54, 105, 514, 870], ornamentTop: 2, titlePath: 'M 89 574 Q 246 530 403 574', copyBreakAfter: '蘇總最多就給180，', imageWidth: 574 },
  tank: { frameBounds: [55, 111, 516, 880], ornamentTop: 9, titlePath: 'M 88 560 Q 246 518 404 560', copyBreakAfter: '對面的技能特效，', imageWidth: 584 },
  swap: { frameBounds: [49, 157, 523, 843], ornamentTop: 27, titlePath: 'M 100 546 Q 246 486 392 546', copyBreakAfter: '第一名跟最後一名換座位，', imageWidth: 584 },
  'event-half-totals': { frameBounds: [44, 61, 558, 876], ornamentTop: 5, titlePath: 'M 92 550 Q 249 502 406 550', copyBreakAfter: '今天的努力都算數，', imageWidth: 600 },
  'teamfight-opener': { frameBounds: [54, 110, 511, 857], ornamentTop: 5, titlePath: 'M 91 529 Q 241 481 391 529', copyBreakAfter: '我先把人留住，', imageWidth: 585 },
  'operator-zero': { frameBounds: [44, 47, 575, 880], ornamentTop: 5, titlePath: 'M 91 562 Q 252 501 413 562', copyBreakAfter: '您撥打的三項服務，', imageWidth: 600 },
  'match-late-third': { frameBounds: [29, 50, 554, 882], ornamentTop: 3, titlePath: 'M 91 572 Q 244 532 397 572', copyBreakAfter: '我不是遲到，', imageWidth: 584 },
  'copy-paste': { frameBounds: [29, 61, 560, 887], ornamentTop: 1, titlePath: 'M 83 545 Q 248 488 415 545', copyBreakAfter: '這三欄是你填的，', imageWidth: 584 },
  'good-deeds': { frameBounds: [53, 67, 540, 875], ornamentTop: 1, titlePath: 'M 84 566 Q 245 521 406 566', copyBreakAfter: '人頭讓給你，', imageWidth: 600 },
  'leader-tax': { frameBounds: [43, 95, 513, 858], ornamentTop: 1, titlePath: 'M 86 578 Q 240 524 394 578', copyBreakAfter: '三分以內免稅，', imageWidth: 584 },
};

function illustratedFrameStyle(face, imageWidth) {
  // Measure the four structural rails in source pixels. Ornaments may extend past them.
  const [left, top, right, bottom] = face.frameBounds;
  const bodyHeight = bottom - top;
  return `--art-x:${left / imageWidth};--art-y:${top / 900};--art-w:${(right - left) / imageWidth};--art-h:${bodyHeight / 900};--ornament-overhang:${(top - face.ornamentTop) / bodyHeight * 100}%;`;
}

function tarotEntry(item, category) {
  const type=category==='event'?'事件卡':categoryNames[category] ?? '反轉卡';
  const name=esc(item.name);
  const backId=`deck-rule-${esc(item.id)}`;
  const rule = item.rule ?? item.description;
  const fourPoints = {chosen:'1／3／4／2',reverse:'1／2／3／4',swap:'1／3／2／4',
    'team-double':'8／6／4／2','empty-promise':'0／0／0／0','small-comeback':'4／3／3／3',
    'even-number-pickup':'4／4／2／2'};
  const fivePlayerPoints = item.points?.join('／') ?? '5／4／3／2／1';
  const fourPlayerPoints = category === 'reversal' ? (item.fourPlayerPoints?.join('／') ?? fourPoints[item.id]) : '4／3／2／1';
  const rankOrder = category === 'reversal' ? '按當局原始名次配分。' : '依名次配分。';
  const points = item.pointsNote ?? (item.dailyBonuses
    ? '總榜並列者平分所占名次的加分或扣分。'
    : `${rankOrder}五人局 ${fivePlayerPoints} 分。${fourPlayerPoints?`四人局 ${fourPlayerPoints} 分。`:''}並列者平分所占名次的分數。`);
  const face = illustratedDeckFaces[item.id];
  const imageWidth = face?.imageWidth ?? 563;
  const titlePathId = `card-title-path-${esc(item.id)}`;
  const punch = item.punch ?? '';
  const firstLine = face?.copyBreakAfter;
  const copy = firstLine && punch.startsWith(firstLine)
    ? `${esc(firstLine)}<br>${esc(punch.slice(firstLine.length))}`
    : esc(punch);
  const artwork = face ? `
            <img class="carved-scene" src="art/card-frames/illustrated/${esc(item.id)}.png" width="${imageWidth}" height="900" alt="" loading="lazy" decoding="async">
            <div class="tarot-caption carved-ribbon-title">
              <h2 class="sr-only">${name}</h2>
              <svg viewBox="0 0 500 800" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                <defs><path id="${titlePathId}" d="${esc(face.titlePath)}"/></defs>
                <text text-anchor="middle"><textPath href="#${titlePathId}" startOffset="50%">${name}</textPath></text>
              </svg>
            </div>
            <p class="carved-copy"><span>${copy}</span></p>` : `
            <div class="carved-frame" aria-hidden="true">
              <span class="carved-crest"></span>
              <span class="carved-window"></span>
              <span class="carved-plaque"></span>
              <span class="carved-base"></span>
            </div>
            <div class="carved-illustration" aria-hidden="true">${tarotArt(item.id)}</div>
            <div class="tarot-caption"><h2>${name}</h2></div>
            <p class="carved-copy">${esc(punch)}</p>`;
  const faceStyle = face ? ` style="${illustratedFrameStyle(face, imageWidth)}"` : '';
  return `<article class="tarot-entry" aria-label="${esc(type)}">
    <div class="deck-flipper">
      <div class="deck-faces">
        <div class="tarot-frame tarot-${esc(category)} deck-front" aria-hidden="false" data-card-id="${esc(item.id)}"${[...item.name].length>7?' data-long-name':''}>
          <div class="carved-face${face ? ' carved-face-illustrated' : ''}"${faceStyle}>
            <div class="carved-artwork">${artwork}</div>
          </div>
        </div>
        <div class="tarot-frame deck-back tarot-${esc(category)}" id="${backId}" aria-hidden="true">
          <strong class="deck-back-title">${name}</strong>
          ${category==='reversal'||category==='event'?`<span class="reversal-scope">${category==='reversal'?'影響當局計分':item.id===limitUpEventId?'影響後續 3 筆計分':'影響當日總榜'}</span>`:''}
          ${item.punch?`<p class="deck-back-punch">${esc(item.punch)}</p>`:''}
          <span class="deck-back-label">${category==='event'?'事件效果':'評分標準'}</span>
          <p class="deck-back-rule">${esc(rule)}</p>
          <p class="deck-back-points">${points}</p>
        </div>
      </div>
      <button type="button" class="deck-flip-toggle" data-action="flip-card" data-card-name="${name}" data-rule-label="${category==='event'?'事件效果':'評分標準'}" aria-expanded="false" aria-controls="${backId}" aria-label="查看${name}的${category==='event'?'事件效果':'評分標準'}"></button>
    </div>
  </article>`;
}
function flipDeckCard(button) {
  const flipper=button.closest('.deck-flipper');
  const isFlipped=flipper.classList.toggle('is-flipped');
  flipper.querySelector('.deck-front').setAttribute('aria-hidden',String(isFlipped));
  flipper.querySelector('.deck-back').setAttribute('aria-hidden',String(!isFlipped));
  button.setAttribute('aria-expanded',String(isFlipped));
  button.setAttribute('aria-label',isFlipped?`翻回${button.dataset.cardName}的牌面`:`查看${button.dataset.cardName}的${button.dataset.ruleLabel}`);
}
function deck() {
  const options = {all:'全部',...categoryNames, reversal:'反轉卡',event:'事件卡'};
  const descriptions = {
    skill:'直接比單項表現，像是輸出、承傷或助攻。',
    fun:'把幾項戰績放進公式，算出這場誰最符合卡名。',
    chaos:'比一個好笑的條件，像是誰的經濟末兩碼最接近 88，或誰的戰績最像同一個弟弟代打。',
    reversal:'每筆計分先抽反轉卡，決定這一筆的分數或計分流程。',
    event:`每筆新計分入帳後，有 ${eventChanceText} 機率翻出一張金牌，調整總榜或影響後續計分。`
  };
  const which=cards.filter(item=>deckFilter==='all'||deckFilter===item.category);
  const possible=deckFilter==='all'||deckFilter==='reversal'?reversals:[];
  const events=deckFilter==='all'||deckFilter==='event'?eventCards:[];
  const subtitle=descriptions[deckFilter] ?? `${cards.length} 張計分卡、${reversals.length} 張反轉卡和 ${eventCards.length} 張事件卡。點牌查看規則。`;
  return `${header('牌庫',subtitle)}
  <div class="filter" aria-label="牌庫分類">${Object.entries(options).map(([id,label])=>button(label,'filter',deckFilter===id?'secondary selected':'secondary',`data-filter="${id}" aria-pressed="${deckFilter===id}"`)).join('')}</div>
  <section class="deck-grid" data-deck-category="${deckFilter}" aria-label="卡片規則">
  ${which.map(item=>tarotEntry(item,item.category)).join('')}
  ${possible.map(item=>tarotEntry(item,'reversal')).join('')}
  ${events.map(item=>tarotEntry(item,'event')).join('')}
  </section>`;
}
function readScoreBoard() {
  const list=root.querySelector('[data-score-board]');
  if (!list) return null;
  const top=list.getBoundingClientRect().top;
  const rows=new Map([...list.querySelectorAll('[data-score-player]')].map((row,index)=>[
    row.dataset.scorePlayer,{row,index,rank:Number(row.dataset.scoreRank),top:row.getBoundingClientRect().top-top}
  ]));
  return {key:list.dataset.scoreBoard,rows};
}

function animateRankChanges(before, after) {
  if (!before || after?.key!==before.key) return false;
  const changes=[];
  for (const [id,current] of after.rows) {
    const previous=before.rows.get(id);
    if (previous?.rank===current.rank && previous.index===current.index) continue;
    const direction=!previous?'new':current.rank<previous.rank?'up':current.rank>previous.rank?'down':'';
    changes.push({current,previous,direction});
  }
  if (!changes.length) return false;

  const show = () => {
    pendingRankMotion?.observer.disconnect();
    pendingRankMotion=undefined;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const {current,previous,direction} of changes) {
      const {row}=current;
      if (direction) {
        const label={up:'排名上升',down:'排名下降',new:'首次入榜'}[direction];
        row.dataset.rankChange=direction;
        row.querySelector('.rank').insertAdjacentHTML('beforeend',`<span class="rank-change-icon" title="${label}">${icon(direction==='new'?'rankNew':'rankArrow')}</span><span class="sr-only">，${label}</span>`);
      }
      const offset=previous ? previous.top-current.top : 8;
      if (!reduced && offset && typeof row.animate==='function') {
        row.animate([{transform:`translateY(${offset}px)`,opacity:previous?1:.68},{transform:'translateY(0)',opacity:1}],
          {duration:510,easing:'cubic-bezier(.18,.75,.28,1)'});
      }
    }
  };

  if (!window.IntersectionObserver) {
    show();
    return true;
  }
  const visiblePortion=.35;
  const observer = new IntersectionObserver(entries=>{
    if (pendingRankMotion?.observer===observer && entries.some(entry=>entry.intersectionRatio>=visiblePortion)) show();
  },{threshold:visiblePortion});
  pendingRankMotion={observer,before};
  for (const {current} of changes) observer.observe(current.row);
  return true;
}

function render(focus) {
  const before=readScoreBoard();
  const waitingBefore=pendingRankMotion?.before;
  pendingRankMotion?.observer.disconnect();
  pendingRankMotion=undefined;
  const view=route();
  if(view==='history'){
    const date=historyQuery().get('date');
    if(date&&/^\d{4}-\d\d-\d\d$/.test(date)) historyDate=date;
  }
  for(const link of document.querySelectorAll('nav [data-view]')) {
    if(link.dataset.view==='history') link.setAttribute('href',historyHref(historyDate));
    if(link.dataset.view===view) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
  }
  const pending=unfinishedEvent();
  const showEvent=pending&&(view==='play'||viewedRound()?.id===pending.id);
  const reminder=pending&&!showEvent&&view==='history'
    ? `<p class="notice">有尚未完成的抽牌流程。<a href="${historyHref(pending.match.date,pending.id)}">繼續處理</a></p>`
    : '';
  const content=showEvent?eventPlay(pending):({play,history,deck}[view]());
  root.innerHTML=(storageIssue?`<p class="notice" role="status">${esc(storageIssue)}</p>`:'')+reminder+content;
  const after=readScoreBoard();
  if (!animateRankChanges(before,after)) animateRankChanges(waitingBefore,after);
  if(focus) requestAnimationFrame(()=>document.querySelector(focus)?.focus());
}
function localId() { return typeof crypto.randomUUID==='function' ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint32Array(4))].map(i=>i.toString(16)).join('-'); }

function startNew(renderNow = true) {
  syncActive(null);
  additionalScores.play=null;
  match=null; uploads=[]; status=''; tone=''; uncertain.clear(); overallReset();
  persist();
  if(renderNow) render();
}
function overallReset(){matchStatsGroup='overview';edit=false; review=false; overviewOnly=false; sideOverride=null; rosterReview=false;}
function resumeRound(id) {
  const round=state.rounds.find(item=>item.id===id);
  if(!round) return;
  syncActive(id); persist();
  match=structuredClone(round.match); uploads=[]; uncertain.clear(); status=''; overallReset(); review=true;
  edit=!round.saved;
  render('#result-h');
}
async function runRecognition() {
  if(busy||!uploads.length) return;
  busy=true; stage='準備辨識截圖…'; edit=true; review=false; uncertain.clear(); status=''; rosterReview=false;
  render();
  try {
    const files=uploads.map(item=>item.file);
    const overrides=Object.fromEntries(uploads.filter(item=>item.override).map(item=>[item.file.name,item.override]));
    const data=await recognizeBatch(files,sideOverride,text=>{
      stage=text; const label=document.querySelector('.progress span'); if(label) label.textContent=text; announce(text);
    },overrides);
    const blank=blankMatch();
    blank.date=''; blank.time='';
    blank.side=data.side||'left';
    const reused=activeRound()?.match;
    const next=reused ? structuredClone(reused) : blank;
    next.side=blank.side;
    const anchor=data.readings.find(item=>item.kind==='overview') || data.readings[0];
    if(anchor&&!reused) next.rows=anchor.ordered.map(id=>({...players.find(p=>p.id===id)}));
    const seen=new Set();
    const mismatches=[];
    for(const inspection of data.inspected) {
      const item=uploads.find(slot=>slot.file===inspection.file);
      item.kind=inspection.kind;
      item.manual=!Object.hasOwn(groups,inspection.kind);
      item.read=false;
      if(seen.has(inspection.kind)&&Object.hasOwn(groups,inspection.kind)) item.manual=true;
      seen.add(inspection.kind);
    }
    for(const report of data.readings) {
      const item=uploads.find(slot=>slot.file===report.file);
      if(anchor&&report!==anchor&&report.rows.filter((r,i)=>Number.isFinite(r.rating)&&Number.isFinite(anchor.rows[i].rating)&&r.rating!==anchor.rows[i].rating).length>=2) {
        mismatches.push(groupNames[report.kind]);
        item.manual=true;
        continue;
      }
      if(report.kind==='overview') {
        next.date=report.date||next.date;
        next.time=report.time||next.time;
        next.teamKills=report.teamKills??next.teamKills;
        if(next.teamKills===null && report.rows.every(row=>Number.isInteger(row.kills))) {
          next.teamKills=report.rows.reduce((total,row)=>total+row.kills,0);
          uncertain.add('teamKills');
        }
      }
      for(const [index,numbers] of report.rows.entries()) {
        const id=report.ordered[index];
        const target=next.rows.find(row=>row.id===id);
        if(!target) continue;
        if(report.kind!=='overview'&&Number.isFinite(target.rating)) delete numbers.rating;
        Object.assign(target,numbers);
      }
      for(const [i,field] of report.uncertain) uncertain.add(`${i}.${field}`);
      item.read=true;
    }
    match=next; match.example=false;
    match.detectedNames=data.found || [];
    rosterReview=Boolean(data.sideReview);
    if(mismatches.length) updateStatus(`${mismatches.join('、')}的評分和總覽對不上，請重新選同一局的截圖。`);
    else if(uploads.some(item=>item.manual)) updateStatus('有重複的圖別或辨識不到的頁面。可指定正確圖別後重新辨識。');
    else if(!data.readings.some(item=>item.kind==='overview')) updateStatus('請補傳總覽，或手動填入總覽資料。');
    else if(rosterReview||uncertain.size||issues()) updateStatus('已帶入辨識結果，請核對標示的欄位和五人順序。');
    else if(match.rows.some(row=>!row.hero)) updateStatus('已讀取戰績。未辨識到的英雄，可以展開玩家欄位補填。',true);
    else updateStatus('已讀取戰績，請確認後翻牌。',true);
  } catch(error) {
    console.error(error);
    match ||= blankMatch();
    updateStatus('辨識沒有完成。可重新辨識，或在下方核對區手動補上數字。');
  } finally { busy=false; stage=''; render(); }
}
function receiveFiles(incoming) {
  if(busy||!incoming?.length) return;
  if(match?.example || activeRound()?.saved) startNew(false);
  const incomingImages=[...incoming].filter(file=>/\.(png|jpe?g|webp)$/i.test(file.name)||/^image\/(png|jpeg|webp)$/.test(file.type));
  if(!incomingImages.length) { updateStatus('請選 PNG、JPG 或 WebP 格式的戰績圖。'); render(); return; }
  const incomingKeys=new Set(incomingImages.map(file=>file.name));
  uploads=uploads.filter(item=>!incomingKeys.has(item.file.name));
  for(const file of incomingImages) uploads.push({file});
  if(uploads.length>3) uploads=uploads.slice(-3);
  runRecognition();
}
function confirm(baseOnly) {
  if(!signed()){updateStatus(issues()||'請完成戰績核對。');render();return;}
  const round=activeRound();
  if(round) {
    if(!calculate(round,match).length) {
      updateStatus('請補齊原本抽中這張卡所需的數字。'); render(); return;
    }
    edit=true; review=true;
    updateStatus('已套用更正，請在下方確認入帳。',true);
    render('#result-h'); return;
  }
  const signature=matchSignature(match);
  const existing=signature&&state.rounds.find(item=>item.signature===signature || matchSignature(item.match)===signature);
  if(existing){
    const importedHeroes=new Map(match.rows.map(row=>[row.id,row.hero]));
    for(const row of existing.match.rows) {
      const hero=importedHeroes.get(row.id);
      if(!row.hero&&hero) row.hero=hero;
    }
    resumeRound(existing.id);announce('已開啟同一局的原紀錄。');return;
  }
  overviewOnly=baseOnly; review=true; edit=false;
  updateStatus(baseOnly?'總覽核對完成，可從基本牌池翻牌。':'戰績核對完成，可以翻牌。',true);
  render('[data-action="draw"]');
}
const pickRollCallStart = (cardId, current) => cardId==='roll-call' ? Math.floor(Math.random()*scoringRows(current).length) : undefined;
function draw() {
  if(!review||busy||activeRound()||!signed()) return;
  const pool=remainingScoreCards(match,overviewOnly);
  animateScoreDraw(pool,()=>pickCard(pool),(card,unluckyField)=>{
    const id=localId();
    state.rounds.push({id,signature:matchSignature(match),match:structuredClone(match),cardId:card.id,rollCallStart:pickRollCallStart(card.id,match),
      unluckyField,reversalId:null,reversalSnapshot:null,scoringVersion,overviewOnly,revealed:false,saved:false});
    rememberDayCard(match,card.id);
    syncActive(id);
    persist();
  },()=>render('#result-h'));
}
const pickCard=pool=>pool[Math.floor(Math.random()*pool.length)];
function animateReroll(round,current,complete,revealed) {
  const pool=remainingRoundCards(round,current);
  animateScoreDraw(pool,()=>pickCard(pool),(next,unluckyField)=>{
    round.rerollId=next.id;
    round.rerollCallStart=pickRollCallStart(next.id,current);
    round.rerollUnluckyField=unluckyField;
    round.rerollVersion=scoringVersion;
    round.rerollReversalId=null;
    round.rerollRevealed=false;
    revealed?.();
    rememberDayCard(current,next.id);
    persist();
  },complete);
}
function revealReversal(round,currentMatch=round===activeRound()?match:round?.match) {
  if(!round || reversalRevealed(round)) return;
  const pool=remainingCards(eligibleReversals(remainingRoundCards(round,currentMatch).length>0),currentMatch);
  const draw=()=>{
    const id=drawReversal(Math.random,pool);
    const card=reversals.find(item=>item.id===id) ?? null;
    if(round.rerollId) {
      round.rerollReversalId=id;
      round.rerollRevealed=true;
    } else {
      round.reversalId=id;
      round.reversalSnapshot=card;
      round.revealed=true;
    }
    if (id) rememberDayCard(currentMatch,id);
    persist();
    return card ? {...card,description:reversalText(card,currentMatch)} : null;
  };
  if (!pool.length) {
    draw();
    render('#result-h');
    announce('當日已沒有可抽的反轉卡，照計分卡結果結算。');
    return;
  }
  animateReversalDraw(draw,card=>{
    render('#result-h');
    announce(card?'反轉卡已抽出。':'這次沒有觸發反轉卡。');
  });
}
function reroll() {
  const round=activeRound();
  if(!round||busy||!signed()) return;
  animateReroll(round,match,()=>{
    render('#result-h');
    announce('已重骰計分卡，請按抽取反轉卡。');
  });
}
function clearReroll(round) {
  delete round.rerollId;
  delete round.rerollCallStart;
  delete round.rerollUnluckyField;
  delete round.rerollVersion;
  delete round.rerollReversalId;
  delete round.rerollRevealed;
}
const storedResults = results => results.map(row=>({...row,value:Number.isFinite(row.value)?row.value:null}));
function commitRound(round,current,selection=round) {
  if(!reversalRevealed(selection)) return false;
  const results=calculate(selection,current);
  if(!results.length) return false;
  const matchChanged=round.saved&&JSON.stringify(round.match)!==JSON.stringify(current);
  const linkedScores=matchChanged ? matchScores(round).filter(item=>item.id!==round.id) : [];
  const linkedResults=linkedScores.map(item=>settle(current,item.cardId,item.reversalId,roundReversal(item),item.scoringVersion ?? 1,item.rollCallStart,item.unluckyField));
  if(linkedResults.some(result=>!result.length)) return false;

  const before=boardKey(round.match.date,Boolean(round.match.example));
  const after=boardKey(current.date,Boolean(current.example));
  const cardId=roundCardId(selection);
  const reversal=selectedReversal(selection);
  delete state.tiebreak[after];
  if(round.saved) delete state.tiebreak[before];
  for(const [index,item] of linkedScores.entries()) {
    item.match=structuredClone(current);
    item.results=storedResults(linkedResults[index]);
  }
  round.signature ||= matchSignature(current);
  round.match=structuredClone(current);
  round.cardId=cardId;
  round.rollCallStart=selectedRollCallStart(selection);
  round.unluckyField=selectedUnluckyField(selection);
  round.scoringVersion=roundScoring(selection);
  round.cardSnapshot=cardDetails(cardId,round.scoringVersion);
  round.reversalId=reversal?.id ?? null;
  round.reversalSnapshot=reversal;
  round.results=storedResults(results);
  clearReroll(round);
  round.revealed=true;
  round.saved=true;
  if (before!==after) state.dailyDraws=restoreDailyDraws(state);
  return true;
}
function save() {
  const round=activeRound();
  if(!round||!reversalRevealed(round)||!signed()) return;
  const updated=round.saved;
  const newReversal=!updated||Boolean(round.rerollId);
  if(!commitRound(round,match)){
    const message=document.querySelector('#review-error');
    if(message){
      message.textContent='請補齊這場各筆計分使用的戰績數字。';
      message.hidden=false;
      message.scrollIntoView({block:'nearest'});
    }
    announce('請補齊這場各筆計分使用的戰績數字。');
    return;
  }
  if (!updated) {
    const originalIndex=state.rounds.indexOf(round);
    state.rounds.splice(originalIndex,1);
    state.rounds.push(round);
  }
  if (newReversal) applyScoringEffects(round,!updated);
  historyDate=match.date;
  edit=false; review=true;
  showSavedScore(round,updated?'本局分數已更新。':'本局已入帳。');
}
function applyScoringEffects(round,newScore) {
  const card=workflowCard(round.reversalId);
  if (card) {
    const workflow={id:card.id,status:'pending',newScore};
    if (card.id==='event-void-score') workflow.originalCard=round.cardSnapshot.name;
    (round.workflows ??= []).push(workflow);
  }
  if (newScore&&!isVoidedScore(round)) attachEvent(round);
}
function attachEvent(round) {
  const {match: current}=round;
  round.event = drawEvent(remainingCards(eligibleEvents(current,earlierRounds(round)),current));
  if (round.event) {
    rememberDayCard(current,round.event.id);
    freshEventId=round.id;
  }
}
function showSavedScore(round,message) {
  persist();
  const sealed=round.event?.status==='sealed';
  const workflow=pendingWorkflow(round);
  render(sealed||workflow?'#event-action':'#result-h');
  announce(sealed?`${message}金色事件出現了。`:isVoidedScore(round)?'這筆計分已作廢，請重新抽牌。':message);
}
function sourceOfAdditionalScore() {
  const view=route();
  if(view==='history') return viewedRound();
  if(view==='play') return activeRound();
}
function startAdditionalScore() {
  const view=route();
  const source=sourceOfAdditionalScore();
  if(!source?.saved||busy||additionalScores[view]||pendingInPlay(source)||historyDraft||!validMatch(source.match)) return;
  drawAdditionalScore(source,draft=>{additionalScores[view]=draft;},()=>{
    historyMessage='';
    render('#result-h');
    announce('已抽出本次計分的卡片，確認後會新增一筆積分。');
  });
}
function drawAdditionalScore(source,selectDraft,complete) {
  const pool=remainingRoundCards(source);
  animateScoreDraw(pool,()=>pickCard(pool),(card,unluckyField)=>{
    selectDraft({
      id:localId(),matchId:matchId(source),sourceRoundId:source.id,match:structuredClone(source.match),cardId:card.id,
      rollCallStart:pickRollCallStart(card.id,source.match),unluckyField,
      reversalId:null,reversalSnapshot:null,scoringVersion,
      overviewOnly:source.overviewOnly,revealed:false,saved:false
    });
    rememberDayCard(source.match,card.id);
    persist();
  },complete);
}
function saveAdditionalScore() {
  const view=route();
  const round=additionalScores[view];
  const source=sourceOfAdditionalScore();
  if(!round||!source?.saved||round.matchId!==matchId(source)||!commitRound(round,round.match)) return;
  additionalScores[view]=null;
  recordAdditionalScore(round,view);
}
function recordAdditionalScore(round,view) {
  delete round.sourceRoundId;
  state.rounds.push(round);
  applyScoringEffects(round,true);
  historyDate=round.match.date;
  if(view==='history'){
    window.history.replaceState(null,'',historyHref(historyDate,round.id));
    historyMessage='新增的計分已入帳。';
  } else {
    syncActive(round.id);
    match=structuredClone(round.match);
    edit=false; review=true;
  }
  showSavedScore(round,'新增的計分已入帳。');
}
function eventResultView(round) {
  if (route()==='play' && matchId(activeRound())===matchId(round)) return 'play';
  historyDate=round.match.date;
  window.history.replaceState(null,'',historyHref(historyDate,round.id));
  return 'history';
}
async function openEvent(trigger) {
  const round=unfinishedEvent();
  if (round?.event?.status!=='sealed' || openingEventId===round.id) return;
  const event=round.event;
  const example=Boolean(round.match.example);
  const card=eventDetails(event) ?? workflowCard(event.id);
  if (!card) return;
  const origin=location.hash;
  openingEventId=round.id;
  trigger.setAttribute('aria-disabled','true');
  trigger.classList.add('is-opening');
  const animations=trigger.querySelector('.gold-flip')?.getAnimations?.() ?? [];
  await Promise.allSettled(animations.map(animation=>animation.finished));
  openingEventId=null;

  let outcome='';
  if (event.id===limitUpEventId) {
    const ranking=dailyTotals(leagueRounds(example),round.match.date);
    if (card.effectVersion) event.playerIds=pickLimitUpPlayers(ranking);
    else event.playerId=pickLimitUpPlayer(ranking);
    const names=limitUpNames(event);
    if (names.length) outcome=`${names.join('、')}${names.length>1?'各':''}取得 3 筆漲停加成。`;
    event.status='done';
  } else if (event.id==='event-half-totals') {
    outcome='當日總榜減半。';
    event.status='done';
  } else if (!workflowCard(event.id)) {
    event.status='done';
    outcome='當日總榜已結算。';
  } else {
    event.status='pending';
    if (event.id==='event-void-score') {
      event.originalCard=round.cardSnapshot?.name ?? cardDetails(round.cardId,round.scoringVersion ?? 1)?.name ?? '原計分卡';
    }
  }
  delete state.tiebreak[boardKey(round.match.date,Boolean(round.match.example))];
  persist();
  if (location.hash===origin) {
    if (event.status==='done') eventResultView(round);
    render(pendingWorkflow(round)?'#event-heading':'#result-h');
  } else if (route()!=='deck') {
    render();
  }
  announce(outcome?`${card.name}。${outcome}` : card.name);
}
function drawEventScore() {
  const round=unfinishedEvent();
  const workflow=pendingWorkflow(round);
  if (!workflow||workflow.draft||round.rerollId) return;
  if (isVoidedScore(round)) animateReroll(round,round.match,()=>render('#result-h'));
  else drawAdditionalScore(round,draft=>{workflow.draft=draft;},()=>render('#result-h'));
}
function skipExhaustedWorkflow() {
  const round=unfinishedEvent();
  const workflow=pendingWorkflow(round);
  if (!workflow||workflow.draft||round.rerollId||remainingRoundCards(round).length) return;
  const replacesEntry=isVoidedScore(round)&&workflow.newScore;
  workflow.status='skipped';
  if (replacesEntry&&!round.event) attachEvent(round);
  eventResultView(round);
  showSavedScore(round,'當日計分牌已用完，原計分保留。');
}
function confirmEventScore() {
  const round=unfinishedEvent();
  const workflow=pendingWorkflow(round);
  if (!workflow) return;
  if (isVoidedScore(round)) {
    if (!round.rerollId||!commitRound(round,round.match)) return;
    workflow.status='done';
    applyScoringEffects(round,Boolean(workflow.newScore));
    eventResultView(round);
    showSavedScore(round,'重抽計分已入帳。');
    return;
  }
  const draft=workflow.draft;
  if (!draft||!commitRound(draft,draft.match)) return;
  workflow.status='done';
  workflow.addedRoundId=draft.id;
  delete workflow.draft;
  recordAdditionalScore(draft,eventResultView(round));
}
function editHistoryRound(rerolling) {
  const round=viewedRound();
  if(!round||pendingInPlay(round)) return;
  const draft=historyDraft ?? {...round,match:structuredClone(round.match),rerollId:null};
  if(rerolling){
    if(!validMatch(draft.match)) return;
    animateReroll(draft,draft.match,()=>{
      historyMessage='';
      render('#result-h');
      announce('已重骰計分卡，請按抽取反轉卡。');
    },()=>{
      draft.editing=false;
      historyDraft=state.historyReroll=draft;
    });
    return;
  }
  draft.editing=true;
  historyDraft=draft;
  historyMessage='';
  render('#review');
}
function saveHistoryRound() {
  const round=viewedRound();
  const draft=historyDraft;
  if(!round||!draft||pendingInPlay(round)) return;
  if(!validMatch(draft.match)||!commitRound(round,draft.match,draft)){
    const message=document.querySelector('#review-error');
    if(message){
      message.textContent=issues(draft.match)||'請補齊這場各筆計分使用的戰績數字。';
      message.hidden=false;
      announce(message.textContent);
    }
    return;
  }
  if(matchId(activeRound())===matchId(round)) match=structuredClone(round.match);
  if(historyDate!==round.match.date) window.history.replaceState(null,'',historyHref(round.match.date,round.id));
  historyDraft=state.historyReroll=null;
  if (draft.rerollId) applyScoringEffects(round,false);
  historyMessage=draft.rerollId?'已更新這局的計分卡、反轉和積分。':'已儲存這局的戰績更正。';
  persist(); render('#result-h');
}
root.addEventListener('click',event=>{
  const target=event.target.closest('[data-action]');
  if(!target||target.disabled) return;
  const action=target.dataset.action;
  if (unfinishedEvent()&&!['event-reveal','event-draw','event-reversal','event-confirm','event-skip','filter','flip-card','match-stats-view'].includes(action)) return;
  const actions = {
    pick:()=>document.querySelector('#photos').click(),
    retry:runRecognition,
    manual:()=>{match=blankMatch(); edit=true; render();},
    sample:()=>{startNew(false);match=sample();edit=true;updateStatus('已載入試玩範例。',true);render();},
    extra:()=>{match.showAll=true;render();},
    confirm:()=>confirm(false),
    'overview-only':()=>confirm(true),
    draw,
    reroll,
    'cancel-reroll':()=>{clearReroll(activeRound());persist();render('#result-h');},
    reveal:()=>revealReversal(activeRound()),
    save,
    'event-reveal':()=>openEvent(target),
    'event-draw':drawEventScore,
    'event-reversal':()=>{
      const round=unfinishedEvent();
      const workflow=pendingWorkflow(round);
      if (workflow) revealReversal(workflow.draft ?? (round.rerollId?round:null),round.match);
    },
    'event-confirm':confirmEventScore,
    'event-skip':skipExhaustedWorkflow,
    'additional-start':startAdditionalScore,
    'additional-reveal':()=>revealReversal(additionalScores[route()]),
    'additional-reroll':()=>{
      const round=additionalScores[route()];
      if(round) animateReroll(round,round.match,()=>render('#result-h'));
    },
    'additional-save':saveAdditionalScore,
    'additional-cancel':()=>{additionalScores[route()]=null;persist();render('[data-action="additional-start"]');},
    next:()=>startNew(),
    edit:()=>{edit=true;render();document.querySelector('#review')?.scrollIntoView({block:'start'});},
    filter:()=>{deckFilter=target.dataset.filter;render(`[data-filter="${deckFilter}"]`);},
    'flip-card':()=>flipDeckCard(target),
    'match-stats-view':()=>{
      const group=target.dataset.statsGroup;
      const round=viewedRound();
      if(round) historyStatsGroup=group;
      else matchStatsGroup=group;
      const pending=unfinishedEvent();
      document.querySelector('#match-stats').outerHTML=pending&&(route()==='play'||pending.id===round?.id)
        ? matchStatsPanel(pending.match,group)
        : round ? matchStatsPanel(round.match,group,true) : matchStatsPanel();
      document.querySelector(`[data-stats-group="${group}"]`)?.focus({preventScroll:true});
    },
    'history-edit':()=>editHistoryRound(false),
    'history-reroll':()=>editHistoryRound(true),
    'history-reveal':()=>revealReversal(historyDraft),
    'history-save':saveHistoryRound,
    'history-cancel':()=>{
      const action=historyDraft?.rerollId?'history-reroll':'history-edit';
      historyDraft=state.historyReroll=null;
      persist();
      render(`[data-action="${action}"]`);
    }
  };
  actions[action]?.();
});
function applyField(input) {
  const field=input.dataset.field;
  const historical=route()==='history';
  const current=historical?historyDraft?.match:match;
  if(!current||!field) return;
  const parts=field.split('.');
  let value=input.type==='number' ? (input.value===''?null:input.valueAsNumber) : input.value;
  if(input.type==='number'&&value!==null&&(!Number.isFinite(value)||value<0||(!field.endsWith('rating')&&!Number.isInteger(value)))) {
    value=null;
    input.setAttribute('aria-invalid','true');
  } else { input.removeAttribute('aria-invalid'); if(!historical) uncertain.delete(field); }
  if(parts[1]==='hero') value=value.trim();
  if(parts.length===1) current[field]=value;
  else {
    const row=current.rows[Number(parts[0])];
    if(parts[1]==='id' && current.scoringIds?.includes(row.id)) {
      current.scoringIds = current.scoringIds.map(id=>id===row.id?value:id);
    }
    row[parts[1]]=value;
    if(parts[1]==='id') Object.assign(row,players.find(player=>player.id===value));
  }
  const message=document.querySelector('#review-error');
  if(message){const text=issues(current); message.hidden=!text; message.textContent=text;}
  const overview=document.querySelector('[data-action="overview-only"]');
  if(overview) overview.disabled=busy||!signed();
}
root.addEventListener('input',event=>applyField(event.target));
root.addEventListener('change',event=>{
  const target=event.target;
  if(target.id==='photos'){receiveFiles(target.files);return;}
  if(target.dataset.participant!==undefined){
    const current=route()==='history'?historyDraft?.match:match;
    if(!current) return;
    const id=current.rows[Number(target.dataset.participant)].id;
    const selected=new Set(current.scoringIds ?? current.rows.map(row=>row.id));
    if(target.checked) selected.add(id); else selected.delete(id);
    current.scoringIds=[...selected];
    const message=document.querySelector('#review-error');
    if(message){const text=issues(current);message.hidden=!text;message.textContent=text;}
    const overview=document.querySelector('[data-action="overview-only"]');
    if(overview) overview.disabled=busy||!signed();
    return;
  }
  if(target.id==='history-date'||target.id==='history-recent'){
    if(target.value){
      window.history.replaceState(null,'',historyHref(target.value));
      render(`#${target.id}`);
    }
    return;
  }
  if(target.id==='side'){sideOverride=target.value;runRecognition();return;}
  if(target.dataset.kind){const item=uploads.find(item=>item.file.name===target.dataset.kind);if(item)item.override=target.value;return;}
  if(target.dataset.tieDate){state.tiebreak[target.dataset.tieDate]=target.value;persist();render();}
  if(target.dataset.field?.endsWith('.id')){applyField(target);render();}
});
for(const name of ['dragenter','dragover','dragleave','drop']) {
  root.addEventListener(name,event=>{
    const zone=event.target.closest('#drop');
    if(!zone) return;
    event.preventDefault();
    zone.classList.toggle('over',name==='dragenter'||name==='dragover');
    if(name==='drop') receiveFiles(event.dataTransfer.files);
  });
}
let backfilled=false;
for(const round of state.rounds.filter(item=>item.saved&&!item.results)) {
  const results=recordedResults(round);
  if(!results.length) continue;
  round.results=storedResults(results);
  round.cardSnapshot=cardDetails(round.cardId,round.scoringVersion ?? 1);
  round.reversalSnapshot=roundReversal(round);
  backfilled=true;
}
if(backfilled) persist();
const historyRoundId = route()==='history' ? historyQuery().get('round') : null;
if(state.historyReroll?.id===historyRoundId) historyDraft=state.historyReroll;
if(additionalScores.history?.sourceRoundId!==historyRoundId) additionalScores.history=null;
if(additionalScores.play?.matchId!==matchId(activeRound())) additionalScores.play=null;
window.addEventListener('hashchange',()=>{
  closeDrawAnimation();
  const hadDraft=Boolean(state.historyReroll || additionalScores.history);
  historyDraft=state.historyReroll=null;
  additionalScores.history=null;
  if(hadDraft) persist();
  historyMessage='';
  historyStatsGroup='overview';
  window.scrollTo({top:0});
  render('#view-title');
});
render();
