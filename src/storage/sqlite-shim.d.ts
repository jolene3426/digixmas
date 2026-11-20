/**
 * Minimal typings for the built-in `node:sqlite` module.
 *
 * `@types/node` 20 predates the module, and the Next.js compilation never
 * touches this file's imports, so declaring the handful of members used here
 * keeps the type check honest without pulling in a newer @types/node that
 * would change types across the rest of the app.
 */
declare module "node:sqlite" {
  export interface StatementResultingChanges {
    lastInsertRowid: number | bigint;
    changes: number | bigint;
  }

  export interface StatementSync {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): StatementResultingChanges;
  }

  export class DatabaseSync {
    constructor(path: string, options?: { open?: boolean; readOnly?: boolean });
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
