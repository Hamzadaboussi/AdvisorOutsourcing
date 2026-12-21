export interface Relative { name: string; rel: string; age?: number }
export interface ClientFile { facts: string[]; rel: Relative[]; note: string }

const key = (advisor: string, client: string) => `cf:${advisor}:${client.toLowerCase()}`;

/** The advisor's own notes about a client, kept in this browser. The platform stores no birth data or relatives yet. */
export function loadFile(advisor: string, client: string): ClientFile {
  try {
    const j = JSON.parse(localStorage.getItem(key(advisor, client)) ?? 'null');
    if (j) return { facts: j.facts ?? [], rel: j.rel ?? [], note: j.note ?? '' };
  } catch { /* storage can be unavailable */ }
  return { facts: [], rel: [], note: '' };
}
export function saveFile(advisor: string, client: string, f: ClientFile): void {
  try { localStorage.setItem(key(advisor, client), JSON.stringify(f)); } catch { /* ignore */ }
}
export function fileText(client: string, f: ClientFile, hint?: string): string {
  return `Name: ${client}.` + (hint ? ` ${hint}.` : '')
    + (f.rel.length ? ` People in their life: ${f.rel.map((r) => `${r.name} (${r.rel}${r.age ? ', ' + r.age : ''})`).join(', ')}.` : '')
    + (f.facts.length ? ` Facts: ${f.facts.join('; ')}.` : '');
}
