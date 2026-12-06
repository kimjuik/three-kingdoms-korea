declare module 'node:test' {
  export default function test(name: string, fn: () => void | Promise<void>): void;
}
declare module 'node:assert/strict' {
  const assert: any;
  export default assert;
}
declare module 'node:http' { export const createServer: any; }
declare module 'node:fs/promises' { export const readFile: any; export const stat: any; }
declare module 'node:path' { export const extname: any; export const join: any; export const resolve: any; export const sep: string; export const normalize: any; }
declare module 'node:os' { export const networkInterfaces: any; }
declare module 'node:net' { export const connect: any; }
declare module 'node:url' { export const fileURLToPath: any; }
declare const process: { env: Record<string, string | undefined>; cwd(): string; argv: string[]; exit(code?: number): never };
declare module 'node:fs' {
  export function readFileSync(path: any, encoding: 'utf8'): string;
  export function existsSync(path: any): boolean;
  export function readdirSync(path: any): string[];
}
