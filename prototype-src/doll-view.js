import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadEmbeddedModel } from './product-view.js';

const profiles = { round: [1, 1], oval: [.924, 1.028] };
const lighting = {
  day: { key: 0xf4f6ff, strength: 1.01, sky: 0xfffbf4 },
  warm: { key: 0xffbe87, strength: 1.15, sky: 0xffe2bb },
};
const materialSlots = { Makeup_Eyes: 'eyes', Makeup_Lips: 'lips', Makeup_Blush: 'blush' };
const defaultBounds = { width: 2, height: 2.05, centerY: .42 };
const portraitSize = 720;
const motionDuration = 280;

function motionValue(motion, now) {
  const progress = THREE.MathUtils.clamp((now - motion.started) / motionDuration, 0, 1);
  const eased = 1 - (1 - progress) ** 3;
  return [THREE.MathUtils.lerp(motion.from, motion.to, eased), progress === 1];
}

export class DollView {
  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-2, 2, 2, -2, .1, 40);
    this.camera.position.z = 6.4;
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
    this.renderer.toneMappingExposure = .93;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-label', '3D 娃娃，左右拖动或使用方向键旋转');
    this.canvas.setAttribute('role', 'img');
    this.canvas.id = 'doll-canvas';
    this.canvas.dataset.zoom = 'full';
    this.canvas.dataset.bare = 'false';
    this.rig = new THREE.Group();
    this.scene.add(this.rig);

    const environment = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.reflections = pmrem.fromScene(environment, .025);
    this.scene.environment = this.reflections.texture;
    this.scene.environmentIntensity = .7;
    pmrem.dispose();
    environment.dispose();
    this.hemisphere = new THREE.HemisphereLight(lighting.day.sky, 0xe5cdc1, .59);
    this.scene.add(this.hemisphere);
    this.keyLight = this.addLight(lighting.day.key, lighting.day.strength, [-3, 5, 5]);
    this.addLight(0xfff4ea, .42, [4, 2, 3]);
    this.addLight(0xffdfd2, .59, [1, 4, -5]);

    this.materials = { eyes: new Set(), lips: new Set(), blush: new Set() };
    this.applied = new Set();
    this.observer = new ResizeObserver(() => this.resize());
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.angle = 0;
    this.zoom = 0;
    this.bare = false;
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
    const { scene, parser } = await loadEmbeddedModel(document.getElementById('doll-data'));
    scene.traverse((object) => {
      if (!object.isMesh) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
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
    if (!this.materials.blush.size || !this.curledHair) {
      throw new Error('Doll model is missing blush or hairstyle geometry.');
    }
    this.curledHair.visible = false;
    this.model = scene;
    this.rig.add(scene);
    const bounds = new THREE.Box3().setFromObject(scene);
    const size = bounds.getSize(new THREE.Vector3());
    this.modelBounds = { width: size.x, height: size.y, centerY: bounds.getCenter(new THREE.Vector3()).y };
    this.canvas.dataset.assetVersion = parser.json.asset.extras?.makeupAssetVersion ?? 'vinyl';
    this.resize(true);
  }

  mount(dock, rotatable) {
    this.observer.disconnect();
    this.dock = dock;
    this.rotatable = rotatable;
    this.canvas.tabIndex = rotatable ? 0 : -1;
    if (this.canvas.parentNode !== dock) dock.append(this.canvas);
    this.observer.observe(dock);
    this.resize(true);
  }

  resize(reframe = false) {
    if (!this.dock) return;
    const bounds = this.dock.getBoundingClientRect();
    const width = Math.round(bounds.width);
    const height = Math.round(bounds.height);
    if (width < 1 || height < 1) return;
    const resized = width !== this.width || height !== this.height;
    if (resized) {
      this.width = width;
      this.height = height;
      this.renderer.setSize(width, height, false);
    } else if (!reframe) {
      return;
    }
    this.setFraming(width / height);
    if (resized) this.renderer.render(this.scene, this.camera);
    else this.render();
  }

  setFraming(aspect, isPortrait = false) {
    const bounds = this.modelBounds ?? defaultBounds;
    const atWorkbench = this.rotatable && !isPortrait;
    const zoom = atWorkbench ? this.zoom : 0;
    const fullCenter = bounds.centerY + (atWorkbench ? bounds.height * .025 : 0);
    const faceCenter = bounds.centerY - bounds.height * .096;
    const fullHeight = Math.max(bounds.height * (atWorkbench ? 1.24 : 1.18), bounds.width * 1.12 / aspect);
    const faceHeight = Math.max(bounds.height * .60, bounds.width * .72 / aspect);
    const center = THREE.MathUtils.lerp(fullCenter, faceCenter, zoom);
    const height = THREE.MathUtils.lerp(fullHeight, faceHeight, zoom);
    const width = height * aspect;
    this.camera.position.y = center + .13;
    this.camera.lookAt(0, center, 0);
    Object.assign(this.camera, { left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2 });
    this.camera.updateProjectionMatrix();
  }

  render() {
    if (this.frame) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      if (this.yawMotion) {
        const [angle, done] = motionValue(this.yawMotion, now);
        this.updateYaw(angle);
        if (done) this.yawMotion = null;
      }
      if (this.zoomMotion) {
        const [zoom, done] = motionValue(this.zoomMotion, now);
        this.zoom = zoom;
        if (this.width) this.setFraming(this.width / this.height);
        if (done) this.zoomMotion = null;
      }
      if (this.width) this.renderer.render(this.scene, this.camera);
      if (this.zoomMotion || this.yawMotion) this.render();
    });
  }

  updateYaw(angle) {
    this.angle = THREE.MathUtils.clamp(angle, -.67, .67);
    this.rig.rotation.y = this.angle;
    this.canvas.dataset.angle = this.angle.toFixed(3);
  }

  setYaw(angle) {
    this.yawMotion = null;
    this.updateYaw(angle);
    this.render();
  }

  setZoom(close) {
    const target = close ? 1 : 0;
    this.canvas.dataset.zoom = close ? 'close' : 'full';
    if (this.reduceMotion.matches || this.zoom === target) {
      this.zoomMotion = null;
      this.zoom = target;
      if (this.width) this.setFraming(this.width / this.height);
    } else {
      this.zoomMotion = { from: this.zoom, to: target, started: performance.now() };
    }
    this.render();
  }

  resetView() {
    if (this.reduceMotion.matches || !this.angle) {
      this.setYaw(0);
    } else {
      this.yawMotion = { from: this.angle, to: 0, started: performance.now() };
    }
    this.setZoom(false);
  }

  setProfile(profile) {
    const [width, height] = profiles[profile];
    this.rig.scale.set(width, height, 1);
    this.canvas.dataset.profile = profile;
    this.render();
  }

  setColor(slot, hex) {
    this.applied.add(slot);
    for (const material of this.materials[slot]) {
      material.color.set(hex);
      material.opacity = this.bare ? 0 : 1;
    }
    this.canvas.dataset[slot] = hex;
    this.render();
  }

  clearColor(slot) {
    this.applied.delete(slot);
    for (const material of this.materials[slot]) material.opacity = 0;
    delete this.canvas.dataset[slot];
    this.render();
  }

  updateMakeupVisibility(bare) {
    for (const slot of this.applied) {
      for (const material of this.materials[slot]) material.opacity = bare ? 0 : 1;
    }
  }

  setBare(bare) {
    if (this.bare === bare) return;
    this.bare = bare;
    this.canvas.dataset.bare = String(bare);
    this.updateMakeupVisibility(bare);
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

  portrait() {
    if (!this.model) return document.getElementById('doll-preview').textContent.trim();
    const size = this.renderer.getSize(new THREE.Vector2());
    this.rig.rotation.y = -.17;
    if (this.bare) this.updateMakeupVisibility(false);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(portraitSize, portraitSize, false);
    this.setFraming(1, true);
    try {
      this.renderer.render(this.scene, this.camera);
      return this.canvas.toDataURL('image/png');
    } finally {
      this.rig.rotation.y = this.angle;
      if (this.bare) this.updateMakeupVisibility(true);
      this.renderer.setPixelRatio(this.dpr);
      this.renderer.setSize(size.x, size.y, false);
      this.setFraming(size.x / size.y);
      // Restore the preview before yielding to the browser's next paint.
      this.renderer.render(this.scene, this.camera);
    }
  }

  installInput() {
    let drag = null;
    this.canvas.addEventListener('pointerdown', (event) => {
      if (!this.rotatable || drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
      this.yawMotion = null;
      drag = { id: event.pointerId, start: event.clientX, angle: this.angle };
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.canvas.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      const speed = Math.min(.009, 3.1 / this.width);
      this.setYaw(drag.angle + (event.clientX - drag.start) * speed);
    });
    this.canvas.addEventListener('lostpointercapture', (event) => {
      if (drag?.id === event.pointerId) drag = null;
    });
    this.canvas.addEventListener('keydown', (event) => {
      if (!this.rotatable || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      this.setYaw(this.angle + (event.key === 'ArrowRight' ? .18 : -.18));
    });
  }
}
