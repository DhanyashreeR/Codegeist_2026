import test from 'node:test';
import assert from 'node:assert/strict';
import {previewRule,previewWarning,destinationKind,stepErrors} from '../src/frontend/domain/wizard.js';
const rule={selection:'filter',filterId:'15',projectIds:['4'],jql:'ignored'};
const item={fields:{project:{id:'4'},attachment:[{size:129}]}};
const response=body=>({ok:true,json:async()=>body});
test('wizard scopes a saved filter and counts files across pages',async()=>{
 const result=await previewRule(async(path,options)=>{
  const query=JSON.parse(options.body);
  assert.equal(query.jql,'project in (4) AND (filter = 15)');
  return response({issues:[item],nextPageToken:query.nextPageToken?undefined:'next'});
 },rule);
 assert.deepEqual(result,{issues:2,attachments:2,bytes:258,overLimit:false});
});
test('wizard refuses an unexpected project and marks over-limit results',async()=>{
 await assert.rejects(previewRule(async()=>response({issues:[item]}),{...rule,projectIds:['7']}),/Unexpected project/);
 const result=await previewRule(async()=>response({issues:Array(51).fill(item)}),rule);
 assert.match(previewWarning(result,false),/50/);
 assert.equal(previewWarning({bytes:10485760},false),'');
 assert.match(previewWarning({bytes:10485760},true),/10 MiB/);
});
test('wizard preserves valid destination modes and isolates step errors',()=>{
 assert.equal(destinationKind('zip'),'zip');
 assert.equal(destinationKind('https://example.org/wiki/spaces/A/pages/123/Page'),'page');
 assert.equal(destinationKind('https://example.org/files'),'link');
 assert.equal(destinationKind('C:/folder'),'folder');
 assert.deepEqual(stepErrors({jql:'invalid',description:'required'},0),{jql:'invalid'});
});
