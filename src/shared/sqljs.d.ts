declare module 'sql.js' {
  export interface SqlJsConfig {
    locateFile?: (file: string, scriptDirectory?: string) => string;
  }

  export type BindParams =
    | Record<string, string | number | null | Uint8Array>
    | Array<string | number | null | Uint8Array>;

  export interface Statement {
    bind(values?: BindParams): boolean;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    free(): boolean;
  }

  export class Database {
    constructor(data?: ArrayLike<number> | Buffer | null);
    run(sql: string, params?: BindParams): Database;
    prepare(sql: string, params?: BindParams): Statement;
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: typeof Database;
  }

  export default function initSqlJs(config?: SqlJsConfig): Promise<SqlJsStatic>;
}
