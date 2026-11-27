const path = require('path');
const express = require('express');
const session = require('express-session');
const SqliteStore = require('better-sqlite3-session-store')(session);
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { db, run, get, all, init } = require('./db');
const { seed } = require('./seed');
const { requireLogin, requireAdmin } = require('./middlewares/authMiddleware');
const { DEFAULT_LOCATION, GENRES, COVER_COLORS, nowBR } = require('./config');

const app = express();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const flash = (req, type, msg) => { req.session.flash = { type, msg }; };
const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)/.test(n) ? n : null);
const notFound = (res, message = 'Página não encontrada.') => res.status(404).render('erro', { message });
const autoJoin = (clubId, userId) =>
  run('INSERT INTO members (club_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [clubId, userId]);

// Colunas de clube sem o binário da capa (has_cover indica se há imagem)
const CLUB_COLS = `c.id, c.name, c.book_title, c.book_author, c.genre, c.description, c.cover_color,
  (c.cover IS NOT NULL) AS has_cover`;

/* ---------- Upload de imagens (guardadas no SQLite) ---------- */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype) ? cb(null, true) : cb(new Error('tipo inválido'))
});
const image = (field) => (req, res, next) =>
  upload.single(field)(req, res, (err) => { req.uploadError = !!err; next(); });
const IMG_ERROR = 'A imagem precisa ser JPG, PNG, WEBP ou GIF de até 2 MB.';

/* ---------- Configuração ---------- */

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1); // atrás do proxy do Render
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  store: new SqliteStore({ client: db, expired: { clear: true, intervalMs: 15 * 60 * 1000 } }),
  secret: process.env.SESSION_SECRET || 'troque-este-segredo-em-producao',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 1000 * 60 * 60 * 24 * 7 }
}));

// Usuário logado (papel e foto sempre atualizados a partir do banco) e mensagens rápidas
app.use(wrap(async (req, res, next) => {
  const s = req.session;
  res.locals.user = null;
  if (s.userId) {
    const u = await get('SELECT id, name, role, (avatar IS NOT NULL) AS has_avatar FROM users WHERE id = $1', [s.userId]);
    if (u) {
      s.userName = u.name; s.userRole = u.role;
      res.locals.user = u;
    } else {
      delete s.userId; delete s.userName; delete s.userRole;
    }
  }
  res.locals.flash = s.flash || null;
  delete s.flash;
  next();
}));

app.param('id', (req, res, next, v) => (/^\d{1,9}$/.test(v) ? next() : notFound(res)));

Object.assign(app.locals, {
  DEFAULT_LOCATION, GENRES, COVER_COLORS,
  isPast: (s) => !!s && s < nowBR(),
  dateParts: (s) => {
    const d = new Date(s);
    if (!s || isNaN(d)) return null;
    return {
      day: String(d.getDate()).padStart(2, '0'),
      month: d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''),
      weekday: d.toLocaleDateString('pt-BR', { weekday: 'long' }),
      time: d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    };
  },
  fmtStamp: (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }),
  fmtMonth: (d) => new Date(d).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' }).replace('.', ''),
  textOn: (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150 ? '#2a1d14' : '#fffaf0';
  },
  initials: (n) => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase(),
  avatarColor: (n) => { let h = 0; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) % 360; return `hsl(${h} 32% 38%)`; },
  mapSrc: (q) => `https://www.google.com/maps?q=${encodeURIComponent(q)}&output=embed`,
  plural: (n, a, b) => `${n} ${n === 1 ? a : b}`
});

/* ---------- Autenticação ---------- */

app.get('/register', (req, res) => res.render('register', { error: null, form: {} }));

app.post('/register', wrap(async (req, res) => {
  const { name, email, password } = req.body;
  const form = { name, email };
  if (!name || !name.trim() || !email || !email.trim() || !password || password.length < 6) {
    return res.status(400).render('register', { error: 'Preencha todos os campos. A senha precisa ter pelo menos 6 caracteres.', form });
  }
  const mail = email.trim().toLowerCase();
  if (await get('SELECT id FROM users WHERE email = $1', [mail])) {
    return res.status(400).render('register', { error: 'Este e-mail já tem cadastro. Tente entrar.', form });
  }
  await run('INSERT INTO users (name, email, password) VALUES ($1, $2, $3)',
    [name.trim().slice(0, 80), mail, await bcrypt.hash(password, 10)]);
  res.redirect('/login?registered=1');
}));

