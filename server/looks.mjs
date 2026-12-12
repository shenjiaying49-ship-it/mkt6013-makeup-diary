import { randomUUID } from 'node:crypto';
import { ASSET_VERSION, CATALOG_VERSION } from './config.mjs';
import { DEFAULT_HAIR_STYLE_ID, HAIR_STYLE_IDS, PROFILE_IDS, SLOTS, getShade } from './catalog.mjs';
import { findUnownedShade } from './access.mjs';
import { publicMember } from './db.mjs';

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function optionalShadeId(value) {
  if (value === undefined || value === null || value === '') return null;
  return text(value);
}

/** 校验并规范化保存请求；错误统一抛 ApiError（400） */
export function normalizeLookInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'INVALID_BODY', '请求体必须是 JSON 对象。');
  }
  const clientSaveId = text(body.clientSaveId);
  if (!clientSaveId || clientSaveId.length > 80) {
    throw new ApiError(400, 'INVALID_CLIENT_SAVE_ID', 'clientSaveId 必须是 1–80 个字符的字符串。');
  }
  const assetVersion = text(body.assetVersion);
  if (assetVersion !== ASSET_VERSION) {
    throw new ApiError(400, 'UNSUPPORTED_ASSET_VERSION', `assetVersion 必须是 ${ASSET_VERSION}。`);
  }
  const profileId = text(body.profileId);
  if (!PROFILE_IDS.includes(profileId)) {
    throw new ApiError(400, 'INVALID_PROFILE', `profileId 必须是 ${PROFILE_IDS.join(' / ')}。`);
  }

  const eyesShadeId = optionalShadeId(body.eyesShadeId);
  const lipsShadeId = optionalShadeId(body.lipsShadeId);
  const blushShadeId = optionalShadeId(body.blushShadeId);
  const hairStyleId = body.hairStyleId == null ? DEFAULT_HAIR_STYLE_ID : text(body.hairStyleId);
  if (!HAIR_STYLE_IDS.includes(hairStyleId)) {
    throw new ApiError(400, 'INVALID_HAIR_STYLE', `hairStyleId 必须是 ${HAIR_STYLE_IDS.join(' / ')}。`);
  }
  const shadeIds = { eyes: eyesShadeId, lips: lipsShadeId, blush: blushShadeId };
  for (const slot of SLOTS) {
    const shadeId = shadeIds[slot];
    if (!shadeId) continue;
    const entry = getShade(shadeId);
    if (!entry) throw new ApiError(400, 'INVALID_SHADE', `未知色号：${shadeId}。`, { shadeId });
    if (entry.shade.slot !== slot) {
      throw new ApiError(400, 'SHADE_SLOT_MISMATCH', `色号 ${shadeId} 不属于 ${slot} 部位。`, { shadeId, slot });
    }
  }

  let occasion = null;
  if (body.occasion !== undefined && body.occasion !== null && body.occasion !== '') {
    occasion = text(body.occasion);
    if (!occasion || occasion.length > 40) {
      throw new ApiError(400, 'INVALID_OCCASION', 'occasion 需为不超过 40 个字符的文本。');
    }
  }

  return { clientSaveId, assetVersion, profileId, eyesShadeId, lipsShadeId, blushShadeId, hairStyleId, occasion };
}

function contentKey(input) {
  return JSON.stringify({
    assetVersion: input.assetVersion,
    profileId: input.profileId,
    eyesShadeId: input.eyesShadeId || null,
    lipsShadeId: input.lipsShadeId || null,
    blushShadeId: input.blushShadeId || null,
    hairStyleId: input.hairStyleId || DEFAULT_HAIR_STYLE_ID,
    occasion: input.occasion || null,
  });
}

function shadeSnapshot(slot, shadeId) {
  if (!shadeId) return null;
  const entry = getShade(shadeId);
  if (!entry) return null;
  return {
    slot,
    shadeId,
    label: entry.shade.label,
    hex: entry.shade.hex,
    colorFamily: entry.shade.colorFamily,
    material: entry.shade.material,
    productId: entry.product.productId,
    productName: entry.product.name,
  };
}

function buildSnapshot(member, input) {
  const shades = [
    shadeSnapshot('eyes', input.eyesShadeId),
    shadeSnapshot('lips', input.lipsShadeId),
    shadeSnapshot('blush', input.blushShadeId),
  ].filter(Boolean);
  return {
    member: publicMember(member),
    profileId: input.profileId,
    hairStyleId: input.hairStyleId,
    assetVersion: input.assetVersion,
    catalogVersion: CATALOG_VERSION,
    occasion: input.occasion,
    shades,
    empty: shades.length === 0,
  };
}

function buildPreferencePayload(member, lookId, input, snapshot) {
  return {
    memberId: member.id,
    lookId,
    occasion: input.occasion,
    hairStyleId: input.hairStyleId,
    shades: snapshot.shades.map((shade) => ({
      productId: shade.productId,
      productName: shade.productName,
      shadeId: shade.shadeId,
      label: shade.label,
      colorFamily: shade.colorFamily,
      hex: shade.hex,
    })),
    colorFamilies: [...new Set(snapshot.shades.map((shade) => shade.colorFamily))],
  };
}

