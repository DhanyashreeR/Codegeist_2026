import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSnapshot} from '../src/backend/executions/snapshot.js';
import {openPackage,match,verifiedZip} from '../src/frontend/domain/explorer.js';
test('Explorer opens real snapshot format and preserves same-name files',async()=>{
 const {zip}=await buildSnapshot({name:'test',projectIds:['1'],attachmentHandling:'export'},[{key:'ABC-1',fields:{summary:'Release',project:{id:'1'},attachment:['1','2'].map(id=>({id,size:1,filename:'same file.txt'}))}}],false,async id=>Uint8Array.of(+id),async()=>{});
 const [issue]=openPackage(zip).issues;
 assert.deepEqual(issue.attachments.map(a=>a.data[0]),[1,2]);
 for(const query of ['abc-1','RELEASE','same file'])assert.ok(match(issue,query));
 assert.equal(match(issue,'missing'),false);
});
test('Explorer rejects damaged downloads',async()=>{
 await assert.rejects(verifiedZip('id',async p=>p.index===undefined?{hash:'bad',count:1}:'AQ==',()=>{}),/Checksum/);
});
