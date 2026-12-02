import { configApiRef, useApi } from '@backstage/core-plugin-api';
import { MarkdownContent } from '@backstage/core-components';
import { createFrontendModule } from '@backstage/frontend-plugin-api';
import { HomePageWidgetBlueprint } from '@backstage/plugin-home-react/alpha';

// Links to the platform's tools. The URLs come from config (kruzer.links.*), set per
// environment by kruzer-platform; a link without a URL is not shown.
const tools = [
  {
    key: 'argocd',
    title: 'Argo CD',
    what: 'deployments: what runs where, and its sync status',
  },
  {
    key: 'grafana',
    title: 'Grafana',
    what: 'metrics and dashboards of the cluster and the services',
  },
  { key: 'openbao', title: 'OpenBao', what: 'secrets backend (platform team)' },
];

const PlatformLinks = () => {
  const config = useApi(configApiRef);
  const lines = tools
    .map(t => ({
      ...t,
      url: config.getOptionalString(`kruzer.links.${t.key}`),
    }))
    .filter(t => t.url)
    .map(t => `- **[${t.title}](${t.url})**: ${t.what}`);
  const content = `
Kruzer is an AI software factory: people and agents build, deploy and operate
software through the same path.

### Platform tools

${
  lines.length
    ? lines.join('\n')
    : '_No tool links configured in this environment._'
}

### Start here

- **[Catalog](/catalog)**: every service, its owner, docs, pods and deploy status.
- **[Create](/create)**: new services from the platform's templates.
- **[Docs](/docs)**: TechDocs of every repo.
`;
  return <MarkdownContent content={content} />;
};

const platformLinksWidget = HomePageWidgetBlueprint.make({
  name: 'platform-links',
  params: {
    name: 'PlatformLinks',
    title: 'Kruzer',
    description: 'Links to the platform tools and where to start',
    components: async () => ({ Content: PlatformLinks }),
  },
});

export const homeModule = createFrontendModule({
  pluginId: 'home',
  extensions: [platformLinksWidget],
});