function rowToLook(row) {
  const snapshot = JSON.parse(row.snapshot_json);
  const hairStyleId = snapshot.hairStyleId || DEFAULT_HAIR_STYLE_ID;
  return {
    lookId: row.look_id,
    memberId: row.member_id,
    clientSaveId: row.client_save_id,
    assetVersion: row.asset_version,
    profileId: row.profile_id,
    eyesShadeId: row.eyes_shade_id,
    lipsShadeId: row.lips_shade_id,
    blushShadeId: snapshot.shades.find((shade) => shade.slot === 'blush')?.shadeId ?? null,
    hairStyleId,
    occasion: row.occasion,
    createdAt: row.created_at,
    snapshot: { ...snapshot, hairStyleId },
  };
}

/**
 * 保存妆容：
 * - 同一 memberId + clientSaveId 且内容一致：返回原 lookId（幂等，不新增偏好事件）。
 * - 同一 ID 内容不同：409 SAVE_ID_CONFLICT。
 * - 色号在当前订单下不可用：409 SHADE_NOT_OWNED。
 * - 有色妆容写一条 LookSaved 偏好事件；空妆容只写 Look。
 */
export function saveLook(db, member, input) {
  const existing = db
    .prepare('SELECT * FROM looks WHERE member_id = ? AND client_save_id = ?')
    .get(member.id, input.clientSaveId);

  if (existing) {
    const look = rowToLook(existing);
    if (contentKey(look) !== contentKey(input)) {
      throw new ApiError(409, 'SAVE_ID_CONFLICT', '同一个 clientSaveId 不能保存不同的妆容内容，请换一个新的 clientSaveId。', {
        lookId: existing.look_id,
      });
    }
    return { look, idempotent: true };
  }

  const unowned = findUnownedShade(db, member.id, [input.eyesShadeId, input.lipsShadeId, input.blushShadeId]);
  if (unowned) {
    if (unowned.code === 'INVALID_SHADE') {
      throw new ApiError(400, 'INVALID_SHADE', `未知色号：${unowned.shadeId}。`, { shadeId: unowned.shadeId });
    }
    throw new ApiError(409, 'SHADE_NOT_OWNED', '当前色号未购买或已退款，不能应用。', {
      shadeId: unowned.shadeId,
      slot: unowned.slot,
      hint: unowned.hint,
    });
  }

  const lookId = `look_${randomUUID().replaceAll('-', '')}`;
  const createdAt = new Date().toISOString();
  const snapshot = buildSnapshot(member, input);
  const hasColor = snapshot.shades.length > 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      INSERT INTO looks (look_id, member_id, client_save_id, asset_version, profile_id, eyes_shade_id, lips_shade_id, occasion, created_at, snapshot_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      lookId,
      member.id,
      input.clientSaveId,
      input.assetVersion,
      input.profileId,
      input.eyesShadeId,
      input.lipsShadeId,
      input.occasion,
      createdAt,
      JSON.stringify(snapshot),
    );

    if (hasColor) {
      db.prepare(`
        INSERT INTO preference_events (look_id, member_id, payload_json, created_at)
        VALUES (?, ?, ?, ?)
      `).run(
        lookId,
        member.id,
        JSON.stringify(buildPreferencePayload(member, lookId, input, snapshot)),
        createdAt,
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    // 并发下另一个请求可能刚插入同一个 (memberId, clientSaveId)
    if (String(error?.code || '').includes('CONSTRAINT')) {
      const raced = db
        .prepare('SELECT * FROM looks WHERE member_id = ? AND client_save_id = ?')
        .get(member.id, input.clientSaveId);
      const look = raced ? rowToLook(raced) : null;
      if (look && contentKey(look) === contentKey(input)) return { look, idempotent: true };
      throw new ApiError(409, 'SAVE_ID_CONFLICT', '同一个 clientSaveId 不能保存不同的妆容内容。');
    }
    throw error;
  }

  const row = db.prepare('SELECT * FROM looks WHERE look_id = ?').get(lookId);
  return { look: rowToLook(row), idempotent: false };
}

export function listLooks(db, memberId, limit = 20) {
  const rows = db
    .prepare('SELECT * FROM looks WHERE member_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(memberId, limit);
  return rows.map(rowToLook);
}

export function getLook(db, memberId, lookId) {
  const row = db.prepare('SELECT * FROM looks WHERE look_id = ? AND member_id = ?').get(lookId, memberId);
  return row ? rowToLook(row) : null;
}

export function getLatestPreferredLook(db, memberId, occasion) {
  const row = db.prepare(`
    SELECT looks.* FROM looks
    JOIN preference_events ON preference_events.look_id = looks.look_id
    WHERE looks.member_id = ? AND looks.occasion = ?
    ORDER BY looks.created_at DESC, looks.rowid DESC
    LIMIT 1
  `).get(memberId, occasion);
  return row ? rowToLook(row) : null;
}

export function countPreferenceEvents(db, memberId) {
  return db.prepare('SELECT COUNT(*) AS n FROM preference_events WHERE member_id = ?').get(memberId).n;
}

export function listPreferenceEvents(db, memberId) {
  return db
    .prepare('SELECT * FROM preference_events WHERE member_id = ? ORDER BY event_id ASC')
    .all(memberId)
    .map((row) => ({ ...row, payload: JSON.parse(row.payload_json) }));
}
