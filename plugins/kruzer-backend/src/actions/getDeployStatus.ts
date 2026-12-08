import { BackstageCredentials } from '@backstage/backend-plugin-api';
import { Config } from '@backstage/config';
import { ServiceUnavailableError } from '@backstage/errors';
import { CatalogService } from '@backstage/plugin-catalog-node';
import { getComponent } from './getServiceDocs';

type ArgoInstance = { name: string; url: string; token: string };

/** The Argo CD instances of this portal (the same config as the Argo CD plugin). */
export function argoInstancesFromConfig(config: Config): ArgoInstance[] {
  return (config.getOptionalConfigArray('argocd.appLocatorMethods') ?? [])
    .filter(m => m.getString('type') === 'config')
    .flatMap(m => m.getOptionalConfigArray('instances') ?? [])
    .map(i => ({
      name: i.getString('name'),
      url: i.getString('url').replace(/\/+$/, ''),
      token: i.getString('token'),
    }));
}

export function getDeployStatusAction(deps: {
  catalog: CatalogService;
  instances: ArgoInstance[];
  fetch?: typeof fetch;
}) {
  const doFetch = deps.fetch ?? fetch;
  return {
    name: 'get_deploy_status',
    title: 'Get the deploy status of a service',
    description:
      'Returns the real deploy status of a service in Argo CD, per environment: sync status (Synced/OutOfSync), health (Healthy/Progressing/Degraded), the Git revision deployed, the images running and the last sync operation.',
    attributes: { readOnly: true, idempotent: true, destructive: false },
    schema: {
      input: (z: any) =>
        z.object({
          name: z.string().min(1).describe('Service name, as in the catalog'),
        }),
      output: (z: any) =>
        z.object({
          service: z.string(),
          application: z.string(),
          environments: z.array(z.record(z.unknown())),
        }),
    },
    action: async ({
      input,
      credentials,
    }: {
      input: { name: string };
      credentials: BackstageCredentials;
    }) => {
      const entity = await getComponent(deps.catalog, input.name, credentials);
      const app =
        entity.metadata.annotations?.['argocd/app-name'] ??
        entity.metadata.name;
      if (deps.instances.length === 0) {
        throw new ServiceUnavailableError(
          'No Argo CD instance configured in the portal',
        );
      }
      const environments = await Promise.all(
        deps.instances.map(async inst => {
          let res: Response;
          try {
            res = await doFetch(
              `${inst.url}/api/v1/applications/${encodeURIComponent(app)}`,
              { headers: { Authorization: `Bearer ${inst.token}` } },
            );
          } catch (e) {
            // A network failure is an answer for this environment, not a server error.
            const cause = (e as any)?.cause?.code ?? (e as Error).message;
            return {
              environment: inst.name,
              reachable: false,
              error: `Argo CD not reachable at ${inst.url}: ${cause}`,
            };
          }
          if (res.status === 404 || res.status === 403) {
            return { environment: inst.name, deployed: false };
          }
          if (!res.ok) {
            throw new ServiceUnavailableError(
              `Argo CD (${inst.name}) answered ${res.status} for application ${app}`,
            );
          }
          const a = (await res.json()) as any;
          const op = a.status?.operationState;
          return {
            environment: inst.name,
            deployed: true,
            sync: a.status?.sync?.status,
            health: a.status?.health?.status,
            ...(a.status?.health?.message && {
              healthMessage: a.status.health.message,
            }),
            revision: a.status?.sync?.revision,
            images: a.status?.summary?.images ?? [],
            ...(op && {
              lastSync: {
                phase: op.phase,
                finishedAt: op.finishedAt,
                message: op.message,
              },
            }),
            reconciledAt: a.status?.reconciledAt,
          };
        }),
      );
      return {
        output: {
          service: entity.metadata.name,
          application: app,
          environments,
        },
      };
    },
  };
}
