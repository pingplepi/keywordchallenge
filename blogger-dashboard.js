import { createKeywordOpportunities } from './keyword-opportunities.js';
import { DASHBOARD_FIELDS, defaultDashboardField } from './interest-fields.js';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const count = value => Number(value || 0).toLocaleString('ko-KR');
const queryDate = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleDateString('sv-SE', {timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).replaceAll('-','/') : '미조회';
const volume = row => row.volume_min == null ? '미확인' : row.volume_min === row.volume_max ? count(row.volume_min) : `${count(row.volume_min)}–${count(row.volume_max)}`;
const empty = text => `<div class="work-empty">${esc(text)}</div>`;

export function createBloggerDashboard(client, {notify, onSearch}) {
  const root = $('bloggerView');
  let user = null, settings = null, contextKey = '', generation = 0;
  let data = null, visible = false, loading = false, loadedAt = 0, reloadAfter = false;
  let refreshTimer=null,polling=false,pollAttempts=0,readVersion=0;
  let attackRanking=null,attackRankingLoading=false,attackRankingRequest=0;
  let field='';
  const saving = new Set();

  root.innerHTML = `<div class="strategy-heading"><div><p class="eyebrow">YOUR NEXT STORY</p><h1>키온 대시보드</h1><p class="muted">오늘 쓸 글감을 고르고, 내 경험과 관점으로 풀어보세요.</p></div><a class="button button-light" href="#accountView">내 설정 관리 ↗</a></div>
    <div class="strategy-context"><div><span id="discoveryProfile" class="profile-chip"></span><span id="discoveryBaseline" class="muted small"></span></div><div class="strategy-controls"><label>분야<select id="discoveryField"><option value="">모든 분야</option></select></label><button type="button" class="button button-quiet" data-discovery-action="refresh">새로고침</button></div></div>
    <div id="discoveryStatus" class="message" role="status"></div><div id="discoveryOverview"></div><section id="bloggerOpportunities" class="panel work-panel"></section><div id="discoveryBody"></div>`;

  const opportunities=createKeywordOpportunities(client,{
    rootId:'bloggerOpportunities',mode:'blogger',onDetail:onSearch,
    onSaved(){loadedAt=0;void load(false);}
  });

  function renderFields() {
    $('discoveryField').innerHTML=DASHBOARD_FIELDS.map(item=>`<option value="${esc(item.value)}">${esc(item.label||item.value)}</option>`).join('');
    $('discoveryField').value=field;
  }
  function idea(row) {
    const reasons = [row.saved ? '보관한 관심 키워드' : '선택 분야 검색량 상위', data.post_count ? '수집된 글 제목에 없음' : '글 수집 전 · 작성 여부 미비교'];
    return `<tr><td><div class="discovery-idea-name"><strong>${esc(row.keyword)}</strong></div></td><td>${esc(row.field || '미지정')}</td><td><strong>${volume(row)}</strong></td><td>${queryDate(row.collected_at)}</td><td class="reason">${reasons.map(esc).join(' · ')}</td></tr>`;
  }
  function metric(label, value, detail, target, type='') {
    const attr = target.startsWith('#') ? `href="${target}"` : `type="button" data-discovery-action="jump" data-section="${target}"`;
    const tag = target.startsWith('#') ? 'a' : 'button';
    return `<${tag} ${attr} class="panel metric ${type}"><span>${label}</span><strong>${count(value)}<span class="discovery-unit">개</span></strong><small>${detail}</small></${tag}>`;
  }

  function topKeywordsContent(){
    const rows=data.opportunities;
    const table=rows.length?`<div class="table-wrap blogger-demand-table" tabindex="0" role="region" aria-label="검색량 높은 미참여 표"><table class="tbl strategy-table"><thead><tr>${['우선','키워드','분야','월 검색량','조회 일자','추천 이유'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows.map((row,index)=>{
      const reasons=['월 검색량 상위',data.post_count?'수집된 글 제목에 없음':'글 수집 전 · 작성 여부 비교 전'];
      return `<tr><td><span class="priority-number">${index+1}</span></td><td><strong class="blogger-attack-keyword">${esc(row.keyword)}</strong></td><td>${esc(row.field||'미지정')}</td><td><strong>${volume(row)}</strong></td><td>${queryDate(row.collected_at)}</td><td class="reason">${reasons.map(esc).join(' · ')}</td></tr>`;
    }).join('')}</tbody></table></div>`:empty('최근 30일 내 검색량이 확인된 추천 후보가 없습니다. 분야를 변경하거나 키워드 검색에서 새로운 글감을 찾아보세요.');
    return `<div class="work-section-title"><div><p class="eyebrow">KEYWORD OPPORTUNITIES</p><h2>검색량 높은 미참여 <span class="count-chip">TOP10</span></h2></div><a href="#keywordSearchView">다른 키워드 찾기 ↗</a></div><p class="muted discovery-description">${data.post_count?'수집된 글 제목에서 찾지 못한 후보를 월 검색량순으로 보여드립니다.':'아직 글을 수집하지 않아, 선택한 분야의 검색량 높은 후보를 보여드립니다.'}</p>
      <p class="message" role="status" aria-live="polite">${esc(volumeRefreshMessage())}</p>${table}
      <p class="catalog-footnote">‘미참여’는 수집된 글 제목에 없는 후보를 뜻하며, 본문이나 과거 전체 글의 작성 여부를 확인한 결과는 아닙니다. 조회 일자는 네이버 월 검색량을 수집한 날짜입니다.</p>`;
  }
  function attackRankingContent(){
    const rows=attackRanking?.items||[];
    const table=rows.length?`<div class="table-wrap blogger-attack-table"><table class="tbl strategy-table"><thead><tr><th>우선</th><th>키워드</th><th>분야</th><th>참여자</th><th>월 검색량</th><th>점수</th><th>공략 이유</th></tr></thead><tbody>${rows.map((row,index)=>`<tr><td><span class="priority-number">${index+1}</span></td><td><strong class="blogger-attack-keyword">${esc(row.keyword)}</strong></td><td>${esc(row.field||'관심 분야')}</td><td>${count(row.participant_count)}명</td><td>${volume(row)}</td><td><strong>${count(row.score)}점</strong></td><td class="reason">${[row.reasons?.[0],row.reasons?.[3]].filter(Boolean).map(esc).join(' · ')}</td></tr>`).join('')}</tbody></table></div>`:'';
      return `<section class="panel work-panel" id="discoveryRanking"><div class="section-heading"><div><p class="eyebrow">TODAY’S KEYWORD ATTACK</p><h2>오늘의 키워드 공략 <span class="count-chip">TOP10</span></h2><p class="muted">내 블로그 주제와의 적합도, 최신 관심도, 키챌 경쟁 여지, 아직 다루지 않은 정도를 함께 반영합니다.</p></div><span class="count-chip">${esc(data.day.replaceAll('-','/'))} 기준</span></div>${attackRankingLoading&&!attackRanking?'<p class="message">공략 후보를 불러오는 중…</p>':table||empty('최근 글 제목에 없는 공략 후보가 없습니다. 관심 분야를 설정하거나 글 수집 후 다시 확인해 주세요.')}<details class="score-note"><summary>공략 순위는 어떻게 정하나요?</summary><p>점수는 적합도 30%(선택한 분야와 최근 글 주제 연결), 최신 관심도 25%(월 검색량), 경쟁 여지 25%(참여자 대비 수요와 참여자 수), 미다룸 정도 20%(최근 글 제목과 연결된 주제 글 수)를 반영합니다.</p><p>모든 분야를 선택하면 분야별 검색량 상위 300개에서 공략 후보를 비교합니다. 검색량은 최근 30일 내 수집한 네이버 월간 수치라 상승·하락 추세는 포함하지 않습니다. 추천은 검색 노출이나 순위 상승을 보장하지 않습니다.</p></details></section>`;
  }
  function renderAttackRanking(){const host=$('discoveryAttackRanking');if(host)host.innerHTML=attackRankingContent();}
  async function loadAttackRanking(generationAtRequest=generation){
    const request=++attackRankingRequest;attackRanking=null;attackRankingLoading=true;renderAttackRanking();
    try{const result=await client.rpc('keychallenge_blogger_attack_for_field',{p_field:field});if(generationAtRequest!==generation||request!==attackRankingRequest)return;if(result.error)throw result.error;attackRanking=result.data;}
    catch{if(generationAtRequest===generation&&request===attackRankingRequest)attackRanking=null;}
    finally{if(generationAtRequest===generation&&request===attackRankingRequest){attackRankingLoading=false;renderAttackRanking();}}
  }
  function volumeRefreshMessage(){const refresh=data?.volume_refresh;if(!refresh)return '검색량의 수집 날짜를 확인해 주세요.';if(refresh.status==='fresh')return data.opportunities.length?'오늘 수집한 월 검색량을 반영했습니다.':'확인할 검색량 후보가 없습니다.';if(refresh.status==='disabled')return '검색량 자동 갱신이 일시 중지되어 마지막 수집값을 보여드립니다.';if(refresh.status==='error')return '검색량을 갱신하지 못해 마지막 수집값을 보여드립니다. 관리자가 수집 상태를 확인해야 합니다.';if(pollAttempts>=40)return '검색량 갱신이 계속되고 있습니다. 다음 접속 때 결과를 자동으로 반영합니다.';if(refresh.status==='refreshing')return '추천 후보의 검색량을 갱신 중입니다. 완료되면 이 목록에 자동으로 반영됩니다.';return '최근 검색량을 아직 확인하지 못해 마지막 수집값을 보여드립니다.';}
function stopVolumePoll(){if(refreshTimer!==null){clearTimeout(refreshTimer);refreshTimer=null;}}
function renderTopKeywords(){const section=$('discoveryTopKeywords');if(section)section.innerHTML=topKeywordsContent();}
function scheduleVolumePoll(){stopVolumePoll();if(!visible||document.hidden||!data||data.volume_refresh?.status!=='refreshing'||pollAttempts>=40)return;const g=generation;refreshTimer=setTimeout(async()=>{refreshTimer=null;if(g!==generation||!visible||document.hidden)return;if(loading||polling){scheduleVolumePoll();return;}polling=true;pollAttempts++;const version=++readVersion;try{const result=await client.rpc('keychallenge_blogger_discovery_fresh_for_field',{p_field:field,p_enqueue:true});if(g!==generation||version!==readVersion)return;if(result.error)throw result.error;data.opportunities=result.data.opportunities;data.volume_refresh=result.data.volume_refresh;data.post_count=result.data.post_count;renderTopKeywords();}catch{if(g===generation&&version===readVersion)renderTopKeywords();}finally{if(g===generation){polling=false;scheduleVolumePoll();}}},15000);}
  function render() {
    const baseline = data.post_count ? `수집된 글 ${count(data.post_count)}편의 제목과 비교` : '글 수집 전 · 분야 기반 추천';
    $('discoveryProfile').textContent=data.blog_id||settings?.blog_id||'블로그 연결 전';
    $('discoveryBaseline').textContent=baseline;
    $('discoveryOverview').innerHTML = `
      ${(!settings?.interest || settings.interest==='기타') && (!field || field==='기타') ? '<div class="analysis-note">위에서 분야를 선택하면 분야별 추천을 볼 수 있습니다. 기본 관심 분야는 내 설정에서 지정할 수 있습니다. <a href="#accountView">분야 선택하기 ↗</a></div>' : ''}
      <div class="strategy-stats work-stats discovery-stats">
        ${metric('보관 중인 글감',data.saved_count,'내가 저장한 키워드','#savedKeywordsView')}
        ${metric('새 글감 후보',data.opportunity_count,data.post_count?'추천 후보 중 글 제목에 없는 키워드':'글 수집 전 · 작성 여부 비교 전','discoveryRanking','metric-purple')}
      </div>
      <div id="discoveryAttackRanking">${attackRankingContent()}</div>
      `;
    $('discoveryBody').innerHTML = `
      <section id="discoveryIdeas" class="panel work-panel"><div class="work-section-title"><div><p class="eyebrow">TODAY’S KEYWORDS</p><h2>오늘의 추천 키워드 <span class="count-chip">${count(data.ideas.length)}개</span></h2></div><a href="#keywordSearchView">다른 키워드 찾기 ↗</a></div><p class="muted discovery-description">선택한 분야와 보관한 키워드에서 고른 오늘의 추천 키워드입니다. 검색량 조회 일자와 추천 이유를 함께 확인하세요.</p>${data.ideas.length?`<div class="table-wrap discovery-ideas-table" tabindex="0" role="region" aria-label="오늘의 추천 키워드 표"><table class="tbl strategy-table"><thead><tr>${['키워드','분야','월 검색량','조회 일자','추천 이유'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${data.ideas.map(idea).join('')}</tbody></table></div><p class="catalog-footnote">조회 일자는 네이버 월 검색량을 수집한 날짜입니다.</p>`:empty('아직 추천할 키워드가 없습니다. 관심 분야를 선택하거나 키워드 검색에서 관심 키워드를 보관해 주세요.')}</section>

      <section id="discoveryTopKeywords" class="panel work-panel">${topKeywordsContent()}</section>
      <details class="discovery-method"><summary>추천 기준과 데이터 범위</summary><p>선택한 분야의 검색량 높은 키워드 최대 300개와 내 보관함을 후보로 사용합니다. 특정 분야를 선택하면 보관 글감도 해당 분야로 확인된 키워드만 포함합니다. 기본 분야는 내 설정의 ‘주로 다루는 분야’를 따르며, 이 화면에서 바꾼 분야는 저장된 설정에 영향을 주지 않습니다. 수집된 글 제목에 키워드가 포함되어 있으면 추천에서 제외합니다. 공백과 영문 대소문자를 정리한 단순 제목 비교이며, 글 본문이나 블로그 전체 이력을 분석한 결과는 아닙니다.</p><p>오늘의 추천은 후보 중 상위 30개에서 한국시간 날짜별로 최대 10개를 고릅니다. 후보가 적으면 확보된 개수만 표시합니다. 오늘의 추천 키워드는 순위 없이 표시하며 월 검색량순은 아닙니다. 보관 키워드를 우선 후보에 넣으며, 검색량은 최근 30일 안에 조회한 네이버 검색광고 PC·모바일 합계입니다. 검색량을 확인하지 않은 보관 글감은 ‘미확인’으로 표시합니다.</p><p>접속하거나 대시보드를 열면 오늘 확인하지 않은 추천 후보의 검색량을 우선 갱신합니다. 오늘 수집한 검색량은 회원들이 함께 재사용하며, 갱신이 끝나면 TOP 10에 자동으로 반영됩니다. 매일 오전 4시 15분부터 분야별 검색량 상위 후보도 순차 갱신합니다. 검색량은 네이버가 제공하는 월 단위 수치입니다. 검색 노출 점검 횟수는 차감되지 않습니다.</p></details>`;
  }
  async function load(refreshOpportunities=true) {
    if (!user || settings?.mode !== 'blogger') return;
    if (loading) { reloadAfter = true; return; }
    const g = generation, version=++readVersion;
    stopVolumePoll();pollAttempts=0;

    loading = true; reloadAfter = false;
    if(!data){
      void client.rpc('keyon_dashboard_summary',{p_influencer_id:null,p_field:field}).then(result=>{
        if(g!==generation || version!==readVersion || data || !result.data)return;
        $('discoveryOverview').innerHTML='<div class="strategy-stats">'+
          metric('보관 중인 글감',result.data.saved_count,'보관함에서 확인','#savedKeywordsView')+'</div>';
      }).catch(()=>{ /* The full dashboard also includes the saved count. */ });
    }
    root.querySelector('[data-discovery-action="refresh"]').disabled = true;
    $('discoveryStatus').textContent = '선택한 분야의 추천 키워드를 불러오는 중…';
    $('discoveryBody').setAttribute('aria-busy','true');
    try {
      const result = await client.rpc('keychallenge_blogger_discovery_fresh_for_field',{p_field:field,p_enqueue:true});
      if (g !== generation) return;
      if (result.error) throw result.error;
      data = result.data; loadedAt = Date.now();
      if(data.locked){
        $('discoveryProfile').textContent=settings?.blog_id||'블로그';
        $('discoveryBaseline').textContent='';
        $('discoveryOverview').innerHTML='<div class="strategy-stats">'+metric('보관 중인 글감',data.saved_count,'보관함에서 확인','#savedKeywordsView')+'</div>';
        $('discoveryBody').innerHTML=['오늘의 키워드 공략','오늘의 추천 키워드','검색량 높은 미참여'].map(title=>'<section class="panel work-panel premium-preview"><h2>'+title+'</h2></section>').join('');
        $('discoveryStatus').textContent='';return;
      }
      if(refreshOpportunities)void opportunities.load();
      render(); void loadAttackRanking(g); scheduleVolumePoll();
      $('discoveryStatus').textContent = '';
    } catch (error) {
      if (g !== generation) return;
      $('discoveryStatus').textContent = data ? '최신 추천을 불러오지 못해 이전 결과를 보여드립니다. 새로고침으로 다시 시도해 주세요.' : '추천을 불러오지 못했습니다. 새로고침으로 다시 시도해 주세요.';
    } finally {
      if (g === generation) {
        loading = false;
        root.querySelector('[data-discovery-action="refresh"]').disabled = false;
        $('discoveryBody').setAttribute('aria-busy','false');
        if (reloadAfter && visible) { reloadAfter = false; void load(); }
      }
    }
  }
  $('discoveryField').addEventListener('change',event=>{
    field=event.target.value;
    // Ignore in-flight results from a previously selected field.
    generation++;attackRankingRequest++;readVersion++;stopVolumePoll();
    attackRanking=null;attackRankingLoading=false;polling=false;pollAttempts=0;
    data=null;loadedAt=0;loading=false;reloadAfter=false;saving.clear();
    $('discoveryOverview').innerHTML='';$('discoveryBody').innerHTML='';
    void load(false);
  });
  root.addEventListener('click', async event => {
    const button = event.target.closest('[data-discovery-action]');
    if (!button || button.disabled || !user) return;
    const action = button.dataset.discoveryAction;
    if (action === 'refresh') { void load(); return; }
    if (action === 'jump') { $(button.dataset.section)?.scrollIntoView({behavior:'smooth',block:'start'}); return; }
    if (action === 'search') { onSearch(button.dataset.keyword); return; }
    if (action !== 'save' || saving.has(button.dataset.keyword)) return;
    const keyword = button.dataset.keyword, g = generation;
    saving.add(keyword); button.disabled = true;
    try {
      const result = await client.rpc('keychallenge_save_blog_keyword',{p_keyword:keyword});
      if (g !== generation) return;
      if (result.error) throw result.error;
      root.querySelectorAll('[data-discovery-action="save"]').forEach(el => {
        if (el.dataset.keyword === keyword) { el.disabled = true; el.textContent = '보관됨 ✓'; }
      });
      notify('보관함에 저장했습니다.');
      loadedAt = 0; void load();
    } catch (error) {
      if (g === generation) { button.disabled = false; notify(error.message || '글감을 보관하지 못했습니다.',true); }
    } finally { if (g === generation) saving.delete(keyword); }
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopVolumePoll();else if(visible&&!loading){if(Date.now()-loadedAt>60000)void load(false);else scheduleVolumePoll();}});
  return {
    setContext(nextUser,nextSettings) {
      const key = JSON.stringify([nextUser?.id,nextSettings?.mode,nextSettings?.blog_id,nextSettings?.interest]);
      user = nextUser; settings = nextSettings;
      opportunities.setContext(user,settings);
      if (key === contextKey) return;
      contextKey = key; generation++; attackRankingRequest++; attackRanking=null; attackRankingLoading=false; readVersion++; stopVolumePoll();polling=false;pollAttempts=0;data = null; loadedAt = 0; loading = false; reloadAfter = false; saving.clear();
      $('discoveryOverview').innerHTML = ''; $('discoveryBody').innerHTML = ''; $('discoveryStatus').textContent = '';
      field=defaultDashboardField(settings?.interest);renderFields();
      $('discoveryProfile').textContent=settings?.blog_id||'블로그 연결 전';$('discoveryBaseline').textContent='';
      root.querySelector('[data-discovery-action="refresh"]').disabled = false;
    },
    invalidate() { loadedAt = 0; },
    show(page) {

      visible = page === 'bloggerView';
      if(!visible)stopVolumePoll();
      if (visible && !loading && !polling && (!data || Date.now()-loadedAt>60000)) void load();
      else if(visible && !loading && !polling) scheduleVolumePoll();
    }
  };
}
