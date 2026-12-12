import { PRODUCTS, SHADE_INDEX, allShades } from './catalog.mjs';
import { publicMember } from './db.mjs';
import { CATALOG_VERSION } from './config.mjs';

const VALID_STATUSES = new Set(['paid', 'completed']);

/**
 * 按会员汇总每个 purchaseKey 的解锁状态。
 * 一条已付款/已完成且 quantity > refunded_quantity 的订单行即可解锁；
 * 只要还有另一条有效订单行，整退/取消不会把钥匙收回。
 */
export function orderStates(db, memberId) {
  const rows = db.prepare('SELECT * FROM orders WHERE member_id = ? ORDER BY ordered_at ASC').all(memberId);
  const byKey = new Map();
  for (const row of rows) {
    if (!byKey.has(row.purchase_key)) byKey.set(row.purchase_key, []);
    byKey.get(row.purchase_key).push(row);
  }

  const states = new Map();
  for (const [key, list] of byKey) {
    const valid = list.some((row) => VALID_STATUSES.has(row.status) && row.quantity > row.refunded_quantity);
    if (valid) {
      states.set(key, { state: 'unlocked', rows: list });
      continue;
    }
    const refunded = list.some((row) => row.status === 'refunded' || (row.quantity > 0 && row.refunded_quantity >= row.quantity));
    const pending = list.some((row) => row.status === 'pending');
    const cancelled = list.some((row) => row.status === 'cancelled');
    let state = 'unpurchased';
    if (refunded) state = 'refunded';
    else if (pending) state = 'pending';
    else if (cancelled) state = 'cancelled';
    states.set(key, { state, rows: list });
  }
  return states;
}

export function shadeUnlockState(states, shadeId) {
  const entry = SHADE_INDEX.get(shadeId);
  if (!entry) return { state: 'unknown', purchaseKey: null };
  const keyState = states.get(entry.purchaseKey);
  return {
    state: keyState?.state || 'unpurchased',
    purchaseKey: entry.purchaseKey,
    product: entry.product,
    shade: entry.shade,
  };
}

export function isShadeUnlocked(states, shadeId) {
  return shadeUnlockState(states, shadeId).state === 'unlocked';
}

export function hintFor(state, product, shade) {
  if (state === 'unlocked') return '';
  if (state === 'refunded') return '订单已退款，暂不可用';
  if (state === 'pending') return '订单待付款，暂不可用';
  if (state === 'cancelled') return '订单已取消，未解锁';
  if (state === 'unknown') return '目录中没有这个色号';
  return product.unlockMode === 'product' ? `购买${product.name.replace('完美日记 · ', '')}后解锁` : '购买该色号后解锁';
}

/** 前端展示用：目录 + 每个色号的锁定状态与提示 */
export function buildCabinet(db, memberRow) {
  const states = orderStates(db, memberRow.id);
  const products = PRODUCTS.map((product) => {
    const shades = product.shades.map((shade) => {
      const unlock = shadeUnlockState(states, shade.shadeId);
      return {
        shadeId: shade.shadeId,
        slot: shade.slot,
        label: shade.label,
        hex: shade.hex,
        colorFamily: shade.colorFamily,
        locked: unlock.state !== 'unlocked',
        unlockState: unlock.state,
        hint: hintFor(unlock.state, product, shade),
      };
    });
    return {
      productId: product.productId,
      name: product.name,
      purchaseKey: product.purchaseKey,
      unlockMode: product.unlockMode,
      unlocked: product.unlockMode === 'product'
        ? shades.every((shade) => !shade.locked)
        : shades.some((shade) => !shade.locked),
      shades,
    };
  });

  const shades = allShades().map((shade) => {
    const unlock = shadeUnlockState(states, shade.shadeId);
    return {
      shadeId: shade.shadeId,
      slot: shade.slot,
      label: shade.label,
      hex: shade.hex,
      colorFamily: shade.colorFamily,
      productId: shade.productId,
      productName: shade.productName,
      purchaseKey: shade.purchaseKey,
      locked: unlock.state !== 'unlocked',
      unlockState: unlock.state,
      hint: hintFor(unlock.state, SHADE_INDEX.get(shade.shadeId).product, shade),
    };
  });

  return {
    member: publicMember(memberRow),
    catalogVersion: CATALOG_VERSION,
    products,
    shades,
    summary: {
      unlockedShadeIds: shades.filter((shade) => !shade.locked).map((shade) => shade.shadeId),
      lockedShadeIds: shades.filter((shade) => shade.locked).map((shade) => shade.shadeId),
    },
  };
}

/** 保存时逐项复核：返回第一个不通过的色号，没有则返回 null */
export function findUnownedShade(db, memberId, shadeIds) {
  const states = orderStates(db, memberId);
  for (const shadeId of shadeIds) {
    if (!shadeId) continue;
    const entry = SHADE_INDEX.get(shadeId);
    if (!entry) return { code: 'INVALID_SHADE', shadeId, slot: null };
    if (!isShadeUnlocked(states, shadeId)) {
      return { code: 'SHADE_NOT_OWNED', shadeId, slot: entry.shade.slot, hint: hintFor(shadeUnlockState(states, shadeId).state, entry.product, entry.shade) };
    }
  }
  return null;
}
