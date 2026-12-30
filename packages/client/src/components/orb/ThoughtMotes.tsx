import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * Thought motes: faint particles spiralling into the orb while it thinks, faster as the think goes on. `ring`: where
 * they start (from r × ring[0], up to ring[1] × r further out) and `tall`: how high they spread, in orb radii (smaller on
 * Cora's card than in the scene).
 */
export function ThoughtMotes({ r, thinking, color, ring = [2.6, 2.6], tall = 3 }: { r: number; thinking: boolean; color: THREE.Color; ring?: [number, number]; tall?: number }) {
  const N = 120;
  const { pts, geo, mat, ps } = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const mat = new THREE.PointsMaterial({ size: 0.07, color: color.clone().lerp(new THREE.Color('#ffffff'), 0.55), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ps = Array.from({ length: N }, () => ({ r: r * ring[0] + Math.random() * r * ring[1], th: Math.random() * Math.PI * 2, y: (Math.random() - 0.5) * r * tall, sp: 0.4 + Math.random() * 0.6 }));
    return { pts: new THREE.Points(geo, mat), geo, mat, ps };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, color]);
  useEffect(() => () => (geo.dispose(), mat.dispose()), [geo, mat]);
  const k = useRef({ vis: 0, since: 0 });
  useFrame((_, dt) => {
    const s = k.current;
    s.vis += ((thinking ? 1 : 0) - s.vis) * Math.min(1, dt * 1.5);
    if (s.vis < 0.01) return void (pts.visible = false);
    pts.visible = true;
    s.since = thinking ? s.since + dt : 0;
    const deep = Math.min(1, s.since / 6);
    mat.opacity = 0.7 * s.vis;
    const a = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < N; i++) {
      const q = ps[i];
      q.th += dt * q.sp * (0.6 + deep);
      q.r -= dt * (0.35 + deep * 0.6) * q.sp * r;
      q.y *= 1 - dt * 0.4;
      if (q.r < r * 1.05) {
        q.r = r * ring[0] + Math.random() * r * ring[1];
        q.y = (Math.random() - 0.5) * r * tall;
      }
      a.setXYZ(i, Math.cos(q.th) * q.r, q.y * (q.r / (r * (ring[0] + ring[1]) * 0.77)), Math.sin(q.th) * q.r * 0.6);
    }
    a.needsUpdate = true;
  });
  return <primitive object={pts} />;
}
