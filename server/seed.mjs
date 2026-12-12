#!/usr/bin/env node
/**
 * 重置课堂演示库：删除订单/妆容/会话，重新写入 A/B/空柜三套种子数据。
 * 用法：npm run seed
 */
import { resetDatabase } from './db.mjs';

const result = resetDatabase();
console.log('演示库已重置');
console.log(JSON.stringify(result, null, 2));
console.log('会员A demo-a：赤狐眼影盘、柔棕眼影盘、双颊腮红盘和口红 701、703');
console.log('会员B demo-b：仅 PD-DEMO-LIP-702；RF13 已全退、701 待付款');
console.log('空柜 demo-c：无订单、无生日信息');
