import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Dancer, MotionClip, Stage, Vector3 } from '@prestage/shared';

export interface StageViewerProps {
  stage: Stage;
  dancers: Dancer[];
  motions: MotionClip[];
  playback: { playing: boolean; currentTimeMs: number; durationMs: number };
  selectedDancerId: string | null;
  onSelectDancer: (id: string) => void;
  onMoveDancer: (event: { dancerId: string; position: Vector3 }) => void;
  onViewChange: (view: Stage['view']) => void;
}

const SCALE = 40;
const PAD = 36;
const BONE_EDGES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32], [11, 0], [12, 0],
  [0, 7], [0, 8], [7, 9], [8, 10],
];

type Rig = {
  root: THREE.Group;
  joints: THREE.Mesh[];
  bones: THREE.Mesh[];
  head: THREE.Mesh;
  hands: [THREE.Mesh, THREE.Mesh];
  feet: [THREE.Mesh, THREE.Mesh];
  floorRing: THREE.Mesh;
};

function makeRestPose(height: number): THREE.Vector3[] {
  const p = Array.from({ length: 33 }, () => new THREE.Vector3(0, height * 0.01, 0));
  const put = (i: number, x: number, y: number, z = 0) => p[i]!.set(x * height, (y - 0.51) * height, z * height);
  put(0, 0, 0.9); put(7, -0.035, 0.91); put(8, 0.035, 0.91); put(9, -0.06, 0.9); put(10, 0.06, 0.9);
  put(11, -0.18, 0.82); put(12, 0.18, 0.82); put(13, -0.35, 0.63); put(14, 0.35, 0.63);
  put(15, -0.49, 0.43); put(16, 0.49, 0.43); put(23, -0.105, 0.51); put(24, 0.105, 0.51);
  put(25, -0.12, 0.28); put(26, 0.12, 0.28); put(27, -0.12, 0.05); put(28, 0.12, 0.05);
  put(31, -0.12, 0.025, 0.08); put(32, 0.12, 0.025, 0.08);
  return p;
}

function makeRig(height: number, mirrored: boolean, selected: boolean): Rig {
  const root = new THREE.Group();
  root.scale.x = mirrored ? -1 : 1;
  const jointGeometry = new THREE.SphereGeometry(Math.max(0.035, height * 0.025), 10, 8);
  const jointMaterial = new THREE.MeshStandardMaterial({ color: selected ? '#756485' : '#9B8FAF', roughness: 0.72 });
  const boneMaterial = new THREE.MeshStandardMaterial({ color: selected ? '#514959' : '#8299AE', roughness: 0.7 });
  const joints = Array.from({ length: 33 }, () => {
    const mesh = new THREE.Mesh(jointGeometry, jointMaterial);
    root.add(mesh);
    return mesh;
  });
  const boneGeometry = new THREE.CylinderGeometry(Math.max(0.018, height * 0.012), Math.max(0.018, height * 0.012), 1, 7);
  const bones = BONE_EDGES.map(() => {
    const mesh = new THREE.Mesh(boneGeometry, boneMaterial);
    root.add(mesh);
    return mesh;
  });
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(height * 0.075, 16, 12),
    new THREE.MeshStandardMaterial({ color: selected ? '#756485' : '#9B8FAF', roughness: 0.7 }),
  );
  head.scale.set(0.88, 1.15, 0.95);
  root.add(head);
  const extremityMaterial = new THREE.MeshStandardMaterial({ color: selected ? '#756485' : '#9B8FAF', roughness: 0.72 });
  const handGeometry = new THREE.SphereGeometry(height * 0.035, 10, 8);
  const hands: [THREE.Mesh, THREE.Mesh] = [new THREE.Mesh(handGeometry, extremityMaterial), new THREE.Mesh(handGeometry, extremityMaterial)];
  hands.forEach((hand) => root.add(hand));
  const footGeometry = new THREE.BoxGeometry(height * 0.105, height * 0.045, height * 0.17);
  const feet: [THREE.Mesh, THREE.Mesh] = [new THREE.Mesh(footGeometry, extremityMaterial), new THREE.Mesh(footGeometry, extremityMaterial)];
  feet.forEach((foot) => root.add(foot));
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(height * 0.22, 0.018, 6, 36),
    new THREE.MeshBasicMaterial({ color: selected ? '#C18F91' : '#D8D1CA' }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.025;
  root.add(ring);
  const pose = makeRestPose(height);
  const rig = { root, joints, bones, head, hands, feet, floorRing: ring };
  updateRig(rig, pose, height);
  return rig;
}

