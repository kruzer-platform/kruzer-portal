import {
  DefaultGithubCredentialsProvider,
  ScmIntegrationRegistry,
} from '@backstage/integration';
import {
  createTemplateAction,
  parseRepoUrl,
} from '@backstage/plugin-scaffolder-node';

/** GitHub Actions' app id: only its statuses satisfy the required "ci" check. */
export const GITHUB_ACTIONS_APP_ID = 15368;

/**
 * The services ruleset (kruzer-platform ADR 0018): a PR, the "ci" check, and 1 approving
 * review from a code owner (CODEOWNERS: the approver), with the latest push approved by
 * someone else and no bypass for anyone. Must stay equal to the service rule of
 * kruzer-platform's scripts/protect-main.sh (make verify compares the live rulesets).
 */
export function servicesRuleset() {
  return {
    name: 'main',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: [],
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      {
        type: 'pull_request',
        parameters: {
          required_approving_review_count: 1,
          dismiss_stale_reviews_on_push: true,
          require_code_owner_review: true,
          require_last_push_approval: true,
          required_review_thread_resolution: false,
          allowed_merge_methods: ['squash'],
        },
      },
      {
        type: 'required_status_checks',
        parameters: {
          strict_required_status_checks_policy: false,
          required_status_checks: [
            { context: 'ci', integration_id: GITHUB_ACTIONS_APP_ID },
          ],
        },
      },
    ],
  };
}

type Fetch = typeof fetch;

/** The GitHub calls, separate from the action so they can be tested. */
export async function protectRepo(opts: {
  owner: string;
  repo: string;
  token: string;
  /** Set last, once main is protected: the topic makes Argo CD deploy the repo. */
  topics?: string[];
  fetchImpl?: Fetch;
  apiBase?: string;
}): Promise<string[]> {
  const f = opts.fetchImpl ?? fetch;
  const base = `${opts.apiBase ?? 'https://api.github.com'}/repos/${
    opts.owner
  }/${opts.repo}`;
  const done: string[] = [];
  const call = async (
    method: string,
    path: string,
    body?: unknown,
  ): Promise<any> => {
    const res = await f(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${opts.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(
        `GitHub ${method} ${path}: HTTP ${res.status} ${await res.text()}`,
      );
    }
    return res.status === 204 ? undefined : res.json();
  };

  // Fail closed: on GitHub's Free plan a private repo cannot carry a ruleset, so it could
  // never be protected (kruzer-platform ADR 0018). Services are public until the Team plan.
  const info = await call('GET', '');
  if (info?.private) {
    throw new Error(
      `${opts.owner}/${opts.repo} is private: it cannot be protected on the Free plan, so it is not allowed (create it public)`,
    );
  }

  // Merge options: squash only, auto-merge (the CI's bump PR merges on approval).
  await call('PATCH', '', {
    allow_squash_merge: true,
    allow_merge_commit: false,
    allow_rebase_merge: false,
    allow_auto_merge: true,
    delete_branch_on_merge: true,
    squash_merge_commit_title: 'PR_TITLE',
    squash_merge_commit_message: 'COMMIT_MESSAGES',
  });
  done.push('merge options');

  // The CI opens the bump PR with GITHUB_TOKEN. GitHub Actions may also approve, but its
  // approval never counts: the ruleset requires a code owner's review.
  await call('PUT', '/actions/permissions/workflow', {
    default_workflow_permissions: 'read',
    can_approve_pull_request_reviews: true,
  });
  done.push('Actions may open PRs');

  const existing = (await call('GET', '/rulesets')) as Array<{
    id: number;
    name: string;
  }>;
  const main = existing.find(r => r.name === 'main');
  if (main) {
    await call('PUT', `/rulesets/${main.id}`, servicesRuleset());
  } else {
    await call('POST', '/rulesets', servicesRuleset());
  }
  done.push('services ruleset on main');

  // Only now the repo gets its kind: the ApplicationSet deploys a kruzer-service repo, so
  // a repo whose protection failed is never deployed (repair it with make protect-main).
  if (opts.topics?.length) {
    await call('PUT', '/topics', { names: opts.topics });
    done.push(`topics ${opts.topics.join(', ')}`);
  }
  return done;
}

export function createProtectRepoAction(opts: {
  integrations: ScmIntegrationRegistry;
}) {
  const credentials = DefaultGithubCredentialsProvider.fromIntegrations(
    opts.integrations,
  );
  return createTemplateAction({
    id: 'kruzer:protect-repo',
    description:
      "Protects a new service repo's main with the services ruleset (kruzer-platform ADR 0018): a PR, the ci check and a code owner's review, no bypass; auto-merge on.",
    schema: {
      input: {
        repoUrl: z =>
          z
            .string()
            .describe(
              'The repo, as publish:github takes it: github.com?owner=<org>&repo=<name>',
            ),
        topics: z =>
          z
            .array(z.string())
            .optional()
            .describe(
              'Topics set once main is protected (e.g. kruzer-service: Argo CD deploys it)',
            ),
      },
    },
    async handler(ctx) {
      const { owner, repo, host } = parseRepoUrl(
        ctx.input.repoUrl,
        opts.integrations,
      );
      if (!owner) throw new Error(`no owner in ${ctx.input.repoUrl}`);
      const { token } = await credentials.getCredentials({
        url: `https://${host}/${owner}/${repo}`,
      });
      if (!token) throw new Error(`no GitHub credentials for ${owner}/${repo}`);
      const done = await protectRepo({
        owner,
        repo,
        token,
        topics: ctx.input.topics,
      });
      ctx.logger.info(`${owner}/${repo}: ${done.join(', ')}`);
    },
  });
}
