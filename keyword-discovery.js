import { INTEREST_FIELDS, normalizeInterestField } from './interest-fields.js';

// Dashboard contexts stay with their owners; their recommendation views share one explorer.
const recommendationViews=new Map();
let discoveryHost=null;
export function mountKeywordRecommendations(view){
  if(view.mode==='blogger')view.root.remove();
  else{
    const shortcut=document.createElement('div');shortcut.className='keyword-explore-shortcut';
    shortcut.innerHTML='<a class="button button-light" href="#keywordSearchView" data-keyword-discovery-target="personal">나에게 맞는 키워드 찾기 →</a>';
    view.root.replaceWith(shortcut);
  }
  recommendationViews.set(view.mode,view);
  discoveryHost?.sync();
  return {refresh(){discoveryHost?.sync();}};
}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>Number(v||0).toLocaleString('ko-KR');
const range=(a,b)=>a==null?'미확인':a===b?num(a):num(a)+'–'+num(b);
const date=v=>v?new Date(v).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric'}):'미확인';
const key=v=>v.replace(/\s/g,'').toUpperCase();
const topicFields=[...INTEREST_FIELDS,{value:'직접 입력',seeds:[]}];
const topics=Object.fromEntries(topicFields.map(field=>[field.value,field.seeds]));
export function createTopicDiscovery(client,{root,onSaved=()=>{}}){
  let user=null,settings=null,epoch=0,sequence=0,controller=null,all=[],titles=[],postCount=0,tab='personal',visible=false;
  const saved=new Set();
  const direct=[...root.querySelectorAll(':scope > section')];
  const nav=document.createElement('div');nav.className='opportunity-tabs discovery-search-tabs';nav.setAttribute('role','tablist');nav.setAttribute('aria-label','키워드 찾는 방법');
  const methods=[['personal','맞춤 추천','personalKeywordTab','personalKeywordPanel'],['opportunity','기회 찾기','opportunitiesKeywordTab','opportunitiesKeywordPanel'],['topic','주제별 추천','topicKeywordTab','topicKeywordPanel'],['combo','키워드 조합 추천','comboKeywordTab','comboKeywordPanel'],['direct','직접 검색','directKeywordTab','directKeywordPanel'],['draft','제목으로 키챌 찾기','draftKeywordTab','draftKeywordPanel']];
  nav.innerHTML=methods.map(([id,label,button,panel])=>'<button type="button" role="tab" id="'+button+'" aria-controls="'+panel+'" aria-selected="'+(id===tab)+'" tabindex="'+(id===tab?0:-1)+'" data-discovery-tab="'+id+'">'+label+'</button>').join('');
  const directPanel=document.createElement('div');directPanel.id='directKeywordPanel';directPanel.setAttribute('role','tabpanel');directPanel.setAttribute('aria-labelledby','directKeywordTab');direct.forEach(el=>directPanel.append(el));root.append(nav,directPanel);
  const panel=document.createElement('section');panel.id='topicKeywordPanel';panel.className='panel work-panel topic-discovery';panel.hidden=true;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','topicKeywordTab');
  panel.innerHTML='<h2>주제별 인기 키워드 TOP 20</h2><p class="muted">관심 분야와 원하는 키워드로 검색량이 높은 연관 키워드를 찾아보세요.</p><form data-topic-form><div class="work-filters"><label>분야<select data-topic-field>'+topicFields.map(field=>'<option value="'+esc(field.value)+'">'+esc(field.label||field.value)+'</option>').join('')+'</select></label></div><label>대표 키워드 · 최대 3개<input data-topic-seeds maxlength="100" required placeholder="예: 나트랑여행, 나트랑마사지, 나트랑숙소" /></label><p class="muted small">분야별 예시는 자유롭게 바꿀 수 있습니다. 원하는 키워드를 쉼표로 구분해, 각각 30자 이내로 입력해 주세요.</p><button class="button" data-topic-submit>인기 키워드 찾기</button></form><p class="catalog-footnote">대표 키워드별 검색광고 연관어를 합쳐 중복을 제거합니다. 주제 전체의 검색 순위는 아니며, 최근 30일 안에 조회한 결과는 함께 재사용합니다. 등급별 등급의 일일 조회 한도는 없으며, 짧은 시간의 연속 요청만 제한합니다.</p><p class="message" data-topic-status role="status">주제를 선택한 뒤 버튼을 눌러 주세요.</p><div data-topic-result hidden><div class="work-filters"><label>결과 안에서 찾기<input data-topic-filter type="search" maxlength="100" placeholder="예: 숙소" /></label><label class="topic-toggle"><input type="checkbox" data-topic-new checked />최근 글 제목에 없는 키워드 우선</label></div><p class="muted small" data-topic-summary></p><div class="opportunity-grid" data-topic-cards></div></div>';
  root.append(panel);const $=s=>panel.querySelector(s);
  const personalPanel=document.createElement('section');personalPanel.id='personalKeywordPanel';personalPanel.className='panel work-panel';personalPanel.setAttribute('role','tabpanel');personalPanel.setAttribute('aria-labelledby','personalKeywordTab');
  const opportunityPanel=document.createElement('div');opportunityPanel.id='opportunitiesKeywordPanel';opportunityPanel.setAttribute('role','tabpanel');opportunityPanel.setAttribute('aria-labelledby','opportunitiesKeywordTab');root.append(personalPanel,opportunityPanel);
  const draft=document.createElement('section');
  draft.id='draftKeywordPanel';
  draft.className='panel work-panel';
  draft.setAttribute('role','tabpanel');
  draft.setAttribute('aria-labelledby','draftKeywordTab');
  draft.innerHTML=`<h2>제목으로 키챌 찾기</h2><label>작성할 글 제목<input type="text" maxlength="200" placeholder="예: 나트랑 마사지 후기" /></label><p class="muted small" role="status"></p><div data-draft-results></div>`;
  root.append(draft);
  const comboPanel=document.createElement('section');
  comboPanel.id='comboKeywordPanel';comboPanel.className='panel work-panel';comboPanel.hidden=true;comboPanel.setAttribute('role','tabpanel');comboPanel.setAttribute('aria-labelledby','comboKeywordTab');
  comboPanel.innerHTML='<h2>키워드 조합 추천</h2><p class="muted">글 제목이나 주제에서 핵심 키워드를 골라, 내 최근 글 제목에 없는 연관 검색어 조합을 찾아보세요.</p><form data-combo-form><label>글 제목 또는 주제<input data-combo-title type="text" maxlength="200" placeholder="예: 나트랑 마사지 가격과 공항 픽업 후기" /></label><p class="muted small">제목에서 핵심어를 찾아드립니다. 분석에 사용할 키워드를 1~3개 선택해 주세요.</p><div class="combo-seeds" data-combo-seeds></div><button class="button" type="submit" data-combo-submit disabled>키워드 조합 찾기</button></form><p class="message" role="status" data-combo-status></p><div class="opportunity-grid" data-combo-results></div><details class="score-note opportunity-method"><summary>추천 기준과 데이터 범위</summary><p>선택한 핵심어와 연관된 네이버 검색광고 키워드 및 월 검색량을 조회하고, 연결된 블로그의 최근 글 제목 최대 50편과 비교해 아직 다루지 않은 후보를 우선 보여드립니다.</p><p>경쟁 확인은 버튼을 눌렀을 때 블로그 검색 관련도순 상위 20개를 조회합니다. 제목에 키워드가 포함된 수와 최근 90일 게시물 수를 바탕으로 상대 경쟁 신호를 보여드리며, 낮을수록 비교적 경쟁 여지가 있다는 뜻입니다. 1일 5회까지 확인할 수 있고 검색 결과 원문은 저장하지 않습니다.</p><p>이 신호는 네이버 통합검색과 다르며, 상위 노출 가능성이나 순위를 보장하지 않습니다.</p></details>';
  root.append(comboPanel);
  const comboTitle=comboPanel.querySelector('[data-combo-title]');
  const comboSeeds=comboPanel.querySelector('[data-combo-seeds]');
  const comboSubmit=comboPanel.querySelector('[data-combo-submit]');
  const comboStatus=comboPanel.querySelector('[data-combo-status]');
  const comboResults=comboPanel.querySelector('[data-combo-results]');
  let comboOptions=[],comboSelected=new Set(),comboRequest=0,comboController=null,comboLoading=false,competitionInFlight=new Set();
  const comboStopwords=new Set(['오늘','좋은','좋았던','알아보기','소개','그리고','하는','위한','다녀와서','직접']);
  function extractComboSeeds(value){
    const tokens=String(value||'').split(/[\\s,·|/]+/).map(word=>word.replace(/(에서|으로|부터|까지|에게|은|는|이|가|을|를|에|의|와|과|도|만)$/,'').trim()).filter(word=>word.length>=2&&!comboStopwords.has(word));
    return [...new Map(tokens.map(word=>[key(word),word])).values()].slice(0,12);
  }
  function renderComboSeeds(){
    comboSeeds.innerHTML=comboOptions.length?comboOptions.map(word=>'<button type="button" class="button button-light" data-combo-seed="'+esc(word)+'" aria-pressed="'+comboSelected.has(key(word))+'">'+esc(word)+'</button>').join(''):'<p class="muted small">제목이나 주제를 입력하면 분석 키워드가 여기에 표시됩니다.</p>';
    comboSubmit.disabled=comboLoading||comboSelected.size<1||comboSelected.size>3;
  }
  comboTitle.addEventListener('input',()=>{
    comboOptions=extractComboSeeds(comboTitle.value);
    comboSelected=new Set(comboOptions.slice(0,3).map(key));
    renderComboSeeds();
  });
  comboSeeds.addEventListener('click',event=>{
    const button=event.target.closest('[data-combo-seed]');if(!button||comboLoading)return;
    const normalized=key(button.dataset.comboSeed);
    if(comboSelected.has(normalized))comboSelected.delete(normalized);
    else if(comboSelected.size<3)comboSelected.add(normalized);
    renderComboSeeds();
  });
  comboPanel.addEventListener('submit',async event=>{
    event.preventDefault();if(!user||comboLoading)return;
    const seeds=comboOptions.filter(word=>comboSelected.has(key(word))).slice(0,3);
    if(!seeds.length){comboStatus.textContent='분석할 키워드를 1~3개 선택해 주세요.';return;}
    const g=epoch,v=++comboRequest;comboController?.abort();comboController=new AbortController();comboLoading=true;renderComboSeeds();comboResults.replaceChildren();comboStatus.textContent='키워드 조합과 검색량을 확인하고 있어요…';
    const merged=new Map(),failures=[];let completed=0;
    try{
      const {data:{session}}=await client.auth.getSession();if(g!==epoch||v!==comboRequest)return;if(!session||session.user.id!==user.id)throw Error('다시 로그인해 주세요.');
      let recentTitles=[];
      if(settings?.blog_id){const posts=await client.from('keychallenge_blog_posts').select('title').eq('user_id',user.id).eq('blog_id',settings.blog_id).order('published_at',{ascending:false,nullsFirst:false}).order('first_seen_at',{ascending:false}).limit(50);if(g!==epoch||v!==comboRequest)return;if(posts.error)throw Error('최근 글을 비교하지 못했습니다. 잠시 후 다시 시도해 주세요.');recentTitles=(posts.data||[]).map(post=>key(post.title));}
      for(const seed of seeds){
        if(g!==epoch||v!==comboRequest)return;
        const response=await fetch(window.APP_CONFIG.SUPABASE_URL+'/functions/v1/keychallenge-keyword-search',{method:'POST',signal:comboController.signal,headers:{apikey:window.APP_CONFIG.SUPABASE_ANON_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({query:seed,sort:'volume'})});
        const result=await response.json();if(g!==epoch||v!==comboRequest)return;
        if(!response.ok){failures.push(seed+': '+(result.error||'조회 실패'));if([401,403,429,503].includes(response.status))break;continue;}
        completed++;
        for(const item of result.items||[]){const old=merged.get(item.keyword_key);if(!old)merged.set(item.keyword_key,{...item,collected_at:item.collected_at||result.collected_at,seeds:[seed]});else if(!old.seeds.includes(seed))old.seeds.push(seed);}
      }
      const rows=[...merged.values()].map(item=>({...item,matched:recentTitles.some(title=>title.includes(item.keyword_key)||item.keyword_key.includes(title))}));
      rows.sort((a,b)=>Number(a.matched)-Number(b.matched)||(b.volume_max||0)-(a.volume_max||0)||a.keyword.localeCompare(b.keyword,'ko'));
      comboResults.innerHTML=rows.length?rows.slice(0,10).map((row,index)=>'<article class="opportunity-card" data-combo-card="'+esc(row.keyword_key)+'"><span class="count-chip">'+(row.matched?'최근 글 제목에 포함':'새 조합 후보')+'</span><h3><span class="combo-rank">'+(index+1)+'</span> '+esc(row.keyword)+'</h3><dl class="opportunity-metrics"><div><dt>월 검색량 합계</dt><dd>'+range(row.volume_min,row.volume_max)+'</dd></div><div><dt>조합 기준 키워드</dt><dd>'+row.seeds.map(esc).join(' · ')+'</dd></div></dl><p class="muted small">'+(row.matched?'최근 글 제목에서 비슷한 키워드를 찾았습니다.':'최근 글 제목 최대 50편에서 찾지 못한 조합입니다.')+'</p><div class="competition-action"><button class="button button-light" type="button" data-combo-competition="'+esc(row.keyword)+'">경쟁 확인</button><div class="competition-result muted small" data-competition-result></div></div><div class="opportunity-card-footer"><small class="muted">'+date(row.collected_at)+' 조회 · 월 검색량</small><button class="button button-light" data-combo-save="'+esc(row.keyword_key)+'" '+(saved.has(row.keyword_key)?'disabled':'')+'>'+(saved.has(row.keyword_key)?'보관됨 ✓':'보관함 담기')+'</button></div></article>').join(''):'<div class="work-empty">관련 키워드를 찾지 못했습니다. 제목을 바꾸거나 다른 핵심어를 선택해 주세요.</div>';
      comboStatus.textContent=completed+' / '+seeds.length+'개 키워드 조회 완료'+(failures.length?' · 일부 결과만 표시합니다. '+failures.join(' / '):' · 월 검색량 기준 후보이며 실제 노출 순위는 아닙니다.');
    }catch(error){if(g===epoch&&v===comboRequest&&error.name!=='AbortError')comboStatus.textContent=error.message||'키워드 조합을 불러오지 못했습니다.';}
    finally{if(g===epoch&&v===comboRequest){comboLoading=false;renderComboSeeds();}}
  });
  async function checkCompetition(button){
    const keyword=button.dataset.comboCompetition;
    const normalized=key(keyword);
    if(competitionInFlight.has(normalized)||!user)return;
    const card=button.closest('[data-combo-card]');
    const resultNode=card?.querySelector('[data-competition-result]');
    const g=epoch;
    competitionInFlight.add(normalized);button.disabled=true;button.textContent='검색 결과 확인 중…';
    try{
      const {data:{session}}=await client.auth.getSession();
      if(g!==epoch)return;
      if(!session||session.user.id!==user.id)throw Error('다시 로그인해 주세요.');
      const response=await fetch(window.APP_CONFIG.SUPABASE_URL+'/functions/v1/keychallenge-keyword-competition',{
        method:'POST',headers:{apikey:window.APP_CONFIG.SUPABASE_ANON_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
        body:JSON.stringify({keyword})
      });
      const result=await response.json();
      if(g!==epoch)return;
      if(!response.ok)throw Error(result.error||'경쟁 정보를 확인하지 못했습니다.');
      const rank=result.own_blog_rank?'<span>내 블로그 검색 결과 '+num(result.own_blog_rank)+'위</span>':'<span>내 블로그 결과 미확인</span>';
      resultNode.innerHTML='<strong>검색 경쟁 신호 · '+esc(result.signal)+'</strong><p>'+esc(result.reason)+'</p><p>상위 '+num(result.sample_count)+'개 중 키워드 포함 제목 '+num(result.matching_titles)+'개 · 최근 90일 글 '+num(result.recent_posts_90d)+'개 · 검색 결과 '+(result.total_results==null?'집계 불가':result.total_results>=200?'200개 이상':num(result.total_results)+'개')+'</p><p>'+rank+' · 오늘 '+num(result.used_today)+' / '+num(result.daily_limit)+'회 사용</p><small>'+esc(new Date(result.checked_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))+' 기준 · '+esc(result.caveat)+'</small>';
      button.textContent='다시 확인';
    }catch(error){
      if(g===epoch){resultNode.textContent=error.message||'경쟁 정보를 확인하지 못했습니다.';button.textContent='다시 확인';}
    }finally{
      competitionInFlight.delete(normalized);
      if(g===epoch)button.disabled=false;
    }
  }
  comboPanel.addEventListener('click',async event=>{
    const check=event.target.closest('[data-combo-competition]');if(check){await checkCompetition(check);return;}
    const button=event.target.closest('[data-combo-save]');if(!button||button.disabled||!user)return;
    const g=epoch;button.disabled=true;button.textContent='보관 중…';
    try{const result=await client.rpc('keychallenge_save_blog_keyword',{p_keyword:button.dataset.comboSave});if(g!==epoch)return;if(result.error)throw result.error;saved.add(button.dataset.comboSave);button.textContent='보관됨 ✓';onSaved();}
    catch(error){if(g===epoch){button.disabled=false;button.textContent='보관함 담기';comboStatus.textContent=error.message||'보관하지 못했습니다.';}}
  });
  const titleInput=draft.querySelector('input');
  const draftStatus=draft.querySelector('[role="status"]');
  const draftResults=draft.querySelector('[data-draft-results]');
  let draftTimer,draftVersion=0;
  function clearDraft(){
    clearTimeout(draftTimer);
    draftVersion++;
    draftStatus.textContent='';
    draftResults.replaceChildren();
  }
  function analyzeDraft(){
    clearDraft();
    const title=titleInput.value.trim();
    if(!title || !user)return;
    const version=draftVersion;
    draftStatus.textContent='제목과 키챌을 비교하고 있습니다…';
    draftTimer=setTimeout(async()=>{
      try{
        const {data,error}=await client.rpc('keychallenge_draft_title',{p_title:title});
        if(version!==draftVersion)return;
        if(error)throw error;
        const fields=Array.isArray(data?.fields)?data.fields:[];
        if(!fields.length || fields.every(f=>f==='기타')){
          draftStatus.textContent='내 설정에서 주로 다루는 키챌 분야를 선택해 주세요.';
          return;
        }
        draftStatus.textContent='확인한 분야 · '+fields.join(' · ');
        for(const [heading,items,empty] of [
          ['제목에 포함된 키챌',Array.isArray(data?.included)?data.included:[],'제목에서 일치하는 키챌을 찾지 못했습니다.'],
          ['추가하면 좋을 키챌',Array.isArray(data?.related)?data.related:[],'제목과 연결되는 추가 후보가 없습니다.']
        ]){
          const group=document.createElement('section');
          group.innerHTML='<h3>'+heading+'</h3>'+(items.length?'<ul>'+items.map(item=>
            '<li><span class="analysis-keyword-badge">'+esc(item.name)+'</span> <small>'+esc(item.field)+(Array.isArray(item.terms)&&item.terms.length?' · 제목과 겹치는 표현: '+esc(item.terms.join(', ')):'')+'</small></li>'
          ).join('')+'</ul>':'<p class="muted">'+empty+'</p>');
          draftResults.append(group);
        }
      }catch{
        if(version===draftVersion)draftStatus.textContent='키챌을 불러오지 못했습니다. 제목 입력칸에서 Enter를 눌러 다시 시도해 주세요.';
      }
    },400);
  }
  titleInput.addEventListener('input',event=>{if(!event.isComposing)analyzeDraft();else clearDraft();});
  titleInput.addEventListener('compositionend',analyzeDraft);
  titleInput.addEventListener('keydown',event=>{if(!event.isComposing&&event.key==='Enter')analyzeDraft();});
  const panels={personal:personalPanel,opportunity:opportunityPanel,topic:panel,combo:comboPanel,direct:directPanel,draft};
  let paid=false;
  function sync(){
    const mode=settings?.mode==='blogger'?'blogger':'influencer';
    for(const view of recommendationViews.values()){
      if(view.root.parentElement!==opportunityPanel)opportunityPanel.append(view.root);
      if(view.personalRoot.parentElement!==personalPanel)personalPanel.append(view.personalRoot);
      const selected=!!user&&view.mode===mode;
      view.root.hidden=!selected;view.personalRoot.hidden=!selected;
      view.activate(selected&&visible&&paid?tab:null);
    }
  }
  discoveryHost={sync};
  function choose(value,focus=false){
    if(!methods.some(([id])=>id===value))return;
    if(!paid && !['direct','draft'].includes(value)) value='direct';
    tab=value;for(const [id,,button] of methods){const selected=id===tab;panels[id].hidden=!selected;const b=nav.querySelector('#'+button);b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;if(selected&&focus)b.focus();}sync();
  }
  nav.addEventListener('click',e=>{const b=e.target.closest('[data-discovery-tab]');if(b)choose(b.dataset.discoveryTab);});
  nav.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const i=methods.findIndex(([id])=>id===tab);const next=e.key==='Home'?0:e.key==='End'?methods.length-1:(i+(e.key==='ArrowRight'?1:-1)+methods.length)%methods.length;choose(methods[next][0],true);});
  document.addEventListener('click',e=>{const link=e.target.closest('[data-keyword-discovery-target]');if(link)choose(link.dataset.keywordDiscoveryTarget);});
  choose('personal');
  function seeds(){
    const input=$('[data-topic-seeds]');
    const examples=topics[$('[data-topic-field]').value]||[];
    input.placeholder=examples.length?'예: '+examples.join(', '):'예: 원하는 키워드를 입력해 주세요';
  }
  $('[data-topic-field]').addEventListener('change',seeds);seeds();
  function render(){
    const filter=key($('[data-topic-filter]').value),prefer=$('[data-topic-new]').checked;
    const candidates=all.filter(r=>r.available&&r.volume_min!=null&&key(r.keyword).includes(filter)).map(r=>({...r,matched:postCount?titles.some(t=>t.includes(r.keyword_key)):null}));
    candidates.sort((a,b)=>(prefer?Number(a.matched===true)-Number(b.matched===true):0)||b.volume_min-a.volume_min||a.keyword.localeCompare(b.keyword,'ko'));
    const rows=candidates.slice(0,20);
    $('[data-topic-summary]').textContent='후보 '+num(candidates.length)+'개 중 '+num(rows.length)+'개 · '+(postCount?'최근 글 '+postCount+'편의 제목과 비교':'글 수집 전 · 작성 여부 비교 전')+' · '+(prefer?'제목에 없는 후보를 먼저, 그 안에서 검색량순':'월 검색량순');
    $('[data-topic-cards]').innerHTML=rows.length?rows.map(r=>'<article class="opportunity-card"><span class="opportunity-participation '+(r.matched===false?'is-new':'')+'">'+(r.matched===false?'최근 글 제목에 없음':r.matched?'최근 글 제목에 포함':'작성 여부 비교 전')+'</span><h3>'+esc(r.keyword)+'</h3><dl class="opportunity-metrics"><div><dt>월 검색량 합계</dt><dd>'+range(r.volume_min,r.volume_max)+'</dd></div><div><dt>PC / 모바일</dt><dd class="topic-device-volume">'+range(r.pc_min,r.pc_max)+' / '+range(r.mobile_min,r.mobile_max)+'</dd></div></dl><p class="muted small">연관어 기준: '+r.seeds.map(esc).join(', ')+'</p><div class="opportunity-card-footer"><small class="muted">'+date(r.collected_at)+' 조회 · 월 검색량</small><button class="button button-light" data-topic-save="'+esc(r.keyword_key)+'" '+(saved.has(r.keyword_key)?'disabled':'')+'>'+(saved.has(r.keyword_key)?'보관됨 ✓':'보관함 담기')+'</button></div></article>').join(''):'<div class="work-empty">조건에 맞는 검색량 데이터가 없습니다. 대표 키워드나 결과 필터를 바꿔 보세요.</div>';
  }
  $('[data-topic-filter]').addEventListener('input',render);$('[data-topic-new]').addEventListener('change',render);
  $('[data-topic-form]').addEventListener('submit',async e=>{
    e.preventDefault();if(!user)return;const hints=[...new Map($('[data-topic-seeds]').value.split(',').map(x=>x.trim()).filter(Boolean).map(x=>[key(x),x])).values()];
    if(!hints.length||hints.length>3||hints.some(x=>x.length>30||/[\u0000-\u001f\u007f]/.test(x))){$('[data-topic-status]').textContent='대표 키워드를 1~3개, 각각 30자 이내로 입력해 주세요.';return;}
    const g=epoch,v=++sequence;controller?.abort();controller=new AbortController();$('[data-topic-submit]').disabled=true;$('[data-topic-result]').hidden=true;$('[data-topic-status]').textContent='연관 키워드와 월 검색량을 모으고 있어요…';
    let failures=[],completed=0;const merged=new Map();
    try{
      const {data:{session}}=await client.auth.getSession();if(g!==epoch||v!==sequence)return;if(!session||session.user.id!==user.id)throw Error('다시 로그인해 주세요.');
      titles=[];postCount=0;
      if(settings?.blog_id){const posts=await client.from('keychallenge_blog_posts').select('title').eq('user_id',user.id).eq('blog_id',settings.blog_id).order('published_at',{ascending:false,nullsFirst:false}).order('first_seen_at',{ascending:false}).limit(50);if(g!==epoch||v!==sequence)return;if(posts.error)throw Error('최근 글을 비교하지 못했습니다. 잠시 후 다시 시도해 주세요.');titles=(posts.data||[]).map(p=>key(p.title));postCount=titles.length;}
      for(const hint of hints){
        if(g!==epoch||v!==sequence)return;
        const response=await fetch(window.APP_CONFIG.SUPABASE_URL+'/functions/v1/keychallenge-keyword-search',{method:'POST',signal:controller.signal,headers:{apikey:window.APP_CONFIG.SUPABASE_ANON_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({query:hint,sort:'volume'})});
        const result=await response.json();if(g!==epoch||v!==sequence)return;
        if(!response.ok){failures.push(hint+': '+(result.error||'조회 실패'));if([401,403,429,503].includes(response.status))break;continue;}
        completed++;for(const item of result.items||[]){const old=merged.get(item.keyword_key);if(!old)merged.set(item.keyword_key,{...item,collected_at:item.collected_at||result.collected_at,seeds:[hint]});else{old.seeds.push(hint);if(Date.parse(item.collected_at)>Date.parse(old.collected_at))Object.assign(old,item);}}
      }
      all=[...merged.values()];$('[data-topic-filter]').value='';$('[data-topic-result]').hidden=false;render();
      $('[data-topic-status]').textContent=completed+' / '+hints.length+'개 대표 키워드 조회 완료'+(failures.length?' · 일부 결과만 표시합니다. '+failures.join(' / '):' · 검색량은 PC·모바일 합계이며 실시간 순위가 아닙니다.');
    }catch(error){if(g===epoch&&v===sequence&&error.name!=='AbortError')$('[data-topic-status]').textContent=error.message||'추천을 불러오지 못했습니다.';}
    finally{if(g===epoch&&v===sequence)$('[data-topic-submit]').disabled=false;}
  });
  panel.addEventListener('click',async e=>{const b=e.target.closest('[data-topic-save]');if(!b||b.disabled||!user)return;const row=all.find(r=>r.keyword_key===b.dataset.topicSave);if(!row)return;const g=epoch;b.disabled=true;try{const result=await client.rpc('keychallenge_save_blog_keyword',{p_keyword:row.keyword});if(g!==epoch)return;if(result.error)throw result.error;saved.add(row.keyword_key);render();onSaved();}catch(error){if(g===epoch){b.disabled=false;$('[data-topic-status]').textContent=error.message||'보관하지 못했습니다.';}}});
  return {direct:()=>choose('direct'),show(page){visible=page==='keywordSearchView';sync();},setContext(next,nextSettings){clearDraft();titleInput.value='';epoch++;sequence++;controller?.abort();comboRequest++;comboController?.abort();comboLoading=false;comboTitle.value='';comboOptions=[];comboSelected.clear();comboResults.replaceChildren();comboStatus.textContent='';renderComboSeeds();user=next;settings=nextSettings;all=[];titles=[];postCount=0;saved.clear();$('[data-topic-result]').hidden=true;$('[data-topic-submit]').disabled=false;$('[data-topic-status]').textContent='주제를 선택한 뒤 버튼을 눌러 주세요.';$('[data-topic-field]').value=Object.hasOwn(topics,normalizeInterestField(settings?.interest))?normalizeInterestField(settings.interest):'여행';$('[data-topic-seeds]').value='';seeds();
    paid=false;
    const updateTabs=()=>{for(const [id,label,button] of methods){
      const b=nav.querySelector('#'+button), locked=!paid&&!['direct','draft'].includes(id);
      b.disabled=locked;b.textContent=locked?'🔒 '+label:label;
    }};
    updateTabs();choose('direct');
    const requestEpoch=epoch;
    if(next) void client.rpc('keyon_paid_access').then(({data})=>{
      if(epoch!==requestEpoch)return;
      paid=data===true;updateTabs();
    });}};
}
export function createPersonalKeywords(client,{root,onSaved=()=>{}}){
  let user=null,profile=null,epoch=0,request=0,data=null,loading=false,loadedAt=0,seenKeys=[],previousBatches=[],viewingPrevious=false,savingKey=null,pendingRefill=null;const saved=new Set();
  root.className='personal-keywords';root.innerHTML='<div class="section-heading"><div><p class="eyebrow">PERSONAL KEYWORDS</p><h2>나에게 맞는 키워드</h2><p class="muted">성과 기록과 최근 글의 주제를 바탕으로 다음 글감을 찾아보세요.</p></div><div class="personal-recommendation-actions"><button type="button" class="button button-quiet" data-personal-previous disabled>이전 추천</button><button type="button" class="button button-light" data-personal-refresh>추천 새로고침</button></div></div><p class="muted small">새로고침하면 내 분야와 글에 맞는 다른 키워드를 추천합니다. 최근에 본 후보는 뒤로 보내고, 새 후보가 부족하면 일부를 다시 보여드립니다. 보관함에 담으면 그 자리를 다음 후보로 채웁니다.</p><p class="message" role="status" data-personal-status></p><p class="muted small" data-personal-updated hidden></p><div data-personal-basis></div><div class="opportunity-grid" data-personal-cards></div><details class="score-note opportunity-method"><summary>맞춤 추천 기준과 데이터 범위</summary><p>최근 30일 안의 인플홈 수집과 최대 7개 날짜의 순위 기록에서 TOP10 키챌을 찾습니다. 이는 키워드 챌린지 순위이며 블로그 통합검색 순위가 아닙니다.</p><p>해당 키챌에 등록한 글과 최근 수집한 글 최대 50편의 제목에서 반복되는 표현을 비교합니다. 블로그의 노출 확인은 글 제목 검색 결과로, 특정 키워드의 상위 노출을 뜻하지 않습니다.</p><p>관심 분야의 최근 30일 검색량이 있는 키챌 목록에서 관련 후보를 찾고, 수집한 글 제목과 참여 목록, 보관함에 이미 있는 키워드는 제외합니다. 연결 표현·확인 기록·키챌 참여자 대비 수요를 참고한 확장 추천이며, 노출 가능성을 보장하거나 점수로 예측하지 않습니다. 본문과 과거 전체 글을 비교한 결과는 아닙니다.</p><p>이 화면에서 최근에 본 후보보다 아직 보지 않은 후보를 우선합니다. 새 후보를 모두 확인하면 오래전에 본 후보부터 다시 추천하며, 탭을 옮겼다 돌아와도 현재 추천을 유지합니다.</p><p>‘이전 추천’으로 최근 50회 추천 목록을 순서대로 다시 볼 수 있습니다. 당시의 검색량과 추천 근거를 보여주며, 이후 보관한 키워드는 보관됨으로 표시합니다. 이력은 페이지를 새로고침하거나 로그아웃하면 초기화됩니다.</p><p>저장된 데이터만 사용하므로 검색 노출 점검 횟수를 차감하거나 검색광고 API를 새로 호출하지 않습니다.</p></details>';
  const $=s=>root.querySelector(s);
  function render(){if(!data)return;
    $('[data-personal-basis]').innerHTML='<p class="opportunity-summary">'+esc(data.field||'관심 분야 미설정')+' · 최근 글 '+num(data.post_count)+'편 · 연결 후보 '+num(data.candidate_count)+'개</p>'+(data.strengths.length?'<div class="personal-evidence"><h3>좋은 순위가 확인된 키챌</h3><p class="muted small">'+(data.history_days?date(data.history_start)+'~'+date(data.history_end)+' · '+num(data.history_days)+'개 날짜 기록과 최근 수집 비교':'최근 인플홈 수집 기준')+' · 키챌 순위</p><ul>'+data.strengths.map(s=>'<li><strong>'+esc(s.keyword)+'</strong><span>기간 내 최고 '+num(s.best_rank)+'위 · 최근 '+(s.current_rank?num(s.current_rank)+'위':'미확인')+'</span></li>').join('')+'</ul></div>':'<p class="analysis-note">최근 키챌 TOP10 기록이 없어, 최근 글의 주제와 제목 검색 노출 확인 기록으로 추천합니다.</p>')+(data.exposed_posts?'<p class="muted small">최근 제목 검색으로 노출 확인된 글 '+num(data.exposed_posts)+'편을 참고했습니다.</p>':'');
    $('[data-personal-cards]').innerHTML=data.items.length?data.items.map(r=>'<article class="opportunity-card"><span class="count-chip">'+esc(r.travel_scope||r.field)+'</span><h3>'+esc(r.keyword)+'</h3><dl class="opportunity-metrics"><div><dt>월 검색량</dt><dd>'+range(r.volume_min,r.volume_max)+'</dd></div><div><dt>키챌 참여자</dt><dd>'+(r.participant_count==null?'미확인':num(r.participant_count))+'</dd></div></dl><ul class="opportunity-reasons">'+r.reasons.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul><div class="opportunity-card-footer"><small class="muted">'+date(r.collected_at)+' 검색량 기준</small><button class="button button-light" data-personal-save="'+esc(r.keyword_key)+'" '+(loading||savingKey||r.saved||saved.has(r.keyword_key)?'disabled':'')+'>'+(r.saved||saved.has(r.keyword_key)?'보관됨 ✓':'보관함 담기')+'</button></div></article>').join(''):'<div class="work-empty">'+(!data.field?'내 설정에서 관심 분야를 선택해 주세요.':!data.post_count&&!data.strengths.length?'블로그 글이나 인플홈 순위가 수집되면 맞춤 후보를 보여드립니다.':'현재 기록과 연결되는 새 후보가 아직 충분하지 않습니다. 주제별 추천에서 다른 글감을 찾아보세요.')+' <a href="#keywordSearchView" data-keyword-discovery-target="topic">주제별 추천 보기 ↗</a></div>';
  }
  function showCheckedTime(){
    const updated=$('[data-personal-updated]');
    updated.hidden=!data;
    updated.textContent=data?'추천 확인: '+new Date(loadedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'})+' · 한국시간':'';
  }
  function showPrevious(){
    if(loading||savingKey||!previousBatches.length)return;
    const previous=previousBatches.pop();
    data=previous.data;loadedAt=previous.loadedAt;viewingPrevious=true;pendingRefill=null;
    render();showCheckedTime();busy(false);
    status('이전에 확인한 추천을 다시 보여드립니다. 당시의 검색량과 추천 근거를 표시합니다.');
  }
  const isTemporaryError=(error,status)=>error?.code==='57014'||error?.code==='PGRST003'||[502,503,504].includes(status)||/statement timeout|failed to fetch|networkerror|load failed/i.test(error?.message||'');
  function status(text,error=false){
    $('[data-personal-status]').textContent=text;
    $('[data-personal-status]').classList.toggle('error',error);
  }
  function busy(value){
    loading=value;
    const blocked=value||!!savingKey;
    $('[data-personal-refresh]').disabled=blocked;
    $('[data-personal-previous]').disabled=blocked||!previousBatches.length;
    root.querySelectorAll('[data-personal-save]').forEach(button=>{
      const key=button.dataset.personalSave;
      button.disabled=blocked||saved.has(key)||!!data?.items.find(row=>row.keyword_key===key)?.saved;
    });
    const retry=$('[data-personal-refill]');if(retry)retry.disabled=blocked;
    $('[data-personal-refresh]').textContent=value?'추천 확인 중…':'추천 새로고침';
    $('[data-personal-cards]').setAttribute('aria-busy',String(blocked));
  }
  function keepCardSlots(items,slots){
    const current=new Map(items.map(row=>[row.keyword_key,row]));
    const original=new Set(slots.map(row=>row.keyword_key));
    const replacements=items.filter(row=>!original.has(row.keyword_key));
    return [...slots.map(row=>current.get(row.keyword_key)||replacements.shift()).filter(Boolean),...replacements].slice(0,10);
  }
  async function load(force=true,{refill=false}={}){
    if(!user||!profile||loading||savingKey||(refill&&!pendingRefill)||(!refill&&!force&&data&&(viewingPrevious||Date.now()-loadedAt<60000)))return;
    const g=epoch,v=++request,rotating=!refill&&force&&!!data,refillSlots=refill?pendingRefill.slots:null;
    const params={p_influencer_id:profile.influencerId||null,p_field:'__mine__',
      p_seen_keyword_keys:seenKeys.slice(),p_current_keyword_keys:data?.items.map(r=>r.keyword_key)||[],p_rotate:rotating};
    const current=()=>g===epoch&&v===request;
    busy(true);status(refill?'보관했습니다. 빈자리에 맞는 다음 후보를 찾고 있어요…':rotating?'내 분야와 글에 맞는 다른 키워드를 찾고 있어요…':'내 기록에서 추천 근거를 찾고 있어요…');
    try{
      let result;
      // Retry a temporary failure once, after the first request has ended.
      for(let attempt=0;attempt<2;attempt++){
        try{result=await client.rpc('keychallenge_personalized_keyword_batch',params);}
        catch(error){result={error};}
        if(!current())return;
        if(!result.error)break;
        if(attempt===1||!isTemporaryError(result.error,result.status))throw result.error;
        status('조회가 지연되어 한 번 더 확인하고 있어요…');
        await new Promise(resolve=>setTimeout(resolve,1500));
        if(!current())return;
      }
      if(!result.data||!Array.isArray(result.data.items)||!Array.isArray(result.data.strengths))throw new Error('추천 응답을 확인하지 못했습니다.');
      const fieldChanged=data&&data.field!==result.data.field;
      const changedBatch=data&&JSON.stringify(data.items.map(r=>r.keyword_key))!==JSON.stringify(result.data.items.map(r=>r.keyword_key));
      if(fieldChanged){seenKeys=[];previousBatches=[];}
      else if(rotating&&changedBatch&&data.items.length){
        previousBatches.push({data,loadedAt});
        previousBatches=previousBatches.slice(-50);
      }
      data=refill&&!fieldChanged?{...result.data,items:keepCardSlots(result.data.items,refillSlots)}:result.data;
      pendingRefill=null;loadedAt=Date.now();viewingPrevious=false;
      // Only successful batches advance the history; retries use the same request.
      const shown=data.items.map(r=>r.keyword_key),shownSet=new Set(shown);
      seenKeys=[...seenKeys.filter(k=>!shownSet.has(k)),...shown].slice(-500);
      render();
      showCheckedTime();
      if(refill){
        const oldKeys=new Set(refillSlots.map(row=>row.keyword_key));
        const added=data.items.filter(row=>!oldKeys.has(row.keyword_key)).length;
        status(added?'보관했습니다. 다음 후보 '+num(added)+'개로 빈자리를 채웠습니다.':'보관했습니다. 조건에 맞는 다음 후보가 없어 남은 추천 '+num(data.items.length)+'개를 표시합니다.');
      }
      else if(!data.items.length)status('현재 기록과 연결되는 추천 후보가 아직 없습니다.');
      else if(!rotating)status('최신 저장 기록으로 맞춤 추천 '+num(data.items.length)+'개를 불러왔습니다.');
      else if(!data.different_count)status('현재 조건에 맞는 다른 후보가 부족해 기존 추천을 다시 보여드립니다.');
      else if(data.different_count<data.items.length)status(num(data.different_count)+'개의 다른 키워드를 추천했습니다. 후보가 부족해 일부는 이전 추천과 같습니다.');
      else status(num(data.items.length)+'개의 다른 키워드를 추천했습니다.'+(data.fresh_count<data.items.length?' 새 후보를 우선하고, 이전에 본 후보도 함께 보여드립니다.':''));
    }catch(error){
      if(current()){
        if(refill){
          status('보관은 완료했지만 다음 후보를 불러오지 못했습니다. 나머지 추천은 유지됩니다. ',true);
          const retry=document.createElement('button');retry.type='button';retry.className='button button-quiet';retry.dataset.personalRefill='';retry.textContent='빈자리 다시 채우기';$('[data-personal-status]').append(retry);
        }else status((isTemporaryError(error)?'맞춤 추천 조회가 지연되고 있습니다.':'맞춤 추천을 불러오지 못했습니다.')+(data?' 이전에 확인한 추천을 표시합니다.':'')+' 잠시 후 추천 새로고침을 눌러 주세요.',true);
      }
    }finally{if(current())busy(false);}
  }
  $('[data-personal-previous]').addEventListener('click',showPrevious);
  $('[data-personal-refresh]').addEventListener('click',()=>load(true));
  root.addEventListener('click',async e=>{
    if(e.target.closest('[data-personal-refill]')){await load(false,{refill:true});return;}
    const b=e.target.closest('[data-personal-save]');
    if(!b||b.disabled||!user||loading||savingKey)return;
    const row=data?.items.find(r=>r.keyword_key===b.dataset.personalSave);if(!row)return;
    const g=epoch;savingKey=row.keyword_key;busy(false);status('보관함에 담고 있어요…');
    try{
      const result=await client.rpc('keychallenge_save_blog_keyword',{p_keyword:row.keyword});
      if(g!==epoch)return;if(result.error)throw result.error;
      saved.add(row.keyword_key);
      pendingRefill={slots:data.items.slice()};
      data={...data,candidate_count:Math.max(0,data.candidate_count-1),items:data.items.filter(r=>r.keyword_key!==row.keyword_key)};
      savingKey=null;render();
      await load(false,{refill:true});
      if(g===epoch)onSaved(row);
    }catch(error){if(g===epoch)status(error.message||'보관하지 못했습니다.',true);}
    finally{if(g===epoch){savingKey=null;busy(false);}}
  });
  return {load,setContext(next,p){epoch++;request++;user=next;profile=p;data=null;loadedAt=0;seenKeys=[];previousBatches=[];viewingPrevious=false;savingKey=null;pendingRefill=null;saved.clear();busy(false);status('');$('[data-personal-updated]').hidden=true;$('[data-personal-updated]').textContent='';$('[data-personal-basis]').innerHTML='';$('[data-personal-cards]').innerHTML='';}};
}
