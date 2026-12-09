import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
// Phase 2: prospective football outcome calibration, no odds, picks or money.
const PATH='data/lab_phase2.json', SCHEMA='scanner-conte-phase2-v1';
const read=async p=>JSON.parse(await readFile(p,'utf8'));
const validTime=x=>Number.isFinite(Date.parse(x));
const norm=x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const key=r=>[r.league_code||r.source_code||r.league,norm(r.home),norm(r.away),r.kickoff?.slice(0,10)].join('|');
const teamKey=r=>[norm(r.home),norm(r.away),r.kickoff?.slice(0,10)].join('|');
const validFT=r=>r.status==='FT'&&validTime(r.kickoff)&&Number.isInteger(r.home_goals)&&r.home_goals>=0&&Number.isInteger(r.away_goals)&&r.away_goals>=0&&r.home&&r.away;
const outcome=r=>r.home_goals>r.away_goals?0:r.home_goals===r.away_goals?1:2;
function probs(rows){let c=[1,1,1];for(const r of rows)c[outcome(r)]++;return c.map(x=>x/(rows.length+3))}
function brier(p,o){return p.reduce((n,x,i)=>n+(x-Number(i===o))**2,0)}
function unique(rows){const m=new Map();for(const r of rows){const k=key(r);if(!m.has(k))m.set(k,r);else if(m.get(k)&&outcome(m.get(k))!==outcome(r))m.set(k,null)}return [...m.values()].filter(Boolean)}
function model(league,history){const rows=history.filter(r=>r.league_code===league);return {p:probs(rows),n:rows.length}}
function run(state,radar,results,now){
 const stamp=new Date(now).toISOString();
 if(state.schema!==SCHEMA||!Array.isArray(state.records)||!Array.isArray(state.history))throw Error('Invalid P2 archive');
 if(!Array.isArray(radar.fixtures)||!Array.isArray(results.fixtures))throw Error('Invalid source');
 const feed=unique(results.fixtures.filter(validFT).filter(r=>Date.parse(r.kickoff)<now));
 const old=new Map(state.history.map(r=>[key(r),r]));
 for(const r of feed){const k=key(r);if(!old.has(k))old.set(k,{id:r.id,home:r.home,away:r.away,kickoff:r.kickoff,league_code:r.league_code,home_goals:r.home_goals,away_goals:r.away_goals,status:'FT',observed_at:stamp,source_url:r.source_url||null});}
 state.history=[...old.values()];
 const byTeam=new Map();for(const r of unique(feed)){const k=teamKey(r);if(!byTeam.has(k))byTeam.set(k,r);else byTeam.set(k,null)}
 let settled=0,created=0,insufficient=0;
 for(const r of state.records){if(r.status!=='pending'||Date.parse(r.kickoff)>=now)continue;const f=byTeam.get(teamKey(r));if(!f||Math.abs(Date.parse(f.kickoff)-Date.parse(r.kickoff))>60*60000)continue;if(f.league_code!==r.source_code)continue;r.status='settled';r.outcome=['1','X','2'][outcome(f)];r.score=[f.home_goals,f.away_goals];r.brier=brier(r.probabilities,outcome(f));r.uniform_brier=brier([1/3,1/3,1/3],outcome(f));r.settled_at=stamp;r.result_source=f.source_url||null;settled++}
 const fresh=validTime(radar.generated_at)&&now-Date.parse(radar.generated_at)<=36*3600000&&now>=Date.parse(radar.generated_at)&&validTime(results.checked_at)&&now-Date.parse(results.checked_at)<=36*3600000&&now>=Date.parse(results.checked_at);
 const seen=new Set(state.records.map(teamKey));
 for(const f of radar.fixtures){if(!fresh||!f.home||!f.away||!f.source_code||!String(f.id).startsWith('espn-')||!validTime(f.kickoff)||Date.parse(f.kickoff)<=now+60*60000||Date.parse(f.kickoff)>now+48*3600000||seen.has(teamKey(f)))continue;
 const training=state.history.filter(r=>Date.parse(r.observed_at)<=now&&Date.parse(r.kickoff)<now-3*3600000);
 const m=model(f.source_code,training);
 if(m.n<20){insufficient++;continue}
 state.records.push({id:f.id,home:f.home,away:f.away,league:f.league,source_code:f.source_code,kickoff:f.kickoff,captured_at:stamp,training_n:m.n,probabilities:m.p,status:'pending',model:'league-frequency-laplace-v1'});seen.add(teamKey(f));created++;
 }
 const closed=state.records.filter(r=>r.status==='settled');state.updated_at=stamp;state.stats={records:state.records.length,settled:closed.length,pending:state.records.length-closed.length,history:state.history.length,mean_brier:closed.length?closed.reduce((s,r)=>s+r.brier,0)/closed.length:null,uniform_brier:closed.length?closed.reduce((s,r)=>s+r.uniform_brier,0)/closed.length:null};
 state.last_run={created,settled,insufficient_training:insufficient,feeds_recent:fresh,radar_at:radar.generated_at,results_at:results.checked_at};
 return state;
}
if(process.argv.includes('--test')){assert.equal(brier([1,0,0],0),0);assert.equal(probs([]).length,3);assert.ok(Math.abs(probs([]).reduce((a,b)=>a+b,0)-1)<1e-12);const t=Date.parse('2026-12-09T10:00:00Z');const empty={schema:SCHEMA,records:[],history:[]};let a=run(empty,{fixtures:[],generated_at:new Date(t).toISOString()},{fixtures:[],checked_at:new Date(t).toISOString()},t);assert.equal(a.stats.records,0);assert.equal(a.stats.mean_brier,null);console.log('P2 unit tests passed');}
else {let state;try{state=await read(PATH)}catch(e){if(e.code!=='ENOENT')throw e;state={schema:SCHEMA,method:'Prospective football outcome calibration, no betting selections, no odds or simulated stakes',phase1_commit:'7af6d60f13a4c808ddd13d3c69671d1dd16ac1ba',records:[],history:[]}};state=run(state,await read('data/fixture_radar.json'),await read('data/results_public.json'),Date.now());await writeFile(PATH,JSON.stringify(state,null,2)+'\n');console.log(JSON.stringify({stats:state.stats,last_run:state.last_run}));}
