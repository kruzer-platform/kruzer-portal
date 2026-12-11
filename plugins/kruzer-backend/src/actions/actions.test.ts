import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import { ConfigReader } from '@backstage/config';
import { Entity } from '@backstage/catalog-model';
import { buildActions } from '../plugin';
import { createServiceAction } from './createService';
import { findServiceAction } from './findService';
import { getDeployStatusAction } from './getDeployStatus';
import { getServiceDocsAction } from './getServiceDocs';
import { listTemplatesAction } from './listTemplates';

const credentials = mockCredentials.user();
const logger = mockServices.logger.mock();

const component = (
  name: string,
  extra: Partial<Entity['metadata']> = {},
): Entity => ({
  apiVersion: 'backstage.io/v1alpha1',
  kind: 'Component',
  metadata: {
    name,
    annotations: {
      'github.com/project-slug': `kruzer-platform/${name}`,
      'argocd/app-name': name,
      'backstage.io/techdocs-ref': 'dir:.',
    },
    tags: ['go'],
    ...extra,
  },
  spec: {
    type: 'service',
    owner: 'group:platform',
    system: 'kruzer',
    lifecycle: 'experimental',
  },
  relations: [{ type: 'dependsOn', targetRef: 'resource:default/db' }],
});

const template: Entity = {
  apiVersion: 'scaffolder.backstage.io/v1beta3',
  kind: 'Template',
  metadata: {
    name: 'go-service',
    title: 'Go service',
    annotations: {
      'backstage.io/managed-by-location':
        'file:/app/templates/go-service/template.yaml',
    },
  },
  spec: {},
};

const parameterSchema = {
  title: 'Go service',
  steps: [
    {
      title: 'The service',
      schema: {
        required: ['name', 'description', 'owner'],
        properties: {
          name: { type: 'string', title: 'Name' },
          description: { type: 'string' },
          owner: { type: 'string', default: 'group:platform' },
        },
      },
    },
    {
      title: 'Options',
      schema: {
        properties: {
          visibility: {
            type: 'string',
            enum: ['public', 'private'],
            default: 'public',
          },
          withMcp: { type: 'boolean', default: false },
          org: {
            type: 'string',
            default: 'kruzer-platform',
            'ui:widget': 'hidden',
          },
          approver: {
            type: 'string',
            default: 'devjuank',
            'ui:widget': 'hidden',
          },
        },
      },
    },
  ],
};

function mockCatalog(entities: Record<string, Entity> = {}) {
  return {
    getEntityByRef: jest.fn(async (ref: string) => entities[ref]),
    queryEntities: jest.fn(),
    getEntities: jest.fn(),
  } as any;
}

function mockScaffolder() {
  return {
    getTemplateParameterSchema: jest.fn(async () => parameterSchema),
    dryRun: jest.fn(async () => ({
      log: [],
      output: {},
      steps: [{ id: 'fetch', name: 'Render', action: 'fetch:template' }],
      directoryContents: [
        { path: 'go.mod', base64Content: '' },
        { path: 'AGENTS.md', base64Content: '' },
      ],
    })),
    scaffold: jest.fn(async () => ({ taskId: 'task-1' })),
    getTask: jest.fn(async () => ({ status: 'completed' })),
    getLogs: jest.fn(async () => []),
  } as any;
}

describe('the plugin', () => {
  it('registers exactly the six tools (v1 + search_knowledge)', () => {
    const names = buildActions({
      config: new ConfigReader({ app: { baseUrl: 'http://portal' } }),
      catalog: mockCatalog(),
      scaffolder: mockScaffolder(),
      discovery: mockServices.discovery(),
      auth: mockServices.auth(),
      logger,
      reader: { readTree: jest.fn() },
    }).map(a => a.name);
    expect(names.sort()).toEqual([
      'create_service',
      'find_service',
      'get_deploy_status',
      'get_service_docs',
      'list_templates',
      'search_knowledge',
    ]);
  });
});

describe('find_service', () => {
  it('searches components by text and puts the exact name first', async () => {
    const catalog = mockCatalog();
    catalog.queryEntities.mockResolvedValue({
      items: [component('payments-api-v2'), component('payments-api')],
      totalItems: 2,
      pageInfo: {},
    });
    const { output } = await findServiceAction({ catalog }).action({
      input: { query: 'payments-api' },
      credentials,
    });
    expect(catalog.queryEntities.mock.calls[0][0]).toMatchObject({
      filter: { kind: 'Component' },
      fullTextFilter: { term: 'payments-api' },
    });
    expect(output.services[0]).toMatchObject({
      name: 'payments-api',
      repo: 'https://github.com/kruzer-platform/payments-api',
      owner: 'group:platform',
      stack: ['go'],
    });
  });
});

