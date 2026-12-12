import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const serverDir = dirname(fileURLToPath(import.meta.url));

/** 仓库根目录：server/ 的上一级 */
export const ROOT_DIR = resolve(serverDir, '..');

/** 端口与数据库路径都可用环境变量覆盖，方便课堂在一台机器上跑多份演示 */
export const PORT = Number(process.env.MAKEUP_PORT || 8764);
export const HOST = process.env.MAKEUP_HOST || '127.0.0.1';
export const DB_PATH = process.env.MAKEUP_DB_PATH
  ? resolve(process.env.MAKEUP_DB_PATH)
  : resolve(serverDir, 'data', 'makeup.sqlite');

/** 目录版本：前端展示、推荐、保存共用 */
export const CATALOG_VERSION = 'demo-1';

/** 当前 3D 头像资产版本（GLB 的 asset.extras.makeupAssetVersion） */
export const ASSET_VERSION = 'tripo-avatar-v1';

/** 课堂演示用临时会话的有效期（秒） */
export const SESSION_TTL_SECONDS = 60 * 60 * 24;
