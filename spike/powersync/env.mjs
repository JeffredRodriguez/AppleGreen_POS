import { readFileSync } from 'node:fs';
const raw = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
export const env = Object.fromEntries(
  [...raw.matchAll(/^([A-Z_]+)=(.*)$/gm)].map(([, k, v]) => [k, v.trim()])
);
