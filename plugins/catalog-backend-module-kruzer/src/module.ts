import {
  coreServices,
  createBackendModule,
} from '@backstage/backend-plugin-api';
import { catalogProcessingExtensionPoint } from '@backstage/plugin-catalog-node';
import { KruzerLinksProcessor } from './KruzerLinksProcessor';

/** Registers the Kruzer processors in the catalog. */
export const catalogModuleKruzer = createBackendModule({
  pluginId: 'catalog',
  moduleId: 'kruzer',
  register(reg) {
    reg.registerInit({
      deps: {
        catalog: catalogProcessingExtensionPoint,
        config: coreServices.rootConfig,
      },
      async init({ catalog, config }) {
        catalog.addProcessor(KruzerLinksProcessor.fromConfig(config));
      },
    });
  },
});
