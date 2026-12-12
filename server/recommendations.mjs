import { CATALOG_VERSION } from './config.mjs';
import { OCCASIONS, SLOTS, getShade } from './catalog.mjs';
import { orderStates, isShadeUnlocked } from './access.mjs';
import { ApiError, getLatestPreferredLook } from './looks.mjs';

const RULES = {
  daily: {
    label: '日常通勤',
    eyes: ['fur', 'mist', 'tail', 'cocoa'],
    lips: ['lip701', 'lip703', 'lip702'],
    blush: ['peach', 'rose'],
  },
  date: {
    label: '约会',
    eyes: ['tail', 'mist', 'fur', 'cocoa'],
    lips: ['lip703', 'lip701', 'lip702'],
    blush: ['rose', 'peach'],
  },
  party: {
    label: '派对',
    eyes: ['cocoa', 'tail', 'fur', 'mist'],
    lips: ['lip701', 'lip703', 'lip702'],
    blush: ['rose', 'peach'],
  },
};

const SLOT_NAMES = { eyes: '眼影', lips: '口红', blush: '腮红' };

function shadeLabel(shadeId) {
  const { shade } = getShade(shadeId);
  return `${SLOT_NAMES[shade.slot]} ${shade.label}（${shade.colorFamily}）`;
}

export function recommend(db, member, body) {
  const occasion = typeof body?.occasion === 'string' ? body.occasion.trim() : '';
  if (!OCCASIONS.includes(occasion)) {
    throw new ApiError(400, 'INVALID_OCCASION', `occasion 必须是 ${OCCASIONS.join(' / ')} 之一。`);
  }

  const states = orderStates(db, member.id);
  const rule = RULES[occasion];
  const previous = getLatestPreferredLook(db, member.id, occasion);
  const reused = [];
  const selected = {};
  for (const slot of SLOTS) {
    const field = `${slot}ShadeId`;
    const preferred = previous?.[field];
    if (preferred && isShadeUnlocked(states, preferred)) {
      selected[field] = preferred;
      reused.push(preferred);
    } else {
      selected[field] = rule[slot].find((shadeId) => isShadeUnlocked(states, shadeId)) ?? null;
    }
  }

  const shades = Object.values(selected).filter(Boolean);
  if (!shades.length) {
    throw new ApiError(409, 'NO_UNLOCKED_SHADES', '当前柜台没有已解锁色号。完成购买后可生成场景搭配。');
  }
  const selection = shades.map(shadeLabel).join('、');
  const reason = reused.length
    ? `参考你最近保存的${rule.label}妆容，沿用柜台里仍可用的${reused.map(shadeLabel).join('、')}。这次推荐${selection}。`
    : `根据你的已购柜台，${rule.label}场景推荐${selection}。`;

  return {
    ...selected,
    reason,
    source: 'rules',
    occasion,
    catalogVersion: CATALOG_VERSION,
  };
}

export { OCCASIONS };
