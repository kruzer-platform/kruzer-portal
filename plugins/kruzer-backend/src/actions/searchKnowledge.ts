import { LoggerService, UrlReaderService } from '@backstage/backend-plugin-api';
import { KnowledgeDoc, parseDoc, search } from '../lib/knowledge';

const TTL_MS = 10 * 60 * 1000;
/** When no source could be read, try again sooner. */
const RETRY_MS = 30 * 1000;

/** Repo name from a GitHub tree URL: https://github.com/<org>/<repo>/tree/<ref>/<dir> */
function repoOf(treeUrl: string): string {
  return treeUrl.replace(/^https:\/\/github\.com\/[^/]+\//, '').split('/')[0];
}

/**
 * Reads the knowledge sources (GitHub tree URLs, through the portal's GitHub integration)
 * and keeps the parsed documents for TTL_MS. A source that fails keeps its last copy.
 */
export function knowledgeIndex(deps: {
  reader: Pick<UrlReaderService, 'readTree'>;
  sources: string[];
  logger: LoggerService;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  let docs: KnowledgeDoc[] = [];
  const bySource = new Map<string, KnowledgeDoc[]>();
  let loadedAt: number | undefined;
  let loading: Promise<void> | undefined;

  async function load() {
    for (const source of deps.sources) {
      try {
        const tree = await deps.reader.readTree(source);
        const files = await tree.files();
        const parsed: KnowledgeDoc[] = [];
        for (const f of files) {
          const url = `${source
            .replace('/tree/', '/blob/')
            .replace(/\/+$/, '')}/${f.path}`;
          const dir = source
            .replace(/^.*\/tree\/[^/]+\//, '')
            .replace(/\/+$/, '');
          const doc = parseDoc(
            repoOf(source),
            `${dir}/${f.path}`,
            url,
            (await f.content()).toString('utf8'),
          );
          if (doc && !f.path.endsWith('README.md')) parsed.push(doc);
        }
        bySource.set(source, parsed);
      } catch (e) {
        deps.logger.warn(`search_knowledge: could not read ${source}: ${e}`);
      }
    }
    docs = [...bySource.values()].flat();
    loadedAt = now();
  }

  return {
    async documents(): Promise<KnowledgeDoc[]> {
      const ttl = docs.length ? TTL_MS : RETRY_MS;
      if (loadedAt === undefined || now() - loadedAt > ttl) {
        loading ??= load().finally(() => {
          loading = undefined;
        });
        await loading;
      }
      return docs;
    },
  };
}

export function searchKnowledgeAction(deps: {
  index: { documents(): Promise<KnowledgeDoc[]> };
}) {
  return {
    name: 'search_knowledge',
    title: 'Search the platform knowledge',
    description:
      'Plain text search over the platform\'s decisions (ADRs), lessons and docs: "has this happened before?", "why is it like this?". Every word must appear; the exact phrase and title matches rank first. Returns title, kind (decision, lesson, doc), repo, path, link and a snippet. Search here before solving a problem or proposing a design.',
    attributes: { readOnly: true, idempotent: true, destructive: false },
    schema: {
      input: (z: any) =>
        z.object({
          query: z
            .string()
            .min(1)
            .describe('Words or an exact phrase, e.g. "yq -i" or "secrets"'),
          kind: z
            .enum(['decision', 'lesson', 'doc'])
            .optional()
            .describe('Only this kind of document'),
          limit: z
            .number()
            .int()
            .min(1)
            .max(20)
            .optional()
            .describe('Default 5'),
        }),
      output: (z: any) =>
        z.object({
          results: z.array(z.record(z.unknown())),
          total: z.number(),
        }),
    },
    action: async ({
      input,
    }: {
      input: { query: string; kind?: KnowledgeDoc['kind']; limit?: number };
    }) => {
      const docs = (await deps.index.documents()).filter(
        d => !input.kind || d.kind === input.kind,
      );
      const all = search(docs, input.query, 1000);
      return {
        output: {
          results: all
            .slice(0, input.limit ?? 5)
            .map(({ score: _s, ...hit }) => hit),
          total: all.length,
        },
      };
    },
  };
}
