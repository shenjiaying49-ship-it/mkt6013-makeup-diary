import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadEmbeddedModel, ProductView } from './product-view.js';

const byId = (id) => document.getElementById(id);
const fallback = byId('doll-preview').textContent.trim();
document.querySelectorAll('.stage-fallback, #result-img').forEach((img) => { img.src = fallback; });

const ranges = { round: [1, 1], oval: [.924, 1.028] };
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
const lighting = {
  day: { label: '日光', key: 0xf4f6ff, strength: 1.09, sky: 0xfffbf4 },
  warm: { label: '暖光', key: 0xffbe87, strength: 1.24, sky: 0xffe2bb },
};
const materialSlots = { Makeup_Eyes: 'eyes', Makeup_Lips: 'lips', Makeup_Blush: 'blush' };

class DollView {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 40);
    this.camera.position.set(0, .25, 6.4);
    this.camera.lookAt(0, .12, 0);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setClearColor('#000000', 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-label', '3D 娃娃，左右拖动或使用方向键旋转');
    this.canvas.setAttribute('role', 'img');
    this.canvas.id = 'doll-canvas';
    this.rig = new THREE.Group();
    this.scene.add(this.rig);
    const environment = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.reflections = pmrem.fromScene(environment, .025);
    this.scene.environment = this.reflections.texture;
    this.scene.environmentIntensity = .87;
    pmrem.dispose();
    environment.dispose();
    this.hemisphere = new THREE.HemisphereLight(0xfffbf4, 0xe5cdc1, .56);
    this.scene.add(this.hemisphere);
    this.keyLight = this.addLight(0xf4f6ff, 1.09, [-3, 5, 5]);
    this.addLight(0xfff5ec, .52, [4, 2, 3]);
    this.addLight(0xffe0d8, .8, [1, 4, -5]);
    this.materials = { eyes: new Set(), lips: new Set(), blush: new Set() };
    this.observer = new ResizeObserver(() => this.resize());
    this.angle = 0;
    this.frame = 0;
    this.width = 0;
    this.height = 0;
    this.installInput();
  }

  addLight(hue, intensity, position) {
    const light = new THREE.DirectionalLight(hue, intensity);
    light.position.set(...position);
    this.scene.add(light);
    return light;
  }

  async load() {
    const { scene, parser } = await loadEmbeddedModel(byId('doll-data'));
    scene.traverse((object) => {
      if (!object.isMesh) return;
      const assigned = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of assigned) {
        const slot = materialSlots[material.name];
        if (slot) {
          material.opacity = 0;
          this.materials[slot].add(material);
        }
      }
    });
    if (!this.materials.eyes.size || !this.materials.lips.size) {
      throw new Error('Doll model is missing editable makeup materials.');
    }
    this.curledHair = scene.getObjectByName('Hair_Curled');
    if (!this.materials.blush.size || !this.curledHair) throw new Error('Doll model is missing blush or hairstyle geometry.');
    this.curledHair.visible = false;
    this.model = scene;
    this.rig.add(scene);
    const bounds = new THREE.Box3().setFromObject(scene);
    const size = bounds.getSize(new THREE.Vector3());
    this.modelBounds = { width: size.x, height: size.y, centerY: bounds.getCenter(new THREE.Vector3()).y };
    this.canvas.dataset.assetVersion = parser.json.asset.extras?.makeupAssetVersion ?? 'vinyl';
    this.resize();
  }

  mount(dock, rotatable) {
    this.observer.disconnect();
    this.dock = dock;
    this.rotatable = rotatable;
    this.canvas.tabIndex = rotatable ? 0 : -1;
    dock.append(this.canvas);
    this.observer.observe(dock);
    this.resize();
  }

  resize() {
    if (!this.dock) return;
    const { width, height } = this.dock.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    this.setFraming(width / height);
    this.render();
  }

  setFraming(aspect, isPortrait = false) {
    const closeUp = this.rotatable && !isPortrait;
    const bounds = this.modelBounds ?? { width: 2.0, height: 2.05, centerY: .42 };
    const center = bounds.centerY + (closeUp ? bounds.height * .055 : 0);
    this.camera.position.y = center + .13;
    this.camera.lookAt(0, center, 0);
    const verticalPadding = closeUp ? 1.01 : 1.18;
    const height = Math.max(bounds.height * verticalPadding, bounds.width * 1.12 / aspect);
    const width = height * aspect;
    Object.assign(this.camera, { left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2 });
    this.camera.updateProjectionMatrix();
  }

  render() {
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        if (this.width > 0) this.renderer.render(this.scene, this.camera);
      });
    }
  }

  setYaw(angle) {
    this.angle = THREE.MathUtils.clamp(angle, -.67, .67);
    this.rig.rotation.y = this.angle;
    this.canvas.dataset.angle = this.angle.toFixed(3);
    this.render();
  }

  setProfile(profile) {
    const [width, height] = ranges[profile];
    this.rig.scale.set(width, height, 1);
    this.canvas.dataset.profile = profile;
    this.render();
  }

  setColor(slot, hex) {
    for (const material of this.materials[slot]) {
      material.color.set(hex);
      material.opacity = 1;
    }
    this.canvas.dataset[slot] = hex;
    this.render();
  }

  setLighting(mode) {
    const preset = lighting[mode];
    this.keyLight.color.setHex(preset.key);
    this.keyLight.intensity = preset.strength;
    this.hemisphere.color.setHex(preset.sky);
    this.canvas.dataset.lighting = mode;
    this.render();
  }

  setHair(style) {
    if (!this.curledHair) return;
    this.curledHair.visible = style === 'curled';
    this.canvas.dataset.hair = style;
    this.render();
  }

  clearColor(slot) {
    for (const material of this.materials[slot]) material.opacity = 0;
    delete this.canvas.dataset[slot];
    this.render();
  }

  portrait() {
    if (!this.model) return fallback;
    const angle = this.angle;
    this.rig.rotation.y = -.17;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(720, 720, false);
    this.setFraming(1, true);
    this.renderer.render(this.scene, this.camera);
    const image = this.canvas.toDataURL('image/png');
    this.rig.rotation.y = angle;
    this.renderer.setPixelRatio(this.dpr);
    this.resize();
    return image;
  }

  installInput() {
    let drag = null;
    this.canvas.addEventListener('pointerdown', (event) => {
      if (!this.rotatable || (event.pointerType === 'mouse' && event.button !== 0)) return;
      drag = { id: event.pointerId, start: event.clientX, angle: this.angle };
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.canvas.addEventListener('pointermove', (event) => {
      if (drag?.id === event.pointerId) this.setYaw(drag.angle + (event.clientX - drag.start) * .009);
    });
    this.canvas.addEventListener('lostpointercapture', () => { drag = null; });
    this.canvas.addEventListener('keydown', (event) => {
      if (!this.rotatable || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      this.setYaw(this.angle + (event.key === 'ArrowRight' ? .18 : -.18));
    });
  }
}

const app = {
  screen: 'home',
  profile: 'round',
  category: 'eyes',
  product: null,
  hair: 'original',
  light: 'day',
  comparison: null,
  lidOpen: false,
  canApply: false,
  makeup: { eyes: null, lips: null, blush: null },
  portrait: fallback,
};
const viewSlots = { home: byId('home-model'), studio: byId('studio-model') };
const steps = { home: 1, studio: 2, finish: 3 };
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
  recommendation: null,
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
  const unlocked = part3.cabinet.shades.filter((shade) => !shade.locked);
  status.textContent = `${member.name} · ${unlocked.length ? `已解锁 ${unlocked.length} 个色号` : '空柜'}`;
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
  status.hidden = !app.canApply || !locked.length;
  const allLocked = locked.length &&
    locked.length === part3.cabinet.shades.filter((info) => shades[info.shadeId]?.product === app.product).length;
  status.textContent = allLocked && locked.every((info) => info.hint === locked[0].hint)
    ? locked[0].hint
    : locked.map((info) => `${info.label} · ${info.hint}`).join('；');
}

function syncMakeupUI() {
  renderShadeList(byId('applied-shades'));
  byId('applied-empty').hidden = Boolean(chosenShades().length || app.hair !== 'original');
  for (const button of document.querySelectorAll('[data-shade]')) {
    const key = button.dataset.shade;
    const shade = shades[key];
    button.setAttribute('aria-pressed', String(Boolean(shade) && app.makeup[shade.slot] === key));
  }
}

function applyShadeKey(slot, shadeId) {
  if (!shadeId) return false;
  const shade = shades[shadeId];
  if (!shade || shade.slot !== slot) return false;
  if (isShadeLocked(shadeId)) {
    const info = shadeInfo(shadeId);
    setSaveStatus(`“${shade.label}”未解锁：${info?.hint || '请先购买'}`, true);
    return false;
  }
  app.makeup[slot] = shadeId;
  doll?.setColor(slot, shade.color);
  if (slot === 'lips') productView?.setLipColor(shade.color);
  syncMakeupUI();
  return true;
}

function applyLookState({ profileId, hairStyleId, ...look }, { saved = false } = {}) {
  if (profileId) {
    app.profile = profileId;
    for (const button of document.querySelectorAll('[data-profile]')) {
      if (button.tagName === 'BUTTON') button.setAttribute('aria-pressed', String(button.dataset.profile === profileId));
    }
    doll?.setProfile(profileId);
  }
  if (hairStyleId) setHairStyle(hairStyleId);
  for (const [slot, field] of Object.entries(slotFields)) {
    if (look[field] === undefined) continue;
    const shade = shades[look[field]];
    if (saved && shade?.slot === slot) {
      app.makeup[slot] = look[field];
      doll?.setColor(slot, shade.color);
      if (slot === 'lips') productView?.setLipColor(shade.color);
    } else if (!applyShadeKey(slot, look[field])) {
      app.makeup[slot] = null;
      doll?.clearColor(slot);
    }
  }
  syncMakeupUI();
}

function setHairStyle(style) {
  app.hair = hairLabels[style] ? style : 'original';
  for (const button of document.querySelectorAll('[data-hairstyle]')) {
    button.setAttribute('aria-pressed', String(button.dataset.hairstyle === app.hair));
  }
  doll?.setHair(app.hair);
  syncMakeupUI();
}

function currentSignature() {
  return JSON.stringify({
    profile: app.profile,
    eyes: app.makeup.eyes,
    lips: app.makeup.lips,
    blush: app.makeup.blush,
    hair: app.hair,
    occasion: part3.occasion,
  });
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
  const panel = byId('history-panel');
  if (!panel) return;
  if (!part3.session || part3.offline) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const list = byId('history-list');
  const empty = byId('history-empty');
  list.replaceChildren();
  empty.hidden = part3.looks.length > 0;
  for (const look of part3.looks) {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = `${formatTime(look.createdAt)} · ${look.profileId === 'oval' ? '鹅蛋' : '柔圆'} · ${lookDescription(look)}`;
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
    image: doll.portrait(),
    description: [...chosenShades().map((shade) => shade.label),
      ...(app.hair === 'curled' ? [hairLabels.curled] : []), lighting[app.light].label].join(' · '),
  };
}

function recordComparison() {
  if (!doll?.model) return;
  app.comparison = comparisonSnapshot();
  byId('compare-look').textContent = '查看对比';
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
  const panel = byId('benefits-panel');
  const data = part3.benefits;
  if (!panel) return;
  if (!data || part3.offline) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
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
    applyLookState({ eyesShadeId: eyes, lipsShadeId: lips });
    setSaveStatus('已应用生日配色，可继续调整或保存。');
  };
}

