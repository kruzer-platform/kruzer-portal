import { BackstageCredentials } from '@backstage/backend-plugin-api';
import { CatalogService } from '@backstage/plugin-catalog-node';
import { summarizeService } from '../lib/entities';

export function findServiceAction(deps: { catalog: CatalogService }) {
  return {
    name: 'find_service',
    title: 'Find a service',
    description:
      'Searches the services (catalog Components) by name, title or description and returns, for each one, its repo, owner, system, stack (tags) and links (Argo CD, Grafana). An exact name match comes first.',
    attributes: { readOnly: true, idempotent: true, destructive: false },
    schema: {
      input: (z: any) =>
        z.object({
          query: z.string().min(1).describe('Text to search, e.g. "payments"'),
          limit: z
            .number()
            .int()
            .min(1)
            .max(50)
            .optional()
            .describe('Default 10'),
        }),
      output: (z: any) =>
        z.object({
          services: z.array(z.record(z.unknown())),
          total: z.number(),
        }),
    },
    action: async ({
      input,
      credentials,
    }: {
      input: { query: string; limit?: number };
      credentials: BackstageCredentials;
    }) => {
      const term = input.query.trim();
      const { items, totalItems } = await deps.catalog.queryEntities(
        {
          filter: { kind: 'Component' },
          fullTextFilter: {
            term,
            fields: ['metadata.name', 'metadata.title', 'metadata.description'],
          },
          limit: input.limit ?? 10,
        },
        { credentials },
      );
      const services = items
        .map(summarizeService)
        .sort(
          (a, b) =>
            Number(b.name === term.toLowerCase()) -
            Number(a.name === term.toLowerCase()),
        );
      return { output: { services, total: totalItems } };
    },
  };
}
