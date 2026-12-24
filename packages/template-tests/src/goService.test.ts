/*
 * Template test of the Go service template (kruzer-platform plan §9, T18).
 *
 * Renders templates/go-service with Backstage's real fetch:template action, using the
 * step exactly as template.yaml declares it, for both variants (with and without /mcp).
 * It checks the rendering itself; CI then runs the generated project's own checks
 * (make verify, image build, manifests) on the output left in TEMPLATE_RENDER_DIR.
 */
import { ConfigReader } from '@backstage/config';
import { ScmIntegrations } from '@backstage/integration';
import { createFetchTemplateAction } from '@backstage/plugin-scaffolder-backend';
import { createMockActionContext } from '@backstage/plugin-scaffolder-node-test-utils';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import YAML from 'yaml';

const templateDir = path.resolve(__dirname, '../../../templates/go-service');
const template = YAML.parse(
  fs.readFileSync(path.join(templateDir, 'template.yaml'), 'utf8'),
);
const fetchStep = template.spec.steps.find(
  (s: { action: string }) => s.action === 'fetch:template',
);
const verbatim: string[] = fetchStep.input.copyWithoutTemplating ?? [];

const sample = {
  name: 'sample-svc',
  description: 'A sample service rendered by the template test',
  owner: 'group:platform',
  org: 'kruzer-platform',
  approver: 'devjuank',
};
const variants: Array<[string, Record<string, unknown>]> = [
  ['with-mcp', { ...sample, withMcp: true }],
  ['without-mcp', { ...sample, withMcp: false }],
];

const outRoot =
  process.env.TEMPLATE_RENDER_DIR ??
  fs.mkdtempSync(path.join(os.tmpdir(), 'go-service-'));

// The dev environments' overlays: a bump sets the same tag in all of them.
const overlays = [
  'deploy/overlays/local/kustomization.yaml',
  'deploy/overlays/staging/kustomization.yaml',
];

const listFiles = (dir: string, base = dir): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(p, base) : [path.relative(base, p)];
  });

describe('template.yaml', () => {
  it('has a fetch:template step with exactly the values this test provides', () => {
    expect(fetchStep).toBeDefined();
    expect(Object.keys(fetchStep.input.values).sort()).toEqual(
      [...Object.keys(sample), 'withMcp'].sort(),
    );
  });
});

