import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { ROOT_DIR, PORT, HOST, SESSION_TTL_SECONDS } from './config.mjs';
import { openDb, publicMember } from './db.mjs';
import { buildCabinet } from './access.mjs';
import { getBenefits } from './benefits.mjs';
import { recommend } from './recommendations.mjs';
import { ApiError, saveLook, listLooks, getLook, normalizeLookInput } from './looks.mjs';

const db = openDb();
const HTML_FILE = resolve(ROOT_DIR, '三屏交互草图.html');

const APP_ROUTES = new Set(['/', '/index.html', '/app.html', '/三屏交互草图.html']);

function parseCookies(header = '') {
  const cookies = new Map();
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    cookies.set(part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim()));
  }
  return cookies;
}

function sessionToken(req) {
  return parseCookies(req.headers.cookie).get('makeup_session') || '';
}

function currentMemberRow(req) {
  const token = sessionToken(req);
  if (!token) return null;
  const row = db.prepare(`
    SELECT s.created_at AS session_created_at, m.* FROM sessions s JOIN members m ON m.id = s.member_id
    WHERE s.token = ?
  `).get(token);
  if (!row) return null;
  if (Date.now() - Date.parse(row.session_created_at) > SESSION_TTL_SECONDS * 1000) return null;
  return row;
}

function requireMember(req) {
  const member = currentMemberRow(req);
  if (!member) {
    throw new ApiError(401, 'NO_SESSION', '还没有选择演示会员，请先调用 POST /api/demo-session。');
  }
  return member;
}

function json(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function errorJson(res, error) {
  if (error instanceof ApiError) {
    json(res, error.status, { error: { code: error.code, message: error.message, ...error.extra } });
    return;
  }
  console.error('[api] unhandled error:', error);
  json(res, 500, { error: { code: 'INTERNAL_ERROR', message: '服务器内部错误，请查看服务端日志。' } });
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new ApiError(413, 'BODY_TOO_LARGE', '请求体不能超过 1MB。');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, 'INVALID_JSON', '请求体不是合法的 JSON。');
  }
}

function serveStatic(req, res, pathname) {
  if (!APP_ROUTES.has(decodeURIComponent(pathname))) {
    json(res, 404, { error: { code: 'NOT_FOUND', message: '页面不存在。' } });
    return;
  }

  let stat;
  try {
    stat = statSync(HTML_FILE);
  } catch {
    json(res, 404, { error: { code: 'NOT_FOUND', message: '文件不存在。' } });
    return;
  }
  if (!stat.isFile()) {
    json(res, 404, { error: { code: 'NOT_FOUND', message: '文件不存在。' } });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(HTML_FILE).pipe(res);
}

async function handleApi(req, res, pathname) {
  // 健康检查
  if (req.method === 'GET' && pathname === '/api/health') {
    json(res, 200, { ok: true, catalogVersion: 'demo-1', now: new Date().toISOString() });
    return;
  }

  // 选择演示会员
  if (req.method === 'POST' && pathname === '/api/demo-session') {
    const body = await readJson(req);
    const memberId = typeof body.memberId === 'string' ? body.memberId.trim() : '';
    const member = db.prepare('SELECT * FROM members WHERE id = ?').get(memberId);
    if (!member) {
      throw new ApiError(400, 'UNKNOWN_MEMBER', `未知演示会员：${memberId || '(空)'}。可用：demo-a、demo-b、demo-c。`);
    }
    let token = sessionToken(req);
    let existing = token ? currentMemberRow(req) : null;
    if (!existing || existing.id !== member.id) {
      token = randomBytes(24).toString('hex');
      db.prepare('INSERT INTO sessions (token, member_id, created_at) VALUES (?, ?, ?)')
        .run(token, member.id, new Date().toISOString());
    }
    json(res, 200, { member: publicMember(member) }, {
      'Set-Cookie': `makeup_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`,
    });
    return;
  }

  // 当前会话
  if (req.method === 'GET' && pathname === '/api/session') {
    const member = requireMember(req);
    json(res, 200, { member: publicMember(member) });
    return;
  }

  // 柜台目录与锁定状态
  if (req.method === 'GET' && pathname === '/api/cabinet') {
    const member = requireMember(req);
    json(res, 200, buildCabinet(db, member));
    return;
  }

  // 规则推荐（REQ-005 的后端合同，前端可联调）
  if (req.method === 'POST' && pathname === '/api/recommendations') {
    const member = requireMember(req);
    const body = await readJson(req);
    json(res, 200, recommend(db, member, body));
    return;
  }

  // 保存妆容
  if (req.method === 'POST' && pathname === '/api/looks') {
    const member = requireMember(req);
    const body = await readJson(req);
    const input = normalizeLookInput(body);
    const result = saveLook(db, member, input);
    json(res, 200, { ...result, preferenceEvents: countEvents(member.id) });
    return;
  }

  // 历史妆容列表
  if (req.method === 'GET' && pathname === '/api/looks') {
    const member = requireMember(req);
    json(res, 200, { looks: listLooks(db, member.id) });
    return;
  }

  // 单个妆容
  if (req.method === 'GET' && pathname.startsWith('/api/looks/')) {
    const member = requireMember(req);
    const lookId = decodeURIComponent(pathname.slice('/api/looks/'.length));
    const look = getLook(db, member.id, lookId);
    if (!look) throw new ApiError(404, 'LOOK_NOT_FOUND', '没有找到这份妆容，或它属于其他会员。');
    json(res, 200, { look });
    return;
  }

  // 生日权益
  if (req.method === 'GET' && pathname === '/api/benefits') {
    const member = requireMember(req);
    json(res, 200, getBenefits(member));
    return;
  }

  throw new ApiError(404, 'UNKNOWN_API', `没有这个接口：${req.method} ${pathname}`);
}

function countEvents(memberId) {
  return db.prepare('SELECT COUNT(*) AS n FROM preference_events WHERE member_id = ?').get(memberId).n;
}

const server = createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url.pathname);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url.pathname);
    } else {
      json(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: '静态资源只支持 GET/HEAD。' } });
    }
  } catch (error) {
    errorJson(res, error);
  } finally {
    const ms = Date.now() - started;
    console.log(`${req.method} ${url.pathname} ${res.statusCode} ${ms}ms`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`妆容日记演示服务已启动：http://${HOST}:${PORT}`);
  console.log(`数据库：${db.prepare('PRAGMA database_list').get().file}`);
  console.log('演示会员：demo-a（A：两款眼影盘、腮红及 701/703）、demo-b（B：仅702）、demo-c（空柜/缺生日）');
});

function shutdown() {
  console.log('\n正在关闭服务…');
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
