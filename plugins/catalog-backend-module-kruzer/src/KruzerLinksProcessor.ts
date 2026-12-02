import { Entity, EntityLink } from '@backstage/catalog-model';
import { Config } from '@backstage/config';
import { CatalogProcessor } from '@backstage/plugin-catalog-node';

export const ARGOCD_APP_ANNOTATION = 'argocd/app-name';
export const KUBERNETES_NAMESPACE_ANNOTATION =
  'backstage.io/kubernetes-namespace';
/** kube-prometheus-stack: "Kubernetes / Compute Resources / Namespace (Pods)". */
export const GRAFANA_NAMESPACE_DASHBOARD_UID =
  '85a562078cdf77779eaa1add43ccec1e';

export type KruzerLinksUrls = { argocd?: string; grafana?: string };

const trimSlash = (url: string) => url.replace(/\/+$/, '');

/**
 * Adds Argo CD and Grafana links to entities that declare their Argo CD application
 * or their Kubernetes namespace. The base URLs depend on the environment, so they come
 * from config instead of each catalog-info.yaml.
 */
export class KruzerLinksProcessor implements CatalogProcessor {
  static fromConfig(config: Config): KruzerLinksProcessor {
    return new KruzerLinksProcessor({
      argocd: config.getOptionalString('kruzer.links.argocd'),
      grafana: config.getOptionalString('kruzer.links.grafana'),
    });
  }

  constructor(private readonly urls: KruzerLinksUrls) {}

  getProcessorName(): string {
    return 'KruzerLinksProcessor';
  }

  async preProcessEntity(entity: Entity): Promise<Entity> {
    const annotations = entity.metadata.annotations ?? {};
    const existing = entity.metadata.links ?? [];
    const added: EntityLink[] = [];
    const add = (link: EntityLink) => {
      if (![...existing, ...added].some(l => l.url === link.url))
        added.push(link);
    };

    const app = annotations[ARGOCD_APP_ANNOTATION];
    if (app && this.urls.argocd) {
      add({
        url: `${trimSlash(
          this.urls.argocd,
        )}/applications/argocd/${encodeURIComponent(app)}`,
        title: 'Argo CD',
        icon: 'dashboard',
        type: 'argocd',
      });
    }

    const namespace = annotations[KUBERNETES_NAMESPACE_ANNOTATION];
    if (namespace && this.urls.grafana) {
      add({
        url: `${trimSlash(
          this.urls.grafana,
        )}/d/${GRAFANA_NAMESPACE_DASHBOARD_UID}?var-namespace=${encodeURIComponent(
          namespace,
        )}`,
        title: 'Grafana',
        icon: 'dashboard',
        type: 'grafana',
      });
    }

    if (added.length === 0) return entity;
    return {
      ...entity,
      metadata: { ...entity.metadata, links: [...existing, ...added] },
    };
  }
}
