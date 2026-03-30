declare module "sql.js" {
  interface SqlJsStatic {
    Database: new (data?: ArrayLike<number>) => Database;
  }
  interface Database {
    exec(sql: string, params?: unknown[]): QueryExecResult[];
  }
  interface QueryExecResult {
    columns: string[];
    values: unknown[][];
  }
  function initSqlJs(config?: { locateFile?: (file: string) => string }): Promise<SqlJsStatic>;
  export default initSqlJs;
  export type { Database };
}
