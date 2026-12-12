import { DollView } from './doll-view.js';
import { ProductView } from './product-view.js';

const sceneNames = { daily: '日常通勤', date: '约会', party: '派对' };
const shadeNames = { fur: '暖棕', tail: '橘棕', lip701: '白桃粉', lip702: '奶茶棕', lip703: '肉桂红' };
const lightLabels = { day: '日光', warm: '暖光' };
const drawer = document.getElementById('drawer');
const byId = (id) => document.getElementById(id);
const fallback = byId('doll-preview').textContent.trim();
document.querySelectorAll('.stage-fallback, #result-img').forEach((img) => { img.src = fallback; });

const shades = {
  fur: { product: 'eyes', slot: 'eyes', series: '赤狐眼影盘', label: 'FUR', color: '#996148' },
  tail: { product: 'eyes', slot: 'eyes', series: '赤狐眼影盘', label: 'FOX TAIL', color: '#c75b32' },
  mist: { product: 'softEyes', slot: 'eyes', series: '柔棕眼影盘', label: '晨雾米灰', color: '#b48474' },
  cocoa: { product: 'softEyes', slot: 'eyes', series: '柔棕眼影盘', label: '烟熏可可', color: '#69493f' },
  peach: { product: 'blush', slot: 'blush', series: '双颊腮红盘', label: '杏桃', color: '#ed8b73' },
  rose: { product: 'blush', slot: 'blush', series: '双颊腮红盘', label: '豆沙玫瑰', color: '#cd617e' },
  lip701: { product: 'lips', slot: 'lips', series: '仿生膜精华口红', label: '701', color: '#d58479' },
  lip702: { product: 'lips', slot: 'lips', series: '仿生膜精华口红', label: '702', color: '#c46a55' },
  lip703: { product: 'lips', slot: 'lips', series: '仿生膜精华口红', label: '703', color: '#a8463d' },
};
const products = {
  eyes: { id: 'red-fox', category: 'eyes', title: '赤狐眼影盘', open: '打开赤狐盘', close: '合上赤狐盘' },
  softEyes: { id: 'soft-brown', category: 'eyes', title: '柔棕眼影盘', open: '打开柔棕盘', close: '合上柔棕盘' },
  lips: { id: 'biolip', category: 'lips', title: '仿生膜精华口红', open: '拔下口红盖', close: '盖上口红' },
  blush: { id: 'petal-blush', category: 'blush', title: '双颊腮红盘', open: '打开腮红盘', close: '合上腮红盘' },
};
const slotLabels = { eyes: '眼影', lips: '口红', blush: '腮红' };
const slotFields = { eyes: 'eyesShadeId', lips: 'lipsShadeId', blush: 'blushShadeId' };
const hairLabels = { original: '原有发型', curled: '侧边卷发' };
const app = {
  screen: 'home',
  profile: 'round',
  category: 'eyes',
  product: null,
  hair: 'original',
  light: 'day',
  comparison: null,
  lidOpen: false,
  openCases: new Set(),
  makeup: { eyes: null, lips: null, blush: null },
  portrait: fallback,
};
const viewSlots = { home: byId('home-model'), studio: byId('studio-model') };
const screens = ['home', 'studio', 'finish'];
const toolButtons = [...document.querySelectorAll('[data-category]')];
const swatches = Object.fromEntries(Object.keys(products).map((kind) => [kind, byId(kind + '-swatches')]));
const packageToggle = byId('package-toggle');
let doll = null;
let productView = null;
let loadingProducts = null;

// ---------- 第 3 部分：订单、解锁、保存、偏好、权益 ----------

const part3 = {
  session: null,
  cabinet: null,
  looks: [],
  benefits: null,
  scene: 'daily',
  occasion: null,
  offline: false,
  saving: false,
  draft: { signature: '', clientSaveId: '' },
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.error?.message || `请求失败（HTTP ${response.status}）`);
    error.code = data?.error?.code || 'HTTP_ERROR';
    error.status = response.status;
    error.detail = data?.error || null;
    throw error;
  }
  return data;
}

function shadeInfo(shadeId) {
  return part3.cabinet?.shades?.find((shade) => shade.shadeId === shadeId) || null;
}

function isShadeLocked(shadeId) {
  const info = shadeInfo(shadeId);
  return !info || info.locked;
}

function setSaveStatus(message, isError = false) {
  clearTimeout(setSaveStatus.timer);
  if (message) setSaveStatus.timer = setTimeout(() => setSaveStatus(''), isError ? 5500 : 2500);
  const element = byId('save-status');
  if (!element) return;
  element.textContent = message;
  element.classList.toggle('error', isError);
}

function readStoredMember() {
  try {
    return localStorage.getItem('makeup-demo-member') || 'demo-a';
  } catch {
    return 'demo-a';
  }
}

function storeMember(memberId) {
  try {
    localStorage.setItem('makeup-demo-member', memberId);
  } catch {
    // private mode：忽略即可
  }
}

