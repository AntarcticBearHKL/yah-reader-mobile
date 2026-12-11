import * as SQLite from 'expo-sqlite';

let database: SQLite.SQLiteDatabase | null = null;
let opening: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (database) return database;
  if (!opening) {
    opening = (async () => {
      const db = await SQLite.openDatabaseAsync('yah-reader.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS cache (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS cache_updated ON cache(updated_at);
      `);
      database = db;
      return db;
    })();
  }
  return opening;
}

export async function dbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM cache WHERE key = ?', key);
    if (!row) return null;
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export async function dbSet(key: string, value: unknown): Promise<void> {
  try {
    const db = await getDatabase();
    await db.runAsync(
      'INSERT OR REPLACE INTO cache (key, value, updated_at) VALUES (?, ?, ?)',
      key,
      JSON.stringify(value),
      Date.now()
    );
  } catch {
    // Cache writes must never break reading.
  }
}

export async function dbDelete(key: string): Promise<void> {
  try {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM cache WHERE key = ?', key);
  } catch {
    // Ignore.
  }
}

export async function dbDeletePrefix(prefix: string): Promise<void> {
  try {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM cache WHERE key LIKE ?', `${prefix}%`);
  } catch {
    // Ignore.
  }
}

export async function dbKeys(prefix: string): Promise<string[]> {
  try {
    const db = await getDatabase();
    const rows = await db.getAllAsync<{ key: string }>(
      'SELECT key FROM cache WHERE key LIKE ?',
      `${prefix}%`
    );
    return rows.map((row) => row.key);
  } catch {
    return [];
  }
}

export async function dbClearChapters(): Promise<void> {
  try {
    const db = await getDatabase();
    await db.execAsync(
      "DELETE FROM cache WHERE key LIKE 'chapter:%' OR key LIKE 'imgs:%' OR key LIKE 'sumscan:%'"
    );
  } catch {
    // Ignore.
  }
}

export async function dbClearAllCaches(): Promise<void> {
  try {
    const db = await getDatabase();
    await db.execAsync('DELETE FROM cache');
  } catch {
    // Ignore.
  }
}
