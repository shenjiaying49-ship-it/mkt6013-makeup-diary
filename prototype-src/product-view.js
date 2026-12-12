import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const models = {
  eyes: {
    node: 'RedFoxPalette', clip: 'LidOpen', lid: 'Lid',
    pans: { Pan_FUR: 'fur', Pan_FOX_TAIL: 'tail' },
    position: [.58, 3.69, 6], target: [0, .19, -.17], size: [4.1, 3.46], closedHeight: 2.46, rise: .65,
  },
  softEyes: {
    node: 'SoftBrownPalette', clip: 'SoftBrownLidOpen', lid: 'SoftBrownLid',
    pans: { Pan_MIST: 'mist', Pan_COCOA: 'cocoa' },
    position: [.58, 3.69, 6], target: [0, .20, -.12], size: [3.8, 3.33], closedHeight: 2.37, rise: .66,
  },
  blush: {
    node: 'BlushCompact', clip: 'BlushLidOpen', lid: 'BlushLid',
    pans: { Pan_PEACH: 'peach', Pan_ROSE: 'rose' },
    position: [.62, 4.25, 6], target: [0, .25, -.12], size: [3.3, 4.7], closedHeight: 3.05, rise: 1.15,
  },
  lips: {
    node: 'BioLip', clip: 'CapOff', lid: 'Cap',
    pans: {},
    position: [2.1, 2.6, 6], target: [-.26, .99, 0], size: [2.4, 2.50], closedHeight: 2.36, liftClearance: .83, rise: 0,
  },
};

export function loadEmbeddedModel(element) {
  const encoded = element.textContent.trim();
  let bytes;
  if (typeof Uint8Array.fromBase64 === 'function') {
    bytes = Uint8Array.fromBase64(encoded);
  } else {
    const decoded = atob(encoded);
    bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = decoded.charCodeAt(i);
  }
  return new GLTFLoader().parseAsync(bytes.buffer, '');
}

function studioShadow() {
  const image = document.createElement('canvas');
  image.width = 96;
  image.height = 96;
  const context = image.getContext('2d');
  const gradient = context.createRadialGradient(48, 48, 0, 48, 48, 48);
  gradient.addColorStop(0, 'rgba(255, 255, 255, .93)');
  gradient.addColorStop(.43, 'rgba(255, 255, 255, .63)');
  gradient.addColorStop(.72, 'rgba(255, 255, 255, .20)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 96, 96);
  const material = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(image), color: 0x40302a, transparent: true,
    opacity: .32, depthWrite: false, toneMapped: false,
  });
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  shadow.rotation.x = -Math.PI / 2;
  return shadow;
}

function disposeScene(root) {
  const resources = new Set();
  root.traverse((object) => {
    if (!object.isMesh) return;
    resources.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      resources.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) resources.add(value);
      }
    }
  });
  for (const resource of resources) resource.dispose();
}

function finishRedFox(root) {
  const materials = new Set();
  root.traverse((object) => {
    if (object.isMesh) materials.add(object.material);
  });
  for (const material of materials) {
    if (material.name === 'Terracotta lacquer') {
      material.color.set('#963A2A');
      material.roughness = .32;
    } else if (material.name === 'Oxblood case') {
      material.color.set('#68342C');
    } else if (material.name === 'Smoked rose mirror') {
      material.color.set('#B6A9A5');
      material.metalness = .66;
      material.roughness = .27;
    }
  }
}