function renderRecommendPanel() {
  const panel = byId('recommend-panel');
  if (!panel) return;
  panel.hidden = !part3.session || part3.offline;
}

async function generateRecommendation() {
  if (!part3.session) return;
  const occasion = byId('occasion-select').value;
  byId('recommend-reason').textContent = '正在生成…';
  byId('recommend-preview').replaceChildren();
  byId('apply-recommend').hidden = true;
  try {
    const data = await api('/api/recommendations', {
      method: 'POST',
      body: JSON.stringify({ occasion }),
    });
    part3.recommendation = data;
    byId('recommend-reason').textContent = data.reason;
    const picks = [data.eyesShadeId, data.lipsShadeId, data.blushShadeId].filter(Boolean);
    for (const shadeId of picks) {
      const shade = shades[shadeId];
      const info = shadeInfo(shadeId);
      byId('recommend-preview').append(
        chipFor(shadeId, shade.color, `${shade.series} · ${shade.label}${info?.locked ? '（未解锁）' : ''}`),
      );
    }
    const applyButton = byId('apply-recommend');
    applyButton.hidden = !picks.length;
    applyButton.onclick = () => {
      if (data.eyesShadeId) applyShadeKey('eyes', data.eyesShadeId);
      if (data.lipsShadeId) applyShadeKey('lips', data.lipsShadeId);
      if (data.blushShadeId) applyShadeKey('blush', data.blushShadeId);
      part3.occasion = occasion;
      setSaveStatus('已应用推荐搭配，手动上妆仍可继续。');
    };
  } catch (error) {
    byId('recommend-reason').textContent = `生成失败：${error.message}`;
  }
}

