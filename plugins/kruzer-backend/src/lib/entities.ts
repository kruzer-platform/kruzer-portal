import { Entity, stringifyEntityRef } from '@backstage/catalog-model';

/** The repo of an entity: its GitHub slug, or its source location. */
export function repoOf(entity: Entity): string | undefined {
  const a = entity.metadata.annotations ?? {};
  if (a['github.com/project-slug']) {
    return `https://github.com/${a['github.com/project-slug']}`;
  }
  const source = a['backstage.io/source-location'];
  return source ? source.replace(/^url:/, '') : undefined;
}

/** What an agent needs to know about a service, without the whole entity. */
export function summarizeService(entity: Entity) {
  const spec = (entity.spec ?? {}) as Record<string, unknown>;
  return {
    ref: stringifyEntityRef(entity),
    name: entity.metadata.name,
    ...(entity.metadata.title && { title: entity.metadata.title }),
    ...(entity.metadata.description && {
      description: entity.metadata.description,
    }),
    ...(typeof spec.owner === 'string' && { owner: spec.owner }),
    ...(typeof spec.system === 'string' && { system: spec.system }),
    ...(typeof spec.type === 'string' && { type: spec.type }),
    ...(typeof spec.lifecycle === 'string' && { lifecycle: spec.lifecycle }),
    stack: entity.metadata.tags ?? [],
    ...(repoOf(entity) && { repo: repoOf(entity) }),
    links: (entity.metadata.links ?? []).map(l => ({
      title: l.title ?? l.url,
      url: l.url,
    })),
  };
}