app.get('/login', (req, res) => {
  const next = safeNext(req.query.next);
  if (next) req.session.returnTo = next;
  res.render('login', { error: null, info: req.query.registered ? 'Conta criada. Entre para participar.' : null });
});

app.post('/login', wrap(async (req, res, next) => {
  const { email, password } = req.body;
  const u = email ? await get(`SELECT id, name, password, role FROM users WHERE email = $1`, [email.trim().toLowerCase()]) : null;
  if (!u || !(await bcrypt.compare(password || '', u.password))) {
    return res.status(401).render('login', { error: 'E-mail ou senha incorretos.', info: null });
  }
  const dest = safeNext(req.session.returnTo) || '/';
  req.session.regenerate((err) => {
    if (err) return next(err);
    Object.assign(req.session, { userId: u.id, userName: u.name, userRole: u.role });
    res.redirect(dest);
  });
}));

app.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

/* ---------- Início ---------- */

app.get('/', wrap(async (req, res) => {
  const q = (req.query.q || '').trim().replace(/[%_\\]/g, '').slice(0, 60);
  const genre = (req.query.genero || '').trim();
  const now = nowBR();
  const [stats, upcoming, clubs, genres, recent] = await Promise.all([
    get(`SELECT (SELECT COUNT(*) FROM clubs) AS clubs, (SELECT COUNT(*) FROM users) AS readers,
      (SELECT COUNT(*) FROM checkpoints WHERE meeting_date >= $1) AS meetings,
      (SELECT COUNT(*) FROM comments) AS posts`, [now]),
    all(`SELECT k.id, k.chapter_label, k.meeting_date, c.name AS club_name,
      (SELECT COUNT(*) FROM rsvps r WHERE r.checkpoint_id = k.id AND r.status = 'going') AS going
      FROM checkpoints k JOIN clubs c ON c.id = k.club_id
      WHERE k.meeting_date >= $1 ORDER BY k.meeting_date LIMIT 4`, [now]),
    all(`SELECT ${CLUB_COLS},
      (SELECT COUNT(*) FROM members m WHERE m.club_id = c.id) AS members,
      (SELECT COUNT(*) FROM checkpoints k WHERE k.club_id = c.id) AS checkpoints
      FROM clubs c
      WHERE ($1 = '' OR norm(c.name) LIKE '%' || norm($1) || '%' OR norm(c.book_title) LIKE '%' || norm($1) || '%'
             OR norm(c.book_author) LIKE '%' || norm($1) || '%')
        AND ($2 = '' OR c.genre = $2)
      ORDER BY c.id`, [q, genre]),
    all('SELECT DISTINCT genre FROM clubs ORDER BY genre'),
    all(`SELECT m.id, m.content, m.created_at, m.checkpoint_id, u.id AS author_id, u.name AS author,
      (u.avatar IS NOT NULL) AS has_avatar, c.name AS club_name, k.chapter_label
      FROM comments m JOIN users u ON u.id = m.user_id JOIN checkpoints k ON k.id = m.checkpoint_id
      JOIN clubs c ON c.id = k.club_id ORDER BY m.id DESC LIMIT 5`)
  ]);
  res.render('index', { stats, upcoming, clubs, genres, recent, q, genre });
}));

/* ---------- Clubes ---------- */

const clubFields = (b) => {
  const name = (b.name || '').trim().slice(0, 80);
  const title = (b.book_title || '').trim().slice(0, 120);
  const author = (b.book_author || '').trim().slice(0, 120);
  if (!name || !title || !author) return null;
  const color = /^#[0-9a-f]{6}$/i.test(b.cover_color || '') ? b.cover_color : COVER_COLORS[0];
  return [name, title, author, (b.genre || '').trim().slice(0, 40) || 'Outros',
    (b.description || '').trim().slice(0, 500), color];
};

