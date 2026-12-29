/*
 * The platform MCP's servers, with the repo's real config (kruzer-platform phase 2 plan
 * D18): "agents" offers and runs only its allowlist, the default server every tool.
 * Real MCP plugin, real actions and a real MCP client over HTTP; only the catalog and the
 * scaffolder are mocks.
 */
import {
  mockCredentials,
  mockServices,
  startTestBackend,
} from '@backstage/backend-test-utils';
import { createServiceFactory } from '@backstage/backend-plugin-api';
import { ConfigReader } from '@backstage/config';
import mcpPlugin from '@backstage/plugin-mcp-actions-backend';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import { scaffolderServiceRef } from '@backstage/plugin-scaffolder-node';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import kruzerPlugin from './index';

const repoRoot = path.resolve(__dirname, '../../..');

const agentsTools = [
  'find_service',
  'get_deploy_status',
  'get_service_docs',
  'list_templates',
  'search_knowledge',
];

// Merged as the image does: production over base. The ${VARS} stay as text, unused here.
const config = ConfigReader.fromConfigs(
  ['app-config.yaml', 'app-config.production.yaml'].map(file => ({
    context: file,
    data: YAML.parse(fs.readFileSync(path.join(repoRoot, file), 'utf8')),
  })),
);

const template = {
  apiVersion: 'scaffolder.backstage.io/v1beta3',
  kind: 'Template',
  metadata: {
    name: 'go-service',
    annotations: {
      'backstage.io/managed-by-location': `file:${repoRoot}/templates/go-service/template.yaml`,
    },
  },
  spec: {},
};

const catalog = {
  getEntityByRef: jest.fn(async (ref: string) =>
    ref === 'template:default/go-service' ? template : undefined,
  ),
  queryEntities: jest.fn(async () => ({
    items: [],
    totalItems: 0,
    pageInfo: {},
  })),
};

const scaffolder = {
  getTemplateParameterSchema: jest.fn(async () => ({ title: '', steps: [] })),
  dryRun: jest.fn(async () => ({
    log: [],
    output: {},
    steps: [],
    directoryContents: [],
  })),
  scaffold: jest.fn(async () => ({ taskId: 'task-1' })),
};

const newService = { name: 'sample-svc', description: 'A sample service' };

describe('the MCP servers', () => {
  let backend: Awaited<ReturnType<typeof startTestBackend>>;
  const clients: Client[] = [];

  // Connects with the agents' token's identity, the one both servers accept.
  async function connect(serverPath: string) {
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(
        new URL(
          `http://localhost:${backend.server.port()}/api/mcp-actions${serverPath}`,
        ),
        {
          requestInit: {
            headers: {
              Authorization: mockCredentials.service.header({
                onBehalfOf: mockCredentials.service('external:mcp-agents'),
                targetPluginId: 'mcp-actions',
              }),
            },
          },
        },
      ),
    );
    clients.push(client);
    return client;
  }

  const toolNames = async (client: Client) =>
    (await client.listTools()).tools.map(t => t.name).sort();

  beforeAll(async () => {
    backend = await startTestBackend({
      features: [
        mcpPlugin,
        kruzerPlugin,
        mockServices.rootConfig.factory({
          data: {
            app: { baseUrl: 'http://portal' },
            backend: { actions: config.get('backend.actions') },
            mcpActions: config.get('mcpActions'),
          },
        }),
        createServiceFactory({
          service: catalogServiceRef,
          deps: {},
          factory: () => catalog as any,
        }),
        createServiceFactory({
          service: scaffolderServiceRef,
          deps: {},
          factory: () => scaffolder as any,
        }),
      ],
    });
  });

  beforeEach(() => jest.clearAllMocks());

  afterAll(async () => {
    await Promise.all(clients.map(c => c.close()));
    await backend?.stop();
  });

  describe('agents (/v1/agents)', () => {
    it('lists exactly the five read-only tools', async () => {
      expect(await toolNames(await connect('/v1/agents'))).toEqual(agentsTools);
    });

    it('runs a tool of the allowlist', async () => {
      const client = await connect('/v1/agents');
      const result = await client.callTool({
        name: 'find_service',
        arguments: { query: 'payments' },
      });
      expect(result.isError).toBeFalsy();
      expect(catalog.queryEntities).toHaveBeenCalled();
    });

    it.each([true, false])(
      'refuses a create_service call (dryRun: %s)',
      async dryRun => {
        const client = await connect('/v1/agents');
        const result = await client.callTool({
          name: 'create_service',
          arguments: { ...newService, dryRun },
        });
        expect(result).toMatchObject({
          isError: true,
          content: [
            {
              text: expect.stringContaining(
                'Action "create_service" not found',
              ),
            },
          ],
        });
        expect(scaffolder.dryRun).not.toHaveBeenCalled();
        expect(scaffolder.scaffold).not.toHaveBeenCalled();
      },
    );
  });

  describe('default (/v1)', () => {
    it('lists every tool, create_service included', async () => {
      expect(await toolNames(await connect('/v1'))).toEqual(
        ['create_service', ...agentsTools].sort(),
      );
    });

    it('runs create_service', async () => {
      const client = await connect('/v1');
      const result = await client.callTool({
        name: 'create_service',
        arguments: newService,
      });
      expect(result).toMatchObject({
        structuredContent: { dryRun: true },
      });
      expect(scaffolder.dryRun).toHaveBeenCalledTimes(1);
    });
  });
});
