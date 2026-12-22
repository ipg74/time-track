// Prosty serwer API przechowujący wpisy czasu pracy w pliku JSON.
// Uruchomienie: node server.js  (port 3007)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = process.env.PORT || 3007;
const DATA_FILE = path.join(__dirname, 'data', 'entries.json');

function readEntries() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

function writeEntries(entries) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(entries, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5][05]$/; // tylko pełne 5 minut

const TYPES = ['programowanie', 'spotkanie', 'organizacja', 'urlop', 'inne'];

function validate(e) {
  if (!DATE_RE.test(e.date ?? '')) return 'Nieprawidłowa data';
  if (!TIME_RE.test(e.start ?? '')) return 'Nieprawidłowa godzina rozpoczęcia (wymagany krok 5 minut)';
  if (!TIME_RE.test(e.end ?? '')) return 'Nieprawidłowa godzina zakończenia (wymagany krok 5 minut)';
  if (e.end <= e.start) return 'Godzina zakończenia musi być późniejsza niż rozpoczęcia';
  if (!TYPES.includes(e.type)) return 'Nieprawidłowy rodzaj pracy';
  if (e.description !== undefined && typeof e.description !== 'string') return 'Nieprawidłowy opis';
  return null;
}

function toEntry(id, body) {
  return {
    id,
    date: body.date,
    start: body.start,
    end: body.end,
    type: body.type,
    description: (body.description ?? '').trim(),
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const match = url.pathname.match(/^\/api\/entries(?:\/([\w-]+))?$/);
  if (!match) return send(res, 404, { error: 'Not found' });
  const id = match[1];

  try {
    if (req.method === 'GET' && !id) {
      return send(res, 200, readEntries());
    }
    if (req.method === 'POST' && !id) {
      const body = await readBody(req);
      const error = validate(body);
      if (error) return send(res, 400, { error });
      const entry = toEntry(crypto.randomUUID(), body);
      const entries = readEntries();
      entries.push(entry);
      writeEntries(entries);
      return send(res, 201, entry);
    }
    if (req.method === 'PUT' && id) {
      const body = await readBody(req);
      const error = validate(body);
      if (error) return send(res, 400, { error });
      const entries = readEntries();
      const index = entries.findIndex((e) => e.id === id);
      if (index === -1) return send(res, 404, { error: 'Wpis nie istnieje' });
      entries[index] = toEntry(id, body);
      writeEntries(entries);
      return send(res, 200, entries[index]);
    }
    if (req.method === 'DELETE' && id) {
      const entries = readEntries();
      const filtered = entries.filter((e) => e.id !== id);
      if (filtered.length === entries.length) return send(res, 404, { error: 'Not found' });
      writeEntries(filtered);
      res.writeHead(204);
      return res.end();
    }
    send(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    console.error(err);
    send(res, 500, { error: 'Błąd serwera' });
  }
});

server.listen(PORT, () => {
  console.log(`API: http://localhost:${PORT}/api/entries  (dane: ${DATA_FILE})`);
});
