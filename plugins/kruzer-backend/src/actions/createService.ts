import {
  BackstageCredentials,
  LoggerService,
} from '@backstage/backend-plugin-api';
import { Entity } from '@backstage/catalog-model';
import { ConflictError, InputError, NotFoundError } from '@backstage/errors';
import { CatalogService } from '@backstage/plugin-catalog-node';
import { TemplateEntityV1beta3 } from '@backstage/plugin-scaffolder-common';
import { ScaffolderService } from '@backstage/plugin-scaffolder-node';
import { JsonObject, JsonValue } from '@backstage/types';
import fs from 'node:fs';
import path from 'node:path';
import { templateParameters } from './listTemplates';

type Input = {
  template?: string;
  name: string;
  description: string;
  parameters?: Record<string, JsonValue>;
  dryRun?: boolean;
};

const FINAL = new Set(['completed', 'failed', 'cancelled']);

/**
 * The files of a template shipped with the portal (a file location), as the scaffolder's
 * dry run expects them. Templates from other locations cannot be dry-run here.
 */
export function templateDirectoryContents(template: Entity) {
  const location =
    template.metadata.annotations?.['backstage.io/managed-by-location'] ?? '';
  if (!location.startsWith('file:')) {
    throw new InputError(
      `Template ${template.metadata.name} is not shipped with the portal (${location}): no dry run available`,
    );
  }
  const root = path.dirname(location.slice('file:'.length));
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
      const p = path.join(dir, e.name);
      return e.isDirectory() ? walk(p) : [p];
    });
  return walk(root).map(p => ({
    path: path.relative(root, p),
    base64Content: fs.readFileSync(p).toString('base64'),
  }));
}

