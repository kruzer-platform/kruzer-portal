import {
  GITHUB_ACTIONS_APP_ID,
  protectRepo,
  servicesRuleset,
} from './protectRepo';

function fakeGitHub(
  rulesets: Array<{ id: number; name: string }> = [],
  isPrivate = false,
  repoName = 'svc',
) {
  const calls: Array<{ method: string; url: string; body?: any }> = [];
  const fetchImpl = jest.fn(async (url: string, init: any) => {
    calls.push({
      method: init.method,
      url,
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    let json: any = {};
    if (url.endsWith('/rulesets') && init.method === 'GET') json = rulesets;
    if (url.endsWith(`/repos/o/${repoName}`) && init.method === 'GET')
      json = { private: isPrivate };
    return {
      ok: true,
      status: 200,
      json: async () => json,
      text: async () => '',
    } as any;
  });
  return { calls, fetchImpl };
}

describe('servicesRuleset', () => {
  it('requires a code owner review, the last push approved, the ci check from GitHub Actions, and no bypass', () => {
    const r = servicesRuleset();
    expect(r.bypass_actors).toEqual([]);
    const pr = r.rules.find(x => x.type === 'pull_request')!.parameters as any;
    expect(pr).toMatchObject({
      required_approving_review_count: 1,
      require_code_owner_review: true,
      require_last_push_approval: true,
    });
    const checks = r.rules.find(x => x.type === 'required_status_checks')!
      .parameters as any;
    expect(checks.required_status_checks).toEqual([
      { context: 'ci', integration_id: GITHUB_ACTIONS_APP_ID },
    ]);
    expect(r.rules.map(x => x.type)).toEqual(
      expect.arrayContaining(['deletion', 'non_fast_forward']),
    );
  });
});

describe('protectRepo', () => {
  it('sets the merge options, lets Actions open PRs, and creates the ruleset', async () => {
    const { calls, fetchImpl } = fakeGitHub();
    const done = await protectRepo({
      owner: 'o',
      repo: 'svc',
      token: 't',
      fetchImpl: fetchImpl as any,
    });
    expect(done).toEqual([
      'merge options',
      'Actions may open PRs',
      'services ruleset on main',
    ]);
    expect(calls.map(c => c.method)).toEqual([
      'GET',
      'PATCH',
      'PUT',
      'GET',
      'POST',
    ]);
    expect(calls[1]).toMatchObject({
      method: 'PATCH',
      url: 'https://api.github.com/repos/o/svc',
      body: {
        allow_auto_merge: true,
        allow_merge_commit: false,
        squash_merge_commit_title: 'PR_TITLE',
      },
    });
    expect(calls[2]).toMatchObject({
      method: 'PUT',
      url: 'https://api.github.com/repos/o/svc/actions/permissions/workflow',
      body: { can_approve_pull_request_reviews: true },
    });
    expect(calls[4]).toMatchObject({
      method: 'POST',
      url: 'https://api.github.com/repos/o/svc/rulesets',
    });
  });

  it('sets the topics last, once main is protected (the topic makes Argo CD deploy it)', async () => {
    const { calls, fetchImpl } = fakeGitHub();
    await protectRepo({
      owner: 'o',
      repo: 'svc',
      token: 't',
      topics: ['kruzer-service'],
      fetchImpl: fetchImpl as any,
    });
    expect(calls[calls.length - 1]).toMatchObject({
      method: 'PUT',
      url: 'https://api.github.com/repos/o/svc/topics',
      body: { names: ['kruzer-service'] },
    });
  });

  it('sets no topic when the ruleset fails', async () => {
    const calls: string[] = [];
    const fetchImpl = jest.fn(async (url: string, init: any) => {
      calls.push(`${init.method} ${url}`);
      const ok = !url.endsWith('/rulesets') || init.method === 'GET';
      return {
        ok,
        status: ok ? 200 : 422,
        json: async () => (url.endsWith('/rulesets') ? [] : {}),
        text: async () => 'refused',
      } as any;
    });
    await expect(
      protectRepo({
        owner: 'o',
        repo: 'svc',
        token: 't',
        topics: ['kruzer-service'],
        fetchImpl: fetchImpl as any,
      }),
    ).rejects.toThrow(/HTTP 422/);
    expect(calls.some(c => c.endsWith('/topics'))).toBe(false);
  });

  it('updates an existing "main" ruleset instead of creating a second one', async () => {
    const { calls, fetchImpl } = fakeGitHub([{ id: 7, name: 'main' }]);
    await protectRepo({
      owner: 'o',
      repo: 'svc',
      token: 't',
      fetchImpl: fetchImpl as any,
    });
    expect(calls[4]).toMatchObject({
      method: 'PUT',
      url: 'https://api.github.com/repos/o/svc/rulesets/7',
    });
  });

  it('refuses a private repo (it could never carry the ruleset on the Free plan) and changes nothing', async () => {
    const { calls, fetchImpl } = fakeGitHub([], true);
    await expect(
      protectRepo({
        owner: 'o',
        repo: 'svc',
        token: 't',
        fetchImpl: fetchImpl as any,
      }),
    ).rejects.toThrow(/private/);
    expect(calls.map(c => c.method)).toEqual(['GET']);
  });

  it('fails the step when GitHub refuses a call (the service must not stay unprotected silently)', async () => {
    const fetchImpl = jest.fn(
      async () =>
        ({
          ok: false,
          status: 403,
          text: async () => 'Resource not accessible by integration',
        } as any),
    );
    await expect(
      protectRepo({ owner: 'o', repo: 'svc', token: 't', fetchImpl }),
    ).rejects.toThrow(/HTTP 403/);
  });
});
