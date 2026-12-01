import * as T from 'three';

const BIRDS_PER_FLOCK = 14;
const MAX_FLOCKS = 8;
const FLOCK_LIFETIME = 2.7;

// Scene-space heading keeps every flock aligned when the player turns or flies.
export const flockHeading = new T.Vector3(1, 0.34, -0.28).normalize();
const sideways = new T.Vector3().crossVectors(T.Object3D.DEFAULT_UP, flockHeading).normalize();
const birdUp = new T.Vector3().crossVectors(flockHeading, sideways);

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uHeading;
  uniform vec3 uSideways;
  uniform vec3 uBirdUp;
  attribute vec4 aBirth;
  attribute vec4 aVariation;
  attribute float aWing;
  varying float vAlpha;
  varying float vTone;

  void main() {
    vec4 seed = aVariation;
    float age = uTime - aBirth.w;
    if (age < 0.0 || age >= ${FLOCK_LIFETIME}) {
      vAlpha = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float spread = 1.0 - exp(-1.45 * age);
    float lane = seed.y * 2.0 - 1.0;
    float level = seed.z * 2.0 - 1.0;
    float travel = age * (2.65 + 1.75 * seed.x + 0.31 * age);
    vec3 center = aBirth.xyz
      + uHeading * (travel + (seed.w - 0.5) * 0.32)
      + uSideways * lane * (0.17 + 1.30 * spread)
      + uBirdUp * level * (0.64 + 0.63 * spread);

    float phase = age * mix(12.0, 20.0, seed.x) + seed.w * 6.2831853;
    float flap = 0.22 + 0.82 * sin(phase);
    center += uBirdUp * (0.065 * sin(phase + 0.9) * spread);

    vec3 p = position;
    float wingLength = max(abs(p.x) - 0.042, 0.0) * aWing;
    p.y += sin(flap) * wingLength;
    p.x += sign(p.x) * (cos(flap) - 1.0) * wingLength;
    p.z -= abs(sin(flap)) * wingLength * 0.15;
    float size = mix(0.44, 0.78, seed.w);
    vec3 world = center + size * (uSideways * p.x + uBirdUp * p.y + uHeading * p.z);

    vAlpha = smoothstep(0.0, mix(0.10, 0.27, seed.w), age)
      * (1.0 - smoothstep(mix(1.35, 1.78, seed.x), mix(2.22, 2.65, seed.x), age));
    vTone = seed.z;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uInk;
  uniform vec3 uSlate;
  varying float vAlpha;
  varying float vTone;

  void main() {
    if (vAlpha < 0.01) discard;
    gl_FragColor = vec4(mix(uInk, uSlate, vTone), vAlpha * mix(0.98, 0.64, vTone));
    #include <colorspace_fragment>
  }
`;

function createBirdGeometry() {
  const positions = [];
  const wings = [];

  function addSilhouette(points, deformWing, map) {
    const contour = points.map(([x, y]) => new T.Vector2(x, y));
    for (const triangle of T.ShapeUtils.triangulateShape(contour, [])) {
      for (const index of triangle) {
        positions.push(...map(contour[index]));
        wings.push(deformWing);
      }
    }
  }

  // Two intersecting profiles keep the head and tail visible from below and from the side.
  addSilhouette([
    [0, 0.32], [0.048, 0.23], [0.079, 0.15], [0.076, 0],
    [0.044, -0.16], [0.09, -0.33], [0, -0.265],
    [-0.09, -0.33], [-0.044, -0.16], [-0.076, 0], [-0.079, 0.15], [-0.048, 0.23]
  ], 0, ({ x, y }) => [x, 0, y]);
  addSilhouette([
    [0, 0.36], [0.055, 0.25], [0.07, 0.16], [0.05, 0.01],
    [0.018, -0.32], [-0.023, -0.28], [-0.064, -0.04], [-0.043, 0.17]
  ], 0, ({ x, y }) => [0, x, y]);

  const wing = [
    [0.04, 0.10], [0.17, 0.19], [0.29, 0.20], [0.42, 0.14], [0.62, -0.04],
    [0.49, -0.012], [0.45, -0.038], [0.37, -0.029], [0.32, -0.097],
    [0.25, -0.104], [0.19, -0.157], [0.053, -0.14]
  ];
  for (const side of [-1, 1]) {
    addSilhouette(wing, 1, ({ x, y }) => [side * x, 0, y]);
  }

  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aWing', new T.Float32BufferAttribute(wings, 1));
  return geometry;
}

export function createBowlerFlock(scene) {
  const geometry = createBirdGeometry();
  const count = MAX_FLOCKS * BIRDS_PER_FLOCK;
  const birth = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage);
  const variation = new T.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('aBirth', birth);
  geometry.setAttribute('aVariation', variation);
  geometry.instanceCount = 0;

  const time = { value: 0 };
  const material = new T.ShaderMaterial({
    uniforms: {
      uTime: time,
      uHeading: { value: flockHeading },
      uSideways: { value: sideways },
      uBirdUp: { value: birdUp },
      uInk: { value: new T.Color(0x202730) },
      uSlate: { value: new T.Color(0x626e79) }
    },
    vertexShader,
    fragmentShader,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'bowler-birds';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 3;
  scene.add(mesh);

  let nextFlock = 0;
  let lastSpawn = -FLOCK_LIFETIME;

  function spawn(x, y, z) {
    const first = nextFlock * BIRDS_PER_FLOCK;
    const end = first + BIRDS_PER_FLOCK;
    for (let i = first; i < end; i++) {
      birth.setXYZW(i, x, y, z, time.value);
      variation.setXYZW(i, (i - first + Math.random()) / BIRDS_PER_FLOCK, Math.random(), Math.random(), Math.random());
    }
    for (const attribute of [birth, variation]) {
      attribute.addUpdateRange(first * 4, BIRDS_PER_FLOCK * 4);
      attribute.needsUpdate = true;
    }
    geometry.instanceCount = Math.max(geometry.instanceCount, end);
    nextFlock = (nextFlock + 1) % MAX_FLOCKS;
    lastSpawn = time.value;
    mesh.visible = true;
  }

  function update(dt) {
    time.value += dt;
    if (time.value - lastSpawn >= FLOCK_LIFETIME) {
      mesh.visible = false;
      geometry.instanceCount = 0;
      nextFlock = 0;
    }
  }

  function dispose() {
    scene.remove(mesh);
    geometry.dispose();
    material.dispose();
  }

  return { spawn, update, dispose };
}