function fallbackCabinet() {
  const list = Object.entries(shades).map(([shadeId, shade]) => {
    const locked = shadeId === 'lip702';
    return {
      shadeId,
      slot: shade.slot,
      label: shade.label,
      hex: shade.color,
      colorFamily: '',
      productId: products[shade.product].id,
      productName: shade.series,
      locked,
      unlockState: locked ? 'cancelled' : 'unlocked',
      hint: locked ? '订单已取消，未解锁' : '',
    };
  });
  return {
    member: { id: 'demo-a', name: '会员A（离线预览）', tier: '', memberCode: '', birthday: '12-20' },
    catalogVersion: 'demo-1',
    products: [],
    shades: list,
    summary: {
      unlockedShadeIds: list.filter((shade) => !shade.locked).map((shade) => shade.shadeId),
      lockedShadeIds: list.filter((shade) => shade.locked).map((shade) => shade.shadeId),
    },
  };
}

function renderMemberBar() {
  const member = part3.session?.member;
  for (const button of document.querySelectorAll('[data-member]')) {
    button.setAttribute('aria-pressed', String(Boolean(member) && member.id === button.dataset.member));
  }
  const status = byId('member-status');
  if (!status) return;
  if (!member) {
    status.textContent = part3.offline ? '演示服务未连接' : '连接中…';
    return;
  }
  if (!part3.cabinet) {
    status.textContent = `${member.name} · 正在读取柜台…`;
    return;
  }
  const letter = member.id.slice(-1).toUpperCase();
  byId('initial').textContent = letter;
  byId('account-name').textContent = part3.offline ? '离线预览' : '会员 ' + letter;
  for (const button of byId('member-tools').querySelectorAll('button')) button.disabled = part3.offline;
  const unlocked = part3.cabinet.shades.filter((shade) => !shade.locked);
  status.textContent = `${member.name} · ${unlocked.length ? `已解锁 ${unlocked.length} 个色号` : '空柜'}`;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function makeSwatches() {
  for (const [key, shade] of Object.entries(shades)) {
    const button = document.createElement('button');
    button.dataset.shade = key;
    button.className = 'shade-option';
    const label = document.createElement('span');
    label.className = 'text';
    label.textContent = shade.label;
    if (shadeNames[key]) {
      const tone = document.createElement('small');
      tone.textContent = shadeNames[key];
      label.append(tone);
    }
    const dot = shadeDot(shade.color);
    dot.append(icon('lock'));
    button.append(dot, label);
    button.disabled = true;
    button.addEventListener('click', () => changeShade(key));
    swatches[shade.product].append(button);
  }
}

function renderSwatches() {
  if (!part3.cabinet) return;
  for (const button of document.querySelectorAll('[data-shade]')) {
    const key = button.dataset.shade;
    const info = shadeInfo(key);
    if (!info) {
      button.hidden = true;
      continue;
    }
    button.hidden = false;
    button.disabled = Boolean(info.locked);
    button.classList.toggle('locked', Boolean(info.locked));
    const slotName = slotLabels[info.slot];
    button.setAttribute('aria-label', `${slotName} ${info.label}${info.locked ? `，${info.hint}` : ''}`);
    button.title = info.locked ? info.hint : `已购 · ${info.hex}`;
    const dot = button.querySelector('.dot');
    if (dot) dot.style.setProperty('--shade', info.hex);
    else button.style.setProperty('--shade', info.hex);
  }
  renderPackageAvailability();
}

function renderPackageAvailability() {
  const status = byId('product-availability');
  const locked = (part3.cabinet?.shades || []).filter((info) =>
    info.locked && shades[info.shadeId]?.product === app.product);
  status.hidden = !locked.length;
  const allLocked = locked.length &&
    locked.length === part3.cabinet.shades.filter((info) => shades[info.shadeId]?.product === app.product).length;
  status.textContent = allLocked && locked.every((info) => info.hint === locked[0].hint)
    ? locked[0].hint
    : locked.map((info) => `${info.label} · ${info.hint}`).join('；');
}

const undoStack = [];
const redoStack = [];

function currentLook() {
  return {
    profileId: app.profile, hairStyleId: app.hair, occasion: part3.occasion,
    eyesShadeId: app.makeup.eyes, lipsShadeId: app.makeup.lips, blushShadeId: app.makeup.blush,
  };
}

function currentSignature() {
  return JSON.stringify(currentLook());
}

function syncMakeupUI() {
  const applied = byId('applied-shades');
  applied.replaceChildren();
  for (const key of Object.values(app.makeup)) {
    const shade = shades[key];
    const dot = shadeDot(shade?.color ?? 'transparent');
    if (shade) dot.title = shade.series + ' · ' + shade.label;
    else dot.classList.add('empty');
    applied.append(dot);
  }
  if (app.hair === 'curled') applied.append(icon('curl'));
  const names = chosenShades().map(shade => shade.label);
  if (app.hair === 'curled') names.push(hairLabels.curled);
  byId('look-details').setAttribute('aria-label', '当前妆容，' + (names.join('、') || '素颜'));
  for (const button of document.querySelectorAll('[data-shade]')) {
    const key = button.dataset.shade;
    button.setAttribute('aria-pressed', String(app.makeup[shades[key].slot] === key));
  }
  for (const button of document.querySelectorAll('button[data-hairstyle]')) {
    button.setAttribute('aria-pressed', String(button.dataset.hairstyle === app.hair));
  }
  for (const button of document.querySelectorAll('button[data-profile]')) {
    button.setAttribute('aria-pressed', String(button.dataset.profile === app.profile));
  }
  byId('undo').disabled = !undoStack.length;
  byId('redo').disabled = !redoStack.length;
}

// Apply a whole look atomically so a multi-shade suggestion takes just one Undo.
function applyLookState(patch, { saved = false, remember = true } = {}) {
  const previous = currentLook();
  const next = { ...previous, ...patch };
  for (const [slot, field] of Object.entries(slotFields)) {
    const key = next[field];
    if (!key || key === previous[field]) continue;
    if (shades[key]?.slot !== slot || (!saved && isShadeLocked(key))) {
      setSaveStatus(shadeInfo(key)?.hint || '该色号暂不可用', true);
      return false;
    }
  }
  if (remember && Object.keys(previous).some(key => previous[key] !== next[key])) {
    undoStack.push(previous);
    if (undoStack.length > 64) undoStack.shift();
    redoStack.length = 0;
  }
  app.profile = next.profileId;
  app.hair = next.hairStyleId;
  part3.occasion = next.occasion;
  if (previous.profileId !== next.profileId) doll?.setProfile(app.profile);
  if (previous.hairStyleId !== next.hairStyleId) doll?.setHair(app.hair);
  for (const [slot, field] of Object.entries(slotFields)) {
    if (previous[field] === next[field]) continue;
    const key = next[field];
    app.makeup[slot] = key;
    if (key) doll?.setColor(slot, shades[key].color);
    else doll?.clearColor(slot);
    if (slot === 'lips') productView?.setLipColor(shades[key]?.color || shades.lip701.color);
  }
  syncMakeupUI();
  setSaveStatus('');
  return true;
}

function travel(source, destination) {
  if (!source.length || part3.saving) return;
  const before = currentLook();
  const proposal = source.pop();
  if (applyLookState(proposal, { remember: false })) destination.push(before);
  syncMakeupUI();
}

function clearTimeline() {
  undoStack.length = redoStack.length = 0;
  app.comparison = null;
  byId('compare-look').querySelector('span').textContent = '设为对照';
  byId('compare-look').classList.remove('ready');
  syncMakeupUI();
}

function renderLayers() {
  const list = byId('layer-list');
  renderShadeList(list, true);
  byId('applied-empty').hidden = Boolean(list.childElementCount);
  byId('clear-look').hidden = !list.childElementCount;
}

function ensureClientSaveId() {
  const signature = currentSignature();
  if (!part3.draft.clientSaveId || part3.draft.signature !== signature) {
    part3.draft.clientSaveId = crypto.randomUUID();
    part3.draft.signature = signature;
  }
  return part3.draft.clientSaveId;
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function lookDescription(look) {
  const labels = (look.snapshot?.shades || [])
    .map((shade) => `${shade.productName.replace('完美日记 · ', '')} ${shade.label}`);
  if (look.hairStyleId === 'curled') labels.push(hairLabels.curled);
  return labels.join(' · ') || '空妆容';
}

function renderLooks() {
  if (!part3.session || part3.offline) return;
  const list = byId('history-list');
  const empty = byId('history-empty');
  list.replaceChildren();
  empty.hidden = part3.looks.length > 0;
  for (const look of part3.looks) {
    const item = document.createElement('li');
    const label = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = (sceneNames[look.occasion] || '自由搭配') + ' · ' + formatTime(look.createdAt);
    label.append(title, document.createTextNode(lookDescription(look)));
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'reopen';
    button.dataset.lookId = look.lookId;
    button.textContent = '重开';
    button.addEventListener('click', () => reopenLook(look.lookId));
    item.append(label, button);
    list.append(item);
  }
}

function chipFor(shadeId, hex, text) {
  const chip = document.createElement('span');
  chip.className = 'chip';
  chip.append(shadeDot(hex), document.createTextNode(text));
  return chip;
}

function comparisonSnapshot() {
  return {
    image: doll.portrait(), look: currentLook(), light: app.light,
    description: [...chosenShades().map((shade) => shade.label),
      ...(app.hair === 'curled' ? [hairLabels.curled] : []), lightLabels[app.light]].join(' · '),
  };
}

function recordComparison() {
  if (!doll?.model) return;
  app.comparison = comparisonSnapshot();
  byId('compare-look').querySelector('span').textContent = '查看对比';
  byId('compare-look').classList.add('ready');
  byId('compare-dialog').close();
  setSaveStatus('已设为对照，换个颜色再来比较吧');
}

function openComparison() {
  if (!doll?.model) return;
  if (!app.comparison) {
    recordComparison();
    return;
  }
  const current = comparisonSnapshot();
  byId('compare-before').src = app.comparison.image;
  byId('compare-after').src = current.image;
  byId('compare-before-label').textContent = app.comparison.description;
  byId('compare-after-label').textContent = current.description;
  byId('compare-dialog').showModal();
}

function renderBenefits() {
  const data = part3.benefits;
  if (!data || part3.offline) return;
  byId('benefits-reason').textContent = data.reason;
  const terms = byId('benefits-terms');
  terms.replaceChildren();
  if (data.demoTerms) {
    const { minSpend, spend, shippingFee, maxClaims } = data.demoTerms;
    const text = [
      data.birthdayHint,
      `累计消费 ¥${spend.toLocaleString('zh-CN')} / 门槛 ¥${minSpend.toLocaleString('zh-CN')}`,
      `邮费 ¥${shippingFee} · 每年限 ${maxClaims} 次`,
    ];
    for (const value of text.filter(Boolean)) {
      const row = document.createElement('li');
      row.textContent = value;
      terms.append(row);
    }
  }
  const preview = byId('benefits-preview');
  preview.replaceChildren();
  const applyButton = byId('apply-benefits');
  applyButton.hidden = true;
  if (!data.eligible || !data.preview?.length) return;

  let allUnlocked = true;
  for (const item of data.preview) {
    if (isShadeLocked(item.shadeId)) allUnlocked = false;
    preview.append(chipFor(item.shadeId, item.hex, `${item.productName.replace('完美日记 · ', '')} · ${item.label}`));
  }
  if (!allUnlocked) return;
  applyButton.hidden = false;
  applyButton.onclick = () => {
    const eyes = data.preview.find((item) => item.slot === 'eyes')?.shadeId;
    const lips = data.preview.find((item) => item.slot === 'lips')?.shadeId;
    showStudio();
    if (applyLookState({ eyesShadeId: eyes, lipsShadeId: lips, occasion: null })) {
      chooseCategory('eyes');
      chooseProduct(shades[eyes].product);
      if (!app.lidOpen) togglePackage();
      setSaveStatus('已应用生日配色，可继续调整或保存。');
    }
  };
}

let recommendationRequest = 0;

function selectScene(scene) {
  ++recommendationRequest;
  part3.scene = scene;
  for (const button of document.querySelectorAll('[data-scene]')) {
    button.setAttribute('aria-pressed', String(button.dataset.scene === scene));
  }
  byId('recommend-preview').replaceChildren();
  byId('recommend-reason').textContent = '';
  byId('apply-recommend').hidden = true;
  byId('recommend-btn').disabled = false;
}

async function generateRecommendation() {
  if (!part3.session || part3.offline) return;
  const occasion = part3.scene;
  const request = ++recommendationRequest;
  const reason = byId('recommend-reason');
  const preview = byId('recommend-preview');
  const applyButton = byId('apply-recommend');
  reason.textContent = '正在读取可用色号…';
  preview.replaceChildren();
  applyButton.hidden = true;
  byId('recommend-btn').disabled = true;
  try {
    const data = await api('/api/recommendations', {
      method: 'POST',
      body: JSON.stringify({ occasion }),
    });
    if (request !== recommendationRequest) return;
    reason.textContent = data.reason;
    const patch = { occasion };
    for (const field of Object.values(slotFields)) {
      const id = data[field];
      if (!id) continue;
      patch[field] = id;
      const shade = shades[id];
      preview.append(chipFor(id, shade.color, shade.series + ' · ' + shade.label));
    }
    applyButton.hidden = !preview.childElementCount;
    applyButton.onclick = () => {
      showStudio();
      if (applyLookState(patch)) setSaveStatus('已应用' + sceneNames[occasion] + '搭配，可继续调整');
    };
  } catch (error) {
    if (request === recommendationRequest) reason.textContent = error.message;
  } finally {
    if (request === recommendationRequest) byId('recommend-btn').disabled = false;
  }
}

function showStudio() {
  drawer.close();
  if (app.screen !== 'studio') goTo('studio');
}

function openPanel(name) {
  if (part3.saving || part3.switching) return;
  const panel = byId(name + '-panel');
  for (const section of drawer.querySelectorAll('section')) section.hidden = section !== panel;
  if (name === 'recommend') selectScene(sceneNames[part3.occasion] ? part3.occasion : part3.scene);
  if (name === 'layers') renderLayers();
  if (name === 'account') byId('account-status').textContent = '';
  drawer.setAttribute('aria-label', panel.querySelector('h2').textContent);
  drawer.showModal();
  drawer.scrollTop = 0;
}

async function loadLooks() {
  if (!part3.session || part3.offline) {
    renderLooks();
    return;
  }
  try {
    const session = part3.session;
    const data = await api('/api/looks');
    if (session !== part3.session) return;
    part3.looks = data.looks || [];
  } catch (error) {
    part3.looks = [];
    setSaveStatus(`历史妆容读取失败：${error.message}`, true);
  }
  renderLooks();
}

async function refreshCabinet() {
  if (!part3.session || part3.offline) return;
  try {
    part3.cabinet = await api('/api/cabinet');
    renderSwatches();
    renderMemberBar();
  } catch (error) {
    setSaveStatus(`柜台刷新失败：${error.message}`, true);
  }
}

function clearLockedSelections() {
  for (const slot of Object.keys(slotFields)) {
    const key = app.makeup[slot];
    if (key && isShadeLocked(key)) {
      app.makeup[slot] = null;
      doll?.clearColor(slot);
    }
  }
  syncMakeupUI();
}

async function saveCurrentLook() {
  if (part3.saving) return;
  if (!part3.session || part3.offline) {
    finish();
    byId('finish-save-info').textContent = '本次预览可下载妆容卡。启动演示服务后可保存到会员历史。';
    return;
  }
  part3.saving = true;
  document.querySelector('.header').inert = true;
  const button = byId('save-look');
  button.disabled = true;
  byId('studio-controls').inert = true;
  setSaveStatus('正在保存…');
  const payload = {
    clientSaveId: ensureClientSaveId(),
    assetVersion: doll?.canvas.dataset.assetVersion || 'tripo-avatar-v1',
    profileId: app.profile,
    eyesShadeId: app.makeup.eyes || null,
    lipsShadeId: app.makeup.lips || null,
    blushShadeId: app.makeup.blush,
    hairStyleId: app.hair,
    occasion: part3.occasion || null,
  };
  try {
    const result = await api('/api/looks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    part3.currentLook = result.look;
    finish();
    showSavedLook(result.look, result.idempotent ? '已保留这份妆容' : '已保存到历史妆容');
    setSaveStatus('');
    await loadLooks();
  } catch (error) {
    if (error.code === 'SHADE_NOT_OWNED') {
      await refreshCabinet();
      clearLockedSelections();
      setSaveStatus(`有颜色已不可用，已刷新柜台：${error.message}`, true);
    } else if (error.code === 'SAVE_ID_CONFLICT') {
      part3.draft.clientSaveId = '';
      setSaveStatus('这次保存编号已经用过且内容变了，已换新编号，请再点一次保存。', true);
    } else {
      setSaveStatus(`保存失败：${error.message}（可以重试）`, true);
    }
  } finally {
    part3.saving = false;
    document.querySelector('.header').inert = false;
    byId('studio-controls').inert = false;
    button.disabled = false;
  }
}

async function reopenLook(lookId) {
  if (!part3.session || part3.offline) {
    setSaveStatus('演示服务未连接，无法重开历史妆容。', true);
    return;
  }
  try {
    const data = await api(`/api/looks/${encodeURIComponent(lookId)}`);
    if (!drawer.open || byId('history-panel').hidden) return;
    drawer.close();
    const look = data.look;
    clearTimeline();
    applyLookState({
      profileId: look.profileId,
      eyesShadeId: look.eyesShadeId,
      lipsShadeId: look.lipsShadeId,
      blushShadeId: look.blushShadeId ?? null,
      hairStyleId: look.hairStyleId ?? 'original',
    }, { saved: true, remember: false });
    part3.occasion = look.occasion || null;
    part3.draft = { signature: currentSignature(), clientSaveId: look.clientSaveId };
    finish();
    showSavedLook(look, `重开妆容 · 保存于 ${formatTime(look.createdAt)}`);
    setSaveStatus('');
  } catch (error) {
    drawer.close();
    setSaveStatus(`重开失败：${error.message}`, true);
  }
}

const emptyColors = { eyesShadeId: null, lipsShadeId: null, blushShadeId: null, hairStyleId: 'original' };

function resetMember() {
  ++fileAttempt;
  ++recommendationRequest;
  sampleURLs.forEach(url => URL.revokeObjectURL(url));
  sampleURLs = [];
  byId('sample-gallery').replaceChildren();
  byId('sample-status').textContent = '可选 1–3 张，仅供本机对照';
  byId('sample-status').classList.remove('error');
  byId('result-img').src = app.portrait = fallback;
  for (const id of ['compare-before', 'compare-after']) byId(id).removeAttribute('src');
  part3.draft = { signature: '', clientSaveId: '' };
  part3.currentLook = null;
  part3.scene = 'daily';
  applyLookState({ ...emptyColors, profileId: 'round', occasion: null }, { remember: false });
  clearTimeline();
  closeProduct();
  app.category = 'eyes';
  app.openCases.clear();
  setLight('day');
  resetView();
  goTo('home');
}

async function switchMember(memberId, initial = false) {
  if (part3.switching || part3.saving) return;
  if (memberId === part3.session?.member.id) return drawer.close();
  part3.switching = true;
  document.querySelector('main').inert = true;
  document.querySelector('.header').inert = true;
  byId('account-status').textContent = '正在切换会员…';
  try {
    if (location.protocol === 'file:') throw new Error('offline');
    const session = await api('/api/demo-session', {
      method: 'POST', body: JSON.stringify({ memberId }),
    });
    const [cabinet, benefits, looks] = await Promise.all([
      api('/api/cabinet'), api('/api/benefits'), api('/api/looks'),
    ]);
    Object.assign(part3, { session, cabinet, benefits, looks: looks.looks || [], offline: false });
    storeMember(session.member.id);
  } catch {
    // Never keep another member's cabinet after the server cookie may have changed.
    const cabinet = fallbackCabinet();
    Object.assign(part3, { session: { member: cabinet.member }, cabinet, benefits: null, looks: [], offline: true });
  } finally {
    part3.switching = false;
    document.querySelector('main').inert = false;
    document.querySelector('.header').inert = false;
    drawer.close();
  }
  if (!initial) resetMember();
  renderMemberBar();
  renderSwatches();
  renderBenefits();
  renderLooks();
  syncMakeupUI();
  if (part3.offline) byId('save-look').textContent = '生成妆容卡';
}

function goTo(next) {
  const goingFrom = app.screen;
  app.screen = next;
  for (const key of screens) byId('screen-' + key).hidden = key !== next;
  previewBare(false);
  setSaveStatus('');
  if (viewSlots[next] && doll) {
    doll.mount(viewSlots[next], next === 'studio');
    if (goingFrom === 'home' || next === 'home') doll.setYaw(next === 'home' ? -.16 : 0);
  }
  if (next === 'studio') chooseCategory(app.category);
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (goingFrom !== next) byId(next + '-heading').focus({ preventScroll: true });
}

function chooseCategory(category) {
  app.category = category;
  for (const button of toolButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.category === category));
  }
  byId('product-options').hidden = category !== 'eyes';
  byId('hair-options').hidden = category !== 'hair';
  if (category === 'hair') {
    closeProduct();
    return;
  }
  const currentProduct = products[app.product];
  const lastEyes = shades[app.makeup.eyes]?.product || 'eyes';
  const defaultProduct = category === 'eyes' ? lastEyes : category;
  chooseProduct(currentProduct?.category === category ? app.product : defaultProduct);
}

function reflectPackage() {
  const product = products[app.product];
  if (!product) return;
  packageToggle.querySelector('span').textContent = app.lidOpen ? product.close : product.open;
  packageToggle.setAttribute('aria-expanded', String(app.lidOpen));
  for (const [kind, group] of Object.entries(swatches)) group.hidden = kind !== app.product;
  renderPackageAvailability();
}

function togglePackage() {
  if (!app.product) return;
  app.lidOpen = !app.lidOpen;
  if (app.lidOpen) app.openCases.add(app.product);
  else app.openCases.delete(app.product);
  reflectPackage();
  productView?.animate(app.lidOpen);
}

async function loadProducts() {
  const dock = byId('product-model');
  const status = byId('product-render-status');
  let view;
  try {
    view = new ProductView(dock);
    await view.load(byId('product-data'));
    if (app.makeup.lips) view.setLipColor(shades[app.makeup.lips].color);
    if (app.product) view.show(app.product, app.lidOpen);
    view.canvas.addEventListener('click', (event) => {
      const hit = view.pick(event);
      if (!hit) return;
      if (!app.lidOpen || hit.lid) togglePackage();
      else if (hit.shade) changeShade(hit.shade);
    });
    productView = view;
    status.hidden = true;
  } catch (error) {
    view?.dispose();
    status.textContent = '3D 彩妆预览暂不可用，可继续开盖选色。';
    dock.classList.add('product-stage-fallback');
    console.warn('Product preview fallback:', error.message);
  }
}

function closeProduct() {
  app.product = null;
  app.lidOpen = false;
  byId('product-sheet').hidden = true;
  productView?.hide();
}

function chooseProduct(kind) {
  if (app.product === kind) return;
  app.product = kind;
  app.lidOpen = app.openCases.has(kind);
  const product = products[kind];
  byId('product-title').textContent = product.title;
  byId('product-sheet').hidden = false;
  const next = kind === 'eyes' ? 'softEyes' : 'eyes';
  byId('product-index').textContent = kind === 'eyes' ? '1 / 2' : '2 / 2';
  for (const button of byId('product-options').querySelectorAll('button')) {
    button.title = '切换到' + products[next].title;
    button.setAttribute('aria-label', button.title);
  }
  reflectPackage();
  if (productView) productView.show(kind, app.lidOpen);
  else loadingProducts ??= loadProducts();
}

function shadeDot(hex) {
  const dot = document.createElement('i');
  dot.className = 'dot';
  dot.style.setProperty('--shade', hex);
  dot.setAttribute('aria-hidden', 'true');
  return dot;
}

function changeShade(key) {
  const shade = shades[key];
  if (shade?.product !== app.product) return;
  if (!app.lidOpen) togglePackage();
  applyLookState({ [slotFields[shade.slot]]: key });
}

function chosenShades() {
  return Object.values(app.makeup).filter(Boolean).map((key) => shades[key]);
}

function renderShadeList(list, editable = false) {
  list.replaceChildren();
  function add(slot, label, decoration) {
    const row = document.createElement('li');
    row.append(decoration, document.createTextNode(label));
    if (editable) {
      const remove = document.createElement('button');
      remove.dataset.remove = slot;
      remove.textContent = '移除';
      remove.setAttribute('aria-label', '移除' + label);
      remove.addEventListener('click', () => {
        applyLookState(slot === 'hair' ? { hairStyleId: 'original' } : { [slotFields[slot]]: null });
        drawer.close();
      });
      row.append(remove);
    }
    list.append(row);
  }
  for (const shade of chosenShades()) add(shade.slot, shade.series + ' · ' + shade.label, shadeDot(shade.color));
  if (app.hair !== 'original') add('hair', '发型 · ' + hairLabels[app.hair], icon('curl'));
}

function showSavedLook(look, message) {
  const status = byId('finish-save-info');
  status.textContent = [message, sceneNames[look.occasion]].filter(Boolean).join(' · ');
  status.dataset.lookId = look.lookId;
  const families = [...new Set((look.snapshot?.shades || []).map((shade) => shade.colorFamily).filter(Boolean))];
  const labels = byId('result-preferences');
  labels.hidden = !families.length;
  labels.textContent = families.length ? '已记录审美偏好 · ' + families.join('、') : '';
}

function finish() {
  app.portrait = doll?.portrait() || fallback;
  byId('result-img').src = app.portrait;
  const list = byId('used-list');
  renderShadeList(list);
  byId('empty-look').hidden = list.childElementCount > 0;
  byId('finish-status').textContent = '';
  byId('finish-save-info').textContent = '';
  delete byId('finish-save-info').dataset.lookId;
  byId('result-preferences').hidden = true;
  closeProduct();
  goTo('finish');
}

function drawRounded(ctx, x, y, width, height, radius, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
}

async function saveImage() {
  const button = byId('download-look');
  button.disabled = true;
  try {
    const image = new Image();
    image.src = app.portrait;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 820;
    const options = chosenShades();
    const hairRow = app.hair !== 'original';
    canvas.height = 980 + Math.max(0, options.length + Number(hairRow) - 2) * 46;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f0ded8';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawRounded(ctx, 36, 36, 748, canvas.height - 72, 16, '#fbfaf7');
    ctx.font = 'bold 51px Songti SC, serif';
    ctx.fillStyle = '#621025';
    ctx.fillText('今天的妆容', 72, 108);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(72, 139, 676, 590, 22);
    ctx.clip();
    const gradient = ctx.createLinearGradient(72, 150, 690, 735);
    gradient.addColorStop(0, '#fff8f6');
    gradient.addColorStop(1, '#f2d6d0');
    ctx.fillStyle = gradient;
    ctx.fillRect(72, 139, 676, 590);
    const scale = Math.min(620 / image.width, 596 / image.height);
    const width = image.width * scale, height = image.height * scale;
    ctx.drawImage(image, (820 - width) / 2, 142 + (594 - height) / 2, width, height);
    ctx.restore();
    ctx.font = 'bold 28px PingFang SC, sans-serif';
    ctx.fillStyle = '#34241f';
    ctx.fillText('妆容详情', 77, 779);
    ctx.font = '24px PingFang SC, sans-serif';
    options.forEach((shade, i) => {
      const baseline = 827 + i * 46;
      drawRounded(ctx, 79, baseline - 26, 31, 31, 6, shade.color);
      ctx.fillStyle = '#34241f';
      ctx.fillText('完美日记 ' + shade.series + ' · ' + shade.label, 131, baseline);
    });
    if (hairRow) ctx.fillText('发型 · ' + hairLabels[app.hair], 80, 827 + options.length * 46);
    else if (!options.length) ctx.fillText('这次没有使用彩妆。', 80, 831);
    ctx.font = '17px PingFang SC, sans-serif';
    ctx.fillStyle = '#805f50';
    ctx.fillText('PERFECT DIARY   /   妆容日记', 78, canvas.height - 59);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('PNG could not be created.');
    const url = URL.createObjectURL(png);
    const link = document.createElement('a');
    link.href = url;
    link.download = '我的妆容日记.png';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    byId('finish-status').textContent = '妆容卡已生成。';
  } catch {
    byId('finish-status').textContent = '妆容卡生成失败，点按钮重试。';
  } finally {
    button.disabled = false;
  }
}

let sampleURLs = [];
let fileAttempt = 0;
byId('choose-file').addEventListener('click', () => byId('sample-input').click());
byId('sample-input').addEventListener('change', async (event) => {
  const selected = [...event.currentTarget.files];
  event.currentTarget.value = '';
  if (!selected.length) return;
  const attempt = ++fileAttempt;
  const status = byId('sample-status');
  status.classList.remove('error');
  status.textContent = '读取样照…';
  const nextURLs = [];
  try {
    if (selected.length > 3 || selected.some((file) => !file.type.startsWith('image/') || file.size > 10 * 1024 * 1024)) {
      throw new Error('请选 1–3 张照片，每张不超过 10 MB。');
    }
    const thumbnails = await Promise.all(selected.map(async (file, index) => {
      const url = URL.createObjectURL(file);
      nextURLs.push(url);
      const image = new Image();
      image.src = url;
      image.alt = `参考样照 ${index + 1}`;
      image.className = 'sample-thumb';
      await image.decode();
      return image;
    }));
    if (attempt !== fileAttempt) {
      nextURLs.forEach((url) => URL.revokeObjectURL(url));
      return;
    }
    sampleURLs.forEach((url) => URL.revokeObjectURL(url));
    sampleURLs = nextURLs;
    byId('sample-gallery').replaceChildren(...thumbnails);
    status.textContent = `已选 ${thumbnails.length} 张参考照，可手动选择脸型。`;
  } catch (error) {
    nextURLs.forEach((url) => URL.revokeObjectURL(url));
    if (attempt !== fileAttempt) return;
    status.classList.add('error');
    status.textContent = error.message || '样照读不出来，可重新选择。';
  }
});

function setLight(mode) {
  app.light = mode;
  for (const button of document.querySelectorAll('[data-light]')) {
    button.setAttribute('aria-pressed', String(button.dataset.light === mode));
  }
  byId('studio-stage').dataset.lighting = mode;
  doll?.setLighting(mode);
}

function zoom(close) {
  byId('zoom-in').disabled = close;
  byId('zoom-out').disabled = !close;
  doll?.setZoom(close);
}

function resetView() {
  byId('zoom-in').disabled = false;
  byId('zoom-out').disabled = true;
  doll?.resetView();
}

const bare = byId('bare');
function previewBare(pressed) {
  bare.setAttribute('aria-pressed', String(pressed));
  doll?.setBare(pressed);
}

bare.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  bare.setPointerCapture(event.pointerId);
  previewBare(true);
});
for (const type of ['pointerup', 'lostpointercapture', 'pointercancel', 'blur']) {
  bare.addEventListener(type, () => previewBare(false));
}
for (const type of ['keydown', 'keyup']) {
  bare.addEventListener(type, event => {
    if (![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    previewBare(type === 'keydown');
  });
}
window.addEventListener('blur', () => previewBare(false));
document.addEventListener('visibilitychange', () => previewBare(false));

for (const button of document.querySelectorAll('button[data-profile]')) {
  button.addEventListener('click', () => applyLookState({ profileId: button.dataset.profile }));
}
byId('go-home').addEventListener('click', () => goTo('home'));
byId('go-studio').addEventListener('click', showStudio);
byId('reset-view').addEventListener('click', resetView);
byId('zoom-in').addEventListener('click', () => zoom(true));
byId('zoom-out').addEventListener('click', () => zoom(false));
for (const button of document.querySelectorAll('button[data-light]')) {
  button.addEventListener('click', () => setLight(button.dataset.light));
}
for (const button of document.querySelectorAll('[data-panel]')) {
  button.addEventListener('click', () => openPanel(button.dataset.panel));
}
for (const button of document.querySelectorAll('[data-dismiss]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
}
byId('compare-look').addEventListener('click', openComparison);
byId('replace-comparison').addEventListener('click', recordComparison);
byId('restore-comparison').addEventListener('click', () => {
  byId('compare-dialog').close();
  const previous = app.comparison;
  const current = comparisonSnapshot();
  if (applyLookState(previous.look)) {
    setLight(previous.light);
    app.comparison = current;
    setSaveStatus('已换回对照，另一套妆容仍可查看');
  }
});
byId('clear-look').addEventListener('click', () => {
  applyLookState({ ...emptyColors, occasion: null });
  drawer.close();
});
byId('undo').addEventListener('click', () => travel(undoStack, redoStack));
byId('redo').addEventListener('click', () => travel(redoStack, undoStack));
for (const button of toolButtons) {
  button.addEventListener('click', () => chooseCategory(button.dataset.category));
}
for (const button of byId('product-options').querySelectorAll('button')) {
  button.addEventListener('click', () => chooseProduct(app.product === 'eyes' ? 'softEyes' : 'eyes'));
}
for (const button of document.querySelectorAll('[data-hairstyle]')) {
  button.addEventListener('click', () => applyLookState({ hairStyleId: button.dataset.hairstyle }));
}
for (const button of document.querySelectorAll('[data-scene]')) {
  button.addEventListener('click', () => selectScene(button.dataset.scene));
}
packageToggle.addEventListener('click', togglePackage);
document.addEventListener('keydown', (event) => {
  if (app.screen !== 'studio' || document.querySelector('dialog[open]') || part3.saving) return;
  if (event.key === 'Escape' && app.lidOpen) {
    togglePackage();
    packageToggle.focus();
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    byId(event.shiftKey ? 'redo' : 'undo').click();
  }
});
byId('save-look').addEventListener('click', saveCurrentLook);
byId('download-look').addEventListener('click', saveImage);
byId('return-studio').addEventListener('click', () => goTo('studio'));
byId('history-refresh').addEventListener('click', loadLooks);
byId('recommend-btn').addEventListener('click', generateRecommendation);
for (const button of document.querySelectorAll('[data-member]')) {
  button.addEventListener('click', () => switchMember(button.dataset.member));
}

async function openDoll() {
  try {
    doll = new DollView();
    doll.mount(viewSlots.home, false);
    doll.setYaw(-.16);
    await doll.load();
    doll.setProfile(app.profile);
    doll.setHair(app.hair);
    doll.setLighting(app.light);
    for (const shade of chosenShades()) doll.setColor(shade.slot, shade.color);
    document.querySelectorAll('.stage-fallback').forEach((img) => { img.hidden = true; });
    document.documentElement.dataset.render = '3d-ready';
  } catch (error) {
    doll?.canvas.remove();
    doll = null;
    for (const id of ['compare-look','bare','zoom-in','zoom-out','reset-view']) byId(id).disabled = true;
    byId('model-notice').textContent = '当前浏览器显示娃娃的静态预览。可继续预览选色流程。';
    byId('model-notice').hidden = false;
    document.documentElement.dataset.render = 'static';
    console.warn('Doll preview fallback:', error.message);
  } finally {
    byId('home-loading').hidden = true;
    byId('studio-loading').hidden = true;
  }
}

openDoll();
makeSwatches();
switchMember(readStoredMember(), true);
