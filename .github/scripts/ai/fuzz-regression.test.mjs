import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { lookup, materialize, publishFinding, validatedFinding } from './fuzz-regression.mjs';

const path = '/api/v1/search';
const key = createHash('sha256').update(`GET ${path} application-500`).digest('hex').slice(0, 20);
const finding = { path, key, module: 'search', query: [['q', 'example']], observed: 500, confirmations: 2 };
const candidate = {
  finding, base: '1'.repeat(40), cause: 'empty result was dereferenced', expectation: 'return an empty list',
  test: { path: 'zhiguang_be/src/test/java/com/tongji/search/service/SearchRegressionTest.java',
    method: 'returnsEmptyList', content: 'class SearchRegressionTest {}' },
  fixes: [{ path: 'zhiguang_be/src/main/java/com/tongji/search/service/SearchServiceImpl.java',
    find: 'return null;', replace: 'return List.of();' }],
};
const source = () => 'before\nreturn null;\nafter';

test('validates replay scope and renders a distinct additive test and tracked fix', () => {
  assert.equal(validatedFinding(finding), finding);
  const plan = materialize(candidate, source);
  assert.equal(plan.selector, 'com.tongji.search.service.SearchRegressionTest#returnsEmptyList');
  assert.deepEqual(plan.test, { path: candidate.test.path, content: candidate.test.content });
  assert.equal(plan.fixes[0].content, 'before\nreturn List.of();\nafter');
});

test('rejects nonfunctional, out-of-module, unconfirmed and ambiguous changes', () => {
  for (const bad of [
    { ...finding, confirmations: 1 }, { ...finding, module: 'auth' }, { ...finding, key: 'fake' },
    { ...finding, query: [['token', 'private']] }, { ...finding, query: [['q', 'one'], ['q', 'two']] },
  ]) assert.throws(() => validatedFinding(bad));
  for (const fixPath of ['.github/workflows/pwn.yml', 'zhiguang_be/pom.xml',
    'zhiguang_be/src/main/java/com/tongji/comment/CommentController.java',
    'zhiguang_be/src/main/java/com/tongji/search/api/AuthController.java',
    'zhiguang_be/src/main/java/com/tongji/search/../Fix.java']) {
    assert.throws(() => materialize({ ...candidate, fixes: [{ ...candidate.fixes[0], path: fixPath }] }, source));
  }
  assert.throws(() => materialize(candidate, () => 'return null; return null;'));
  assert.throws(() => materialize({ ...candidate, test: { ...candidate.test, content: 'System.getenv();' } }, source));
  assert.throws(() => materialize({ ...candidate, test: { ...candidate.test, method: '*' } }, source));
});

test('deduplicates existing PRs, including closed PRs, by exact branch', async () => {
  const found = await lookup({ repo: 'owner/repo', read: async (request) => {
    assert.match(request, /pulls\?state=all&head=owner%3Aai%2Fcontract-regression%2F/);
    return [{ html_url: 'https://github.com/owner/repo/pull/1' }];
  } }, finding);
  assert.equal(found.kind, 'pr');
});

test('deduplicates issues across pages even after relabeling or renaming', async () => {
  const found = await lookup({ repo: 'owner/repo', read: async (request) => {
    if (request.includes('/pulls?')) return [];
    if (request.endsWith('page=1')) return Array.from({ length: 100 }, () => ({ title: 'other' }));
    assert.match(request, /state=all&per_page=100&page=2/);
    return [{ title: 'renamed', body: `<!-- contract-fuzz-finding:${key} -->`, html_url: 'issue', state: 'closed' }];
  } }, finding);
  assert.deepEqual(found, { kind: 'issue', url: 'issue', state: 'closed' });
});

