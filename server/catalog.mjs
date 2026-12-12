import { CATALOG_VERSION } from './config.mjs';

/**
 * 课堂模拟目录。
 * - 眼影盘和腮红按整盘解锁。
 * - 口红按色号解锁：701 / 702 / 703 各对应一个 purchaseKey。
 */
export const PRODUCTS = [
  {
    productId: 'red-fox',
    name: '完美日记 · 赤狐眼影盘',
    purchaseKey: 'PD-DEMO-RF13',
    unlockMode: 'product',
    shades: [
      { shadeId: 'fur', slot: 'eyes', label: 'FUR', hex: '#996148', colorFamily: '暖棕', material: 'Makeup_Eyes' },
      { shadeId: 'tail', slot: 'eyes', label: 'FOX TAIL', hex: '#C75B32', colorFamily: '橘棕', material: 'Makeup_Eyes' },
    ],
  },
  {
    productId: 'biolip',
    name: '完美日记 · 仿生膜精华口红',
    purchaseKey: null,
    unlockMode: 'shade',
    shades: [
      { shadeId: 'lip701', slot: 'lips', label: '701', hex: '#D58479', colorFamily: '白桃粉', material: 'Makeup_Lips', purchaseKey: 'PD-DEMO-LIP-701' },
      { shadeId: 'lip702', slot: 'lips', label: '702', hex: '#C46A55', colorFamily: '奶茶棕', material: 'Makeup_Lips', purchaseKey: 'PD-DEMO-LIP-702' },
      { shadeId: 'lip703', slot: 'lips', label: '703', hex: '#A8463D', colorFamily: '肉桂红', material: 'Makeup_Lips', purchaseKey: 'PD-DEMO-LIP-703' },
    ],
  },
  {
    productId: 'soft-brown',
    name: '柔棕眼影盘',
    purchaseKey: 'PD-DEMO-SOFT-BROWN',
    unlockMode: 'product',
    shades: [
      { shadeId: 'mist', slot: 'eyes', label: '晨雾米灰', hex: '#B48474', colorFamily: '灰棕', material: 'Makeup_Eyes' },
      { shadeId: 'cocoa', slot: 'eyes', label: '烟熏可可', hex: '#69493F', colorFamily: '深棕', material: 'Makeup_Eyes' },
    ],
  },
  {
    productId: 'petal-blush',
    name: '双颊腮红盘',
    purchaseKey: 'PD-DEMO-PETAL-BLUSH',
    unlockMode: 'product',
    shades: [
      { shadeId: 'peach', slot: 'blush', label: '杏桃', hex: '#ED8B73', colorFamily: '杏粉', material: 'Makeup_Blush' },
      { shadeId: 'rose', slot: 'blush', label: '豆沙玫瑰', hex: '#CD617E', colorFamily: '玫粉', material: 'Makeup_Blush' },
    ],
  },
];

/** shadeId -> { product, shade, purchaseKey } */
export const SHADE_INDEX = new Map();
for (const product of PRODUCTS) {
  for (const shade of product.shades) {
    SHADE_INDEX.set(shade.shadeId, {
      product,
      shade,
      purchaseKey: shade.purchaseKey || product.purchaseKey,
    });
  }
}

export const SLOTS = ['eyes', 'lips', 'blush'];
export const PROFILE_IDS = ['round', 'oval'];
export const HAIR_STYLE_IDS = ['original', 'curled'];
export const DEFAULT_HAIR_STYLE_ID = HAIR_STYLE_IDS[0];
export const OCCASIONS = ['daily', 'date', 'party'];

export function getShade(shadeId) {
  return SHADE_INDEX.get(shadeId) || null;
}

export function allShades() {
  return PRODUCTS.flatMap((product) =>
    product.shades.map((shade) => ({
      ...shade,
      productId: product.productId,
      productName: product.name,
      purchaseKey: shade.purchaseKey || product.purchaseKey,
    })),
  );
}

export function catalogPayload() {
  return { catalogVersion: CATALOG_VERSION, products: PRODUCTS };
}
