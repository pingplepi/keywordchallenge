import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import nodemailer from 'npm:nodemailer@10.2.1';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://keyon.vercel.app', 'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin', 'Cache-Control': 'no-store' };
const reply = (status:number, data:unknown) => new Response(JSON.stringify(data), { status, headers });
const escapeHtml = (s:unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
async function rpc(name:string, params = {}) { const {data,error} = await db.rpc(name,params); if(error) throw new Error('Database operation failed'); return data; }
const config = (action:string, data = {}) => rpc('keyon_collaboration_mail_config', {p_action:action,p_data:data});
function transport(credentials:{user:string,password:string}) {
  return nodemailer.createTransport({host:'smtp.gmail.com',port:465,secure:true,auth:{user:credentials.user,pass:credentials.password},connectionTimeout:12000,greetingTimeout:12000,socketTimeout:15000,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
}
function message(title:string, body:string) {
  return `<!doctype html><html lang="ko"><body style="margin:0;background:#f7f5fb;padding:32px 16px;font-family:Arial,sans-serif;color:#302b3b"><div style="max-width:560px;margin:auto;background:white;border-radius:18px;padding:32px"><div style="font-size:30px;font-weight:800">key<span style="color:#7654dc">:on</span></div><h1 style="font-size:22px;margin-top:28px">${escapeHtml(title)}</h1>${body}<p style="margin-top:28px"><a style="display:inline-block;padding:14px 22px;background:#7654dc;color:white;border-radius:10px;text-decoration:none;font-weight:bold" href="https://keyon.vercel.app/#collaborationView">협업 매니저 열기</a></p><p style="font-size:12px;color:#92889f;line-height:1.8;margin-top:32px">키온에서 직접 설정한 협업 알림입니다.<br>협업 매니저 → 해당 협업 → 일정·알림에서 수신을 해제할 수 있습니다.<br>© 2026 뷰티지니 그리고 핑플피. All rights reserved.</p></div></body></html>`;
}

function reminderContent(job:any) {
  const date=new Date(job.target_at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'long'});
  const items=Array.isArray(job.event_items)&&job.event_items.length
    ? job.event_items.map((item:any)=>String(item.label)) : [String(job.event)];
  const title=String(job.title).replace(/[\r\n]/g,' ').slice(0,100);
  return {
    subject:`[키온] ${job.event} 일정 알림 · ${title}`,
    text:[job.company||'',job.title,`${job.event}: ${date}`,...items.map((label:string)=>`• ${label}`),'','협업 매니저에서 일정과 진행 상황을 확인해 주세요.','https://keyon.vercel.app/#collaborationView','','협업의 일정·알림에서 수신을 해제할 수 있습니다.'].join('\n'),
    html:message(`${job.event} 일정을 확인해 주세요`,`<p style="color:#81758e">${escapeHtml(job.company)}</p><p style="font-size:18px;font-weight:bold">${escapeHtml(job.title)}</p><div style="padding:18px;background:#f3eefc;border-radius:10px;line-height:1.8"><strong>${escapeHtml(date)}</strong><ul style="margin:8px 0 0;padding-left:20px">${items.map((label:string)=>`<li>${escapeHtml(label)}</li>`).join('')}</ul></div>`)
  };
}

function searchAlertContent(job:any){
  const stamp=(v:string)=>new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'});
  const cap=Number(job.cap).toLocaleString('ko-KR');
  const titles:Record<string,string>={
    second_limit:'초당 '+cap+'회 제한으로 일부 검색 요청이 거절됐습니다',
    daily_limit:'검색 API 하루 '+cap+'회 한도에 도달했습니다',
    monthly_limit:'검색 API 월 '+cap+'회 한도에 도달했습니다',
    provider_quota:'네이버가 검색 API 호출을 제한했습니다',
    credentials:'네이버 검색 API 인증에 실패했습니다'
  };
  const title=titles[job.kind];
  const action=job.kind==='credentials'?'API 설정 권한이 있는 관리자가 네이버 API HUB의 인증 정보를 확인해 주세요.':
    job.kind==='second_limit'?'일시적인 제한입니다. 잠시 후 다시 요청할 수 있습니다.':
    '관리자 설정에서 현재 사용량과 제한 상태를 확인해 주세요.';
  return {subject:'[키온 관리자] '+title,text:[
    title,'발생 시각(한국시간) '+stamp(job.occurred_at),
    '대상 기능은 검색 노출 점검과 키워드 경쟁 확인입니다.',action,
    job.retry_at&&job.kind!=='second_limit'?'발생 당시 한도 초기화 예정(한국시간) '+stamp(job.retry_at):'',
    'https://keyon.vercel.app/#catalogAdmin'
  ].filter(Boolean).join('\n')};
}

Deno.serve(async req => {
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply(405,{ok:false,message:'POST 요청이 필요합니다.'});
  let raw:string;
  try { raw=await req.text(); if(raw.length>4096)return reply(413,{ok:false,message:'요청이 너무 큽니다.'}); } catch { return reply(400,{ok:false,message:'요청을 읽을 수 없습니다.'}); }
  let body:any; try{body=JSON.parse(raw);}catch{return reply(400,{ok:false,message:'요청 형식을 확인해 주세요.'});}
  try {
    if(body.action==='dispatch'||body.action==='search-alerts') {
      const token=req.headers.get('x-keychallenge-token');
      if(!token||!/^[a-f0-9]{64}$/.test(token))return reply(401,{ok:false});
      const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))].map(n=>n.toString(16).padStart(2,'0')).join('');
      const auth=await db.from('keychallenge_sync_auth').select('token_hash').eq('singleton',true).single();
      if(auth.error||hash!==auth.data?.token_hash)return reply(401,{ok:false});
      const credentials=await config('read');if(!credentials)return reply(200,{ok:true,processed:0});
      const smtp=transport(credentials);let processed=0;const started=Date.now();
      try {
        if(body.action==='search-alerts'){
          for(let i=0;i<6&&Date.now()-started<35000;i++){
            const job=await rpc('keyon_search_mail_worker',{p_action:'claim'});
            if(!job)break;
            let sent=false;
            try{
              const result=await smtp.sendMail({from:{name:'키온',address:credentials.user},to:job.email,
                messageId:'<search-'+job.id+'@keyon.vercel.app>',...searchAlertContent(job)});
              sent=result.accepted.length>0;
            }catch{/* Retry this recipient only. Never change collaboration mail settings. */}
            await rpc('keyon_search_mail_worker',{p_action:sent?'sent':'failed',p_id:job.id,p_lease:job.lease});
            if(sent)processed++;
          }
          return reply(200,{ok:true,processed});
        }
        while(processed<5&&Date.now()-started<35000) {
          const job=await rpc('keyon_collaboration_claim_mail');if(!job)break;
          const fresh=await db.from('keyon_collaboration_reminders').select('state,event_label,event_items,target_at').eq('id',job.id).eq('lease',job.lease).maybeSingle();
          if(fresh.error||fresh.data?.state!=='sending')continue;
          const content=reminderContent({...job,event:fresh.data.event_label||job.event,event_items:fresh.data.event_items,target_at:fresh.data.target_at||job.target_at});
          try {
            await smtp.sendMail({from:{name:'키온',address:credentials.user},to:job.email,messageId:`<collab-${job.id}@keyon.vercel.app>`,...content});
            const done=await db.from('keyon_collaboration_reminders').update({state:'sent',sent_at:new Date().toISOString(),error:null}).eq('id',job.id).eq('lease',job.lease);
            if(done.error) return reply(500,{ok:false,message:'발송 결과 기록을 확인해야 합니다.'});
            processed++;
          } catch {
            await db.from('keyon_collaboration_reminders').update({state:'failed',error:'메일 전송에 실패했습니다. 운영자의 연결 확인이 필요합니다.'}).eq('id',job.id).eq('lease',job.lease);
            await config('error');break;
          }
        }
      }finally{smtp.close();}
      return reply(200,{ok:true,processed});
    }
    const token=req.headers.get('Authorization')?.replace(/^Bearer\s+/i,'');
    if(!token)return reply(401,{ok:false,message:'로그인이 필요합니다.'});
    const {data:{user},error}=await db.auth.getUser(token);
    if(error||!user?.email_confirmed_at||!user.email)return reply(401,{ok:false,message:'인증된 계정으로 로그인해 주세요.'});
    const role=await db.from('keychallenge_admins').select('can_manage_api').eq('user_id',user.id).maybeSingle();
    if(role.error||!role.data?.can_manage_api)return reply(403,{ok:false,message:'메일 연결 관리 권한이 없습니다.'});
    if(body.action==='save') {
      const sender=String(body.sender||'').trim().toLowerCase(),password=String(body.password||'').replace(/\s/g,'');
      if(!/^[a-z0-9._%+-]+@gmail\.com$/.test(sender)||!/^[a-zA-Z]{16}$/.test(password))return reply(200,{ok:false,message:'Gmail 주소와 16자리 Google 앱 비밀번호를 확인해 주세요.'});
      const smtp=transport({user:sender,password});
      try{await smtp.verify();}catch{return reply(200,{ok:false,message:'Gmail에 연결하지 못했습니다. 2단계 인증과 앱 비밀번호, 발신 주소를 확인해 주세요.'});}finally{smtp.close();}
      await config('save',{host:'smtp.gmail.com',user:sender,password});
      return reply(200,{ok:true});
    }
    if(body.action==='pause'){await config('pause');return reply(200,{ok:true});}
    if(body.action==='test') {
      const credentials=await config('read');if(!credentials)return reply(200,{ok:false,message:'메일 연결을 먼저 저장해 주세요.'});
      const smtp=transport(credentials);
      try{await smtp.sendMail({from:{name:'키온',address:credentials.user},to:user.email,subject:'[키온] 협업 리마인드 메일 연결 확인',text:'키온의 협업 알림 메일이 정상적으로 연결되었습니다. 협업 매니저의 일정·알림에서 원하는 일정을 설정해 주세요.\nhttps://keyon.vercel.app/#collaborationView',html:message('협업 알림 메일이 연결되었습니다','<p style="line-height:1.8">이 메일은 관리자님이 요청한 연결 확인 메일입니다.<br>협업 매니저에서 알림을 켜면 등록한 일정에 맞춰 안내해 드립니다.</p>')});}
      catch{return reply(200,{ok:false,message:'테스트 메일을 보내지 못했습니다. 연결 정보를 다시 확인해 주세요.'});}finally{smtp.close();}
      return reply(200,{ok:true});
    }
    return reply(400,{ok:false,message:'지원하지 않는 요청입니다.'});
  } catch {return reply(500,{ok:false,message:'메일 설정을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'});}
});
