const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'change-me';
const SESSION_SECRET = process.env.SESSION_SECRET || 'zoravex-dev-secret-change-me';
if (!process.env.ADMIN_PASSWORD) console.warn('[ZORAVEX] ADMIN_PASSWORD not set, using default "change-me" — set it in Render env!');
if (!process.env.SESSION_SECRET) console.warn('[ZORAVEX] SESSION_SECRET not set — set it in Render env!');

app.use(express.json({ limit: '10mb' }));
app.use((req, res, next) => { res.set('Access-Control-Allow-Origin', '*'); res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization'); res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS'); if (req.method === 'OPTIONS') return res.sendStatus(204); next(); });

// ---------- data store ----------
const FILES = { heroes: 'heroes.json', custom: 'custom.json', categories: 'categories.json', config: 'config.json', analytics: 'analytics.json' };
const DEFAULTS = { heroes: [], custom: [], categories: {}, config: {}, analytics: { users: {}, downloads: [], totalDownloads: 0 } };
const store = {};
function loadAll() {
  for (const [k, f] of Object.entries(FILES)) {
    try { store[k] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')); }
    catch (e) { console.error('load', f, e.message); store[k] = JSON.parse(JSON.stringify(DEFAULTS[k])); }
  }
  // normalize analytics shape (older/missing file)
  const a = store.analytics || {};
  store.analytics = {
    users: (a.users && typeof a.users === 'object' && !Array.isArray(a.users)) ? a.users : {},
    downloads: Array.isArray(a.downloads) ? a.downloads : [],
    totalDownloads: Number(a.totalDownloads) || (Array.isArray(a.downloads) ? a.downloads.length : 0),
  };
}
loadAll();

const syncTimers = {};
// GitHub sync credentials configured from Admin App (stored server-side only, never returned)
const GH_FILE = path.join(DATA_DIR, 'github-sync.json');
let ghConfig = {};
try { ghConfig = JSON.parse(fs.readFileSync(GH_FILE, 'utf8')); } catch (e) { ghConfig = {}; }
function ghToken() { return process.env.GITHUB_TOKEN || ghConfig.token || ''; }
function ghRepo() { return process.env.GITHUB_REPO || ghConfig.repo || 'dataformy21-ship-it/zoravex-server'; }
function save(key) {
  const file = path.join(DATA_DIR, FILES[key]);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store[key], null, 1));
  fs.renameSync(tmp, file);
  scheduleGithubSync(key);
}
// Optional GitHub sync: if GITHUB_TOKEN + GITHUB_REPO (owner/repo) set, push edited data file back to repo
// so edits survive Render free-tier restarts. GITHUB_PATH_PREFIX default "data".
function scheduleGithubSync(key) {
  if (!ghToken() || !ghRepo()) return;
  clearTimeout(syncTimers[key]);
  // Analytics changes on every ping — sync it at most every 5 min to avoid
  // flooding the repo with commits. Admin edits sync after 3s.
  const delay = key === 'analytics' ? 5 * 60 * 1000 : 3000;
  syncTimers[key] = setTimeout(() => githubSync(key).catch(e => console.error('[github-sync]', e.message)), delay);
}
async function githubSync(key) {
  const repo = ghRepo(), token = ghToken();
  const prefix = process.env.GITHUB_PATH_PREFIX || 'data';
  const filePath = `${prefix}/${FILES[key]}`;
  const branch = process.env.GITHUB_BRANCH || 'main';
  const api = `https://api.github.com/repos/${repo}/contents/${filePath}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'zoravex-server' };
  let sha;
  const get = await fetch(`${api}?ref=${branch}`, { headers });
  if (get.ok) sha = (await get.json()).sha;
  const body = { message: `ZORAVEX admin: update ${FILES[key]}`, branch, content: Buffer.from(JSON.stringify(store[key], null, 1)).toString('base64') };
  if (sha) body.sha = sha;
  const put = await fetch(api, { method: 'PUT', headers, body: JSON.stringify(body) });
  if (!put.ok) throw new Error(`GitHub sync ${filePath} failed ${put.status}`);
  console.log('[github-sync] pushed', filePath);
}

// ---------- auth (signed cookie) ----------
function sign(v) { return crypto.createHmac('sha256', SESSION_SECRET).update(v).digest('hex'); }
function makeToken() { const exp = Date.now() + 7 * 24 * 3600 * 1000; const p = `admin.${exp}`; return `${p}.${sign(p)}`; }
function validToken(t) {
  try {
    if (!t || typeof t !== 'string') return false;
    const parts = t.split('.'); if (parts.length !== 3 || parts[0] !== 'admin') return false;
    const p = `${parts[0]}.${parts[1]}`;
    if (!Number.isFinite(Number(parts[1])) || Number(parts[1]) < Date.now()) return false;
    const expected = Buffer.from(sign(p));
    const given = Buffer.from(parts[2]);
    return given.length === expected.length && crypto.timingSafeEqual(expected, given);
  } catch (e) { return false; }
}
function parseCookies(req) { const o = {}; (req.headers.cookie || '').split(';').forEach(c => { const [k, ...v] = c.trim().split('='); if (k) o[k] = decodeURIComponent(v.join('=')); }); return o; }
function requireAdmin(req, res, next) { const bearer=(req.headers.authorization||'').replace(/^Bearer\s+/i,''); if (!validToken(parseCookies(req).zx_admin) && !validToken(bearer)) return res.status(401).json({ error: 'unauthorized' }); next(); }

// ---------- public API ----------
app.get('/health', (req, res) => res.json({ ok: true, app: 'ZORAVEX', time: new Date().toISOString() }));
app.get('/', (req, res) => res.json({ app: 'ZORAVEX Server', admin: '/admin', api: ['/api/heroes', '/api/categories', '/api/custom', '/api/effects/:type', '/api/upgrade', '/api/config', '/health'] }));
app.get('/api/heroes', (req, res) => {
  let list = store.heroes;
  if (req.query.role) list = list.filter(h => (h.role || h.category || '').toLowerCase() === String(req.query.role).toLowerCase());
  if (req.query.search) list = list.filter(h => h.name.toLowerCase().includes(String(req.query.search).toLowerCase()));
  res.json({ total: list.length, heroes: list });
});
app.get('/api/heroes/:name', (req, res) => {
  const h = store.heroes.find(x => x.name.toLowerCase() === req.params.name.toLowerCase());
  if (!h) return res.status(404).json({ error: 'hero not found' });
  res.json(h);
});
app.get('/api/categories', (req, res) => res.json({ categories: Object.fromEntries(Object.entries(store.categories).map(([k, v]) => [k, v.length])) }));
app.get('/api/effects/:type', (req, res) => {
  const items = store.categories[req.params.type];
  if (!items) return res.status(404).json({ error: 'unknown type', types: Object.keys(store.categories) });
  res.json({ type: req.params.type, total: items.length, items });
});
app.get('/api/upgrade', (req, res) => res.json({ type: 'upgrade', total: (store.categories.upgrade || []).length, items: store.categories.upgrade || [] }));
app.get('/api/custom', (req, res) => res.json({ total: store.custom.length, categories: store.custom }));
app.get('/api/config', (req, res) => res.json(store.config));

// ---------- analytics (anonymous user counts) ----------
// "Today" is counted in Myanmar time (Asia/Yangon), the owner's timezone.
function yangonDay(ts) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Yangon', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
}
function cleanDeviceId(v) {
  const id = String(v || '').trim();
  return /^[A-Za-z0-9_-]{8,128}$/.test(id) ? id : null;
}
function analyticsStats() {
  const now = Date.now();
  const today = yangonDay(now);
  const users = Object.values(store.analytics.users);
  return {
    totalUsers: users.length,
    todayActive: users.filter(u => u.lastSeen && yangonDay(u.lastSeen) === today).length,
    onlineUsers: users.filter(u => u.lastSeen && now - u.lastSeen <= 5 * 60 * 1000).length,
    totalDownloads: store.analytics.totalDownloads,
    todayDownloads: store.analytics.downloads.filter(d => d.at && yangonDay(d.at) === today).length,
  };
}
// App sends this on launch and every 3 minutes while open.
app.post('/api/ping', (req, res) => {
  const deviceId = cleanDeviceId((req.body || {}).deviceId);
  if (!deviceId) return res.status(400).json({ error: 'deviceId required' });
  const now = Date.now();
  const prev = store.analytics.users[deviceId] || {};
  store.analytics.users[deviceId] = {
    firstSeen: prev.firstSeen || now,
    lastSeen: now,
    appVersion: String((req.body || {}).appVersion || prev.appVersion || '').slice(0, 32),
  };
  save('analytics');
  res.json({ ok: true });
});
// App sends this when the user taps GET SKIN.
app.post('/api/download-track', (req, res) => {
  const b = req.body || {};
  const deviceId = cleanDeviceId(b.deviceId);
  const now = Date.now();
  if (deviceId) {
    const prev = store.analytics.users[deviceId] || {};
    store.analytics.users[deviceId] = { firstSeen: prev.firstSeen || now, lastSeen: now, appVersion: prev.appVersion || '' };
  }
  store.analytics.downloads.push({
    skinId: String(b.skinId ?? '').slice(0, 128),
    name: String(b.name || '').slice(0, 128),
    at: now,
  });
  // Keep the recent-download log bounded; totalDownloads keeps the full count.
  if (store.analytics.downloads.length > 10000) store.analytics.downloads = store.analytics.downloads.slice(-10000);
  store.analytics.totalDownloads += 1;
  save('analytics');
  res.json({ ok: true });
});

// ---------- admin auth ----------
app.post('/admin/login', (req, res) => {
  if ((req.body || {}).password !== ADMIN_PASSWORD) return res.status(401).json({ error: 'wrong password' });
  const token = makeToken();
  res.set('Set-Cookie', `zx_admin=${token}; HttpOnly; Path=/; Max-Age=${7 * 24 * 3600}; SameSite=Lax`);
  res.json({ ok: true, token });
});
app.post('/admin/logout', (req, res) => { res.set('Set-Cookie', 'zx_admin=; HttpOnly; Path=/; Max-Age=0'); res.json({ ok: true }); });
app.get('/admin/me', requireAdmin, (req, res) => res.json({ ok: true, githubSync: !!(ghToken() && ghRepo()) }));

// ---------- admin API ----------
app.get('/admin/api/stats', requireAdmin, (req, res) => res.json({
  heroes: store.heroes.length,
  skins: store.heroes.reduce((a, h) => a + (h.skins || []).length, 0),
  customCategories: store.custom.length,
  customSkins: store.custom.reduce((a, c) => a + (c.skins || []).length, 0),
  categories: Object.fromEntries(Object.entries(store.categories).map(([k, v]) => [k, v.length])),
  ...analyticsStats(),
}));
app.get('/admin/api/data/:key', requireAdmin, (req, res) => {
  if (!FILES[req.params.key]) return res.status(404).json({ error: 'unknown' });
  res.json(store[req.params.key]);
});
// heroes CRUD
app.post('/admin/api/heroes', requireAdmin, (req, res) => {
  const { name, role, img } = req.body || {};
  if (!name) return res.status(400).json({ error: 'name required' });
  if (store.heroes.some(h => h.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'hero exists' });
  const hero = { name, role: role || 'Fighter', category: role || 'Fighter', img: img || '', skins: [] };
  store.heroes.push(hero); save('heroes'); res.json(hero);
});
app.put('/admin/api/heroes/:name', requireAdmin, (req, res) => {
  const h = store.heroes.find(x => x.name.toLowerCase() === req.params.name.toLowerCase());
  if (!h) return res.status(404).json({ error: 'not found' });
  Object.assign(h, req.body || {}); if (h.role) h.category = h.role;
  save('heroes'); res.json(h);
});
app.delete('/admin/api/heroes/:name', requireAdmin, (req, res) => {
  const i = store.heroes.findIndex(x => x.name.toLowerCase() === req.params.name.toLowerCase());
  if (i < 0) return res.status(404).json({ error: 'not found' });
  store.heroes.splice(i, 1); save('heroes'); res.json({ ok: true });
});
// skins CRUD (inside hero)
app.post('/admin/api/heroes/:name/skins', requireAdmin, (req, res) => {
  const h = store.heroes.find(x => x.name.toLowerCase() === req.params.name.toLowerCase());
  if (!h) return res.status(404).json({ error: 'hero not found' });
  const skin = { id: Date.now(), name: req.body.name || 'New Skin', img: req.body.img || '', downloadLink: req.body.downloadLink || '', miniPatch: req.body.miniPatch || 0 };
  h.skins.push(skin); save('heroes'); res.json(skin);
});
app.put('/admin/api/heroes/:name/skins/:id', requireAdmin, (req, res) => {
  const h = store.heroes.find(x => x.name.toLowerCase() === req.params.name.toLowerCase());
  const s = h && h.skins.find(x => String(x.id) === req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  Object.assign(s, req.body || {}); save('heroes'); res.json(s);
});
app.delete('/admin/api/heroes/:name/skins/:id', requireAdmin, (req, res) => {
  const h = store.heroes.find(x => x.name.toLowerCase() === req.params.name.toLowerCase());
  if (!h) return res.status(404).json({ error: 'not found' });
  h.skins = h.skins.filter(x => String(x.id) !== req.params.id); save('heroes'); res.json({ ok: true });
});
// category items CRUD
app.post('/admin/api/categories/:type', requireAdmin, (req, res) => {
  const list = store.categories[req.params.type];
  if (!list) return res.status(404).json({ error: 'unknown type' });
  const item = { id: Date.now(), name: req.body.name || 'New Item', category: req.body.category || req.params.type, img: req.body.img || '', downloadLink: req.body.downloadLink || '', miniPatch: 0 };
  list.push(item); save('categories'); res.json(item);
});
app.put('/admin/api/categories/:type/:id', requireAdmin, (req, res) => {
  const item = (store.categories[req.params.type] || []).find(x => String(x.id) === req.params.id);
  if (!item) return res.status(404).json({ error: 'not found' });
  Object.assign(item, req.body || {}); save('categories'); res.json(item);
});
app.delete('/admin/api/categories/:type/:id', requireAdmin, (req, res) => {
  if (!store.categories[req.params.type]) return res.status(404).json({ error: 'unknown type' });
  store.categories[req.params.type] = store.categories[req.params.type].filter(x => String(x.id) !== req.params.id);
  save('categories'); res.json({ ok: true });
});
// custom category add/delete
app.post('/admin/api/custom', requireAdmin, (req, res) => {
  const cat = { name: req.body.name || 'New Category', banner: req.body.banner || '', skins: [] };
  store.custom.push(cat); save('custom'); res.json(cat);
});
app.delete('/admin/api/custom/:name', requireAdmin, (req, res) => {
  store.custom = store.custom.filter(c => c.name !== req.params.name); save('custom'); res.json({ ok: true });
});
// config
app.put('/admin/api/config', requireAdmin, (req, res) => { store.config = req.body || {}; save('config'); res.json(store.config); });
// GitHub sync settings (from Admin App). Token is stored server-side, never returned.
function ghStatus(req, res) { res.json({ configured: !!(ghToken() && ghRepo()), repo: ghRepo() || null, source: process.env.GITHUB_TOKEN ? 'env' : (ghConfig.token ? 'admin-app' : null) }); }
app.get('/admin/api/github-sync', requireAdmin, ghStatus);
app.get('/api/admin/github-sync', requireAdmin, ghStatus);
function ghSave(req, res) {
  const b = req.body || {};
  if (b.clear) { ghConfig = {}; try { fs.unlinkSync(GH_FILE); } catch (e) {} return ghStatus(req, res); }
  const token = String(b.token || '').trim(), repo = String(b.repo || '').trim();
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return res.status(400).json({ error: 'token and repo (owner/repo) required' });
  ghConfig = { token, repo };
  fs.writeFileSync(GH_FILE, JSON.stringify(ghConfig), { mode: 0o600 });
  scheduleGithubSync('config');
  ghStatus(req, res);
}
app.post('/admin/api/github-sync', requireAdmin, ghSave);
app.post('/api/admin/github-sync', requireAdmin, ghSave);
// backup export / import
app.get('/admin/api/export', requireAdmin, (req, res) => {
  res.set('Content-Disposition', 'attachment; filename="zoravex-backup.json"');
  res.json({ exportedAt: new Date().toISOString(), heroes: store.heroes, custom: store.custom, categories: store.categories, config: store.config, analytics: store.analytics });
});
app.post('/admin/api/import', requireAdmin, (req, res) => {
  const b = req.body || {};
  for (const k of Object.keys(FILES)) if (b[k] !== undefined) { store[k] = b[k]; save(k); }
  res.json({ ok: true });
});

app.use('/admin', express.static(path.join(__dirname, 'public')));
app.listen(PORT, () => console.log(`[ZORAVEX] server on :${PORT} heroes=${store.heroes.length} skins=${store.heroes.reduce((a, h) => a + h.skins.length, 0)}`));
