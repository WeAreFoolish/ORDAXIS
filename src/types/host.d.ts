// The controlled host surface.
//
// ORDAXIS compiles with no third-party type packages: the Node APIs it may use
// are declared here, and nothing else is visible to the implementation. This is
// part of the controlled TypeScript base (see CONTRIBUTING.md): a small,
// auditable interface to the host rather than the whole of `@types/node`.

declare namespace NodeJS {
  interface ProcessEnv {
    [key: string]: string | undefined;
    ORDAXIS_DATA?: string;
    PORT?: string;
  }
}

interface ProcessLike {
  version: string;
  argv: string[];
  env: Record<string, string | undefined>;
  pid: number;
  platform: string;
  arch: string;
  stdin: unknown;
  stdout: { write(s: string): boolean };
  stderr: { write(s: string): boolean };
  exit(code?: number): never;
  on(event: string, fn: (...args: unknown[]) => void): void;
  cwd(): string;
  uptime(): number;
  versions: Record<string, string>;
  execPath: string;
  kill(pid: number, signal?: string | number): boolean;
}
declare const process: ProcessLike;

interface ConsoleLike {
  log(...args: unknown[]): void;
  error(...args: unknown[]): void;
  warn(...args: unknown[]): void;
}
declare const console: ConsoleLike;

declare function setTimeout(fn: () => void, ms: number): unknown;
declare function setImmediate(fn: () => void): unknown;
declare function clearTimeout(id: unknown): void;
declare function setInterval(fn: () => void, ms: number): unknown;
declare function clearInterval(id: unknown): void;

declare class URL {
  constructor(url: string, base?: string);
  pathname: string;
  hostname: string;
  host: string;
  port: string;
  protocol: string;
  username: string;
  password: string;
  search: string;
  hash: string;
  searchParams: { get(name: string): string | null };
  toString(): string;
}
declare class URLSearchParams {
  constructor(init?: string);
  get(name: string): string | null;
}
declare const Buffer: {
  from(data: string, encoding: "base64" | "utf8"): Uint8Array;
  byteLength(data: string): number;
};

declare class TextEncoder {
  encode(s: string): Uint8Array;
}
declare class TextDecoder {
  constructor(encoding?: string);
  decode(input?: Uint8Array, opts?: { stream?: boolean }): string;
}

declare module "node:fs" {
  interface Stats {
    isDirectory(): boolean;
    isFile(): boolean;
    size: number;
    mode: number;
    mtimeMs: number;
    ctimeMs: number;
  }
  const fs: {
    readFileSync(path: string, encoding: "utf8"): string;
    readFileSync(path: string): Uint8Array;
    writeFileSync(path: string, data: string | Uint8Array): void;
    appendFileSync(path: string, data: string): void;
    mkdirSync(path: string, opts?: { recursive?: boolean; mode?: number }): void;
    chmodSync(path: string, mode: number): void;
    readdirSync(path: string): string[];
    existsSync(path: string): boolean;
    renameSync(from: string, to: string): void;
    copyFileSync(from: string, to: string): void;
    rmSync(path: string, opts?: { recursive?: boolean; force?: boolean }): void;
    mkdtempSync(prefix: string): string;
    statSync(path: string): Stats;
    unlinkSync(path: string): void;
    openSync(path: string, flags: string): number;
    fsyncSync(fd: number): void;
    closeSync(fd: number): void;
  };
  export default fs;
}

declare module "node:path" {
  const path: {
    join(...parts: string[]): string;
    resolve(...parts: string[]): string;
    dirname(p: string): string;
    basename(p: string): string;
    extname(p: string): string;
    relative(from: string, to: string): string;
    sep: string;
  };
  export default path;
}

declare module "node:os" {
  const os: {
    homedir(): string;
    tmpdir(): string;
    platform(): string;
    arch(): string;
  };
  export default os;
}

declare module "node:crypto" {
  interface Hash {
    update(data: string | Uint8Array): Hash;
    digest(enc: "hex"): string;
  }
  export function createHash(algo: string): Hash;
}

declare module "node:url" {
  export function fileURLToPath(url: string): string;
}

declare module "node:http" {
  interface IncomingMessage {
    method: string;
    url: string;
    headers: Record<string, string | string[] | undefined>;
    on(event: "data", fn: (chunk: Uint8Array) => void): void;
    on(event: "end", fn: () => void): void;
    on(event: "close", fn: () => void): void;
  }
  interface ServerResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    writeHead(status: number, headers?: Record<string, string>): void;
    write(chunk: string | Uint8Array): boolean;
    end(chunk?: string | Uint8Array): void;
    flushHeaders(): void;
    on(event: "close", fn: () => void): void;
    on(event: "drain", fn: () => void): void;
  }
  interface Server {
    listen(port: number, host: string, cb?: () => void): void;
    close(cb?: () => void): void;
    on(event: string, fn: (...args: unknown[]) => void): void;
  }
  export function createServer(handler: (req: IncomingMessage, res: ServerResponse) => void): Server;
  export type { IncomingMessage, ServerResponse, Server };
}

declare module "node:readline" {
  interface RL {
    on(event: "line", fn: (line: string) => void): void;
    on(event: "close", fn: () => void): void;
    close(): void;
  }
  export function createInterface(opts: { input: unknown; terminal?: boolean }): RL;
  export default { createInterface };
}

declare module "node:module" {
  export function stripTypeScriptTypes(code: string, opts?: { mode?: "strip" | "transform"; sourceMap?: boolean }): string;
}

declare module "node:child_process" {
  export interface CP {
    pid: number | undefined;
    stdout: { on(event: "data", fn: (d: Uint8Array) => void): void };
    stderr: { on(event: "data", fn: (d: Uint8Array) => void): void };
    stdin: { write(s: string): void };
    on(event: string, fn: (...args: unknown[]) => void): void;
    kill(sig?: string): void;
  }
  export function spawn(cmd: string, args: string[], opts?: { stdio?: unknown; env?: Record<string, string | undefined>; detached?: boolean; cwd?: string }): CP;
  export function spawnSync(cmd: string, args: string[], opts?: { encoding?: "utf8"; cwd?: string; timeout?: number; maxBuffer?: number; input?: string; stdio?: string; env?: Record<string, string | undefined> }): { status: number | null; stdout: string; stderr: string; error?: { message?: string } };
}

declare module "node:test" {
  export function test(name: string, fn: () => void | Promise<void>): void;
  export function describe(name: string, fn: () => void): void;
  export function it(name: string, fn: () => void | Promise<void>): void;
}

declare module "node:assert/strict" {
  interface Assert {
    (value: unknown, message?: string): void;
    equal(actual: unknown, expected: unknown, message?: string): void;
    notEqual(actual: unknown, expected: unknown, message?: string): void;
    deepEqual(actual: unknown, expected: unknown, message?: string): void;
    ok(value: unknown, message?: string): void;
    throws(fn: () => void, expected?: unknown, message?: string): void;
    match(value: string, re: RegExp, message?: string): void;
    fail(message?: string): never;
  }
  const assert: Assert;
  export default assert;
}