function updateRig(rig: Rig, points: THREE.Vector3[], height: number) {
  const hipY = height * 0.51;
  let lowest = Infinity;
  points.forEach((point) => { lowest = Math.min(lowest, hipY + point.y); });
  const footOffset = Math.max(0, -lowest);
  points.forEach((point, i) => rig.joints[i]!.position.set(point.x, hipY + point.y + footOffset, point.z));
  rig.head.position.copy(rig.joints[0]!.position);
  rig.hands[0].position.copy(rig.joints[15]!.position);
  rig.hands[1].position.copy(rig.joints[16]!.position);
  rig.feet[0].position.copy(rig.joints[31]!.position);
  rig.feet[1].position.copy(rig.joints[32]!.position);
  rig.feet.forEach((foot) => { foot.position.y = Math.max(0.024, foot.position.y - height * 0.02); });
  BONE_EDGES.forEach(([a, b], i) => {
    const start = rig.joints[a]!.position;
    const end = rig.joints[b]!.position;
    const delta = new THREE.Vector3().subVectors(end, start);
    const bone = rig.bones[i]!;
    bone.position.copy(start).add(end).multiplyScalar(0.5);
    bone.scale.y = Math.max(delta.length(), 0.001);
    bone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  });
}

function getClipPose(clip: MotionClip, timeMs: number, height: number): THREE.Vector3[] {
  const frames = clip.frames;
  const t = Math.max(0, Math.min(clip.durationMs, timeMs));
  let before = frames[0]!;
  let after = frames[frames.length - 1]!;
  for (let i = 1; i < frames.length; i += 1) {
    if (frames[i]!.timeMs >= t) { before = frames[i - 1]!; after = frames[i]!; break; }
  }
  const span = after.timeMs - before.timeMs;
  const mix = span > 0 ? (t - before.timeMs) / span : 0;
  if (clip.source === 'mock') {
    const pose = makeRestPose(height);
    const leftWristY = THREE.MathUtils.lerp(before.landmarks[15]!.y, after.landmarks[15]!.y, mix);
    const rightWristY = THREE.MathUtils.lerp(before.landmarks[16]!.y, after.landmarks[16]!.y, mix);
    const lift = Math.max(0, ((leftWristY + rightWristY) / 2 - 0.4) * height / clip.referenceHeight);
    pose[13]!.y += lift * 0.48;
    pose[14]!.y += lift * 0.48;
    pose[15]!.y += lift;
    pose[16]!.y += lift;
    return pose;
  }
  return before.landmarks.map((left, i) => {
    const right = after.landmarks[i]!;
    return new THREE.Vector3(
      THREE.MathUtils.lerp(left.x, right.x, mix) * height / clip.referenceHeight,
      THREE.MathUtils.lerp(left.y, right.y, mix) * height / clip.referenceHeight,
      THREE.MathUtils.lerp(left.z, right.z, mix) * height / clip.referenceHeight,
    );
  });
}