describe.each(variants)('go-service template (%s)', (variant, values) => {
  const out = path.join(outRoot, variant);
  let files: string[] = [];

  beforeAll(async () => {
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    const action = createFetchTemplateAction({
      reader: {} as any, // a file:// template is copied from disk, never read by URL
      integrations: ScmIntegrations.fromConfig(new ConfigReader({})),
    });
    const ctx = createMockActionContext({
      workspacePath: out,
      templateInfo: {
        baseUrl: pathToFileURL(path.join(templateDir, 'template.yaml')).href,
        entityRef: 'template:default/go-service',
      },
      input: { ...fetchStep.input, values } as any,
    });
    // As in a real run, the skeleton is staged outside the output directory. The mock
    // returns the workspace itself here (and ignores this as an option), so set it after.
    ctx.createTemporaryDirectory = async () =>
      fs.mkdtempSync(path.join(os.tmpdir(), 'go-service-stage-'));
    await action.handler(ctx);
    files = listFiles(out);
  });

  it('renders the files every service needs', () => {
    for (const f of [
      'AGENTS.md',
      'Makefile',
      'Dockerfile',
      '.gitignore',
      '.gitleaks.toml',
      '.githooks/pre-commit',
      '.github/workflows/ci.yml',
      '.github/CODEOWNERS',
      'scripts/check-bump.sh',
      'catalog-info.yaml',
      'mkdocs.yml',
      'go.mod',
      'go.sum',
      'cmd/server/main.go',
      'deploy/base/kustomization.yaml',
      'deploy/overlays/local/kustomization.yaml',
      'deploy/overlays/staging/kustomization.yaml',
    ]) {
      expect(files).toContain(f);
    }
  });

  it('leaves no template expression unrendered', () => {
    for (const f of files.filter(name => !verbatim.includes(name))) {
      const text = fs.readFileSync(path.join(out, f), 'utf8');
      expect({ file: f, leftover: /\$\{\{|\{%|%\}/.test(text) }).toEqual({
        file: f,
        leftover: false,
      });
    }
  });

  it('makes the approver the code owner of every path (ADR 0018)', () => {
    expect(
      fs.readFileSync(path.join(out, '.github/CODEOWNERS'), 'utf8'),
    ).toMatch(/^\* @devjuank$/m);
  });

  it('uses the values', () => {
    expect(fs.readFileSync(path.join(out, 'go.mod'), 'utf8')).toContain(
      'module github.com/kruzer-platform/sample-svc',
    );
    const entity = YAML.parse(
      fs.readFileSync(path.join(out, 'catalog-info.yaml'), 'utf8'),
    );
    expect(entity.metadata.name).toBe('sample-svc');
    expect(entity.metadata.annotations['argocd/app-name']).toBe('sample-svc');
    expect(entity.spec.owner).toBe('group:platform');
  });

  it('includes the MCP endpoint only when asked', () => {
    const withMcp = values.withMcp === true;
    const main = fs.readFileSync(path.join(out, 'cmd/server/main.go'), 'utf8');
    const goMod = fs.readFileSync(path.join(out, 'go.mod'), 'utf8');
    expect(files.some(f => f.startsWith('internal/mcpserver/'))).toBe(withMcp);
    expect(main.includes('mcpserver.Handler')).toBe(withMcp);
    expect(goMod.includes('modelcontextprotocol/go-sdk')).toBe(withMcp);
  });

  it('keeps the image tag out of deploy/base', () => {
    for (const f of files.filter(name => name.startsWith('deploy/base/'))) {
      expect(fs.readFileSync(path.join(out, f), 'utf8')).not.toMatch(/newTag/);
    }
    expect(files.filter(f => f.startsWith('deploy/overlays/')).sort()).toEqual(
      overlays,
    );
  });

  // Runs the CI's own scripts: if its two steps disagree on what a bump is, every merged
  // bump builds a new image and opens another bump PR, forever.
  it('opens a bump of both dev overlays, and merging it opens no other', () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'go-service-bump-'));
    const repo = path.join(work, 'repo');
    fs.cpSync(out, repo, { recursive: true });
    fs.mkdirSync(path.join(work, 'bin'));
    // gh does nothing here: the test is about the commit the job pushes.
    fs.writeFileSync(path.join(work, 'bin/gh'), '#!/bin/sh\nexit 0\n', {
      mode: 0o755,
    });

    const ci = YAML.parse(
      fs.readFileSync(path.join(out, '.github/workflows/ci.yml'), 'utf8'),
    );
    const script = (job: string, name: string): string =>
      ci.jobs[job].steps
        .find((s: { name?: string }) => s.name === name)
        .run.replaceAll('${{ github.event_name }}', 'push');
    const run = (cmd: string, args: string[], env = {}) =>
      execFileSync(cmd, args, {
        cwd: repo,
        encoding: 'utf8',
        stdio: 'pipe',
        env: {
          ...process.env,
          PATH: `${path.join(work, 'bin')}:${process.env.PATH}`,
          OVERLAYS: ci.env.OVERLAYS,
          REPO: 'kruzer-platform/sample-svc',
          GITHUB_OUTPUT: path.join(work, 'output'),
          RUNNER_TEMP: work,
          ...env,
        },
      }).trim();
    const git = (...args: string[]) =>
      run('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
    const onlyBump = () =>
      run('bash', ['-c', script('image', 'Is this push only a merged bump?')]);

    git('init', '-q', '--bare', '../origin.git');
    git('init', '-q', '-b', 'main');
    git('remote', 'add', 'origin', '../origin.git');
    git('add', '-A');
    git('commit', '-qm', 'base');
    const sha = git('rev-parse', 'HEAD');
    expect(onlyBump()).toBe('only-bump=false');

    run('bash', ['-c', script('bump', 'Open the bump PR')], {
      GITHUB_SHA: sha,
    });
    const branch = `deploy/bump-${sha.slice(0, 7)}`;
    expect(git('ls-remote', '--heads', 'origin', branch)).not.toBe('');
    expect(git('diff', '--name-only', sha, branch).split('\n')).toEqual(
      overlays,
    );
    for (const f of overlays) {
      const overlay = YAML.parse(git('show', `${branch}:${f}`));
      expect(overlay.images[0].newTag).toBe(sha);
    }
    expect(onlyBump()).toBe('only-bump=true');

    // A bump PR is checked with main's script: one that edits the script is refused.
    const bumpCheck = () =>
      run('bash', ['-c', script('bump-check', 'Check a bump PR')], {
        EVENT: 'pull_request',
        HEAD_REF: branch,
        BASE_SHA: sha,
        HEAD_SHA: git('rev-parse', 'HEAD'),
        LABELS: 'deploy-bump',
      });
    expect(bumpCheck()).toContain('only newTag changed');
    fs.writeFileSync(
      path.join(repo, 'scripts/check-bump.sh'),
      '#!/bin/sh\nexit 0\n',
    );
    git('commit', '-qam', 'a bump that disarms its own check');
    expect(bumpCheck).toThrow('the bump must change exactly');
    git('reset', '-q', '--hard', 'HEAD^');

    // Anything other than exactly both overlays is not a bump.
    fs.appendFileSync(path.join(repo, overlays[0]), '# edited\n');
    git('commit', '-qam', 'one overlay');
    expect(onlyBump()).toBe('only-bump=false');
    for (const f of [...overlays, 'README.md']) {
      fs.appendFileSync(path.join(repo, f), '# edited\n');
    }
    git('commit', '-qam', 'both overlays and another file');
    expect(onlyBump()).toBe('only-bump=false');

    fs.rmSync(work, { recursive: true, force: true });
  });
});
