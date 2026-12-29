// An in-memory D1 database for tests, over node:sqlite, with Pochette's migrations or the tables given: prepare/bind/first/all/
// run and batch.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

type V = string | number | null;
class Stmt {
  db: DatabaseSync;
  sql: string;
  vals: V[];
  constructor(db: DatabaseSync, sql: string, vals: V[] = []) {
    this.db = db;
    this.sql = sql;
    this.vals = vals;
  }
  bind(...v: V[]): Stmt {
    return new Stmt(this.db, this.sql, v);
  }
  exec(): { results: unknown[]; success: true; meta: { changes: number } } {
    const s = this.db.prepare(this.sql);
    if (/^\s*SELECT|\sRETURNING\s/i.test(this.sql)) return { results: s.all(...this.vals), success: true, meta: { changes: 0 } };
    return { results: [], success: true, meta: { changes: Number(s.run(...this.vals).changes) } };
  }
  async first(): Promise<unknown> {
    return this.exec().results[0] ?? null;
  }
  async all(): Promise<unknown> {
    return this.exec();
  }
  async run(): Promise<unknown> {
    return this.exec();
  }
}
export function memoryDb(tables?: string): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:'),
    dir = new URL('../migrations/', import.meta.url);
  if (tables) raw.exec(tables);
  else for (const f of readdirSync(dir).sort()) raw.exec(readFileSync(new URL(f, dir), 'utf8'));
  const d1 = {
    prepare: (sql: string) => new Stmt(raw, sql),
    batch: async (stmts: Stmt[]) => {
      raw.exec('BEGIN');
      try {
        const out = stmts.map(s => s.exec());
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return { db: d1 as unknown as D1Database, raw };
}
