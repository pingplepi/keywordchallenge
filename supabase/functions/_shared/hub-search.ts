// First page only. Pagination would spend an additional shared call per page.
export const HUB_PAGE_SIZE = 20;
export function blogSearchUrl(query: string) {
  const url = new URL('https://naverapihub.apigw.ntruss.com/search/v1/blog');
  url.search = new URLSearchParams({query, display: String(HUB_PAGE_SIZE), start: '1', sort: 'sim', format: 'json'}).toString();
  return url;
}

export function searchTotal(value: unknown) {
  const total = Number(value);
  if (!Number.isSafeInteger(total) || total < 0 || value == null || value === '') return null;
  return Math.min(total, 200);
}
