import {
  AuthService,
  coreServices,
  createBackendPlugin,
  DiscoveryService,
  LoggerService,
  UrlReaderService,
} from '@backstage/backend-plugin-api';
import { actionsRegistryServiceRef } from '@backstage/backend-plugin-api/alpha';
import { Config } from '@backstage/config';
import {
  CatalogService,
  catalogServiceRef,
} from '@backstage/plugin-catalog-node';
import {
  ScaffolderService,
  scaffolderServiceRef,
} from '@backstage/plugin-scaffolder-node';
import { createServiceAction } from './actions/createService';
import { findServiceAction } from './actions/findService';
import {
  argoInstancesFromConfig,
  getDeployStatusAction,
} from './actions/getDeployStatus';
import { getServiceDocsAction } from './actions/getServiceDocs';
import { listTemplatesAction } from './actions/listTemplates';
import {
  knowledgeIndex,
  searchKnowledgeAction,
} from './actions/searchKnowledge';

/**
 * The platform MCP tools: v1 (kruzer-platform phase 1 plan §8) and search_knowledge
 * (phase 2, D11). One action each.
 */
export function buildActions(deps: {
  config: Config;
  catalog: CatalogService;
  scaffolder: ScaffolderService;
  discovery: DiscoveryService;
  auth: AuthService;
  logger: LoggerService;
  reader: Pick<UrlReaderService, 'readTree'>;
}) {
  const appBaseUrl = deps.config.getString('app.baseUrl').replace(/\/+$/, '');
  return [
    findServiceAction(deps),
    getServiceDocsAction({ ...deps, appBaseUrl }),
    getDeployStatusAction({
      catalog: deps.catalog,
      instances: argoInstancesFromConfig(deps.config),
    }),
    listTemplatesAction(deps),
    createServiceAction({ ...deps, appBaseUrl }),
    searchKnowledgeAction({
      index: knowledgeIndex({
        reader: deps.reader,
        // GitHub tree URLs of the platform repos' docs/ (app-config.production.yaml).
        sources:
          deps.config.getOptionalStringArray('kruzer.knowledge.sources') ?? [],
        logger: deps.logger,
      }),
    }),
  ];
}

/**
 * The Kruzer platform plugin. Its actions are the platform MCP's tools, exposed by
 * @backstage/plugin-mcp-actions-backend: the UI and agents use the same actions.
 */
export const kruzerPlugin = createBackendPlugin({
  pluginId: 'kruzer',
  register(env) {
    env.registerInit({
      deps: {
        actionsRegistry: actionsRegistryServiceRef,
        config: coreServices.rootConfig,
        catalog: catalogServiceRef,
        scaffolder: scaffolderServiceRef,
        discovery: coreServices.discovery,
        auth: coreServices.auth,
        logger: coreServices.logger,
        reader: coreServices.urlReader,
      },
      async init({ actionsRegistry, ...deps }) {
        for (const action of buildActions(deps)) {
          actionsRegistry.register(action as any);
        }
      },
    });
  },
});
