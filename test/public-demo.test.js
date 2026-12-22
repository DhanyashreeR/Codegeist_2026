import test from 'node:test';
import assert from 'node:assert/strict';
import {signedInOnly} from '../src/backend/resolvers/signed-in.js';
test('anonymous calls cannot invoke private handlers even with a forged payload',()=>{
  let calls=0;
  const methods=signedInOnly({read:()=>++calls,write:()=>++calls});
  for(const fn of Object.values(methods)){
    for(const context of [{},{accountId:'anonymous'},{accountId:'abc',accountType:'anonymous'}]){
      assert.throws(()=>fn({context,payload:{accountId:'abc'}}),/Sign in/);
    }
  }
  assert.equal(calls,0);
  assert.equal(methods.read({context:{accountId:'abc'}}),1);
});
