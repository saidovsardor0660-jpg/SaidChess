const collections = [
  "users",
  "visits",
  "games",
  "queue",
  "tour",
  "reports",
  "joinAttempts",
];

export async function loadArena(storage) {
  const empty = Object.fromEntries(collections.map((name) => [name, {}]));
  const sql = storage.sql;
  sql.exec(`CREATE TABLE IF NOT EXISTS arena_records (
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (collection, id)
  )`);
  const rows = sql
    .exec("SELECT collection, id, data FROM arena_records ORDER BY rowid")
    .toArray();
  if (rows.length) {
    for (const row of rows)
      empty[row.collection][row.id] = JSON.parse(row.data);
    return empty;
  }
  const legacy = await storage.get("state");
  if (!legacy) return empty;
  const state = { ...empty, ...legacy };
  saveArena(storage, empty, state);
  return state;
}

export function saveArena(storage, previous, current) {
  storage.transactionSync(() => {
    for (const name of collections) {
      const before = previous[name] ?? {};
      const after = current[name] ?? {};
      for (const id of Object.keys(before)) {
        if (!Object.hasOwn(after, id)) {
          storage.sql.exec(
            "DELETE FROM arena_records WHERE collection = ? AND id = ?",
            name,
            id,
          );
        }
      }
      for (const [id, value] of Object.entries(after)) {
        const next = JSON.stringify(value);
        if (next === JSON.stringify(before[id])) continue;
        storage.sql.exec(
          `INSERT INTO arena_records (collection, id, data) VALUES (?, ?, ?)
          ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data`,
          name,
          id,
          next,
        );
      }
    }
  });
}
