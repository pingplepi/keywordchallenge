import test from 'node:test';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const source=readFileSync(new URL('../supabase/functions/keyon-collaboration-mail/index.ts',import.meta.url),'utf8');
const run=new Function('Deno','createClient','nodemailer',stripTypeScriptTypes(source.replace(/^import .*;$/gm,'')));
test('scheduled alert sends privately and isolates recipient failure',async()=>{
 const token='a'.repeat(64),sent=[],actions=[];
 const queue=['credentials','daily_limit','monthly_limit','second_limit','provider_quota'].map((kind,i)=>({kind,email:i+'@example.org',id:i,lease:'lease',cap:5000,occurred_at:new Date().toISOString()}));
 const db={
  from(){return {select(){return this},eq(){return this},single(){return {data:{token_hash:createHash('sha256').update(token).digest('hex')}}}}},
  rpc(name,p){
    if(name==='keyon_collaboration_mail_config'){assert.equal(p.p_action,'read');return {data:{user:'sender@example.org'}};}
    assert.equal(name,'keyon_search_mail_worker');
    if(p.p_action==='claim')return {data:queue.shift()};
    actions.push(p.p_action);return {data:true};
  }
 };
 let serve;
 run({env:{get(){}},serve(fn){serve=fn}},()=>db,{createTransport:()=>({
   close(){},async sendMail(mail){sent.push(mail);if(sent.length===1)throw new Error('recipient');return {accepted:[mail.to]};}
 })});
 const req=t=>new Request('https://example.org',{method:'POST',headers:{'x-keychallenge-token':t},body:JSON.stringify({action:'search-alerts'})});
 assert.equal((await serve(req(''))).status,401);
 assert.equal((await serve(req('b'.repeat(64)))).status,401);
 assert.equal(sent.length,0);
 assert.equal((await (await serve(req(token))).json()).processed,4);
 assert.deepEqual(actions,['failed','sent','sent','sent','sent']);
 for(const [i,m] of sent.entries()){
   assert.equal(m.to,i+'@example.org');assert.ok(!m.cc&&!m.bcc);
   assert.match(m.text,/#catalogAdmin/);assert.doesNotMatch(m.text,/undefined|@example.org/);
 }
});