export function createServiceAction(deps: {
  catalog: CatalogService;
  scaffolder: ScaffolderService;
  logger: LoggerService;
  appBaseUrl: string;
  readTemplate?: (
    template: Entity,
  ) => Array<{ path: string; base64Content: string }>;
  pollIntervalMs?: number;
  timeoutMs?: number;
}) {
  const readTemplate = deps.readTemplate ?? templateDirectoryContents;
  const pollIntervalMs = deps.pollIntervalMs ?? 2000;
  const timeoutMs = deps.timeoutMs ?? 120_000;

  return {
    name: 'create_service',
    title: 'Create a service from a template',
    description:
      'Creates a new service from a platform template (list them with list_templates): a repo in the organization with its CI, registered in the catalog and deployed by Argo CD. It is a DRY RUN by default: it renders the template and shows what would be created, without creating anything. Only dryRun: false creates it, through the same scaffolder task as the portal UI, and waits for it to finish.',
    attributes: { readOnly: false, destructive: false, idempotent: false },
    schema: {
      input: (z: any) =>
        z.object({
          template: z
            .string()
            .optional()
            .describe('Template name; default "go-service"'),
          name: z
            .string()
            .min(1)
            .describe('Service name: repo, namespace and hostname'),
          description: z
            .string()
            .min(1)
            .describe('One sentence about what it does'),
          parameters: z
            .record(z.unknown())
            .optional()
            .describe('Other template parameters, e.g. {"withMcp": true}'),
          dryRun: z
            .boolean()
            .optional()
            .describe(
              'Default true: nothing is created. Set false to create the service.',
            ),
        }),
      output: (z: any) => z.object({ dryRun: z.boolean() }).passthrough(),
    },
    action: async ({
      input,
      credentials,
    }: {
      input: Input;
      credentials: BackstageCredentials;
    }) => {
      const dryRun = input.dryRun !== false;
      const templateRef = `template:default/${input.template ?? 'go-service'}`;
      const template = await deps.catalog.getEntityByRef(templateRef, {
        credentials,
      });
      if (!template) {
        throw new NotFoundError(
          `No template ${templateRef}. Use list_templates.`,
        );
      }
      const existing = await deps.catalog.getEntityByRef(
        `component:default/${input.name}`,
        { credentials },
      );
      if (existing) {
        throw new ConflictError(
          `A service named "${input.name}" already exists: nothing was created. Choose another name.`,
        );
      }

      // The form applies the template's defaults; the API does not, so apply them here.
      const params = await templateParameters(
        deps.scaffolder,
        templateRef,
        credentials,
      );
      const known = new Set(params.map(p => p.name));
      const unknown = Object.keys(input.parameters ?? {}).filter(
        k => !known.has(k),
      );
      if (unknown.length) {
        throw new InputError(
          `Unknown parameters for ${templateRef}: ${unknown.join(', ')}`,
        );
      }
      // Every value is one line of plain text: they are written into the new repo's YAML
      // files (catalog-info.yaml, mkdocs.yml), where a line break could add keys.
      const withControl = Object.entries({
        name: input.name,
        description: input.description,
        ...(input.parameters ?? {}),
      })
        .filter(
          ([, v]) =>
            typeof v === 'string' &&
            [...v].some(
              c => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f,
            ),
        )
        .map(([k]) => k);
      if (withControl.length) {
        throw new InputError(
          `Line breaks and control characters are not allowed in: ${withControl.join(
            ', ',
          )}`,
        );
      }
      // Hidden parameters are the template's constants (the organization, the approver
      // who becomes the repo's code owner): a caller never sets them, or it could choose
      // who approves merges into the new service (kruzer-platform phase 2 plan D8).
      const hidden = new Set(params.filter(p => p.hidden).map(p => p.name));
      const fixed = Object.keys(input.parameters ?? {}).filter(k =>
        hidden.has(k),
      );
      if (fixed.length) {
        throw new InputError(
          `Parameters set by ${templateRef}, not by the caller: ${fixed.join(
            ', ',
          )}`,
        );
      }
      const values: JsonObject = {
        ...Object.fromEntries(
          params
            .filter(p => p.default !== undefined)
            .map(p => [p.name, p.default]),
        ),
        ...input.parameters,
        name: input.name,
        description: input.description,
      };
      const missing = params.filter(
        p => p.required && values[p.name] === undefined,
      );
      if (missing.length) {
        throw new InputError(
          `Missing parameters: ${missing.map(p => p.name).join(', ')}`,
        );
      }

      const org = typeof values.org === 'string' ? values.org : undefined;
      const wouldCreate = {
        ...(org && { repo: `https://github.com/${org}/${input.name}` }),
        catalogEntity: `component:default/${input.name}`,
      };

      if (dryRun) {
        const result = await deps.scaffolder.dryRun(
          {
            // A catalog entity of kind Template (looked up as template:default/<name>).
            template: template as TemplateEntityV1beta3,
            values,
            secrets: {},
            directoryContents: readTemplate(template),
          },
          { credentials },
        );
        return {
          output: {
            dryRun: true,
            template: templateRef,
            values,
            wouldCreate,
            files: result.directoryContents.map(f => f.path).sort(),
            steps: result.steps.map(s => ({
              id: s.id,
              name: s.name,
              action: s.action,
            })),
            next: 'Nothing was created. Call create_service again with dryRun: false to create it.',
          },
        };
      }

      const { taskId } = await deps.scaffolder.scaffold(
        { templateRef, values: values as Record<string, JsonValue> },
        { credentials },
      );
      deps.logger.info(`create_service: task ${taskId} for ${input.name}`);
      const taskUrl = `${deps.appBaseUrl}/create/tasks/${taskId}`;
      const deadline = Date.now() + timeoutMs;
      let status = 'open';
      while (!FINAL.has(status) && Date.now() < deadline) {
        await new Promise(r => setTimeout(r, pollIntervalMs));
        status = (await deps.scaffolder.getTask({ taskId }, { credentials }))
          .status;
      }
      let error: string | undefined;
      if (status === 'failed') {
        const events = await deps.scaffolder.getLogs(
          { taskId },
          { credentials },
        );
        error = [...events]
          .reverse()
          .map(e => (e.body as any)?.message)
          .find(Boolean);
      }
      return {
        output: {
          dryRun: false,
          taskId,
          status,
          taskUrl,
          ...(status === 'completed' && {
            created: wouldCreate,
            next: 'The repo CI builds the image and Argo CD deploys it in a few minutes: check it with get_deploy_status.',
          }),
          ...(status === 'failed' && { error }),
          ...(!FINAL.has(status) && {
            next: `Still running: follow it at ${taskUrl}`,
          }),
        },
      };
    },
  };
}
