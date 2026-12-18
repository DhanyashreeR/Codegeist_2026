import {test} from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync,strFromU8} from 'fflate';
import {classify,eligible,webObject,summarize} from '../src/backend/assets/asset-policy.js';
import {buildSnapshot} from '../src/backend/executions/snapshot.js';
import {normalizeRule,validateRule} from '../src/shared/domain/rules.js';
test('links must point to this Jira site and a real object path',()=>{
 const host='https://demo.atlassian.net';
 assert.equal(webObject(host+'/jira/assets/object/73',host),'73');
 for(const link of [host+'.example.org/jira/assets/object/73',host+'/wiki/73','bad',host+'/jira/assets/object/abc'])assert.equal(webObject(link,host),undefined);
});
test('asset decisions prioritize active dependencies and unknowns need review',()=>{
 assert.equal(classify({Status:['Inactive']}),'Review');
 assert.equal(classify({Status:['Retired'],Environment:['Production']}),'Retain');
 assert.equal(classify({Lifecycle:['Disposed']}),'Retired');
 assert.equal(classify({}),'Review');
});
test('governance checks all links and preserves legacy behavior',()=>{
 const a={decision:'Retired',matches:true};
 assert.equal(eligible([],undefined,false),true);
 assert.equal(eligible([],'retired',false),false);
 assert.equal(eligible([],'protect',false),true);
 assert.equal(eligible([],'inspect',true),false);
 assert.equal(eligible([a],'retired',false),true);
 assert.equal(eligible([a,{...a,decision:'Review'}],'protect',false),false);
 assert.equal(eligible([a,{...a,matches:false}],'inspect',true),false);
});
test('metadata is allowlisted and resolves actual attribute ids',()=>{
 const result=summarize({id:1,attributes:[{objectTypeAttributeId:'88',objectAttributeValues:[{displayValue:'Active'}]},{objectTypeAttributeId:'89',objectAttributeValues:[{displayValue:'private'}]}]},new Map([['88','Status'],['89','Serial Number']]));
 assert.deepEqual(result.fields,{Status:['Active']});assert.equal(result.decision,'Retain');
});
test('validate policy and schema',()=>{
 const draft=normalizeRule({assetMode:'unexpected',assetSchema:'2 OR true'});
 assert.ok(validateRule(draft).assetMode);
 assert.equal(normalizeRule({}).assetMode,'off');
});
test('ZIP includes separate asset evidence without duplicating issue data',async()=>{
 const issue={key:'TEST-1',fields:{project:{id:'1'}},archivaAssets:[{key:'SERVER-7',decision:'Review'}]};
 const rule={assetMode:'inspect',assetMetadata:true,projectIds:['1']};
 const {zip}=await buildSnapshot(rule,[issue],false,()=>{},()=>{});
 const files=unzipSync(zip);
 assert.ok(files['TEST-1/assets/asset-details.json']);
 assert.match(strFromU8(files['TEST-1/assets/relationships.json']),/SERVER-7/);
 assert.match(strFromU8(files['asset-summary.json']),/Review/);
 assert.doesNotMatch(strFromU8(files['TEST-1/issue.json']),/SERVER-7/);
 assert.equal((await buildSnapshot(rule,[issue],true,()=>{},()=>{})).zip,null);
});import {inspect} from '../src/backend/assets/service.js';
const mockIssue={id:'42',key:'TEST-1',fields:{project:{id:'1'}}};
const mockPolicy={projectIds:['1'],assetMode:'retired'};
function mockJira(deny=false){
 return {async requestJira(path,options){
 const endpoint=String(path.value_).split('?')[0];
 let value;
 if(endpoint.endsWith('/workspace'))value={values:[{workspaceId:'ws'}]};
 else if(endpoint.endsWith('/field'))value=[{id:'customfield_1',schema:{custom:'com.riadalabs.jira.plugins.insight:rlabs-customfield-default-object'}}];
 else if(endpoint.endsWith('/serverInfo'))value={baseUrl:'https://demo.atlassian.net'};
 else if(endpoint.endsWith('/search/jql'))value={issues:[{id:'42',fields:{customfield_1:[{workspaceId:'ws',objectId:'12'}]}}]};
 else if(endpoint.endsWith('/remotelink'))value=[{object:{url:'https://demo.atlassian.net/jira/assets/object/14'}}];
 else if(endpoint.endsWith('/attributes'))value=[{id:'13',name:'Asset Status'}];
 else if(endpoint.endsWith('/aql')){
  assert.match(JSON.parse(options.body).qlQuery,/12,14/);
  value={values:(deny?['12']:['12','14']).map(id=>({id,objectType:{id:'2'},attributes:[{objectTypeAttributeId:'13',objectAttributeValues:[{displayValue:id==='12'?'Retired':'In Use'}]}]}))};
 }else throw Error(endpoint);
 return {ok:true,json:async()=>value};
 }};
}
test('combined native and remote links block an unsafe mixed selection',async()=>{
 const [result]=await inspect(mockJira(),[mockIssue],mockPolicy);
 assert.deepEqual(result.assets.map(a=>a.decision),['Retired','Retain']);
 assert.equal(result.include,false);
});
test('missing objects and cross-project responses stop the scan',async()=>{
 await assert.rejects(inspect(mockJira(true),[mockIssue],mockPolicy),/inaccessible/);
 await assert.rejects(inspect(mockJira(),[mockIssue],{projectIds:['2']}),/Unexpected Jira project/);
});
