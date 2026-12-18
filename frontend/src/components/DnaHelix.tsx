import { useEffect, useRef, type MutableRefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass";

const BG = 0x07110a;
type Mats = { backbone: THREE.Material; node: THREE.Material; baseA: THREE.Material; baseB: THREE.Material };

/** One double helix: glossy sugar-phosphate backbones and paired bases that glow. */
function buildHelix(height: number, radius: number, turns: number, pairs: number, mats: Mats, geos: THREE.BufferGeometry[], detail = 360) {
  const group = new THREE.Group();
  const OFFSET = Math.PI * 0.82; // minor/major groove, like real B-DNA
  const at = (t: number, phase: number) => {
    const a = t * turns * Math.PI * 2 + phase;
    return new THREE.Vector3(Math.cos(a) * radius, (t - 0.5) * height, Math.sin(a) * radius);
  };

  for (const phase of [0, OFFSET]) {
    const pts = Array.from({ length: 240 }, (_, i) => at(i / 239, phase));
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), detail, radius * 0.13, 10, false);
    geos.push(geo);
    group.add(new THREE.Mesh(geo, mats.backbone));
  }

  const halfGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1);
  const nodeGeo = new THREE.SphereGeometry(1, 14, 10);
  geos.push(halfGeo, nodeGeo);
  const halfA = new THREE.InstancedMesh(halfGeo, mats.baseA, pairs);
  const halfB = new THREE.InstancedMesh(halfGeo, mats.baseB, pairs);
  const nodes = new THREE.InstancedMesh(nodeGeo, mats.node, pairs * 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const rung = (mesh: THREE.InstancedMesh, i: number, from: THREE.Vector3, to: THREE.Vector3, r: number) => {
    const dir = to.clone().sub(from);
    q.setFromUnitVectors(up, dir.clone().normalize());
    m.compose(from.clone().lerp(to, 0.5), q, new THREE.Vector3(r, dir.length(), r));
    mesh.setMatrixAt(i, m);
  };
  const s = radius * 0.17;
  for (let i = 0; i < pairs; i++) {
    const t = (i + 0.5) / pairs;
    const a = at(t, 0), b = at(t, OFFSET);
    const mid = a.clone().lerp(b, 0.5);
    const gap = b.clone().sub(a).normalize().multiplyScalar(radius * 0.05);
    const [ma, mb] = i % 3 === 0 ? [halfB, halfA] : [halfA, halfB];
    rung(ma, i, a, mid.clone().sub(gap), radius * 0.065);
    rung(mb, i, mid.clone().add(gap), b, radius * 0.065);
    q.identity();
    nodes.setMatrixAt(i * 2, m.compose(a, q, new THREE.Vector3(s, s, s)));
    nodes.setMatrixAt(i * 2 + 1, m.compose(b, q, new THREE.Vector3(s, s, s)));
  }
  group.add(halfA, halfB, nodes);
  return group;
}

/**
 * Full-bleed night scene with a realistic DNA double helix. `progress` (0–1,
 * from scroll) turns the helix and dollies the camera in for a macro close-up.
 */
