import test from 'node:test';
import assert from 'node:assert/strict';
import {answer,evidence,readArchive,sha} from './archive-search.js';
import {zipSync,strToU8} from 'fflate';
const issue={id:'9',key:'ABC-1',fields:{project:{id:'1'},summary:'Checkout authentication',status:{name:'Open'},comment:{comments:[{id:'1',updated:'v'}]},attachment:[{id:'1',filename:'a.csv'}]},comments:[{id:'1',updated:'v',body:'fix',created:'2025-03-02'},{id:'2',body:'restricted'}]};
const ref={id:'run',projects:['1'],date:'2026-12-15'};
const zip=zipSync({'ABC-1/issue.json':strToU8(JSON.stringify(issue)),'ABC-1/attachments/1-a.csv':strToU8('sample')});
const snap=readArchive(zip,sha(zip)).get(issue.key);
const row=evidence(issue,ref,snap,90);
test('reject corrupt archives',()=>assert.throws(()=>readArchive(zip,'bad')));
test('reject moved projects and replaced issues',()=>{
 assert.equal(evidence(issue,{...ref,projects:['2']},snap,90),null);
 assert.equal(evidence({...issue,id:'8'},ref,snap,90),null);
});
test('exclude hidden and edited comments',()=>{
 assert.deepEqual(row.comments.map(c=>c.text),['fix']);
 assert.equal(evidence({...issue,fields:{...issue.fields,comment:null}},ref,snap,90).comments.length,0);
});
test('duplicate bytes require distinct IDs',()=>{
 const copy={...row.files[0],id:'2'};
 const count=f=>answer([row,{...row,files:[f]}],[],{mode:'duplicates'}).duplicates.length;
 assert.equal(count(row.files[0]),0);assert.equal(count(copy),1);assert.equal(count({...copy,hash:'other'}),0);
});
test('topic, year, knowledge and live risk',()=>{
 assert.equal(answer([row],[],{keywords:'AUTH'}).issues.length,1);
 assert.equal(answer([row],[],{year:'2024'}).issues.length,0);
 assert.equal(answer([row],[],{year:'2025'}).issues.length,1);
 assert.equal(answer([row],[],{mode:'risk'}).issues[0].liveRisk.decision,'Review');
 assert.equal(answer([], [{date:'2025-01-01',title:'Login',text:'token'}],{keywords:'token'}).knowledge.length,1);
});