describe('get_service_docs', () => {
  const docsDeps = (catalog: any, fetchImpl: any) =>
    getServiceDocsAction({
      catalog,
      discovery: mockServices.discovery(),
      auth: mockServices.auth(),
      appBaseUrl: 'http://portal',
      fetch: fetchImpl,
    });

  it('returns the docs URL, whether they are built and the dependencies', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      json: async () => ({ site_name: 'payments-api' }),
    }));
    const { output } = await docsDeps(
      mockCatalog({
        'component:default/payments-api': component('payments-api'),
      }),
      fetchImpl,
    ).action({ input: { name: 'payments-api' }, credentials });
    expect(output.docs).toEqual({
      available: true,
      url: 'http://portal/docs/default/component/payments-api',
      built: true,
      title: 'payments-api',
    });
    expect(output.dependencies.dependsOn).toEqual(['resource:default/db']);
  });

  it('fails clearly for an unknown service', async () => {
    await expect(
      docsDeps(mockCatalog(), jest.fn()).action({
        input: { name: 'nope' },
        credentials,
      }),
    ).rejects.toThrow(/No service named "nope"/);
  });
});

describe('get_deploy_status', () => {
  const catalog = mockCatalog({
    'component:default/payments-api': component('payments-api'),
  });
  const instances = [
    { name: 'local', url: 'http://argocd', token: 'read-only' },
  ];

  it('maps the Argo CD application status', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        status: {
          sync: { status: 'Synced', revision: 'abc123' },
          health: { status: 'Healthy' },
          summary: { images: ['ghcr.io/kruzer-platform/payments-api:abc123'] },
          operationState: { phase: 'Succeeded', finishedAt: 't' },
        },
      }),
    }));
    const { output } = await getDeployStatusAction({
      catalog,
      instances,
      fetch: fetchImpl as any,
    }).action({
      input: { name: 'payments-api' },
      credentials,
    });
    expect((fetchImpl.mock.calls[0] as any[])[0]).toBe(
      'http://argocd/api/v1/applications/payments-api',
    );
    expect(output.environments[0]).toMatchObject({
      environment: 'local',
      deployed: true,
      sync: 'Synced',
      health: 'Healthy',
      revision: 'abc123',
      images: ['ghcr.io/kruzer-platform/payments-api:abc123'],
    });
  });

  it('reports an unreachable Argo CD as an answer, not an error', async () => {
    const fetchImpl = jest.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ECONNREFUSED' },
      });
    });
    const { output } = await getDeployStatusAction({
      catalog,
      instances,
      fetch: fetchImpl as any,
    }).action({ input: { name: 'payments-api' }, credentials });
    expect(output.environments[0]).toEqual({
      environment: 'local',
      reachable: false,
      error: 'Argo CD not reachable at http://argocd: ECONNREFUSED',
    });
  });

  it('reports a service not deployed in an environment', async () => {
    const fetchImpl = jest.fn(async () => ({ ok: false, status: 404 }));
    const { output } = await getDeployStatusAction({
      catalog,
      instances,
      fetch: fetchImpl as any,
    }).action({
      input: { name: 'payments-api' },
      credentials,
    });
    expect(output.environments[0]).toEqual({
      environment: 'local',
      deployed: false,
    });
  });
});

describe('list_templates', () => {
  it('lists templates with their visible parameters', async () => {
    const catalog = mockCatalog();
    catalog.getEntities.mockResolvedValue({ items: [template] });
    const { output } = await listTemplatesAction({
      catalog,
      scaffolder: mockScaffolder(),
    }).action({
      credentials,
    });
    expect(output.templates[0].ref).toBe('template:default/go-service');
    const names = output.templates[0].parameters.map((p: any) => p.name);
    expect(names).toEqual([
      'name',
      'description',
      'owner',
      'visibility',
      'withMcp',
    ]);
  });
});

