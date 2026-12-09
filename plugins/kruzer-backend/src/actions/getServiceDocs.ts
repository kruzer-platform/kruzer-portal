import {
  AuthService,
  BackstageCredentials,
  DiscoveryService,
} from '@backstage/backend-plugin-api';
import { Entity } from '@backstage/catalog-model';
import { NotFoundError } from '@backstage/errors';
import { CatalogService } from '@backstage/plugin-catalog-node';
import { summarizeService } from '../lib/entities';

export async function getComponent(
  catalog: CatalogService,
  name: string,
  credentials: BackstageCredentials,
): Promise<Entity> {
  const entity = await catalog.getEntityByRef(`component:default/${name}`, {
    credentials,
  });
  if (!entity) {
    throw new NotFoundError(
      `No service named "${name}" in the catalog. Use find_service to search.`,
    );
  }
  return entity;
}

const relationsOf = (entity: Entity, type: string) =>
  (entity.relations ?? []).filter(r => r.type === type).map(r => r.targetRef);

export function getServiceDocsAction(deps: {
  catalog: CatalogService;
  discovery: DiscoveryService;
  auth: AuthService;
  appBaseUrl: string;
  fetch?: typeof fetch;
}) {
  const doFetch = deps.fetch ?? fetch;
  return {
    name: 'get_service_docs',
    title: 'Get the docs and dependencies of a service',
    description:
      "Returns where a service's docs are (TechDocs URL in the portal, title and whether they are built yet) and its relations: dependencies, the APIs it provides and consumes, its system and owner.",
    attributes: { readOnly: true, idempotent: true, destructive: false },
    schema: {
      input: (z: any) =>
        z.object({
          name: z.string().min(1).describe('Service name, as in the catalog'),
        }),
      output: (z: any) =>
        z.object({
          service: z.record(z.unknown()),
          docs: z.record(z.unknown()),
          dependencies: z.record(z.unknown()),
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
      const hasDocs = Boolean(
        entity.metadata.annotations?.['backstage.io/techdocs-ref'],
      );
      const docs: Record<string, unknown> = { available: hasDocs };
      if (hasDocs) {
        docs.url = `${deps.appBaseUrl}/docs/default/component/${entity.metadata.name}`;
        const { token } = await deps.auth.getPluginRequestToken({
          onBehalfOf: credentials,
          targetPluginId: 'techdocs',
        });
        const base = await deps.discovery.getBaseUrl('techdocs');
        const res = await doFetch(
          `${base}/metadata/techdocs/default/component/${entity.metadata.name}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        if (res.ok) {
          const meta = (await res.json()) as Record<string, unknown>;
          docs.built = true;
          docs.title = meta.site_name;
          if (meta.site_description) docs.summary = meta.site_description;
        } else {
          docs.built = false; // built on first view in the portal
        }
      }
      return {
        output: {
          service: summarizeService(entity),
          docs,
          dependencies: {
            dependsOn: relationsOf(entity, 'dependsOn'),
            providesApis: relationsOf(entity, 'providesApi'),
            consumesApis: relationsOf(entity, 'consumesApi'),
            partOf: relationsOf(entity, 'partOf'),
            ownedBy: relationsOf(entity, 'ownedBy'),
          },
        },
      };
    },
  };
}
