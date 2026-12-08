import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadEmbeddedModel, ProductView } from './product-view.js';

const byId = (id) => document.getElementById(id);
const fallback = byId('doll-preview').textContent.trim();
document.querySelectorAll('.stage-fallback, #result-img').forEach((img) => { img.src = fallback; });

const ranges = { round: [1, 1], oval: [.924, 1.028] };
const shades = {
  fur: { slot: 'eyes', series: '赤狐眼影盘', label: 'FUR', color: '#996148' },
  tail: { slot: 'eyes', series: '赤狐眼影盘', label: 'FOX TAIL', color: '#c75b32' },
  lip701: { slot: 'lips', series: '仿生膜精华口红', label: '701', color: '#d58479' },
  lip703: { slot: 'lips', series: '仿生膜精华口红', label: '703', color: '#a8463d' },
};
const products = {
  eyes: { title: '赤狐眼影盘', open: '打开赤狐盘', close: '合上赤狐盘' },
  lips: { title: '仿生膜精华口红', open: '拔下口红盖', close: '盖上口红' },
};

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
    this.scene.add(new THREE.HemisphereLight(0xffeee7, 0xe5cdc1, .56));
    this.addLight(0xffeee7, 1.03, [-3, 5, 5]);
    this.addLight(0xfff5ec, .52, [4, 2, 3]);
    this.addLight(0xffe0d8, .8, [1, 4, -5]);
    this.materials = { eyes: new Set(), lips: new Set() };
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
  }

  async load() {
    const { scene, parser } = await loadEmbeddedModel(byId('doll-data'));
    scene.traverse((object) => {
      if (!object.isMesh) return;
      const assigned = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of assigned) {
        if (material.name === 'Makeup_Eyes' || material.name === 'Makeup_Lips') {
          const slot = material.name === 'Makeup_Eyes' ? 'eyes' : 'lips';
          material.opacity = 0;
          this.materials[slot].add(material);
        }
      }
    });
    if (!this.materials.eyes.size || !this.materials.lips.size) {
      throw new Error('Doll model is missing editable makeup materials.');
    }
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
  product: null,
  lidOpen: false,
  canApply: false,
  makeup: { eyes: null, lips: null },
  portrait: fallback,
};
const viewSlots = { home: byId('home-model'), studio: byId('studio-model') };
const steps = { home: 1, studio: 2, finish: 3 };
const toolButtons = { eyes: byId('tool-eyes'), lips: byId('tool-lips') };
const swatches = { eyes: byId('eye-swatches'), lips: byId('lip-swatches') };
const packageToggle = byId('package-toggle');
let doll = null;
let productView = null;
let loadingProducts = null;

