import test from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync,strFromU8} from 'fflate';
import {buildSnapshot,scopedQuery,scheduleSlot,MAX_BYTES} from '../src/backend/executions/snapshot.js';
const rule={projectIds:['17'],name:'Test',jql:'status is not EMPTY ORDER BY created ASC',attachmentHandling:'export'};
const issue={key:'PAY-21',fields:{project:{id:'17'},updated:'2023-03-20',attachment:[{id:'12',filename:'../test.txt',size:3}]}};
test('projects cannot be lost to an OR or sort',()=>{
 assert.equal(scopedQuery(rule),'project in (17) AND (status is not EMPTY) ORDER BY created ASC');
 assert.equal(scopedQuery({...rule,selection:'filter',filterId:'102'}),'project in (17) AND (filter = 102)');
 assert.throws(()=>scopedQuery({...rule,projectIds:[]}));
});
test('preview does not fetch binary or comments',async()=>{
 const r=await buildSnapshot(rule,[issue],true,assert.fail,assert.fail);
 assert.equal(r.zip,null);assert.equal(r.issueDetails[0].status,'Would archive');
});
test('ZIP includes issue, manifest and safe attachment name',async()=>{
 const {zip}=await buildSnapshot(rule,[issue],false,async()=>new Uint8Array([1,2,3]),async()=>{});
 const files=unzipSync(zip);
 assert.equal(JSON.parse(strFromU8(files['PAY-21/issue.json'])).key,issue.key);
 assert.deepEqual([...files['PAY-21/attachments/12-.._test.txt']],[1,2,3]);
 assert.equal(JSON.parse(strFromU8(files['manifest.json'])).attachmentsDownloaded,1);
});
test('cross-project, truncated and oversized files fail closed',async()=>{
 await assert.rejects(buildSnapshot({...rule,projectIds:['18']},[issue],false,assert.fail,assert.fail),/outside/);
 await assert.rejects(buildSnapshot(rule,[issue],false,async()=>new Uint8Array(1),async()=>{}),/mismatch/);
 const large=structuredClone(issue);large.fields.attachment[0].size=MAX_BYTES+1;
 await assert.rejects(buildSnapshot(rule,[large],false,assert.fail,async()=>{}),/10 MiB/);
});
test('timezone-aware schedule',()=>{
 const r={frequency:'weekly',time:'10:00',weekdays:[4],timezone:'Asia/Kolkata'};
 assert.equal(scheduleSlot(r,new Date('2026-12-17T04:33Z')),'20261217');
 assert.equal(scheduleSlot(r,new Date('2026-12-17T04:50Z')),null);
});