export class ProductView {
  constructor(dock) {
    this.dock = dock;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-2, 2, 2, -2, .1, 20);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = .86;
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'product-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.style.visibility = 'hidden';
    this.raycaster = new THREE.Raycaster();
    this.cursor = new THREE.Vector2();
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.observer = new ResizeObserver(() => this.refresh());
    this.frame = 0;
    this.width = 0;
    this.height = 0;
    this.needsLayout = true;
  }

  load(element) {
    if (this.items || this.disposed) return Promise.resolve();
    if (!this.loading) {
      this.loading = this.installModels(element).finally(() => { this.loading = null; });
    }
    return this.loading;
  }

  async installModels(element) {
    const { scene, animations } = await loadEmbeddedModel(element);
    if (this.disposed) {
      disposeScene(scene);
      return;
    }
    try {
      const items = {};
      for (const [kind, config] of Object.entries(models)) {
        const root = scene.getObjectByName(config.node);
        const clip = THREE.AnimationClip.findByName(animations, config.clip);
        if (!root || !clip?.duration || !root.getObjectByName(config.lid)) {
          throw new Error('Missing package model, lid or animation for ' + kind);
        }
        root.position.set(0, 0, 0);
        root.visible = false;
        const bounds = new THREE.Box3().setFromObject(root);
        const mixer = new THREE.AnimationMixer(root);
        const action = mixer.clipAction(clip).play();
        action.paused = true;
        items[kind] = { ...config, root, mixer, action, bounds, duration: clip.duration };
      }
      const bullet = items.lips.root.getObjectByName('Bullet');
      if (!bullet?.isMesh) throw new Error('Missing lipstick bullet');
      this.bullet = bullet;
      if (this.lipColor != null) this.bullet.material.color.set(this.lipColor);
      finishRedFox(items.eyes.root);

      this.installLighting();
      this.scene.add(scene);
      this.items = items;
      this.dock.prepend(this.canvas);
      this.observer.observe(this.dock);
    } catch (error) {
      disposeScene(scene);
      throw error;
    }
    this.applySelection();
  }

  installLighting() {
    const environment = new RoomEnvironment();
    const generator = new THREE.PMREMGenerator(this.renderer);
    try {
      this.environment = generator.fromScene(environment, .035);
      this.scene.environment = this.environment.texture;
    } finally {
      generator.dispose();
      environment.dispose();
    }
    this.scene.environmentIntensity = .77;
    const lights = [
      [0xfff1e3, 1.96, [-3.6, 5.6, 4.7]],
      [0xe8edf8, .49, [4.4, 2.5, 3.5]],
      [0xffeee0, .83, [.2, 4.1, -4.4]],
    ];
    for (const [color, intensity, position] of lights) {
      const lamp = new THREE.DirectionalLight(color, intensity);
      lamp.position.set(...position);
      this.scene.add(lamp);
    }
    this.shadow = studioShadow();
    this.scene.add(this.shadow);
  }

  show(kind, opened = false) {
    if (this.disposed || !Object.hasOwn(models, kind)) return;
    this.selection = { kind, opened };
    this.applySelection();
  }

  sync(kind, opened = false) {
    if (kind == null) this.hide();
    else this.show(kind, opened);
  }

  applySelection() {
    if (!this.items || !this.selection) return;
    const { kind, opened, onFinished } = this.selection;
    const selected = this.items[kind];
    this.motion = null;
    this.selection.onFinished = null;
    if (this.active !== selected) {
      if (this.active) this.active.root.visible = false;
      this.canvas.style.visibility = 'hidden';
      this.active = selected;
      this.active.root.visible = true;
      const center = selected.bounds.getCenter(new THREE.Vector3());
      const size = selected.bounds.getSize(new THREE.Vector3());
      this.shadow.position.set(center.x, selected.bounds.min.y - .013, center.z);
      this.shadow.scale.set(size.x * 1.35, size.z * 1.48, 1);
    }
    this.setPose(opened ? selected.duration : 0);
    this.refresh();
    onFinished?.();
  }

  hide() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.motion = null;
    this.selection = null;
    if (this.active) this.active.root.visible = false;
    this.active = null;
    this.canvas.style.visibility = 'hidden';
  }

  refresh() {
    this.needsLayout = true;
    this.render();
  }

  resize() {
    this.refresh();
  }

  measure() {
    const { width, height } = this.dock.getBoundingClientRect();
    this.needsLayout = false;
    const nextWidth = Math.floor(width);
    const nextHeight = Math.floor(height);
    if (nextWidth < 1 || nextHeight < 1) {
      this.width = this.height = 0;
      return;
    }
    const ratio = Math.min(window.devicePixelRatio || 1, 1.75, Math.sqrt(640000 / (nextWidth * nextHeight)));
    if (this.width === nextWidth && this.height === nextHeight && this.pixelRatio === ratio) return;
    if (this.pixelRatio !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(nextWidth, nextHeight, false);
    this.width = nextWidth;
    this.height = nextHeight;
    this.pixelRatio = ratio;
    this.framePackage();
  }

  framePackage() {
    if (this.width === 0 || this.height === 0) return;
    const { action, duration, size, closedHeight, liftClearance = 0 } = this.active;
    const aspect = this.width / this.height;
    const progress = action.time / duration;
    const roomForLid = 1 - (1 - progress) ** 3;
    const minHeight = THREE.MathUtils.lerp(closedHeight, size[1], roomForLid) +
      liftClearance * Math.sin(Math.PI * progress);
    const halfHeight = Math.max(minHeight, size[0] / aspect) / 2;
    const halfWidth = halfHeight * aspect;
    Object.assign(this.camera, { left: -halfWidth, right: halfWidth, top: halfHeight, bottom: -halfHeight });
    this.camera.updateProjectionMatrix();
  }

  render() {
    if (this.active && !this.frame && !this.disposed) {
      this.frame = requestAnimationFrame((now) => this.draw(now));
    }
  }

  draw(now) {
    this.frame = 0;
    if (!this.active || this.disposed) return;
    if (this.needsLayout) this.measure();
    const motion = this.motion;
    let completed;
    if (motion) {
      const elapsed = now - motion.started;
      const progress = this.width > 0 && !this.reduceMotion.matches
        ? THREE.MathUtils.clamp(elapsed / motion.duration, 0, 1)
        : 1;
      this.setPose(THREE.MathUtils.lerp(motion.start, motion.target, progress));
      if (progress === 1) {
        this.motion = null;
        completed = motion.onFinished;
      }
    }
    if (this.width > 0 && this.height > 0) {
      this.renderer.render(this.scene, this.camera);
      this.canvas.style.visibility = '';
    }
    completed?.();
    if (this.motion) this.render();
  }

  setPose(time) {
    const { action, mixer, duration, position, target, rise } = this.active;
    action.time = time;
    mixer.update(0);
    const offset = rise * time / duration;
    this.camera.position.set(position[0], position[1] + offset, position[2]);
    this.camera.lookAt(target[0], target[1] + offset, target[2]);
    this.framePackage();
  }

  animate(opened, onFinished) {
    if (!this.selection) return;
    this.selection.opened = opened;
    if (!this.active) {
      this.selection.onFinished = onFinished;
      return;
    }
    this.selection.onFinished = null;
    const { action, duration } = this.active;
    const target = opened ? duration : 0;
    const travel = Math.abs(target - action.time);
    if (this.reduceMotion.matches || travel < .001) {
      this.motion = null;
      this.setPose(target);
      this.render();
      onFinished?.();
      return;
    }
    this.motion = {
      start: action.time, target, duration: travel * 1000, started: performance.now(), onFinished,
    };
    this.render();
  }

  setLipColor(color) {
    if (this.lipColor === color) return;
    this.lipColor = color;
    this.bullet?.material.color.set(color);
    if (this.active && this.active === this.items.lips) this.render();
  }

  pick(event) {
    if (!this.active || this.canvas.style.visibility === 'hidden') return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    this.cursor.set((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2);
    this.raycaster.setFromCamera(this.cursor, this.camera);
    const hit = this.raycaster.intersectObject(this.active.root, true)[0];
    if (!hit) return null;
    let part = hit.object;
    while (part !== this.active.root) {
      if (part.name === this.active.lid) return { lid: true };
      if (Object.hasOwn(this.active.pans, part.name)) return { shade: this.active.pans[part.name] };
      part = part.parent;
    }
    return {};
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.hide();
    this.observer.disconnect();
    for (const item of Object.values(this.items || {})) item.mixer.uncacheRoot(item.root);
    disposeScene(this.scene);
    this.scene.clear();
    this.items = this.bullet = this.shadow = null;
    this.environment?.dispose();
    this.environment = null;
    this.renderer.dispose();
    this.canvas.remove();
  }
}
