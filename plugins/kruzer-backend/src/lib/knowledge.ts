/**
 * Plain text search over the platform's knowledge (kruzer-platform plan, phase 2 D11):
 * ADRs, lessons and the other doc pages of the platform repos. The interface stays the
 * same when a RAG replaces this (context layer, level 4).
 */

export type KnowledgeDoc = {
  /** "decision" (docs/decisions), "lesson" (docs/lessons) or "doc" (anything else). */
  kind: 'decision' | 'lesson' | 'doc';
  title: string;
  /** Repo name and path inside it, e.g. kruzer-platform, docs/lessons/0004-yq.md */
  repo: string;
  path: string;
  url: string;
  area?: string;
  tags: string[];
  body: string;
};

export type KnowledgeHit = Omit<KnowledgeDoc, 'body'> & {
  snippet: string;
  score: number;
};

const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n?/;

function kindOf(path: string): KnowledgeDoc['kind'] {
  if (path.includes('/decisions/')) return 'decision';
  if (path.includes('/lessons/')) return 'lesson';
  return 'doc';
}

/** Builds a document from a Markdown file; null for README index pages and non-docs. */
export function parseDoc(
  repo: string,
  path: string,
  url: string,
  text: string,
): KnowledgeDoc | null {
  if (!path.endsWith('.md')) return null;
  let body = text;
  let title = '';
  let area: string | undefined;
  let tags: string[] = [];
  const fm = FRONT_MATTER.exec(text);
  if (fm) {
    body = text.slice(fm[0].length);
    for (const line of fm[1].split('\n')) {
      const m = /^(\w+):\s*(.*)$/.exec(line.trim());
      if (!m) continue;
      const value = m[2].trim().replace(/^"(.*)"$/, '$1');
      if (m[1] === 'title') title = value;
      if (m[1] === 'area') area = value;
      if (m[1] === 'tags')
        tags = value
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map(t => t.trim())
          .filter(Boolean);
    }
  }
  if (!title) {
    const h1 = /^#\s+(.+)$/m.exec(body);
    title = h1 ? h1[1].trim() : path;
  }
  const kind = kindOf(path);
  return { kind, title, repo, path, url, area, tags, body };
}

const norm = (s: string) => s.toLowerCase();
const count = (haystack: string, needle: string) => {
  let n = 0;
  for (
    let i = haystack.indexOf(needle);
    i >= 0 && n < 5;
    i = haystack.indexOf(needle, i + needle.length)
  )
    n++;
  return n;
};

/** Up to `width` characters of the body around the first match, on one line. */
export function snippet(body: string, terms: string[], width = 200): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  const lower = norm(flat);
  const at = terms
    .map(t => lower.indexOf(t))
    .filter(i => i >= 0)
    .sort((a, b) => a - b)[0];
  if (at === undefined) return flat.slice(0, width);
  const start = Math.max(0, at - Math.floor(width / 3));
  return `${start > 0 ? '…' : ''}${flat.slice(start, start + width)}${
    start + width < flat.length ? '…' : ''
  }`;
}

/**
 * Every word of the query must appear (title, tags, area or body); the exact phrase and
 * matches in the title weigh most, then tags, then the body.
 */
export function search(
  docs: KnowledgeDoc[],
  query: string,
  limit = 10,
): KnowledgeHit[] {
  const phrase = norm(query.trim());
  const words = phrase.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: KnowledgeHit[] = [];
  for (const doc of docs) {
    const title = norm(doc.title);
    const meta = norm([doc.area ?? '', ...doc.tags].join(' '));
    const body = norm(doc.body);
    if (
      !words.every(
        w => title.includes(w) || meta.includes(w) || body.includes(w),
      )
    )
      continue;
    let score = 0;
    if (words.length > 1 && title.includes(phrase)) score += 20;
    if (words.length > 1 && body.includes(phrase)) score += 6;
    for (const w of words) {
      if (title.includes(w)) score += 8;
      if (meta.includes(w)) score += 4;
      score += count(body, w);
    }
    if (doc.kind !== 'doc') score += 1; // ADRs and lessons are the curated knowledge
    const { body: _body, ...rest } = doc;
    hits.push({
      ...rest,
      snippet: snippet(doc.body, words.length > 1 ? [phrase, ...words] : words),
      score,
    });
  }
  return hits
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, limit);
}
