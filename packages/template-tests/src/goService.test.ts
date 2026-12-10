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
    expect(files.filter(f => f.startsWith('deploy/overlays/'))).toEqual([
      'deploy/overlays/local/kustomization.yaml',
    ]);
  });
});
