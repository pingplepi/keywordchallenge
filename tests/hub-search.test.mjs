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