function ThreeStage({ props }: { props: StageViewerProps }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const rigsRef = useRef(new Map<string, Rig>());
  const lastViewRef = useRef<Stage['view'] | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#E8E3DE');
    scene.fog = new THREE.Fog('#E8E3DE', 24, 70);
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 150);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    scene.add(new THREE.HemisphereLight('#FFFFFF', '#746C7B', 2.1));
    const key = new THREE.DirectionalLight('#FFFFFF', 2.2);
    key.position.set(-5, 10, 7);
    key.castShadow = true;
    scene.add(key);
    const fill = new THREE.DirectionalLight('#8299AE', 1.1);
    fill.position.set(7, 6, -5);
    scene.add(fill);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(props.stage.width, props.stage.depth),
      new THREE.MeshStandardMaterial({ color: '#45434B', roughness: 0.93, side: THREE.DoubleSide }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const gridPositions: number[] = [];
    for (let x = -props.stage.width / 2; x <= props.stage.width / 2 + 1e-6; x += 1) {
      gridPositions.push(x, 0.008, -props.stage.depth / 2, x, 0.008, props.stage.depth / 2);
    }
    for (let z = -props.stage.depth / 2; z <= props.stage.depth / 2 + 1e-6; z += 1) {
      gridPositions.push(-props.stage.width / 2, 0.008, z, props.stage.width / 2, 0.008, z);
    }
    const gridGeometry = new THREE.BufferGeometry();
    gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3));
    scene.add(new THREE.LineSegments(gridGeometry, new THREE.LineBasicMaterial({ color: '#A49CA7' })));
    const center = new THREE.Vector3(0, Math.max(0.5, props.stage.height * 0.45), 0);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(center);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2;
    controls.maxDistance = 60;
    controls.maxPolarAngle = Math.PI * 0.49;

    const resize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    let frameId = 0;
    const animate = () => {
      frameId = window.requestAnimationFrame(animate);
      const current = propsRef.current;
      const keep = new Set(current.dancers.map((dancer) => dancer.id));
      for (const [id, rig] of rigsRef.current) {
        if (!keep.has(id)) {
          scene.remove(rig.root);
          rig.root.traverse((object) => {
            if (object instanceof THREE.Mesh) {
              object.geometry.dispose();
              const materials = Array.isArray(object.material) ? object.material : [object.material];
              materials.forEach((material) => material.dispose());
            }
          });
          rigsRef.current.delete(id);
        }
      }
      current.dancers.forEach((dancer) => {
        let rig = rigsRef.current.get(dancer.id);
        if (!rig) {
          rig = makeRig(dancer.height, dancer.mirrored, dancer.id === current.selectedDancerId);
          rigsRef.current.set(dancer.id, rig);
          scene.add(rig.root);
        }
        rig.root.position.set(dancer.position.x, 0, dancer.position.z);
        rig.root.rotation.y = THREE.MathUtils.degToRad(dancer.facing);
        rig.root.scale.x = dancer.mirrored ? -1 : 1;
        const clip = current.motions.find((motion) => motion.id === dancer.motionId);
        const localTime = current.playback.currentTimeMs - dancer.offsetMs;
        if (clip && (current.playback.playing || localTime > 0) && localTime <= clip.durationMs) {
          updateRig(rig, getClipPose(clip, localTime, dancer.height), dancer.height);
        } else {
          updateRig(rig, makeRestPose(dancer.height), dancer.height);
        }
        const mat = rig.joints[0]!.material as THREE.MeshStandardMaterial;
        const boneMat = rig.bones[0]!.material as THREE.MeshStandardMaterial;
        mat.color.set(dancer.id === current.selectedDancerId ? '#756485' : '#9B8FAF');
        boneMat.color.set(dancer.id === current.selectedDancerId ? '#514959' : '#8299AE');
        const bodyColor = dancer.id === current.selectedDancerId ? '#756485' : '#9B8FAF';
        (rig.head.material as THREE.MeshStandardMaterial).color.set(bodyColor);
        (rig.hands[0].material as THREE.MeshStandardMaterial).color.set(bodyColor);
        (rig.feet[0].material as THREE.MeshStandardMaterial).color.set(bodyColor);
        (rig.floorRing.material as THREE.MeshBasicMaterial).color.set(dancer.id === current.selectedDancerId ? '#C18F91' : '#D8D1CA');
        rig.joints.forEach((joint) => { joint.castShadow = true; });
        rig.bones.forEach((bone) => { bone.castShadow = true; });
        rig.head.castShadow = true;
        rig.hands.forEach((hand) => { hand.castShadow = true; });
        rig.feet.forEach((foot) => { foot.castShadow = true; });
      });
      if (lastViewRef.current !== current.stage.view) {
        const target = new THREE.Vector3(0, Math.max(0.5, current.stage.height * 0.45), 0);
        const radius = Math.max(current.stage.width, current.stage.depth) * 1.15;
        if (current.stage.view === 'front') {
          camera.position.set(0, Math.max(2.2, current.stage.height + 2), radius);
        } else if (current.stage.view === 'side') {
          camera.position.set(radius, Math.max(2.2, current.stage.height + 2), 0);
        } else {
          const judge = current.stage.judgePosition;
          camera.position.set(judge.x, Math.max(1, judge.y), judge.z);
        }
        controls.target.copy(target);
        controls.update();
        lastViewRef.current = current.stage.view;
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onClick = (event: MouseEvent) => {
      const current = propsRef.current;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const objects = [...rigsRef.current.values()].flatMap((rig) => rig.joints);
      const hit = raycaster.intersectObjects(objects, false)[0];
      if (hit) {
        for (const [id, rig] of rigsRef.current) if (rig.joints.includes(hit.object as THREE.Mesh)) current.onSelectDancer(id);
      }
    };
    renderer.domElement.addEventListener('click', onClick);

    return () => {
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
      renderer.domElement.removeEventListener('click', onClick);
      controls.dispose();
      rigsRef.current.forEach((rig) => {
        scene.remove(rig.root);
        rig.root.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.geometry.dispose();
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            materials.forEach((material) => material.dispose());
          }
        });
      });
      rigsRef.current.clear();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [
    props.stage.depth,
    props.stage.height,
    props.stage.judgePosition.x,
    props.stage.judgePosition.y,
    props.stage.judgePosition.z,
    props.stage.width,
  ]);

  return <div ref={hostRef} className="stage-three" role="img" aria-label="可互動的 3D 舞台與骨架舞者" style={{ width: '100%', height: '100%', minHeight: 360, overflow: 'hidden', borderRadius: 8 }} />;
}