export function DnaHelix({ progress, className = "" }: { progress: MutableRefObject<number>; className?: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    let dpr = Math.min(window.devicePixelRatio, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BG);
    scene.fog = new THREE.FogExp2(BG, 0.03);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

    const key = new THREE.DirectionalLight(0xf4ffe8, 1.6);
    key.position.set(-6, 8, 10);
    scene.add(key);
    const rim = new THREE.PointLight(0x7fd65a, 2.5, 26);
    rim.position.set(5, 2, -5);
    scene.add(rim);

    const mats = {
      backbone: new THREE.MeshStandardMaterial({ color: 0x15421b, roughness: 0.24, metalness: 0.25, envMapIntensity: 0.6 }),
      node: new THREE.MeshStandardMaterial({ color: 0x2a6b28, roughness: 0.26, metalness: 0.15, envMapIntensity: 0.55 }),
      baseA: new THREE.MeshStandardMaterial({ color: 0x6fcf4a, emissive: 0x3e9e28, emissiveIntensity: 0.8, roughness: 0.35 }),
      baseB: new THREE.MeshStandardMaterial({ color: 0xb5e39a, emissive: 0x5fae40, emissiveIntensity: 0.4, roughness: 0.35 }),
    };
    const geos: THREE.BufferGeometry[] = [];

    const helix = buildHelix(24, 1.9, 2.4, 52, mats, geos);
    scene.add(helix);
    const far = buildHelix(30, 1.6, 3, 60, mats, geos, 160); // distant helix for depth
    far.position.set(-11, 0, -16);
    far.rotation.z = 0.5;
    scene.add(far);

    const COUNT = 600;
    const pos = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) pos.set([(Math.random() - 0.5) * 30, (Math.random() - 0.5) * 24, Math.random() * -22 + 8], i * 3);
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const dustMat = new THREE.PointsMaterial({ color: 0xbfe8a0, size: 0.045, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
    const dust = new THREE.Points(dustGeo, dustMat);
    scene.add(dust);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.45, 0.68);
    composer.addPass(bloom);

    let narrow = false, wideX = 3.6;
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      bloom.setSize(Math.round((w * dpr) / 2), Math.round((h * dpr) / 2));
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      narrow = camera.aspect < 1;
      wideX = Math.max(3.4, camera.aspect * 2.15);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
    const onMove = (e: PointerEvent) => {
      mouse.x = e.clientX / window.innerWidth - 0.5;
      mouse.y = e.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    let visible = true, raf = 0, smooth = progress.current;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(el);
    const clock = new THREE.Clock();
    const ease = (x: number) => 1 - Math.pow(1 - Math.min(Math.max(x, 0), 1), 3);
    const L = THREE.MathUtils.lerp;

    const place = (time: number) => {
      const p = smooth;
      helix.rotation.y = p * Math.PI * 2.4 + time * 0.12;
      helix.rotation.z = L(-0.62, -0.2, ease(p * 1.6));
      helix.position.x = narrow ? 0 : wideX;
      helix.position.y = L(-0.5, 1.4, p);
      far.rotation.y = -time * 0.05 - p * 1.2;
      const z = L(27, 15, ease(p * 1.4)) + ease((p - 0.75) * 4) * 4;
      mouse.sx += (mouse.x - mouse.sx) * 0.05;
      mouse.sy += (mouse.y - mouse.sy) * 0.05;
      camera.position.set(mouse.sx * 1.6, -mouse.sy * 1.2, narrow ? z + 10 : z);
      camera.lookAt(helix.position.x * 0.15, helix.position.y * 0.5, 0);
      dust.rotation.y = time * 0.015 + p * 0.6;
      dust.position.y = p * 3;
      mats.baseA.emissiveIntensity = 0.75 + Math.sin(time * 1.3) * 0.12;
    };

    // Adaptive quality: if frames run slow, drop resolution, then the glow.
    let level = 0, last = performance.now(), acc = 0, n = 0;
    const adapt = (now: number) => {
      const dt = now - last;
      last = now;
      if (dt > 100) return; // tab switch or first frame
      acc += dt;
      if (++n < 90) return;
      const avg = acc / n;
      acc = 0;
      n = 0;
      if (avg > 20 && level < 2) {
        level++;
        if (level === 1) {
          dpr = 1;
          renderer.setPixelRatio(dpr);
          composer.setPixelRatio(dpr);
          resize();
        } else bloom.enabled = false;
      }
    };

    const frame = (now = performance.now()) => {
      raf = requestAnimationFrame(frame);
      if (!visible) return;
      adapt(now);
      smooth += (progress.current - smooth) * 0.08;
      place(clock.getElapsedTime());
      composer.render();
    };
    if (reduce) {
      place(0);
      composer.render();
    } else frame();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      [...geos, dustGeo].forEach((g) => g.dispose());
      [...Object.values(mats), dustMat].forEach((mt) => mt.dispose());
      envTex.dispose();
      pmrem.dispose();
      bloom.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [progress]);

  return <div ref={host} className={className} aria-hidden="true" />;
}
