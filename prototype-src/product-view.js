import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const models = {
  eyes: {
    node: 'RedFoxPalette', clip: 'LidOpen', lid: 'Lid',
    pans: { Pan_FUR: 'fur', Pan_FOX_TAIL: 'tail' },
    position: [.58, 3.69, 6], target: [0, .19, -.17], size: [4.1, 3.46], rise: .65,
  },
  softEyes: {
    node: 'SoftBrownPalette', clip: 'SoftBrownLidOpen', lid: 'SoftBrownLid',
    pans: { Pan_MIST: 'mist', Pan_COCOA: 'cocoa' },
    position: [.58, 3.69, 6], target: [0, .20, -.12], size: [3.8, 3.33], rise: .66,
  },
  blush: {
    node: 'BlushCompact', clip: 'BlushLidOpen', lid: 'BlushLid',
    pans: { Pan_PEACH: 'peach', Pan_ROSE: 'rose' },
    position: [.62, 4.25, 6], target: [0, .25, -.12], size: [3.3, 4.7], rise: 1.15,
  },
  lips: {
    node: 'BioLip', clip: 'CapOff', lid: 'Cap',
    pans: {},
    position: [2.1, 2.6, 6], target: [-.26, .99, 0], size: [2.4, 2.36], rise: 0,
  },
};

export function loadEmbeddedModel(element) {
  const decoded = atob(element.textContent.trim());
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = decoded.charCodeAt(i);
  return new Promise((resolve, reject) => new GLTFLoader().parse(bytes.buffer, '', resolve, reject));
}

export class ProductView {
  constructor(dock) {
    this.dock = dock;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-2, 2, 2, -2, .1, 20);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'product-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.raycaster = new THREE.Raycaster();
    this.cursor = new THREE.Vector2();
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.observer = new ResizeObserver(() => this.resize());
    this.frame = 0;
  }

  async load(element) {
    const { scene, animations } = await loadEmbeddedModel(element);
    const mixer = new THREE.AnimationMixer(scene);
    const items = {};
    for (const [kind, config] of Object.entries(models)) {
      const root = scene.getObjectByName(config.node);
      const clip = THREE.AnimationClip.findByName(animations, config.clip);
      if (!root || !clip || !root.getObjectByName(config.lid)) {
        throw new Error('Missing package model, lid or animation for ' + kind);
      }
      root.position.set(0, 0, 0);
      root.visible = false;
      const action = mixer.clipAction(clip).play();
      action.paused = true;
      items[kind] = { ...config, root, action, duration: clip.duration };
    }
    const bullet = items.lips.root.getObjectByName('Bullet');
    if (!bullet?.isMesh) throw new Error('Missing lipstick bullet');
    this.items = items;
    this.bullet = bullet;
    this.mixer = mixer;
    this.scene.add(scene);

    const environment = new RoomEnvironment();
    const generator = new THREE.PMREMGenerator(this.renderer);
    this.environment = generator.fromScene(environment, .035);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = .88;
    generator.dispose();
    environment.dispose();
    const key = new THREE.DirectionalLight(0xffe6cc, 1.75);
    key.position.set(-2.5, 4, 3);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xfff4ec, .63);
    fill.position.set(3, 3, -2);
    this.scene.add(fill);
    this.dock.prepend(this.canvas);
    this.observer.observe(this.dock);
  }

  show(kind, opened) {
    this.hide();
    this.active = this.items[kind];
    this.active.root.visible = true;
    this.setPose(opened ? this.active.duration : 0);
    this.resize();
  }

  hide() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.active) this.active.root.visible = false;
    this.active = null;
  }

  resize() {
    if (!this.active) return;
    const { width, height } = this.dock.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    const [minWidth, minHeight] = this.active.size;
    const halfHeight = Math.max(minHeight, minWidth / aspect) / 2;
    const halfWidth = halfHeight * aspect;
    Object.assign(this.camera, { left: -halfWidth, right: halfWidth, top: halfHeight, bottom: -halfHeight });
    this.camera.updateProjectionMatrix();
    this.render();
  }

  render() {
    if (this.active) this.renderer.render(this.scene, this.camera);
  }

  setPose(time) {
    const { action, duration, position, target, rise } = this.active;
    action.time = time;
    this.mixer.update(0);
    const offset = rise * time / duration;
    this.camera.position.set(position[0], position[1] + offset, position[2]);
    this.camera.lookAt(target[0], target[1] + offset, target[2]);
  }

  animate(opened, onFinished) {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const { action, duration } = this.active;
    const target = opened ? duration : 0;
    const start = action.time;
    const travel = Math.abs(target - start);
    if (this.reduceMotion.matches || travel === 0) {
      this.setPose(target);
      this.render();
      onFinished();
      return;
    }
    const started = performance.now();
    const tick = (now) => {
      const progress = Math.min((now - started) / (travel * 1000), 1);
      this.setPose(THREE.MathUtils.lerp(start, target, progress));
      this.render();
      if (progress < 1) {
        this.frame = requestAnimationFrame(tick);
      } else {
        this.frame = 0;
        onFinished();
      }
    };
    this.frame = requestAnimationFrame(tick);
  }

  setLipColor(color) {
    this.bullet.material.color.set(color);
    this.render();
  }

  pick(event) {
    if (!this.active) return null;
    const rect = this.canvas.getBoundingClientRect();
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
    this.hide();
    this.observer.disconnect();
    this.environment?.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