export function StageViewer(props: StageViewerProps) {
  const { stage, dancers, selectedDancerId, onSelectDancer, onMoveDancer } = props;
  const ref = useRef<SVGSVGElement>(null);
  if (stage.view !== 'top') return <ThreeStage props={props} />;
  const width = stage.width * SCALE;
  const depth = stage.depth * SCALE;
  return (
    <svg
        ref={ref}
        className="stage-svg"
        viewBox={`0 0 ${width + PAD * 2} ${depth + PAD * 2 + 30}`}
        role="group"
        aria-label="舞台俯視圖，點選舞者後可點擊舞台修改位置"
      >
      <defs>
        <pattern id="grid" width={SCALE} height={SCALE} patternUnits="userSpaceOnUse">
          <path d={`M ${SCALE} 0 L 0 0 0 ${SCALE}`} fill="none" stroke="var(--card)" strokeOpacity="0.10" strokeWidth="1" />
        </pattern>
      </defs>
      <rect x={PAD} y={PAD} width={width} height={depth} rx="3" fill="var(--stage-floor)" stroke="var(--stage-outline)" />
      <rect
        x={PAD} y={PAD} width={width} height={depth} fill="url(#grid)"
        onClick={(event) => {
          if (!selectedDancerId || !ref.current) return;
          const point = ref.current.createSVGPoint();
          point.x = event.clientX; point.y = event.clientY;
          const matrix = ref.current.getScreenCTM();
          if (!matrix) return;
          const local = point.matrixTransform(matrix.inverse());
          onMoveDancer({ dancerId: selectedDancerId, position: {
            x: Math.round(((local.x - PAD) / SCALE - stage.width / 2) * 100) / 100,
            y: 0,
            z: Math.round(((local.y - PAD) / SCALE - stage.depth / 2) * 100) / 100,
          } });
        }}
      />
      <line x1={PAD + width / 2} x2={PAD + width / 2} y1={PAD} y2={PAD + depth} stroke="var(--stage-centerline)" strokeOpacity=".4" strokeDasharray="4 6" pointerEvents="none" />
      <text x={PAD + width / 2} y={20} textAnchor="middle" className="stage-label">後台 −Z</text>
      <text x={PAD + width / 2} y={PAD + depth + 27} textAnchor="middle" className="stage-label">觀眾 / 評審 +Z</text>
      {dancers.map((dancer, i) => {
        const x = PAD + (dancer.position.x + stage.width / 2) * SCALE;
        const y = PAD + (dancer.position.z + stage.depth / 2) * SCALE;
        const selected = dancer.id === selectedDancerId;
        return (
          <g key={dancer.id} transform={`translate(${x} ${y})`} tabIndex={0} role="button"
            aria-label={`${dancer.name}，X ${dancer.position.x}，Z ${dancer.position.z}`}
            onClick={() => onSelectDancer(dancer.id)}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectDancer(dancer.id); } }}
            className="dancer-marker">
            {selected && <circle r="22" fill="none" stroke="var(--marker-ring)" strokeDasharray="3 3" />}
            <circle r={12 + (dancer.height - 1.5) * 5} fill={selected ? 'var(--marker-selected)' : 'var(--marker-fill)'} stroke={selected ? 'var(--marker-stroke-selected)' : 'var(--marker-stroke)'} strokeWidth="1.5" />
            <path d="M -4 17 L 0 23 L 4 17" fill={selected ? 'var(--marker-facing-selected)' : 'var(--marker-facing)'} transform={`rotate(${-dancer.facing})`} />
            <text y="4" textAnchor="middle" fontSize="10" fill="var(--marker-text)" fontWeight="700">{String(i + 1).padStart(2, '0')}</text>
            {dancer.mirrored && <text x="17" y="-13" fill="var(--marker-mirror)" fontSize="10">鏡</text>}
          </g>
        );
      })}
    </svg>
  );
}
