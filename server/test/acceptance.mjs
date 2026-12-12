#!/usr/bin/env node
/**
 * 7 号（订单/保存/验收）自动验收脚本。
 * 启动一个临时服务实例（独立端口 + 独立数据库），按 PRD 的 A/B/空柜用例逐项断言。
 *
 * 用法：node server/test/acceptance.mjs
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { getBenefits } from '../benefits.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const serverEntry = resolve(repoRoot, 'server', 'index.mjs');
const tmpDir = mkdtempSync(resolve(tmpdir(), 'makeup-acceptance-'));
const dbPath = resolve(tmpDir, 'acceptance.sqlite');
const PORT = Number(process.env.ACCEPTANCE_PORT || 8799);
const base = `http://127.0.0.1:${PORT}`;
const ASSET_VERSION = 'tripo-avatar-v1';

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  const ok = Boolean(condition);
  if (ok) {
    passed += 1;
    console.log(`✔ ${name}`);
  } else {
    failed += 1;
    console.log(`✘ ${name}${detail ? ` — ${detail}` : ''}`);
  }
  return ok;
}

async function call(method, path, { body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  const setCookie = response.headers.getSetCookie?.()[0] || response.headers.get('set-cookie') || '';
  return { status: response.status, data, setCookie };
}

async function login(memberId) {
  const result = await call('POST', '/api/demo-session', { body: { memberId } });
  check(`切换 ${memberId} 返回 200`, result.status === 200, `status=${result.status}`);
  check(`切换 ${memberId} 返回会员信息`, result.data?.member?.id === memberId, JSON.stringify(result.data?.member));
  return result.setCookie.split(';')[0];
}

function shadeOf(cabinet, shadeId) {
  return cabinet?.shades?.find((shade) => shade.shadeId === shadeId);
}

function productOf(cabinet, productId) {
  return cabinet?.products?.find((product) => product.productId === productId);
}

const serverLogs = [];
const child = spawn(process.execPath, [serverEntry], {
  cwd: repoRoot,
  env: { ...process.env, MAKEUP_PORT: String(PORT), MAKEUP_DB_PATH: dbPath },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', (data) => serverLogs.push(String(data)));
child.stderr.on('data', (data) => serverLogs.push(String(data)));

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return true;
    } catch {
      // not ready yet
    }
    await sleep(200);
  }
  return false;
}

try {
  const ready = await waitForServer();
  if (!ready) {
    console.error('服务没有在 12 秒内启动。服务端日志：');
    console.error(serverLogs.join(''));
    process.exit(1);
  }

  // ---------- 健康检查 ----------
  const health = await call('GET', '/api/health');
  check('健康检查 200', health.status === 200 && health.data?.ok === true);

  // ---------- 会员 A ----------
  const cookieA = await login('demo-a');
  const cabinetA = await call('GET', '/api/cabinet', { cookie: cookieA });
  check('A 读取柜台 200', cabinetA.status === 200, `status=${cabinetA.status}`);
  check('A 的赤狐整盘已解锁', productOf(cabinetA.data, 'red-fox')?.unlocked === true);
  for (const id of ['fur', 'tail', 'lip701', 'lip703']) {
    check(`A 的 ${id} 已解锁`, shadeOf(cabinetA.data, id)?.locked === false);
  }
  check('A 的 702 锁定（订单已取消）', shadeOf(cabinetA.data, 'lip702')?.locked === true && shadeOf(cabinetA.data, 'lip702')?.unlockState === 'cancelled');
  check('A 的柜台版本为 demo-1', cabinetA.data?.catalogVersion === 'demo-1');

  // ---------- 会员 B ----------
  const cookieB = await login('demo-b');
  const cabinetB = await call('GET', '/api/cabinet', { cookie: cookieB });
  check('B 读取柜台 200', cabinetB.status === 200);
  check('B 的赤狐整盘锁定（已全退）', productOf(cabinetB.data, 'red-fox')?.unlocked === false && shadeOf(cabinetB.data, 'fur')?.unlockState === 'refunded');
  check('B 的 701 锁定（待付款）', shadeOf(cabinetB.data, 'lip701')?.locked === true && shadeOf(cabinetB.data, 'lip701')?.unlockState === 'pending');
  check('B 的 702 已解锁', shadeOf(cabinetB.data, 'lip702')?.locked === false);
  check('B 的 703 未购买锁定', shadeOf(cabinetB.data, 'lip703')?.locked === true);

  // ---------- 空柜会员 C ----------
  const cookieC = await login('demo-c');
  const cabinetC = await call('GET', '/api/cabinet', { cookie: cookieC });
  check('C 柜台全部锁定', cabinetC.data?.summary?.unlockedShadeIds?.length === 0);
  const benefitsC = await call('GET', '/api/benefits', { cookie: cookieC });
  check('C 生日信息缺失', benefitsC.data?.status === 'missing_info');

  // ---------- 权益 ----------
  const benefitsA = await call('GET', '/api/benefits', { cookie: cookieA });
  const month = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Shanghai', month: 'numeric' }).format(new Date()));
  check('A 生日月的 API 资格', benefitsA.data?.eligible === (month === 12));
  check('生日权益接口返回消费、门槛、示例运费和次数', benefitsA.data?.demoTerms?.minSpend === 1000 && benefitsA.data?.demoTerms?.spend === 1280 && benefitsA.data?.demoTerms?.shippingFee === 12 && benefitsA.data?.demoTerms?.maxClaims === 1);
  const benefitsB = await call('GET', '/api/benefits', { cookie: cookieB });
  check('B 生日权益不符合（6-15）', benefitsB.data?.status === 'not_eligible' && benefitsB.data?.eligible === false);
  const birthdayMember = { id: 'demo-a', birthday_month: 12, birthday_day: 20, member_code: 'PD-A-1200' };
  const earlyBirthdayMonth = getBenefits(birthdayMember, new Date('2026-11-30T16:00:00Z'));
  check('生日月首日符合门槛并可预览配色', earlyBirthdayMonth.eligible && earlyBirthdayMonth.preview?.length === 2 && Boolean(earlyBirthdayMonth.claim?.instructions));
  check('跨出生日月停止显示符合资格', !getBenefits(birthdayMember, new Date('2026-12-31T16:00:00Z')).eligible);
  const belowSpend = getBenefits({ ...birthdayMember, id: 'demo-b' }, new Date('2026-12-12T08:00:00Z'));
  check('生日月消费未达门槛时说明金额差额', belowSpend.status === 'not_eligible' && belowSpend.reason.includes('¥570') && belowSpend.preview === null);

  // ---------- 推荐 ----------
  const recA = await call('POST', '/api/recommendations', { cookie: cookieA, body: { occasion: 'daily' } });
  check('A 日常推荐返回已解锁的眼影、口红和腮红', recA.status === 200 && recA.data?.eyesShadeId === 'fur' && recA.data?.lipsShadeId === 'lip701' && recA.data?.blushShadeId === 'peach' && recA.data?.reason.includes('已购柜台'));
  const recB = await call('POST', '/api/recommendations', { cookie: cookieB, body: { occasion: 'date' } });
  check('B 推荐自动落到唯一可用唇色 702', recB.status === 200 && recB.data?.eyesShadeId === null && recB.data?.lipsShadeId === 'lip702' && recB.data?.blushShadeId === null && recB.data?.reason.includes('702'));
  const recC = await call('POST', '/api/recommendations', { cookie: cookieC, body: { occasion: 'daily' } });
  check('C 空柜推荐返回 NO_UNLOCKED_SHADES', recC.status === 409 && recC.data?.error?.code === 'NO_UNLOCKED_SHADES');

  // ---------- A 保存 ----------
  const payloadA = {
    clientSaveId: 'test-a-1',
    assetVersion: ASSET_VERSION,
    profileId: 'round',
    eyesShadeId: 'fur',
    lipsShadeId: 'lip701',
    occasion: 'daily',
  };
  const savedA = await call('POST', '/api/looks', { cookie: cookieA, body: payloadA });
  check('A 保存有色妆容 200', savedA.status === 200 && Boolean(savedA.data?.look?.lookId), JSON.stringify(savedA.data));
  const lookAId = savedA.data?.look?.lookId;
  check('A 保存后偏好事件为 1', savedA.data?.preferenceEvents === 1);
  check('A 保存快照含两个商品', savedA.data?.look?.snapshot?.shades?.length === 2);

  const retryA = await call('POST', '/api/looks', { cookie: cookieA, body: payloadA });
  check('A 重复提交同一 clientSaveId 返回原 lookId', retryA.status === 200 && retryA.data?.look?.lookId === lookAId && retryA.data?.idempotent === true);
  check('A 重复提交没有新增偏好事件', retryA.data?.preferenceEvents === 1);

  const conflictA = await call('POST', '/api/looks', {
    cookie: cookieA,
    body: { ...payloadA, lipsShadeId: 'lip703' },
  });
  check('A 同一 ID 改内容返回 409 SAVE_ID_CONFLICT', conflictA.status === 409 && conflictA.data?.error?.code === 'SAVE_ID_CONFLICT');

  const unownedA = await call('POST', '/api/looks', {
    cookie: cookieA,
    body: { ...payloadA, clientSaveId: 'test-a-locked', lipsShadeId: 'lip702' },
  });
  check('A 保存锁定色号 702 返回 409 SHADE_NOT_OWNED', unownedA.status === 409 && unownedA.data?.error?.code === 'SHADE_NOT_OWNED' && unownedA.data?.error?.slot === 'lips');

  const unknownA = await call('POST', '/api/looks', {
    cookie: cookieA,
    body: { ...payloadA, clientSaveId: 'test-a-unknown', eyesShadeId: 'nope' },
  });
  check('未知色号返回 400 INVALID_SHADE', unknownA.status === 400 && unknownA.data?.error?.code === 'INVALID_SHADE');

  const mismatchA = await call('POST', '/api/looks', {
    cookie: cookieA,
    body: { ...payloadA, clientSaveId: 'test-a-mismatch', eyesShadeId: 'lip701' },
  });
  check('色号部位混用返回 400 SHADE_SLOT_MISMATCH', mismatchA.status === 400 && mismatchA.data?.error?.code === 'SHADE_SLOT_MISMATCH');

  // 空妆容：只写 Look，不写偏好事件
  const emptyA = await call('POST', '/api/looks', {
    cookie: cookieA,
    body: {
      clientSaveId: 'test-a-empty',
      assetVersion: ASSET_VERSION,
      profileId: 'oval',
      eyesShadeId: null,
      lipsShadeId: null,
    },
  });
  check('空妆容可以保存 200', emptyA.status === 200 && emptyA.data?.look?.snapshot?.empty === true);
  check('空妆容不新增偏好事件', emptyA.data?.preferenceEvents === 1);

  const listA = await call('GET', '/api/looks', { cookie: cookieA });
  check('A 历史记录 2 条（有色 + 空妆容）', listA.data?.looks?.length === 2);
  const oneA = await call('GET', `/api/looks/${lookAId}`, { cookie: cookieA });
  check('A 按 lookId 重开拿到快照', oneA.status === 200 && oneA.data?.look?.snapshot?.shades?.some((shade) => shade.shadeId === 'fur'));

  // ---------- B 保存与隔离 ----------
  const savedB = await call('POST', '/api/looks', {
    cookie: cookieB,
    body: {
      clientSaveId: 'test-b-1',
      assetVersion: ASSET_VERSION,
      profileId: 'oval',
      eyesShadeId: null,
      lipsShadeId: 'lip702',
      occasion: 'date',
    },
  });
  check('B 保存 702 妆容 200', savedB.status === 200 && Boolean(savedB.data?.look?.lookId));
  check('B 偏好事件为 1', savedB.data?.preferenceEvents === 1);
  const lookBId = savedB.data?.look?.lookId;

  const bUsesEyes = await call('POST', '/api/looks', {
    cookie: cookieB,
    body: {
      clientSaveId: 'test-b-eyes',
      assetVersion: ASSET_VERSION,
      profileId: 'round',
      eyesShadeId: 'fur',
      lipsShadeId: 'lip702',
    },
  });
  check('B 使用未解锁眼影返回 409', bUsesEyes.status === 409 && bUsesEyes.data?.error?.slot === 'eyes');

  const crossLook = await call('GET', `/api/looks/${lookBId}`, { cookie: cookieA });
  check('A 不能读取 B 的妆容（404）', crossLook.status === 404);

  const listB = await call('GET', '/api/looks', { cookie: cookieB });
  check('B 只能看到自己的 1 条记录', listB.data?.looks?.length === 1 && listB.data?.looks?.[0]?.lookId === lookBId);

  // ---------- 会话 ----------
  const noSession = await call('GET', '/api/cabinet');
  check('未选择会员时接口返回 401', noSession.status === 401 && noSession.data?.error?.code === 'NO_SESSION');

  // ---------- 四类选项 ----------
  check('A 已购柔棕眼影盘和双颊腮红盘', ['soft-brown', 'petal-blush'].every((id) => productOf(cabinetA.data, id)?.unlocked));
  check('两款柔棕眼影色和两款腮红色解锁', ['mist', 'cocoa', 'peach', 'rose'].every((id) => shadeOf(cabinetA.data, id)?.locked === false));
  check('B 两款新商品均显示购买后解锁', ['soft-brown', 'petal-blush'].every((id) => productOf(cabinetB.data, id)?.unlocked === false));
  check('旧保存请求默认原发型且腮红为空', oneA.data?.look?.hairStyleId === 'original' && oneA.data?.look?.blushShadeId === null);

  const extended = { ...payloadA, clientSaveId: 'test-a-studio', eyesShadeId: 'mist', blushShadeId: 'rose', hairStyleId: 'curled' };
  const studioLook = await call('POST', '/api/looks', { cookie: cookieA, body: extended });
  check('四类搭配可保存', studioLook.status === 200 && studioLook.data?.look?.snapshot?.shades?.length === 3);
  check('保存快照包含卷发和腮红', studioLook.data?.look?.snapshot?.hairStyleId === 'curled' && studioLook.data?.look?.snapshot?.shades?.some((shade) => shade.productId === 'petal-blush' && shade.shadeId === 'rose'));

  const reopened = await call('GET', `/api/looks/${studioLook.data?.look?.lookId}`, { cookie: cookieA });
  check('历史妆容重开保留柔棕眼影、腮红和卷发', reopened.data?.look?.eyesShadeId === 'mist' && reopened.data?.look?.blushShadeId === 'rose' && reopened.data?.look?.hairStyleId === 'curled');
  const repeated = await call('POST', '/api/looks', { cookie: cookieA, body: extended });
  check('腮红和卷发相同的请求仍幂等', repeated.data?.idempotent === true && repeated.data?.look?.lookId === studioLook.data?.look?.lookId);
  const hairConflict = await call('POST', '/api/looks', { cookie: cookieA, body: { ...extended, hairStyleId: 'original' } });
  check('同一保存编号更换发型返回 409', hairConflict.status === 409 && hairConflict.data?.error?.code === 'SAVE_ID_CONFLICT');
  const invalidHair = await call('POST', '/api/looks', { cookie: cookieA, body: { ...extended, hairStyleId: 'invalid' } });
  check('未知发型返回 400', invalidHair.status === 400 && invalidHair.data?.error?.code === 'INVALID_HAIR_STYLE');
  const lockedBlush = await call('POST', '/api/looks', {
    cookie: cookieB,
    body: { ...extended, eyesShadeId: null, lipsShadeId: 'lip702' },
  });
  check('B 不能保存未购腮红', lockedBlush.status === 409 && lockedBlush.data?.error?.code === 'SHADE_NOT_OWNED' && lockedBlush.data?.error?.slot === 'blush');

  const personalized = await call('POST', '/api/recommendations', { cookie: cookieA, body: { occasion: 'daily' } });
  check('同场景参考最新保存的已购眼影和腮红', personalized.data?.eyesShadeId === 'mist' && personalized.data?.blushShadeId === 'rose' && personalized.data?.reason.includes('最近保存'));
  const anotherOccasion = await call('POST', '/api/recommendations', { cookie: cookieA, body: { occasion: 'party' } });
  check('独立场景使用自己的柜台规则', anotherOccasion.data?.eyesShadeId === 'cocoa' && !anotherOccasion.data?.reason.includes('最近保存'));
  const ownRecommendation = await call('POST', '/api/recommendations', { cookie: cookieB, body: { occasion: 'daily' } });
  check('不同会员的历史偏好隔离', ownRecommendation.data?.eyesShadeId === null && ownRecommendation.data?.blushShadeId === null && ownRecommendation.data?.lipsShadeId === 'lip702');

  const db = new DatabaseSync(dbPath);
  db.prepare('UPDATE orders SET refunded_quantity = quantity WHERE member_id = ? AND purchase_key = ?').run('demo-a', 'PD-DEMO-PETAL-BLUSH');
  db.close();
  const refundedRecommendation = await call('POST', '/api/recommendations', { cookie: cookieA, body: { occasion: 'daily' } });
  check('退款后的历史腮红从推荐中排除', refundedRecommendation.data?.eyesShadeId === 'mist' && refundedRecommendation.data?.blushShadeId === null);
  const refundedLook = await call('GET', `/api/looks/${studioLook.data?.look?.lookId}`, { cookie: cookieA });
  check('退款后历史妆容仍可查看所保存的腮红', refundedLook.data?.look?.blushShadeId === 'rose');

  console.log(`\n验收结果：${passed} 通过 / ${failed} 失败（共 ${passed + failed} 项）`);
} catch (error) {
  failed += 1;
  console.error('验收脚本异常：', error);
} finally {
  child.kill('SIGTERM');
  await sleep(300);
  if (!child.killed) child.kill('SIGKILL');
  rmSync(tmpDir, { recursive: true, force: true });
  if (failed > 0) {
    console.error('\n服务端日志（最后 60 行）：');
    console.error(serverLogs.join('').split('\n').slice(-60).join('\n'));
  }
  process.exit(failed > 0 ? 1 : 0);
}
