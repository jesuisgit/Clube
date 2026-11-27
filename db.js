const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const file = process.env.DB_PATH || path.join(__dirname, 'database.db');
fs.mkdirSync(path.dirname(file), { recursive: true });

const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Busca sem diferenciar maiúsculas e acentos (o LIKE do SQLite só ignora maiúsculas ASCII)
db.function('norm', { deterministic: true }, (s) =>
  s == null ? '' : String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());

// Mantém o formato $1, $2... das consultas: converte para "?" e repete os valores
// na ordem em que cada $n aparece (um mesmo $n pode ser usado mais de uma vez)
const prep = (sql, params = []) => {
  const values = [];
  const text = sql.replace(/\$(\d+)/g, (_, n) => { values.push(params[n - 1]); return '?'; });
  return [db.prepare(text), values];
};

// Mesma interface assíncrona de antes (run, get, all), para o restante do código não mudar
const run = async (sql, params) => {
  const [st, v] = prep(sql, params);
  if (st.reader) { const rows = st.all(v); return { rows, rowCount: rows.length }; }
  return { rows: [], rowCount: st.run(v).changes };
};
const all = async (sql, params) => { const [st, v] = prep(sql, params); return st.all(v); };
const get = async (sql, params) => { const [st, v] = prep(sql, params); return st.get(v); };

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

async function init() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      bio TEXT NOT NULL DEFAULT '',
      avatar BLOB,
      avatar_mime TEXT,
      created_at TEXT NOT NULL DEFAULT ${NOW}
    );
    CREATE TABLE IF NOT EXISTS clubs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      book_title TEXT NOT NULL,
      book_author TEXT NOT NULL,
      genre TEXT NOT NULL DEFAULT 'Outros',
      description TEXT NOT NULL DEFAULT '',
      cover_color TEXT NOT NULL DEFAULT '#7a3e3e',
      cover BLOB,
      cover_mime TEXT,
      created_at TEXT NOT NULL DEFAULT ${NOW}
    );
    CREATE TABLE IF NOT EXISTS members (
      club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at TEXT NOT NULL DEFAULT ${NOW},
      PRIMARY KEY (club_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS checkpoints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      chapter_label TEXT NOT NULL,
      meeting_date TEXT,
      location TEXT,
      recap TEXT
    );
    CREATE TABLE IF NOT EXISTS rsvps (
      checkpoint_id INTEGER NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('going', 'maybe', 'no')),
      PRIMARY KEY (checkpoint_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      checkpoint_id INTEGER NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      edited INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT ${NOW}
    );
    CREATE TABLE IF NOT EXISTS likes (
      comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (comment_id, user_id)
    );
  `);
}

module.exports = { db, run, get, all, init };