function fakeGitHub() {
  const published = { issues: [], pulls: [], writes: [] };
  const repo = 'owner/repo';
  const api = { repo, read: async (route) => {
    if (route.includes('/pulls?')) return published.pulls;
    if (route.includes('/issues?')) return published.issues;
    if (route.endsWith('/labels/contract-fuzz-finding')) return {};
    if (route.endsWith('/git/ref/heads/main')) return { object: { sha: candidate.base } };
    if (route.endsWith(`/git/commits/${candidate.base}`)) return { tree: { sha: 'base-tree' } };
    if (route.includes('/git/ref/heads/ai/contract-regression/')) throw new Error('HTTP 404: missing');
    throw new Error(`unexpected ${route}`);
  }, write: async (route, request) => {
    const body = JSON.parse(request.body);
    published.writes.push([route, body]);
    if (route.endsWith('/git/trees')) return { sha: 'candidate-tree' };
    if (route.endsWith('/git/commits')) return { sha: 'candidate-commit' };
    if (route.endsWith('/git/refs')) return {};
    if (route.endsWith('/issues')) {
      const issue = { ...body, labels: [{ name: 'contract-fuzz-finding' }], html_url: 'https://github.com/owner/repo/issues/1' };
      published.issues.push(issue);
      return issue;
    }
    if (route.endsWith('/pulls')) {
      const pr = { ...body, html_url: 'https://github.com/owner/repo/pull/1' };
      published.pulls.push(pr);
      return pr;
    }
    throw new Error(`unexpected write ${route}`);
  } };
  return { published, options: { issueApi: api, pushApi: api, checkoutBase: () => candidate.base,
    readSource: source, pathExists: () => false } };
}

const stage = { state: 'candidate', base: candidate.base, finding, candidate };

test('an unfinished dedup scan fails closed and a moved main yields one issue, never a stale draft', async () => {
  let pages = 0;
  await assert.rejects(lookup({ repo: 'owner/repo', read: async (request) => {
    if (request.includes('/pulls?')) return [];
    pages += 1;
    return Array.from({ length: 100 }, () => ({ title: 'other' }));
  } }, finding), /dedup search exceeded/);
  assert.equal(pages, 50);

  const { published, options } = fakeGitHub();
  const originalRead = options.pushApi.read;
  options.pushApi.read = async (route) => route.endsWith('/git/ref/heads/main')
    ? { object: { sha: '2'.repeat(40) } } : originalRead(route);
  await publishFinding(stage, 'success', options);
  await publishFinding(stage, 'success', options);
  assert.equal(published.pulls.length, 0);
  assert.equal(published.issues.length, 1);
  assert.match(published.issues[0].body, /旧提交/);
});

test('main moving during branch creation prevents a stale draft', async () => {
  const { published, options } = fakeGitHub();
  const originalRead = options.pushApi.read;
  options.pushApi.read = async (route) => route.endsWith('/git/ref/heads/main') &&
    published.writes.some(([path]) => path.endsWith('/git/refs'))
    ? { object: { sha: '2'.repeat(40) } } : originalRead(route);
  await publishFinding(stage, 'success', options);
  await publishFinding(stage, 'success', options);
  assert.equal(published.pulls.length, 0);
  assert.equal(published.issues.length, 1);
  assert.equal(published.writes.filter(([path]) => path.endsWith('/git/refs')).length, 1);
});

test('publisher writes one draft from the verified base and never merges', async () => {
  const { published, options } = fakeGitHub();
  await publishFinding(stage, 'success', options);
  await publishFinding(stage, 'success', options);
  assert.equal(published.issues.length, 0);
  assert.equal(published.pulls.length, 1);
  assert.equal(published.pulls[0].draft, true);
  assert.equal(published.pulls[0].head, `ai/contract-regression/${key}`);
  assert.match(published.pulls[0].body, /断言失败/);
  assert.deepEqual(published.writes.map(([route]) => route.replace('/repos/owner/repo', '')),
    ['/git/trees', '/git/commits', '/git/refs', '/pulls']);
  assert.deepEqual(published.writes[1][1].parents, [candidate.base]);
});

test('unverified or undiagnosed findings never push code and do not duplicate issues', async () => {
  for (const [data, result] of [[stage, 'failure'], [{ ...stage, state: 'issue' }, 'skipped']]) {
    const { published, options } = fakeGitHub();
    await publishFinding(data, result, options);
    await publishFinding(data, result, options);
    assert.equal(published.issues.length, 1);
    assert.equal(published.pulls.length, 0);
    assert.equal(published.writes.length, 1);
  }
});