async function loadLooks() {
  if (!part3.session || part3.offline) {
    renderLooks();
    return;
  }
  try {
    const data = await api('/api/looks');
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
    const look = data.look;
    applyLookState({
      profileId: look.profileId,
      eyesShadeId: look.eyesShadeId,
      lipsShadeId: look.lipsShadeId,
      blushShadeId: look.blushShadeId ?? null,
      hairStyleId: look.hairStyleId ?? 'original',
    }, { saved: true });
    part3.occasion = look.occasion || null;
    finish();
    showSavedLook(look, `重开妆容 · 保存于 ${formatTime(look.createdAt)}`);
    setSaveStatus('');
  } catch (error) {
    setSaveStatus(`重开失败：${error.message}`, true);
  }
}

async function switchMember(memberId) {
  try {
    await api('/api/demo-session', {
      method: 'POST',
      body: JSON.stringify({ memberId }),
    });
    storeMember(memberId);
    window.location.reload();
  } catch (error) {
    setSaveStatus(`切换会员失败：${error.message}`, true);
  }
}

async function initPart3() {
  try {
    const session = await api('/api/demo-session', {
      method: 'POST',
      body: JSON.stringify({ memberId: readStoredMember() }),
    });
    part3.session = session;
    storeMember(session.member.id);
    const [cabinet, benefits, looks] = await Promise.all([
      api('/api/cabinet'),
      api('/api/benefits'),
      api('/api/looks'),
    ]);
    part3.cabinet = cabinet;
    part3.benefits = benefits;
    part3.looks = looks.looks || [];
    renderMemberBar();
    renderSwatches();
    renderBenefits();
    renderLooks();
    renderRecommendPanel();
  } catch (error) {
    part3.offline = true;
    part3.session = { member: { id: 'demo-a', name: '会员A（离线预览）' } };
    part3.cabinet = fallbackCabinet();
    renderMemberBar();
    renderSwatches();
    renderBenefits();
    renderLooks();
    renderRecommendPanel();
    setSaveStatus('离线预览可下载妆容卡。');
  }
}

