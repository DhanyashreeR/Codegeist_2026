import test from 'node:test';
import assert from 'node:assert/strict';
import {assess,groupFiles,ruleDraft,pageBody,plain} from '../src/backend/assistant/insights.js';
const done={statusCategory:{key:'done'}};
const fields={status:done,updated:'2020-01-01',comment:{total:0,comments:[]},issuelinks:[],subtasks:[],attachment:[]};
const scan=extra=>assess({key:'X-1',fields:{...fields,...extra}},90,Date.parse('2026-01-01'));
test('readiness is conservative when evidence is missing or recent',()=>{
 assert.equal(scan({}).decision,'Ready');
 for(const extra of [{comment:null},{issuelinks:undefined},{comment:{total:1,comments:[{created:'2025-12-31'}]}},{updated:'2025-12-31'},{status:null},{attachment:[{size:10485760}]}])assert.equal(scan(extra).decision,'Review');
});
test('active child, parent and linked issue override inactivity',()=>{
 const item={key:'X-2',fields:{status:{statusCategory:{key:'new'}}}};
 for(const extra of [{subtasks:[item]},{parent:item},{issuelinks:[{inwardIssue:item}]}])assert.equal(scan(extra).decision,'Retain');
});
test('verified duplicates require matching hashes, not names',()=>{
 const output=groupFiles([{name:'a',hash:'x'},{name:'a',hash:'y'},{name:'b',hash:'x'},{name:'a'}]);
 assert.equal(output.repeatedNames[0].length,3);
 assert.deepEqual(output.verifiedDuplicates[0].map(f=>f.name),['a','b']);
});
test('agent cannot enable, schedule invalid weekdays or set a delivery path',()=>{
 const project={id:'20',key:'X',name:'Test'};
 const input={jql:'statusCategory = Done',frequency:'weekly',weekdays:'0',enabled:true,exportPath:'other'};
 const draft=ruleDraft(input,project);
 assert.equal(draft.enabled,false);assert.equal(draft.exportPath,'zip');assert.deepEqual(draft.weekdays,[0]);
 assert.throws(()=>ruleDraft({...input,weekdays:'9'},project));
});
test('knowledge is plain text and page markup is escaped',()=>{
 assert.equal(plain({content:[{type:'text',text:'Decision'}]}),'Decision');
 assert.equal(pageBody('## <script>\nA & B'),'<h2>&lt;script&gt;</h2><p>A &amp; B</p>');
});
