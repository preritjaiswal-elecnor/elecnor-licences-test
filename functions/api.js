// Licence Register API for Cloudflare Pages.
// Handles /api?kind=people|types|assignments|audit&id=...
// Needs a D1 database bound to the Pages project with the variable name DB.
// Tables are created automatically on first use.

const FIELDS = {
  people: ['name', 'email', 'department', 'location', 'notes'],
  types: ['name', 'category', 'notes'],
  assignments: ['personId', 'typeId', 'number', 'issued', 'expiry', 'notes']
};
const REQUIRED = { people: ['name'], types: ['name'], assignments: ['personId', 'typeId'] };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

let ready = false;
async function init(db) {
  if (ready) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL,
      updated_by TEXT, updated_at TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS items_kind ON items(kind)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, who TEXT, action TEXT, kind TEXT, label TEXT)`)
  ]);
  ready = true;
}

const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});

function toItem(row) {
  return { id: row.id, ...JSON.parse(row.data), updatedBy: row.updated_by || '', updatedAt: row.updated_at || '' };
}

function clean(kind, body) {
  const o = {};
  for (const f of FIELDS[kind]) {
    const v = body && body[f];
    o[f] = v == null ? '' : String(v).trim().slice(0, f === 'notes' ? 2000 : 300);
  }
  return o;
}

async function find(db, kind, id) {
  const row = await db.prepare('SELECT * FROM items WHERE id = ? AND kind = ?').bind(id, kind).first();
  return row ? toItem(row) : null;
}

async function label(db, kind, data) {
  if (kind !== 'assignments') return data.name || '';
  const p = await find(db, 'people', data.personId);
  const t = await find(db, 'types', data.typeId);
  return `${p ? p.name : '?'} – ${t ? t.name : '?'}`;
}

function audit(db, who, action, kind, text) {
  return db.prepare('INSERT INTO audit (at, who, action, kind, label) VALUES (?, ?, ?, ?, ?)')
    .bind(new Date().toISOString(), who, action, kind, text);
}

export async function onRequest({ request, env }) {
  const db = env.DB;
  if (!db) return json(500, { error: 'The database is not connected yet (missing DB binding in Cloudflare).' });

  const url = new URL(request.url);
  const kind = url.searchParams.get('kind') || '';
  const id = url.searchParams.get('id') || '';
  const who = (request.headers.get('X-User-Name') || '').trim().slice(0, 80) || 'Unknown';
  const method = request.method;

  try {
    await init(db);

    if (kind === 'audit') {
      if (method !== 'GET') return json(405, { error: 'Read only' });
      const { results } = await db.prepare(
        'SELECT id, at AS "when", who, action, kind, label FROM audit ORDER BY id DESC LIMIT 200').all();
      return json(200, results);
    }
    if (!FIELDS[kind]) return json(404, { error: 'Unknown item type' });

    if (method === 'GET') {
      const { results } = await db.prepare('SELECT * FROM items WHERE kind = ?').bind(kind).all();
      return json(200, results.map(toItem));
    }

    if (method === 'DELETE') {
      if (!id) return json(400, { error: 'Missing id' });
      const existing = await find(db, kind, id);
      if (!existing) return json(404, { error: 'Not found' });
      const text = await label(db, kind, existing);
      let removed = 0;
      const steps = [];
      if (kind === 'people' || kind === 'types') {
        const field = kind === 'people' ? '$.personId' : '$.typeId';
        const r = await db.prepare(
          "SELECT COUNT(*) AS n FROM items WHERE kind = 'assignments' AND json_extract(data, ?) = ?").bind(field, id).first();
        removed = r ? r.n : 0;
        steps.push(db.prepare(
          "DELETE FROM items WHERE kind = 'assignments' AND json_extract(data, ?) = ?").bind(field, id));
      }
      steps.push(db.prepare('DELETE FROM items WHERE id = ? AND kind = ?').bind(id, kind));
      steps.push(audit(db, who, 'Deleted', kind,
        removed ? `${text} (and ${removed} licence record${removed === 1 ? '' : 's'})` : text));
      await db.batch(steps);
      return json(200, { ok: true, removed });
    }

    if (method !== 'POST' && method !== 'PUT') return json(405, { error: 'Method not allowed' });

    let body = null;
    try { body = await request.json(); } catch { /* handled below */ }
    if (!body || typeof body !== 'object') return json(400, { error: 'Invalid data' });
    const data = clean(kind, body);
    for (const f of REQUIRED[kind]) if (!data[f]) return json(400, { error: `${f} is required` });
    if (kind === 'assignments') {
      for (const f of ['issued', 'expiry']) if (data[f] && !DATE.test(data[f])) return json(400, { error: `${f} must be a date` });
      if (!(await find(db, 'people', data.personId))) return json(400, { error: 'That employee no longer exists' });
      if (!(await find(db, 'types', data.typeId))) return json(400, { error: 'That licence type no longer exists' });
    }
    const now = new Date().toISOString();
    const text = await label(db, kind, data);

    if (method === 'POST') {
      const newId = crypto.randomUUID();
      await db.batch([
        db.prepare('INSERT INTO items (id, kind, data, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)')
          .bind(newId, kind, JSON.stringify(data), who, now),
        audit(db, who, 'Added', kind, text)
      ]);
      return json(201, { id: newId, ...data, updatedBy: who, updatedAt: now });
    }

    // PUT
    if (!id) return json(400, { error: 'Missing id' });
    if (!(await find(db, kind, id))) return json(404, { error: 'Not found' });
    await db.batch([
      db.prepare('UPDATE items SET data = ?, updated_by = ?, updated_at = ? WHERE id = ? AND kind = ?')
        .bind(JSON.stringify(data), who, now, id, kind),
      audit(db, who, 'Edited', kind, text)
    ]);
    return json(200, { id, ...data, updatedBy: who, updatedAt: now });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'Something went wrong on the server. Please try again.' });
  }
}
