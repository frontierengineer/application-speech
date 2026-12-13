export interface Translator {
  translate(token: string, language?: string): string;
}

export function text(context: Translator, token: string, values: Record<string, string | number> = {}): string {
  return context.translate(token).replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole));
}

export const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)}`;
