import test from 'node:test';
import assert from 'node:assert/strict';
import {blogSearchUrl, searchTotal, HUB_PAGE_SIZE} from '../supabase/functions/_shared/hub-search.ts';

test('API HUB blog searches stay on the first relevance page',()=>{
  const query='서울 여행 &sort=date&display=100';
  const url=blogSearchUrl(query);
  assert.equal(url.origin+url.pathname,'https://naverapihub.apigw.ntruss.com/search/v1/blog');
  assert.equal(HUB_PAGE_SIZE,20);
  assert.deepEqual([...url.searchParams],[['query',query],['display','20'],['start','1'],['sort','sim'],['format','json']]);
});
test('API HUB capped totals remain distinct from missing counts',()=>{
  assert.deepEqual([0,'199',200,201,30000,null,undefined,-1].map(searchTotal),[0,199,200,200,200,null,null,null]);
});

import {searchAlertText} from '../blog-analysis.js';
test('Search alerts distinguish short bursts, blocks and authentication errors',()=>{
  const event={occurred_at:'2026-12-24T03:00:00Z',retry_at:'2026-12-24T15:05:00Z'};
  for(const [kind,cap,title] of [['daily_limit',5000,'하루 5,000회'],['monthly_limit',155000,'월 155,000회'],['provider_quota',null,'네이버의 호출 제한']]){
    const alert={...event,kind,cap};
    const text=searchAlertText(alert,Date.parse(event.occurred_at));
    assert.ok(text.includes(title)&&text.includes('다시 요청 가능한 시각'));
    assert.match(searchAlertText(alert,Date.parse(event.retry_at)),/제한 시간 종료/);
  }
  assert.match(searchAlertText({...event,kind:'second_limit',cap:20}),/초당 20회/);
  assert.match(searchAlertText({...event,kind:'credentials'}),/인증 오류/);
});
