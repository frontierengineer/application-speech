export interface Translator {
  translate(token: string, values?: Record<string, string | number>, language?: string): string;
}

export function text(context: Translator, token: string, values?: Record<string, string | number>): string {
  return context.translate(token, values);
}

export const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)}`;
