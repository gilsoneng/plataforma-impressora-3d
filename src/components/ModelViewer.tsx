import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

interface Props {
  triangles?: Float32Array | null;
  geometry?: THREE.BufferGeometry | THREE.BufferGeometry[] | null;
  colors?: string[];
  build?: [number, number, number] | null;
  className?: string;
}

/** Visualizador 3D: malha centrada na mesa, órbita com mouse/toque, mesa da impressora em grade. */
export default function ModelViewer({ triangles, geometry, colors = ["#2563eb"], build, className = "" }: Props) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const w = el.clientWidth || 400, h = el.clientHeight || 320;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(1, 2, 1.5);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 10000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    const geos: THREE.BufferGeometry[] = [];
    if (triangles?.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(triangles, 3));
      g.computeVertexNormals();
      geos.push(g);
    }
    if (geometry) geos.push(...(Array.isArray(geometry) ? geometry : [geometry]));
    const group = new THREE.Group();
    geos.forEach((g, i) => {
      const mat = new THREE.MeshStandardMaterial({ color: colors[i % colors.length] ?? "#2563eb", roughness: 0.55, metalness: 0.05 });
      group.add(new THREE.Mesh(g, mat));
    });
    // modelos de impressão usam Z para cima
    group.rotation.x = -Math.PI / 2;
    scene.add(group);
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    group.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));

    const span = Math.max(size.x, size.y, size.z, 10);
    const bedSize = build ? Math.max(build[0], build[1]) : span * 1.6;
    const grid = new THREE.GridHelper(bedSize, 10, 0x94a3b8, 0xe2e8f0);
    scene.add(grid);
    if (build) {
      const frame = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(build[0], build[2], build[1])),
        new THREE.LineBasicMaterial({ color: 0xcbd5e1 }),
      );
      frame.position.y = build[2] / 2;
      scene.add(frame);
    }
    camera.position.set(span * 1.4, span * 1.1, span * 1.6);
    controls.target.set(0, size.y / 2, 0);
    controls.update();

    let raf = 0;
    const loop = () => { controls.update(); renderer.render(scene, camera); raf = requestAnimationFrame(loop); };
    loop();
    const ro = new ResizeObserver(() => {
      const W = el.clientWidth, H = el.clientHeight;
      if (!W || !H) return;
      renderer.setSize(W, H);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
      });
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [triangles, geometry, colors.join(","), build?.join(",")]);

  return <div ref={host} className={`relative h-80 w-full overflow-hidden rounded-xl bg-gradient-to-b from-ink-100 to-white ${className}`} />;
}
