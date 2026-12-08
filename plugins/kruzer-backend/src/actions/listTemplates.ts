import { BackstageCredentials } from '@backstage/backend-plugin-api';
import { stringifyEntityRef } from '@backstage/catalog-model';
import { CatalogService } from '@backstage/plugin-catalog-node';
import { ScaffolderService } from '@backstage/plugin-scaffolder-node';

/** The visible parameters of a template, flattened from its form steps. */
export async function templateParameters(
  scaffolder: ScaffolderService,
  templateRef: string,
  credentials: BackstageCredentials,
) {
  const schema = await scaffolder.getTemplateParameterSchema(
    { templateRef },
    { credentials },
  );
  return schema.steps.flatMap(step => {
    const s = step.schema as any;
    const required: string[] = s.required ?? [];
    return Object.entries<any>(s.properties ?? {}).map(([name, p]) => ({
      name,
      ...(p.title && { title: p.title }),
      type: p.type,
      required: required.includes(name),
      ...(p.default !== undefined && { default: p.default }),
      ...(p.enum && { enum: p.enum }),
      ...(p.pattern && { pattern: p.pattern }),
      ...(p.description && { description: p.description }),
      hidden: p['ui:widget'] === 'hidden',
    }));
  });
}

export function listTemplatesAction(deps: {
  catalog: CatalogService;
  scaffolder: ScaffolderService;
}) {
  return {
    name: 'list_templates',
    title: 'List the templates',
    description:
      'Lists the templates a service can be created from, with the parameters each one takes (name, type, whether it is required, default, allowed values). Use them with create_service.',
    attributes: { readOnly: true, idempotent: true, destructive: false },
    schema: {
      input: (z: any) => z.object({}),
      output: (z: any) =>
        z.object({ templates: z.array(z.record(z.unknown())) }),
    },
    action: async ({ credentials }: { credentials: BackstageCredentials }) => {
      const { items } = await deps.catalog.getEntities(
        { filter: { kind: 'Template' } },
        { credentials },
      );
      const templates = await Promise.all(
        items.map(async t => ({
          name: t.metadata.name,
          ref: stringifyEntityRef(t),
          ...(t.metadata.title && { title: t.metadata.title }),
          ...(t.metadata.description && {
            description: t.metadata.description,
          }),
          tags: t.metadata.tags ?? [],
          parameters: (
            await templateParameters(
              deps.scaffolder,
              stringifyEntityRef(t),
              credentials,
            )
          ).filter(p => !p.hidden),
        })),
      );
      return { output: { templates } };
    },
  };
}