describe('create_service', () => {
  const action = (catalog: any, scaffolder: any) =>
    createServiceAction({
      catalog,
      scaffolder,
      logger,
      appBaseUrl: 'http://portal',
      readTemplate: () => [{ path: 'template.yaml', base64Content: '' }],
      pollIntervalMs: 1,
    });
  const withTemplate = () =>
    mockCatalog({ 'template:default/go-service': template });

  it('is a dry run unless dryRun is false: nothing is created', async () => {
    const scaffolder = mockScaffolder();
    const { output } = await action(withTemplate(), scaffolder).action({
      input: { name: 'payments-api', description: 'Payments' },
      credentials,
    });
    expect(scaffolder.scaffold).not.toHaveBeenCalled();
    expect(scaffolder.dryRun).toHaveBeenCalledTimes(1);
    expect(output).toMatchObject({
      dryRun: true,
      wouldCreate: { repo: 'https://github.com/kruzer-platform/payments-api' },
      files: ['AGENTS.md', 'go.mod'],
    });
  });

  it("applies the template's defaults, including hidden ones", async () => {
    const scaffolder = mockScaffolder();
    await action(withTemplate(), scaffolder).action({
      input: {
        name: 'payments-api',
        description: 'Payments',
        parameters: { withMcp: true },
      },
      credentials,
    });
    expect(scaffolder.dryRun.mock.calls[0][0].values).toEqual({
      name: 'payments-api',
      description: 'Payments',
      owner: 'group:platform',
      visibility: 'public',
      withMcp: true,
      org: 'kruzer-platform',
      approver: 'devjuank',
    });
  });

  it('refuses an existing name and creates nothing', async () => {
    const scaffolder = mockScaffolder();
    const catalog = mockCatalog({
      'template:default/go-service': template,
      'component:default/payments-api': component('payments-api'),
    });
    await expect(
      action(catalog, scaffolder).action({
        input: { name: 'payments-api', description: 'Payments', dryRun: false },
        credentials,
      }),
    ).rejects.toThrow(/already exists: nothing was created/);
    expect(scaffolder.scaffold).not.toHaveBeenCalled();
    expect(scaffolder.dryRun).not.toHaveBeenCalled();
  });

  it('refuses unknown parameters', async () => {
    await expect(
      action(withTemplate(), mockScaffolder()).action({
        input: {
          name: 'x-svc',
          description: 'X',
          parameters: { color: 'blue' },
        },
        credentials,
      }),
    ).rejects.toThrow(/Unknown parameters.*color/);
  });

  it("refuses the template's hidden parameters (e.g. org), dry run included, and touches nothing", async () => {
    const scaffolder = mockScaffolder();
    for (const dryRun of [true, false]) {
      await expect(
        action(withTemplate(), scaffolder).action({
          input: {
            name: 'x-svc',
            description: 'X',
            parameters: { org: 'someone-else', approver: 'someone' },
            dryRun,
          },
          credentials,
        }),
      ).rejects.toThrow(/set by .*not by the caller: org, approver/);
    }
    expect(scaffolder.scaffold).not.toHaveBeenCalled();
    expect(scaffolder.dryRun).not.toHaveBeenCalled();
  });

  it.each([
    ['description', { description: 'Payments\nspec:\n  owner: evil' }],
    ['a parameter', { parameters: { owner: 'group:platform\r\nx: y' } }],
  ])(
    'refuses a line break in %s, dry run included, and touches nothing',
    async (_where, extra) => {
      const scaffolder = mockScaffolder();
      await expect(
        action(withTemplate(), scaffolder).action({
          input: { name: 'x-svc', description: 'X', ...extra } as any,
          credentials,
        }),
      ).rejects.toThrow(/Line breaks .* not allowed/);
      expect(scaffolder.dryRun).not.toHaveBeenCalled();
    },
  );

  it('creates through the scaffolder task when dryRun is false, and waits for it', async () => {
    const scaffolder = mockScaffolder();
    scaffolder.getTask
      .mockResolvedValueOnce({ status: 'processing' })
      .mockResolvedValueOnce({ status: 'completed' });
    const { output } = await action(withTemplate(), scaffolder).action({
      input: { name: 'payments-api', description: 'Payments', dryRun: false },
      credentials,
    });
    expect(scaffolder.scaffold).toHaveBeenCalledWith(
      {
        templateRef: 'template:default/go-service',
        values: expect.objectContaining({ name: 'payments-api' }),
      },
      { credentials },
    );
    expect(output).toMatchObject({
      dryRun: false,
      status: 'completed',
      taskUrl: 'http://portal/create/tasks/task-1',
      created: { repo: 'https://github.com/kruzer-platform/payments-api' },
    });
  });

  it('reports the error of a failed task', async () => {
    const scaffolder = mockScaffolder();
    scaffolder.getTask.mockResolvedValue({ status: 'failed' });
    scaffolder.getLogs.mockResolvedValue([
      { body: { message: 'Beginning step Create the repo' } },
      { body: { message: 'Repository already exists' } },
    ]);
    const { output } = await action(withTemplate(), scaffolder).action({
      input: { name: 'payments-api', description: 'Payments', dryRun: false },
      credentials,
    });
    expect(output).toMatchObject({
      status: 'failed',
      error: 'Repository already exists',
    });
  });
});
