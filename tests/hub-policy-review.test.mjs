import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';

const source=readFileSync(new URL('../supabase/functions/keychallenge-blog-search/index.ts',import.meta.url),'utf8');
const run=new Function('Deno','createClient',stripTypeScriptTypes(source.replace(/^import .*;$/m,'')));
function handler(role,status){
  let serve;
  const db={
    auth:{getUser:async()=>({data:{user:{id:'actor'}}})},
    from(table){
      let patch;
      const filters={};
      return {
        select(){return this;},
        eq(key,value){filters[key]=value;return this;},
        update(changes){patch=changes;return this;},
        async maybeSingle(){
          if(table==='keychallenge_admins')return {data:role};
          assert.equal(table,'keychallenge_blog_search_status');
          if(Object.entries(filters).some(([k,v])=>status[k]!==v))return {data:null};
          Object.assign(status,patch);
          return {data:status};
        }
      };
    }
  };
  run({serve(fn){serve=fn;},env:{get(){return '';}}},()=>db);
  return body=>serve(new Request('https://example.org',{method:'POST',headers:{Authorization:'Bearer test'},body:JSON.stringify(body)}));
}
for(const can_manage_api of [true,false])test('Shared review with API settings permission '+can_manage_api,async()=>{
  const reviewDate='2025-01-01T00:00:00Z';
  const status={singleton:true,configured:true,provider_limits_confirmed:true,enabled:false,free_confirmed_until:reviewDate,stop_reason:'paused',daily_limit:5000};
  const before={...status};
  const call=handler({can_manage_api},status);
  const body={action:'review',reviewDate,enabled:true,daily_limit:10000};
  assert.equal((await handler(null,status)(body)).status,403);
  if(!can_manage_api)for(const action of ['confirm','save','pause'])assert.equal((await call({action,freePolicyConfirmed:true})).status,403);
  assert.deepEqual(status,before);
  assert.equal((await (await call(body)).json()).recorded,true);
  assert.ok(Math.abs(Date.parse(status.free_confirmed_until)-Date.now()-30*86400000)<5000);
  assert.deepEqual(status,{...before,free_confirmed_until:status.free_confirmed_until});
  const other=handler({can_manage_api:!can_manage_api},status);
  assert.equal((await (await other(body)).json()).recorded,false);
});
