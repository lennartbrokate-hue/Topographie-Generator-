// preview.js – 3D-Vorschau (three.js): drehen mit der Maus, zoomen mit dem Mausrad.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export class Preview {
  constructor(el) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(0xeef1f4);
    el.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.addEventListener('change', () => this.render());
    // flaches Streiflicht von Nordwesten wie bei Reliefkarten, dazu wenig Umgebungslicht
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 0.55));
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.position.set(-160, 140, 110);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.35);
    fill.position.set(120, -100, 200);
    this.scene.add(fill);
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.size = 200;
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    const loop = () => { if (this.controls.update()) this.render(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  resize() {
    const w = this.el.clientWidth || 400, h = this.el.clientHeight || 300;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  clear() {
    for (const m of [...this.group.children]) {
      m.geometry.dispose();
      m.material.dispose();
      this.group.remove(m);
    }
    this.render();
  }

  /** meshes: [{ positions, indices, slot }], colors: ['#rrggbb', …] je Filament (1-basiert) */
  show(meshes, colors) {
    this.clear();
    const box = new THREE.Box3();
    for (const m of meshes) {
      let g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      // Kanten über 35° (Rahmen, Ufer, Schrift) scharf, Gelände weich schattiert
      g = toCreasedNormals(g, (35 * Math.PI) / 180);
      const mat = new THREE.MeshStandardMaterial({ color: colors[m.slot - 1] || '#cccccc', roughness: 0.85, metalness: 0 });
      const mesh = new THREE.Mesh(g, mat);
      this.group.add(mesh);
      g.computeBoundingBox();
      box.union(g.boundingBox);
    }
    const c = box.getCenter(new THREE.Vector3());
    this.size = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
    this.controls.target.copy(c);
    this.camera.position.set(c.x, c.y - this.size * 1.45, c.z + this.size * 1.45);
    this.controls.update();
    this.render();
  }

  setColors(colors, meshesSlots) {
    this.group.children.forEach((m, i) => m.material.color.set(colors[meshesSlots[i] - 1] || '#cccccc'));
    this.render();
  }

  /** Vorschaubilder für die Projektdatei: [png512, png128] (Uint8Array) */
  async thumbnails() {
    if (!this.group.children.length) return null;
    const out = [];
    const keep = { pos: this.camera.position.clone(), aspect: this.camera.aspect, bg: this.renderer.getClearColor(new THREE.Color()).getHex() };
    const t = this.controls.target;
    this.camera.position.set(t.x, t.y - this.size * 0.9, t.z + this.size * 1.6);
    this.camera.lookAt(t);
    this.renderer.setClearColor(0xffffff, 0);
    for (const s of [512, 128]) {
      const cv = document.createElement('canvas');
      cv.width = s; cv.height = s;
      this.camera.aspect = 1;
      this.camera.updateProjectionMatrix();
      const size = new THREE.Vector2();
      this.renderer.getSize(size);
      this.renderer.setSize(s, s, false);
      this.renderer.render(this.scene, this.camera);
      cv.getContext('2d').drawImage(this.renderer.domElement, 0, 0, s, s);
      this.renderer.setSize(size.x, size.y, false);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      out.push(new Uint8Array(await blob.arrayBuffer()));
    }
    this.renderer.setClearColor(keep.bg, 1);
    this.camera.position.copy(keep.pos);
    this.camera.aspect = keep.aspect;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.render();
    return out;
  }
}
