import {
  AuthService,
  coreServices,
  createBackendPlugin,
  DiscoveryService,
  LoggerService,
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

/** The platform MCP v1 tools (kruzer-platform plan §8): one action each. */
export function buildActions(deps: {
  config: Config;
  catalog: CatalogService;
  scaffolder: ScaffolderService;
  discovery: DiscoveryService;
  auth: AuthService;
  logger: LoggerService;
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
      },
      async init({ actionsRegistry, ...deps }) {
        for (const action of buildActions(deps)) {
          actionsRegistry.register(action as any);
        }
      },
    });
  },
});