function goTo(next) {
  const goingFrom = app.screen;
  app.screen = next;
  for (const key of Object.keys(steps)) byId('screen-' + key).hidden = key !== next;
  byId('step-counter').textContent = steps[next] + ' / 3';
  if (viewSlots[next] && doll) {
    doll.mount(viewSlots[next], next === 'studio');
    if (goingFrom === 'home' || next === 'home') doll.setYaw(next === 'home' ? -.16 : 0);
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (goingFrom !== next) byId(next + '-heading').focus({ preventScroll: true });
}

function updateToolButtons() {
  for (const [slot, button] of Object.entries(toolButtons)) button.setAttribute('aria-pressed', String(slot === app.product));
}

function showSwatches(visible) {
  app.canApply = visible;
  for (const [kind, group] of Object.entries(swatches)) group.hidden = !visible || kind !== app.product;
  packageToggle.setAttribute('aria-expanded', String(visible));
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

function closeProduct(restoreFocus = false) {
  const previous = app.product;
  app.product = null;
  app.lidOpen = false;
  byId('product-sheet').hidden = true;
  byId('studio-tip').hidden = false;
  updateToolButtons();
  productView?.hide();
  showSwatches(false);
  if (restoreFocus && previous) toolButtons[previous].focus();
}

function chooseProduct(kind) {
  if (app.product === kind) {
    closeProduct();
    return;
  }
  app.product = kind;
  app.lidOpen = false;
  byId('product-title').textContent = '完美日记 · ' + products[kind].title;
  packageToggle.textContent = products[kind].open;
  packageToggle.setAttribute('aria-controls', swatches[kind].id);
  byId('studio-tip').hidden = true;
  byId('product-sheet').hidden = false;
  updateToolButtons();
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
  if (!shade || shade.slot !== app.product || !app.canApply) return;
  app.makeup[shade.slot] = key;
  doll?.setColor(shade.slot, shade.color);
  if (shade.slot === 'lips') productView?.setLipColor(shade.color);
  renderShadeList(byId('applied-shades'));
  for (const button of document.querySelectorAll('[data-shade]')) {
    button.setAttribute('aria-pressed', String(app.makeup[shades[button.dataset.shade].slot] === button.dataset.shade));
  }
}

function chosenShades() {
  return [app.makeup.eyes, app.makeup.lips].filter(Boolean).map((key) => shades[key]);
}

function renderShadeList(list) {
  list.replaceChildren();
  for (const shade of chosenShades()) {
    const row = document.createElement('li');
    row.append(shadeDot(shade.color), document.createTextNode(shade.series + ' · ' + shade.label));
    list.append(row);
  }
}

function finish() {
  app.portrait = doll?.portrait() || fallback;
  byId('result-img').src = app.portrait;
  const list = byId('used-list');
  renderShadeList(list);
  byId('empty-look').hidden = list.childElementCount > 0;
  byId('finish-status').textContent = '';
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
    canvas.height = 980;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f5e4d0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawRounded(ctx, 36, 36, 748, 908, 28, '#fff1df');
    ctx.font = 'bold 51px Songti SC, serif';
    ctx.fillStyle = '#34241f';
    ctx.fillText('今天的妆容', 72, 108);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(72, 139, 676, 590, 22);
    ctx.clip();
    const gradient = ctx.createLinearGradient(72, 150, 690, 735);
    gradient.addColorStop(0, '#e1a383');
    gradient.addColorStop(1, '#b8664e');
    ctx.fillStyle = gradient;
    ctx.fillRect(72, 139, 676, 590);
    const scale = Math.min(620 / image.width, 596 / image.height);
    const width = image.width * scale, height = image.height * scale;
    ctx.drawImage(image, (820 - width) / 2, 142 + (594 - height) / 2, width, height);
    ctx.restore();
    ctx.font = 'bold 28px PingFang SC, sans-serif';
    ctx.fillStyle = '#34241f';
    ctx.fillText('用到的彩妆', 77, 779);
    ctx.font = '24px PingFang SC, sans-serif';
    const options = chosenShades();
    options.forEach((shade, i) => {
      const baseline = 827 + i * 46;
      drawRounded(ctx, 79, baseline - 26, 31, 31, 6, shade.color);
      ctx.fillStyle = '#34241f';
      ctx.fillText('完美日记 ' + shade.series + ' · ' + shade.label, 131, baseline);
    });
    if (!options.length) ctx.fillText('这次没有使用彩妆。', 80, 831);
    ctx.font = '17px PingFang SC, sans-serif';
    ctx.fillStyle = '#805f50';
    ctx.fillText('妆容日记 · 娃娃装扮草图', 78, 921);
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

let sampleURL = '';
let fileAttempt = 0;
byId('choose-file').addEventListener('click', () => byId('sample-input').click());
byId('sample-input').addEventListener('change', async (event) => {
  const selected = event.currentTarget.files[0];
  if (!selected) return;
  event.currentTarget.value = '';
  const attempt = ++fileAttempt;
  const thumbnail = byId('sample-thumb');
  const status = byId('sample-status');
  status.classList.remove('error');
  status.textContent = '读取样照…';
  let nextURL = '';
  try {
    if (!selected.type.startsWith('image/') || selected.size > 10 * 1024 * 1024) throw new Error();
    nextURL = URL.createObjectURL(selected);
    const candidate = new Image();
    candidate.src = nextURL;
    await candidate.decode();
    if (attempt !== fileAttempt) {
      URL.revokeObjectURL(nextURL);
      return;
    }
    if (sampleURL) URL.revokeObjectURL(sampleURL);
    sampleURL = nextURL;
    thumbnail.src = sampleURL;
    thumbnail.hidden = false;
    status.textContent = '样照已选，可手动选择脸型。';
  } catch {
    if (nextURL) URL.revokeObjectURL(nextURL);
    if (attempt !== fileAttempt) return;
    status.classList.add('error');
    status.textContent = '样照读不出来，可重选或直接选脸型。';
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
byId('tool-eyes').addEventListener('click', () => chooseProduct('eyes'));
byId('tool-lips').addEventListener('click', () => chooseProduct('lips'));
byId('close-product').addEventListener('click', () => closeProduct(true));
packageToggle.addEventListener('click', togglePackage);
document.querySelectorAll('[data-shade]').forEach((button) => {
  button.style.setProperty('--shade', shades[button.dataset.shade].color);
  button.addEventListener('click', () => changeShade(button.dataset.shade));
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && app.product) closeProduct(true);
});
byId('save-look').addEventListener('click', finish);
byId('download-look').addEventListener('click', saveImage);
byId('return-studio').addEventListener('click', () => goTo('studio'));

async function openDoll() {
  try {
    doll = new DollView();
    doll.mount(viewSlots.home, false);
    doll.setYaw(-.16);
    await doll.load();
    doll.setProfile(app.profile);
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
