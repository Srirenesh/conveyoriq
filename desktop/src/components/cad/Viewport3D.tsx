import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CadPart3D } from '@conveyoriq/shared';

export function Viewport3D({
  parts,
  lengthMm,
  heightMm,
}: {
  parts: CadPart3D[];
  lengthMm: number;
  heightMm: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 420;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0B1120');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.05, 200);
    const lenM = Math.max(2, lengthMm / 1000);
    const hM = Math.max(0.8, heightMm / 1000);
    camera.position.set(lenM * 0.85, hM * 2.1, lenM * 0.85);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(lenM / 2, hM * 0.55, 0);
    controls.update();

    const ambient = new THREE.AmbientLight(0xffffff, 0.75);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(lenM, hM * 4, lenM);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
    fillLight.position.set(-lenM, hM * 2, -lenM);
    scene.add(fillLight);

    const gridSize = Math.max(10, Math.ceil(lenM * 2));
    const grid = new THREE.GridHelper(gridSize, gridSize * 2, 0x334155, 0x1e293b);
    grid.position.set(lenM / 2, 0, 0);
    scene.add(grid);

    const axes = new THREE.AxesHelper(0.6);
    scene.add(axes);

    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];

    for (const part of parts) {
      const [cx, cy, cz] = part.center.map((v) => v / 1000);
      const material = new THREE.MeshStandardMaterial({
        color: part.color || '#64748B',
        metalness: part.category === 'belt' ? 0.15 : 0.45,
        roughness: part.category === 'belt' ? 0.75 : 0.4,
      });
      disposables.push(material);

      if (part.kind === 'box' && part.size) {
        const [dx, dy, dz] = part.size.map((v) => Math.max(0.005, v / 1000));
        const geom = new THREE.BoxGeometry(dx, dy, dz);
        disposables.push(geom);
        const mesh = new THREE.Mesh(geom, material);
        mesh.position.set(cx, cy, cz);
        if (part.rotation_deg?.[2]) {
          mesh.rotation.z = THREE.MathUtils.degToRad(part.rotation_deg[2]);
        }
        group.add(mesh);
      } else if (part.kind === 'cylinder') {
        const r = Math.max(0.01, (part.radius ?? 30) / 1000);
        const h = Math.max(0.02, (part.height ?? 100) / 1000);
        const geom = new THREE.CylinderGeometry(r, r, h, 24);
        disposables.push(geom);
        const mesh = new THREE.Mesh(geom, material);
        mesh.position.set(cx, cy, cz);
        if (part.axis === 'z') {
          mesh.rotation.x = Math.PI / 2;
        } else if (part.axis === 'x') {
          mesh.rotation.z = Math.PI / 2;
        }
        group.add(mesh);
      }
    }
    scene.add(group);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, [parts, lengthMm, heightMm]);

  return (
    <div className="relative h-full w-full min-h-[380px] overflow-hidden rounded border border-steel-300 bg-navy-950">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute left-3 top-2 rounded bg-navy-900/85 px-2.5 py-1 text-[11px] text-steel-200">
        3D Parametric Assembly (Scale: 1 unit = 1000 mm • Drag to orbit, Scroll to zoom)
      </div>
    </div>
  );
}
