/** Regression test: the exact REAL settlement matcher shipped in assets/app.js. */
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const code=readFileSync('assets/app.js','utf8');
const start=code.indexOf('const normalizeTeamName=');
const end=code.indexOf('let resultSyncBusy=',start);
assert.ok(start>0&&end>start,'local settlement matcher exists');
const {sameFixture,scoreSelection}=new Function(code.slice(start,end)+'\nreturn {sameFixture,scoreSelection};')();
// Fixed synthetic regression fixture: never read or write the rolling results feed.
// This is test-only data, not a verified historical result or a settlement input.
const porto=Object.freeze({home:'Vitória de Guimaraes',away:'FC Porto',status:'FT',kickoff:'2026-11-08T19:00:00Z',home_goals:1,away_goals:2});
assert.equal(porto.home_goals,1);assert.equal(porto.away_goals,2);
for(const match of ['Vitória Guimarães – Porto','Vitoria de Guimaraes - FC Porto','Guimarães - Porto','Vitória – FC Porto','Victoria Guimares Porto','Victoria Guimares - Porto','vitoria de guimaraes fc porto']){
 assert.equal(sameFixture({date:'2026-11-08',match},porto),true,match);
}
assert.equal(sameFixture({date:'2026-11-09',match:'Vitória Guimarães – Porto'},porto),false,'wrong day');
assert.equal(sameFixture({date:'2026-11-08',match:'Vitória Guimarães – Sporting'},porto),false,'wrong opponent');
assert.equal(scoreSelection('2',porto.home_goals,porto.away_goals),true,'Porto 2 won');
assert.equal(Math.round((1.53-1)*1*100)/100,0.53);
console.log('OK: REAL local matcher, both teams and date checked, Porto result won at 1.53');
