import test from 'node:test';
import assert from 'node:assert/strict';
import {createCatalog} from '../catalog.js';

test('catalog waits for its route and searches once with latest profile', async t=>{
  const elements=new Map(), calls=[];
  const previous=globalThis.document;
  t.after(()=>{globalThis.document=previous;});
  globalThis.document={getElementById(id){
    if(!elements.has(id)) elements.set(id,{value:'',addEventListener(){},setAttribute(){}});
    return elements.get(id);
  }};
  const catalog=createCatalog({
    from(){return {select(){return this;},eq(){return this;},maybeSingle(){return {data:null};}};},
    async rpc(name,params){
      calls.push([name,params?.p_influencer_id]);
      return {data:{fields:[],total:0,items:[]}};
    }
  });
  catalog.initialize();
  await catalog.show('strategyView');
  await catalog.setContext({id:'member'},null);
  await catalog.setContext({id:'member'},{influencerId:'profile'});
  assert.deepEqual(calls,[]);
  await Promise.all([catalog.show('catalogView'),catalog.show('catalogView')]);
  await catalog.show('strategyView');
  await catalog.show('catalogView');
  assert.deepEqual(calls,[['keychallenge_catalog_info',undefined],['keychallenge_search_catalog','profile']]);
  assert.equal(elements.get('catalogResultCount').textContent,'0개 키워드');
});
