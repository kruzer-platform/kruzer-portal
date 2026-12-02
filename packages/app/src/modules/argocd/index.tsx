import { compatWrapper, convertLegacyPlugin } from '@backstage/core-compat-api';
import { EntityCardBlueprint } from '@backstage/plugin-catalog-react/alpha';
import {
  argocdPlugin,
  EntityArgoCDOverviewCard,
  isArgocdAvailable,
} from '@roadiehq/backstage-plugin-argo-cd';

// Roadie's Argo CD plugin through its legacy API: its ./alpha export targets an older
// generation of the new frontend system, so it is excluded from discovery
// (app-config.yaml) and wrapped here with Backstage's compatibility layer instead.
// The card reads Argo CD through our backend (argo-cd-backend): the token never
// reaches the browser.
const argocdOverviewCard = EntityCardBlueprint.make({
  name: 'overview',
  params: {
    filter: entity => isArgocdAvailable(entity),
    loader: async () => compatWrapper(<EntityArgoCDOverviewCard />),
  },
});

export const argocdFeature = convertLegacyPlugin(argocdPlugin, {
  extensions: [argocdOverviewCard],
});