function goTo(next) {
  const goingFrom = app.screen;
  app.screen = next;
  for (const key of Object.keys(steps)) byId('screen-' + key).hidden = key !== next;
  byId('step-counter').textContent = String(steps[next]).padStart(2, '0') + ' / 03';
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

function showSwatches(visible) {
  app.canApply = visible;
  for (const [kind, group] of Object.entries(swatches)) group.hidden = !visible || kind !== app.product;
  packageToggle.setAttribute('aria-expanded', String(visible));
  renderPackageAvailability();
}

function togglePackage() {
  const product = products[app.product];
  if (!product) return;
  app.lidOpen = !app.lidOpen;
  packageToggle.textContent = app.lidOpen ? product.close : product.open;
  if (!app.lidOpen) showSwatches(false);
  if (productView) {
    productView.animate(app.lidOpen, () => showSwatches(app.lidOpen));
  } else {
    showSwatches(app.lidOpen);
  }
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
  showSwatches(false);
}

function chooseProduct(kind) {
  if (app.product === kind) return;
  app.product = kind;
  app.lidOpen = false;
  byId('product-title').textContent = products[kind].title;
  packageToggle.textContent = products[kind].open;
  packageToggle.setAttribute('aria-controls', swatches[kind].id);
  byId('product-sheet').hidden = false;
  for (const button of document.querySelectorAll('[data-product]')) {
    button.setAttribute('aria-pressed', String(button.dataset.product === kind));
  }
  showSwatches(false);
  if (productView) productView.show(kind, false);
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
  if (shade?.product === app.product && app.canApply && applyShadeKey(shade.slot, key)) {
    setSaveStatus('');
  }
}

function chosenShades() {
  return Object.values(app.makeup).filter(Boolean).map((key) => shades[key]);
}

function renderShadeList(list) {
  list.replaceChildren();
  for (const shade of chosenShades()) {
    const row = document.createElement('li');
    row.append(shadeDot(shade.color), document.createTextNode(shade.series + ' · ' + shade.label));
    list.append(row);
  }
  if (app.hair !== 'original') {
    const row = document.createElement('li');
    row.textContent = '发型 · ' + hairLabels[app.hair];
    list.append(row);
  }
}

function showSavedLook(look, message) {
  const status = byId('finish-save-info');
  status.textContent = message;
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
    ctx.fillStyle = '#eeebe5';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawRounded(ctx, 36, 36, 748, canvas.height - 72, 16, '#fbfaf7');
    ctx.font = 'bold 51px Songti SC, serif';
    ctx.fillStyle = '#34241f';
    ctx.fillText('今天的妆容', 72, 108);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(72, 139, 676, 590, 22);
    ctx.clip();
    const gradient = ctx.createLinearGradient(72, 150, 690, 735);
    gradient.addColorStop(0, '#f1ece4');
    gradient.addColorStop(1, '#e6ddd1');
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
    ctx.fillText('完美日记 · 妆容工作台', 78, canvas.height - 59);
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

document.querySelectorAll('[data-profile]').forEach((button) => {
  button.addEventListener('click', () => {
    app.profile = button.dataset.profile;
    for (const choice of document.querySelectorAll('[data-profile]')) {
      if (choice.tagName === 'BUTTON') choice.setAttribute('aria-pressed', String(choice === button));
    }
    doll?.setProfile(app.profile);
  });
});
byId('go-studio').addEventListener('click', () => goTo('studio'));
byId('reset-view').addEventListener('click', () => doll?.setYaw(0));
const lightButtons = [...document.querySelectorAll('[data-light]')];
for (const button of lightButtons) {
  button.addEventListener('click', () => {
    app.light = button.dataset.light;
    for (const item of lightButtons) item.setAttribute('aria-pressed', String(item === button));
    doll?.setLighting(app.light);
  });
}
byId('compare-look').addEventListener('click', openComparison);
byId('replace-comparison').addEventListener('click', recordComparison);
for (const button of toolButtons) {
  button.addEventListener('click', () => chooseCategory(button.dataset.category));
}
for (const button of document.querySelectorAll('[data-product]')) {
  button.addEventListener('click', () => chooseProduct(button.dataset.product));
}
for (const button of document.querySelectorAll('[data-hairstyle]')) {
  button.addEventListener('click', () => {
    setHairStyle(button.dataset.hairstyle);
    setSaveStatus('');
  });
}
packageToggle.addEventListener('click', togglePackage);
document.querySelectorAll('[data-shade]').forEach((button) => {
  button.style.setProperty('--shade', shades[button.dataset.shade].color);
  button.addEventListener('click', () => changeShade(button.dataset.shade));
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && app.lidOpen) {
    togglePackage();
    packageToggle.focus();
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
initPart3();
