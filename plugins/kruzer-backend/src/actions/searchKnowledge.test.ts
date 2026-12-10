import { mockServices } from '@backstage/backend-test-utils';
import { parseDoc, search, snippet } from '../lib/knowledge';
import { knowledgeIndex, searchKnowledgeAction } from './searchKnowledge';

const lesson0004 = `---
title: "yq -i reformats a hand-written YAML file"
date: 2026-12-09
area: scripts
tags: [yaml, yq, values, diff]
---

# 0004. yq -i reformats a hand-written YAML file

## Symptom

make portal-bump changed one image tag, but the diff had 21 changed lines.
`;
const adr0006 = `# 0006. Secrets: External Secrets with neutral stores; platform and service stores split

## Context

Services must read secrets the same way locally (OpenBao) and on AWS.
`;
const lessonOther = `---
title: "BSD vs GNU tools: mktemp, sed -i, timeout"
area: scripts
tags: [bash, macos]
---
sed -i needs an argument on BSD. Never use yq here.
`;

const docs = [
  parseDoc(
    'kruzer-platform',
    'docs/lessons/0004-yq-in-place-reformats.md',
    'u4',
    lesson0004,
  )!,
  parseDoc(
    'kruzer-platform',
    'docs/decisions/0006-secrets-eso-neutral-stores.md',
    'u6',
    adr0006,
  )!,
  parseDoc(
    'kruzer-platform',
    'docs/lessons/0002-bsd-vs-gnu-tools.md',
    'u2',
    lessonOther,
  )!,
  parseDoc(
    'kruzer-platform',
    'docs/operations.md',
    'uo',
    '# Operations\n\nUse make secret-load for secrets.\n',
  )!,
];

describe('parseDoc', () => {
  it('takes title, area and tags from the front matter, and the kind from the path', () => {
    expect(docs[0]).toMatchObject({
      kind: 'lesson',
      title: 'yq -i reformats a hand-written YAML file',
      area: 'scripts',
      tags: ['yaml', 'yq', 'values', 'diff'],
    });
    expect(docs[1]).toMatchObject({
      kind: 'decision',
      title:
        '0006. Secrets: External Secrets with neutral stores; platform and service stores split',
    });
    expect(docs[3]).toMatchObject({ kind: 'doc', title: 'Operations' });
  });
  it('ignores files that are not Markdown', () => {
    expect(parseDoc('r', 'docs/a.yaml', 'u', 'x: 1')).toBeNull();
  });
});

describe('search', () => {
  it('ranks the lesson whose title has the exact phrase first ("yq -i" → lesson 0004)', () => {
    const hits = search(docs, 'yq -i');
    expect(hits[0].path).toBe('docs/lessons/0004-yq-in-place-reformats.md');
  });
  it('finds the secrets ADR for a query on secrets, with a snippet', () => {
    const hits = search(docs, 'secrets');
    expect(hits.map(h => h.path)).toContain(
      'docs/decisions/0006-secrets-eso-neutral-stores.md',
    );
    expect(hits[0].path).toBe(
      'docs/decisions/0006-secrets-eso-neutral-stores.md',
    );
    expect(hits[0].snippet.toLowerCase()).toContain('secrets');
  });
  it('needs every word to appear', () => {
    expect(search(docs, 'yq kubernetes')).toEqual([]);
  });
  it('returns nothing for an empty query', () => {
    expect(search(docs, '   ')).toEqual([]);
  });
  it('cuts the snippet around the first match', () => {
    expect(snippet(`${'a '.repeat(200)}needle here`, ['needle'], 40)).toMatch(
      /^….*needle/,
    );
  });
});

describe('knowledgeIndex and search_knowledge', () => {
  const tree = (files: Record<string, string>) => ({
    files: async () =>
      Object.entries(files).map(([path, text]) => ({
        path,
        content: async () => Buffer.from(text),
      })),
  });
  const source =
    'https://github.com/kruzer-platform/kruzer-platform/tree/main/docs';

  it('reads the sources, skips README index pages, and links each document', async () => {
    const reader = {
      readTree: jest.fn().mockResolvedValue(
        tree({
          'lessons/0004-yq.md': lesson0004,
          'lessons/README.md': '# Lessons',
        }),
      ),
    };
    const index = knowledgeIndex({
      reader: reader as any,
      sources: [source],
      logger: mockServices.logger.mock(),
    });
    const action = searchKnowledgeAction({ index });
    const { output } = await action.action({ input: { query: 'yq -i' } });
    expect(output.total).toBe(1);
    expect(output.results[0]).toMatchObject({
      kind: 'lesson',
      repo: 'kruzer-platform',
      path: 'docs/lessons/0004-yq.md',
      url: 'https://github.com/kruzer-platform/kruzer-platform/blob/main/docs/lessons/0004-yq.md',
    });
  });

  it('re-reads only after 10 minutes, and keeps the last copy when a source fails', async () => {
    let t = 0;
    const reader = {
      readTree: jest
        .fn()
        .mockResolvedValueOnce(tree({ 'decisions/0006.md': adr0006 }))
        .mockRejectedValueOnce(new Error('GitHub down')),
    };
    const index = knowledgeIndex({
      reader: reader as any,
      sources: [source],
      logger: mockServices.logger.mock(),
      now: () => t,
    });
    expect((await index.documents()).length).toBe(1); // first call loads, even at t = 0
    t += 60 * 1000;
    await index.documents();
    expect(reader.readTree).toHaveBeenCalledTimes(1);
    t += 10 * 60 * 1000;
    expect((await index.documents()).length).toBe(1); // the failed read keeps the last copy
    expect(reader.readTree).toHaveBeenCalledTimes(2);
  });

  it('retries after 30 seconds, not 10 minutes, when nothing could be read', async () => {
    let t = 0;
    const reader = {
      readTree: jest
        .fn()
        .mockRejectedValueOnce(new Error('GitHub down'))
        .mockResolvedValueOnce(tree({ 'decisions/0006.md': adr0006 })),
    };
    const index = knowledgeIndex({
      reader: reader as any,
      sources: [source],
      logger: mockServices.logger.mock(),
      now: () => t,
    });
    expect(await index.documents()).toEqual([]);
    t += 10 * 1000;
    await index.documents();
    expect(reader.readTree).toHaveBeenCalledTimes(1);
    t += 30 * 1000;
    expect((await index.documents()).length).toBe(1);
  });

  it('filters by kind', async () => {
    const index = { documents: async () => docs };
    const { output } = await searchKnowledgeAction({ index }).action({
      input: { query: 'secrets', kind: 'lesson' },
    });
    expect(output.results.every((r: any) => r.kind === 'lesson')).toBe(true);
  });
});