app.post('/clubs', requireAdmin, image('cover'), wrap(async (req, res) => {
  const f = clubFields(req.body);
  if (req.uploadError || !f) {
    flash(req, 'err', req.uploadError ? IMG_ERROR : 'Informe o nome do clube, o livro e o autor.');
    return res.redirect('/admin#novo');
  }
  const file = req.file;
  const club = await get(`INSERT INTO clubs (name, book_title, book_author, genre, description, cover_color, cover, cover_mime)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [...f, file ? file.buffer : null, file ? file.mimetype : null]);
  flash(req, 'ok', 'Clube criado.');
  res.redirect(`/clubs/${club.id}`);
}));

app.get('/clubs/:id', wrap(async (req, res) => {
  const id = req.params.id;
  const club = await get(`SELECT ${CLUB_COLS} FROM clubs c WHERE c.id = $1`, [id]);
  if (!club) return notFound(res, 'Clube não encontrado.');
  const checkpoints = await all(`SELECT k.*,
    (SELECT COUNT(*) FROM comments m WHERE m.checkpoint_id = k.id) AS comments,
    (SELECT COUNT(*) FROM rsvps r WHERE r.checkpoint_id = k.id AND r.status = 'going') AS going,
    (SELECT MAX(m.created_at) FROM comments m WHERE m.checkpoint_id = k.id) AS last_activity
    FROM checkpoints k WHERE k.club_id = $1 ORDER BY k.id`, [id]);
  const members = await all(`SELECT u.id, u.name, (u.avatar IS NOT NULL) AS has_avatar
    FROM members m JOIN users u ON u.id = m.user_id WHERE m.club_id = $1 ORDER BY m.joined_at LIMIT 24`, [id]);
  const count = await get('SELECT COUNT(*) AS n FROM members WHERE club_id = $1', [id]);
  const joined = req.session.userId
    ? !!(await get('SELECT 1 FROM members WHERE club_id = $1 AND user_id = $2', [id, req.session.userId])) : false;
  res.render('club', { club, checkpoints, members, memberCount: count.n, joined });
}));

app.post('/clubs/:id/edit', requireAdmin, image('cover'), wrap(async (req, res) => {
  const id = req.params.id;
  const f = clubFields(req.body);
  if (req.uploadError || !f) {
    flash(req, 'err', req.uploadError ? IMG_ERROR : 'Informe o nome do clube, o livro e o autor.');
    return res.redirect(`/clubs/${id}`);
  }
  await run(`UPDATE clubs SET name = $1, book_title = $2, book_author = $3, genre = $4, description = $5,
    cover_color = $6 WHERE id = $7`, [...f, id]);
  if (req.file) await run('UPDATE clubs SET cover = $1, cover_mime = $2 WHERE id = $3', [req.file.buffer, req.file.mimetype, id]);
  else if (req.body.remove_cover) await run('UPDATE clubs SET cover = NULL, cover_mime = NULL WHERE id = $1', [id]);
  flash(req, 'ok', 'Clube atualizado.');
  res.redirect(`/clubs/${id}`);
}));

app.post('/clubs/:id/delete', requireAdmin, wrap(async (req, res) => {
  await run('DELETE FROM clubs WHERE id = $1', [req.params.id]);
  flash(req, 'ok', 'Clube excluído.');
  res.redirect('/admin');
}));

app.post('/clubs/:id/join', requireLogin, wrap(async (req, res) => {
  await autoJoin(req.params.id, req.session.userId);
  res.redirect(`/clubs/${req.params.id}`);
}));

app.post('/clubs/:id/leave', requireLogin, wrap(async (req, res) => {
  await run('DELETE FROM members WHERE club_id = $1 AND user_id = $2', [req.params.id, req.session.userId]);
  res.redirect(`/clubs/${req.params.id}`);
}));

app.post('/clubs/:id/checkpoints', requireAdmin, wrap(async (req, res) => {
  const { chapter_label, meeting_date, location } = req.body;
  if (chapter_label && chapter_label.trim()) {
    const date = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(meeting_date || '') ? meeting_date : null;
    await run('INSERT INTO checkpoints (club_id, chapter_label, meeting_date, location) VALUES ($1, $2, $3, $4)',
      [req.params.id, chapter_label.trim().slice(0, 80), date, (location || '').trim().slice(0, 200) || DEFAULT_LOCATION]);
  }
  res.redirect(`/clubs/${req.params.id}`);
}));

/* ---------- Imagens ---------- */

const serveImage = (table, col) => wrap(async (req, res) => {
  const row = await get(`SELECT ${col} AS img, ${col}_mime AS mime FROM ${table} WHERE id = $1`, [req.params.id]);
  if (!row || !row.img) return res.status(404).end();
  res.set({ 'Content-Type': row.mime, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  res.send(row.img);
});
app.get('/img/club/:id', serveImage('clubs', 'cover'));
app.get('/img/user/:id', serveImage('users', 'avatar'));

/* ---------- Checkpoints: encontro presencial + conversa ---------- */

const CP_SQL = `SELECT k.*, c.name AS club_name, c.book_title FROM checkpoints k JOIN clubs c ON c.id = k.club_id WHERE k.id = $1`;

app.get('/checkpoints/:id', wrap(async (req, res) => {
  const cp = await get(CP_SQL, [req.params.id]);
  if (!cp) return notFound(res, 'Checkpoint não encontrado.');
  const uid = req.session.userId || 0;
  const rows = await all(`SELECT m.id, m.parent_id, m.content, m.edited, m.created_at,
    u.id AS author_id, u.name AS author, u.role, u.created_at AS author_since, (u.avatar IS NOT NULL) AS has_avatar,
    (SELECT COUNT(*) FROM comments x WHERE x.user_id = u.id) AS author_posts,
    (SELECT COUNT(*) FROM likes l WHERE l.comment_id = m.id) AS likes,
    EXISTS (SELECT 1 FROM likes l WHERE l.comment_id = m.id AND l.user_id = $2) AS liked
    FROM comments m JOIN users u ON u.id = m.user_id WHERE m.checkpoint_id = $1 ORDER BY m.id`, [cp.id, uid]);
  const replies = {};
  const tops = [];
  rows.forEach((r) => (r.parent_id ? (replies[r.parent_id] = replies[r.parent_id] || []).push(r) : tops.push(r)));
  const ordem = ['antigos', 'recentes', 'curtidas'].includes(req.query.ordem) ? req.query.ordem : 'antigos';
  if (ordem === 'recentes') tops.reverse();
  if (ordem === 'curtidas') tops.sort((a, b) => b.likes - a.likes || a.id - b.id);

  const rsvps = await all(`SELECT r.status, u.id, u.name, (u.avatar IS NOT NULL) AS has_avatar
    FROM rsvps r JOIN users u ON u.id = r.user_id WHERE r.checkpoint_id = $1 ORDER BY u.name`, [cp.id]);
  const mine = (rsvps.find((r) => r.id === uid) || {}).status || null;
  res.render('checkpoint', {
    cp, tops, replies, ordem, total: rows.length, mine,
    going: rsvps.filter((r) => r.status === 'going'), maybe: rsvps.filter((r) => r.status === 'maybe')
  });
}));

app.post('/checkpoints/:id/delete', requireAdmin, wrap(async (req, res) => {
  const cp = await get('SELECT club_id FROM checkpoints WHERE id = $1', [req.params.id]);
  if (cp) await run('DELETE FROM checkpoints WHERE id = $1', [req.params.id]);
  res.redirect(cp ? `/clubs/${cp.club_id}` : '/');
}));

app.post('/checkpoints/:id/recap', requireAdmin, wrap(async (req, res) => {
  await run('UPDATE checkpoints SET recap = $1 WHERE id = $2', [(req.body.recap || '').trim().slice(0, 1500) || null, req.params.id]);
  res.redirect(`/checkpoints/${req.params.id}`);
}));

app.post('/checkpoints/:id/rsvp', requireLogin, wrap(async (req, res) => {
  const cp = await get('SELECT id, club_id FROM checkpoints WHERE id = $1', [req.params.id]);
  if (!cp) return notFound(res);
  if (['going', 'maybe', 'no'].includes(req.body.status)) {
    await run(`INSERT INTO rsvps (checkpoint_id, user_id, status) VALUES ($1, $2, $3)
      ON CONFLICT (checkpoint_id, user_id) DO UPDATE SET status = EXCLUDED.status`, [cp.id, req.session.userId, req.body.status]);
    await autoJoin(cp.club_id, req.session.userId);
  }
  res.redirect(`/checkpoints/${cp.id}`);
}));

// Adicionar à agenda (.ics)
app.get('/checkpoints/:id/agenda.ics', wrap(async (req, res) => {
  const cp = await get(CP_SQL, [req.params.id]);
  if (!cp || !cp.meeting_date) return notFound(res);
  const compact = (s) => s.replace(/[-:]/g, '').replace(/\.\d+/, '');
  const end = new Date(cp.meeting_date + ':00Z');
  end.setUTCHours(end.getUTCHours() + 2);
  const esc = (s) => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Clube de Leitura//PT', 'BEGIN:VEVENT',
    `UID:checkpoint-${cp.id}@clube-leitura`,
    `DTSTAMP:${compact(new Date().toISOString())}`,
    `DTSTART:${compact(cp.meeting_date)}00`,
    `DTEND:${compact(end.toISOString().slice(0, 19))}`,
    `SUMMARY:${esc(`${cp.club_name}: ${cp.chapter_label}`)}`,
    `DESCRIPTION:${esc(`Encontro do clube de leitura sobre ${cp.book_title}`)}`,
    `LOCATION:${esc(cp.location || DEFAULT_LOCATION)}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="encontro.ics"' });
  res.send(ics);
}));

/* ---------- Comentários: responder, curtir, editar, excluir ---------- */

app.post('/checkpoints/:id/comments', requireLogin, wrap(async (req, res) => {
  const cp = await get('SELECT id, club_id FROM checkpoints WHERE id = $1', [req.params.id]);
  if (!cp) return notFound(res);
  let content = (req.body.content || '').trim().slice(0, 1500);
  if (!content) return res.redirect(`/checkpoints/${cp.id}#conversa`);
  let parent = null;
  if (/^\d{1,9}$/.test(req.body.parent_id || '')) {
    const p = await get(`SELECT m.id, m.parent_id, u.name FROM comments m JOIN users u ON u.id = m.user_id
      WHERE m.id = $1 AND m.checkpoint_id = $2`, [req.body.parent_id, cp.id]);
    if (p) {
      parent = p.parent_id || p.id; // a conversa tem dois níveis: respostas a respostas ficam no mesmo bloco
      if (p.parent_id) content = `@${p.name} ${content}`;
    }
  }
  const m = await get(`INSERT INTO comments (checkpoint_id, user_id, parent_id, content) VALUES ($1, $2, $3, $4) RETURNING id`,
    [cp.id, req.session.userId, parent, content]);
  await autoJoin(cp.club_id, req.session.userId);
  res.redirect(`/checkpoints/${cp.id}#c${m.id}`);
}));

app.post('/comments/:id/like', requireLogin, wrap(async (req, res) => {
  const id = req.params.id;
  const m = await get('SELECT checkpoint_id FROM comments WHERE id = $1', [id]);
  if (!m) return notFound(res);
  const del = await run('DELETE FROM likes WHERE comment_id = $1 AND user_id = $2', [id, req.session.userId]);
  if (!del.rowCount) await run('INSERT INTO likes (comment_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, req.session.userId]);
  res.redirect(`/checkpoints/${m.checkpoint_id}#c${id}`);
}));

app.post('/comments/:id/edit', requireLogin, wrap(async (req, res) => {
  const content = (req.body.content || '').trim().slice(0, 1500);
  const m = content
    ? await get('UPDATE comments SET content = $1, edited = 1 WHERE id = $2 AND user_id = $3 RETURNING checkpoint_id',
      [content, req.params.id, req.session.userId])
    : await get('SELECT checkpoint_id FROM comments WHERE id = $1', [req.params.id]);
  if (!m) return notFound(res);
  res.redirect(`/checkpoints/${m.checkpoint_id}#c${req.params.id}`);
}));

app.post('/comments/:id/delete', requireLogin, wrap(async (req, res) => {
  const m = await get('SELECT checkpoint_id, user_id FROM comments WHERE id = $1', [req.params.id]);
  if (!m) return notFound(res);
  if (m.user_id === req.session.userId || req.session.userRole === 'admin') {
    await run('DELETE FROM comments WHERE id = $1', [req.params.id]);
  }
  res.redirect(`/checkpoints/${m.checkpoint_id}#conversa`);
}));

/* ---------- Perfil ---------- */

app.get('/perfil', requireLogin, (req, res) => res.redirect(`/usuarios/${req.session.userId}`));

app.get('/usuarios/:id', wrap(async (req, res) => {
  const p = await get(`SELECT id, name, bio, role, created_at, (avatar IS NOT NULL) AS has_avatar FROM users WHERE id = $1`, [req.params.id]);
  if (!p) return notFound(res, 'Usuário não encontrado.');
  const clubs = await all(`SELECT ${CLUB_COLS} FROM members m JOIN clubs c ON c.id = m.club_id
    WHERE m.user_id = $1 ORDER BY m.joined_at`, [p.id]);
  const posts = await all(`SELECT m.id, m.content, m.created_at, m.checkpoint_id, k.chapter_label, c.name AS club_name,
    (SELECT COUNT(*) FROM likes l WHERE l.comment_id = m.id) AS likes
    FROM comments m JOIN checkpoints k ON k.id = m.checkpoint_id JOIN clubs c ON c.id = k.club_id
    WHERE m.user_id = $1 ORDER BY m.id DESC LIMIT 10`, [p.id]);
  const total = await get('SELECT COUNT(*) AS n FROM comments WHERE user_id = $1', [p.id]);
  res.render('perfil', { p, clubs, posts, postCount: total.n, own: req.session.userId === p.id });
}));

app.post('/perfil', requireLogin, image('avatar'), wrap(async (req, res) => {
  const uid = req.session.userId;
  const name = (req.body.name || '').trim().slice(0, 80);
  if (req.uploadError || !name) {
    flash(req, 'err', req.uploadError ? IMG_ERROR : 'O nome não pode ficar vazio.');
    return res.redirect(`/usuarios/${uid}`);
  }
  await run('UPDATE users SET name = $1, bio = $2 WHERE id = $3', [name, (req.body.bio || '').trim().slice(0, 300), uid]);
  if (req.file) await run('UPDATE users SET avatar = $1, avatar_mime = $2 WHERE id = $3', [req.file.buffer, req.file.mimetype, uid]);
  else if (req.body.remove_avatar) await run('UPDATE users SET avatar = NULL, avatar_mime = NULL WHERE id = $1', [uid]);
  flash(req, 'ok', 'Perfil atualizado.');
  res.redirect(`/usuarios/${uid}`);
}));

/* ---------- Painel do administrador ---------- */

app.get('/admin', requireAdmin, wrap(async (req, res) => {
  const [clubs, users, comments] = await Promise.all([
    all(`SELECT c.id, c.name, c.book_title, c.genre,
      (SELECT COUNT(*) FROM members m WHERE m.club_id = c.id) AS members,
      (SELECT COUNT(*) FROM checkpoints k WHERE k.club_id = c.id) AS checkpoints FROM clubs c ORDER BY c.id`),
    all('SELECT id, name, email, role, created_at FROM users ORDER BY id'),
    all(`SELECT m.id, m.content, m.checkpoint_id, m.created_at, u.name AS author, c.name AS club_name
      FROM comments m JOIN users u ON u.id = m.user_id JOIN checkpoints k ON k.id = m.checkpoint_id
      JOIN clubs c ON c.id = k.club_id ORDER BY m.id DESC LIMIT 10`)
  ]);
  res.render('admin', { clubs, users, comments });
}));

app.post('/admin/users/:id/role', requireAdmin, wrap(async (req, res) => {
  if (Number(req.params.id) !== req.session.userId && ['user', 'admin'].includes(req.body.role)) {
    await run('UPDATE users SET role = $1 WHERE id = $2', [req.body.role, req.params.id]);
  }
  res.redirect('/admin#usuarios');
}));

/* ---------- Erros e inicialização ---------- */

app.use((req, res) => notFound(res));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('erro', { message: 'Algo deu errado. Tente novamente em instantes.' });
});

const PORT = process.env.PORT || 3000;
init().then(seed)
  .then(() => app.listen(PORT, () => console.log(`Rodando na porta ${PORT}`)))
  .catch((err) => { console.error(err); process.exit(1); });
