export interface Relative { name: string; rel: string; age?: number }
export interface ClientFile { facts: string[]; rel: Relative[]; note: string }

export const emptyFile = (): ClientFile => ({ facts: [], rel: [], note: '' });

export function fileText(client: string, f: ClientFile, hint?: string): string {
  return `Name: ${client}.` + (hint ? ` ${hint}.` : '')
    + (f.rel.length ? ` People in their life: ${f.rel.map((r) => `${r.name} (${r.rel}${r.age ? ', ' + r.age : ''})`).join(', ')}.` : '')
    + (f.facts.length ? ` Facts: ${f.facts.join('; ')}.` : '');
}
