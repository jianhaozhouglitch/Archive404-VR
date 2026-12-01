import * as THREE from 'three';

/**
 * 画作表面自定义 Shader：
 * - 未修复状态：覆盖动态电视雪花噪点、扫描线与有机蔓延的黑色墨迹
 * - 手掌贴合入画（uTouch 0 -> 1）：以接触点为圆心将噪点与墨迹化开，油画色彩泛起光晕并饱满涌现
 * - 已修复状态（uRestore -> 1）：噪点与墨迹完全褪去，恢复清晰饱满的原作油画
 */
export function createPaintingShaderMaterial(texture, accentHex = '#e6b85c') {
  const accent = new THREE.Color(accentHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: texture },
      uTime: { value: 0 },
      uRestore: { value: 0 },
      uTouch: { value: 0 },
      uTouchCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uHover: { value: 0 },
      uWarmth: { value: 0 },
      uAccent: { value: accent }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uRestore;
      uniform float uTouch;
      uniform vec2 uTouchCenter;
      uniform float uHover;
      uniform float uWarmth;
      uniform vec3 uAccent;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.52;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += amp * noise(p);
          p = rot * p * 2.03 + vec2(1.7, 9.2);
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = vUv;
        float corruption = 1.0 - clamp(uRestore, 0.0, 1.0);

        // 微弱信号抖动（仅在未修复且未化开时）
        float glitchLine = step(0.985, hash(vec2(floor(uv.y * 42.0), floor(uTime * 10.0))));
        vec2 sampleUv = uv;
        sampleUv.x += (glitchLine - 0.5) * 0.012 * corruption * (1.0 - uTouch);

        vec3 painting = texture2D(uMap, clamp(sampleUv, 0.002, 0.998)).rgb;

        // 博物馆展灯轻柔照明渐变（上方微亮，四角轻暗角）
        float topSpot = mix(0.86, 1.09, smoothstep(0.0, 0.95, uv.y));
        float vignette = 1.0 - 0.16 * dot((uv - 0.5) * 1.4, (uv - 0.5) * 1.4);
        vec3 litPainting = painting * topSpot * vignette;

        // 尾声暖色温微调
        vec3 warmTint = vec3(1.04, 1.00, 0.93);
        litPainting *= mix(vec3(1.0), warmTint, uWarmth * 0.65);

        // 未修复时压暗去饱和底稿
        float luma = dot(litPainting, vec3(0.299, 0.587, 0.114));
        vec3 fadedPainting = mix(vec3(luma), litPainting, 0.38) * 0.62;

        // 电视雪花噪点
        float grainFast = hash(floor(uv * vec2(320.0, 240.0)) + floor(uTime * 28.0));
        float grainFine = hash(floor(uv * vec2(640.0, 480.0)) + floor(uTime * 19.0));
        float scanline = 0.88 + 0.12 * sin(uv.y * 260.0 + uTime * 8.0);
        float snowVal = mix(grainFast, grainFine, 0.45) * scanline;
        vec3 snowColor = vec3(0.76, 0.79, 0.83) * (0.28 + 0.72 * snowVal);

        // 有机流动黑色墨迹
        vec2 inkUv = uv * vec2(3.6, 2.8);
        float n1 = fbm(inkUv + vec2(uTime * 0.045, -uTime * 0.032));
        float n2 = fbm(inkUv * 1.9 - vec2(uTime * 0.03, uTime * 0.05) + n1 * 1.2);
        float inkMask = smoothstep(0.42, 0.68, n2);
        float inkCore = smoothstep(0.55, 0.74, n2);
        vec3 inkColor = mix(vec3(0.06, 0.07, 0.085), vec3(0.015, 0.018, 0.024), inkCore);

        // 合成侵蚀态表面：隐约原画 + 电视雪花 + 黑色墨迹
        vec3 corrupted = mix(fadedPainting, snowColor, 0.56);
        corrupted = mix(corrupted, inkColor, inkMask * 0.88);

        // 触碰/贴掌化开溶解半径
        vec2 aspectDelta = (uv - uTouchCenter) * vec2(1.333, 1.0);
        float dist = length(aspectDelta);
        float organicWave = (fbm(uv * 5.5 + uTime * 0.4) - 0.5) * 0.22;
        float touchRadius = uTouch * 1.55;
        float clearedByTouch = 1.0 - smoothstep(touchRadius - 0.22, touchRadius + 0.06, dist + organicWave);

        // 化开波纹前沿的油画色彩高光环
        float edgeBand = smoothstep(0.0, 0.5, clearedByTouch) * (1.0 - smoothstep(0.5, 1.0, clearedByTouch));
        float palmGlow = exp(-dist * dist * 16.0) * smoothstep(0.0, 0.25, uTouch) * (1.0 - smoothstep(0.65, 1.0, uTouch));

        // 结合永久修复度与当前触碰化开度
        float revealFactor = clamp(max(uRestore, clearedByTouch), 0.0, 1.0);
        vec3 vividPainting = litPainting * (1.0 + clearedByTouch * 0.22);
        vec3 finalColor = mix(corrupted, vividPainting, revealFactor);

        // 波纹边缘与掌心微光
        vec3 rippleGlow = mix(uAccent, vec3(1.0, 0.96, 0.86), 0.45);
        finalColor += rippleGlow * edgeBand * 0.65 * smoothstep(0.01, 0.12, uTouch);
        finalColor += vec3(0.95, 0.97, 1.0) * palmGlow * 0.42;

        // 瞄准画作时的极克制边缘呼吸高亮
        float border = max(
          smoothstep(0.46, 0.5, abs(uv.x - 0.5)),
          smoothstep(0.46, 0.5, abs(uv.y - 0.5))
        );
        float pulse = 0.65 + 0.35 * sin(uTime * 3.0);
        finalColor += mix(vec3(0.85, 0.91, 0.98), uAccent, max(uRestore, uWarmth)) * border * uHover * 0.28 * pulse;

        gl_FragColor = vec4(finalColor, 1.0);
      }
    `
  });
}

/**
 * 第四面主墙妻子肖像画显影 + 《微风中的蓝纱》实时微风动态 Shader：
 * - uReveal = 0 时完全隐于空白主墙；
 * - 三束暖光汇聚后，从中心泛起温暖光晕，如油彩显影般浮现完整肖像；
 * - 完整移植《微风中的蓝纱》14 秒无缝循环微风位移算法至 GPU，脸部/帽子/衣身/签名保持静止，蓝色纱巾在微风中轻盈摆动。
 */
export function createPortraitRevealMaterial(texture) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMap: { value: texture },
      uReveal: { value: 0 },
      uTime: { value: 0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uReveal;
      uniform float uTime;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float veilOval(vec2 p, vec2 c, vec2 r) {
        vec2 d = (p - c) / r;
        return 1.0 - smoothstep(0.52, 1.0, dot(d, d));
      }

      float veilRibbon(vec2 p, vec2 a, vec2 b, float radius) {
        vec2 ab = b - a;
        float lenSq = dot(ab, ab);
        float rSq = radius * radius;
        vec2 ap = p - a;
        float along = clamp(dot(ap, ab) / lenSq, 0.0, 1.0);
        vec2 gap = ap - along * ab;
        return 1.0 - smoothstep(rSq * 0.07, rSq, dot(gap, gap));
      }

      float veilFaceMask(vec2 p) {
        float across = 1.0 - smoothstep(0.123, 0.175, abs(p.x - 0.466));
        float down = 1.0 - smoothstep(0.125, 0.168, abs(p.y - 0.526));
        return across * down;
      }

      void main() {
        vec2 uv = vUv;
        // 转换到与《微风中的蓝纱.html》完全一致的左上角原点坐标系
        vec2 p = vec2(uv.x, 1.0 - uv.y);

        float leftW = max(
          max(
            veilRibbon(p, vec2(0.045, 0.357), vec2(0.365, 0.281), 0.079) * 0.80,
            veilRibbon(p, vec2(0.035, 0.802), vec2(0.338, 0.633), 0.082) * 0.88
          ),
          veilRibbon(p, vec2(0.246, 0.940), vec2(0.542, 0.688), 0.105)
        );

        float rightW = max(
          max(
            veilRibbon(p, vec2(0.850, 0.278), vec2(0.920, 0.412), 0.060) * 0.48,
            veilRibbon(p, vec2(0.923, 0.417), vec2(0.877, 0.576), 0.062) * 0.77
          ),
          veilRibbon(p, vec2(0.882, 0.569), vec2(0.817, 0.636), 0.064) * 0.77
        );

        vec2 sampleUv = uv;
        if (leftW + rightW > 0.0001) {
          float pinned = max(
            max(veilFaceMask(p), veilOval(p, vec2(0.543, 0.279), vec2(0.242, 0.128))),
            max(veilOval(p, vec2(0.798, 0.818), vec2(0.188, 0.195)), veilOval(p, vec2(0.171, 0.972), vec2(0.089, 0.027)))
          );
          float edgeX = smoothstep(0.0, 0.060, min(p.x, 1.0 - p.x));
          float edgeY = smoothstep(0.0, 0.045, min(p.y, 1.0 - p.y));
          float weight = (1.0 - pinned) * edgeX * edgeY;

          if (weight * (leftW + rightW) > 0.001) {
            float angle = mod(uTime, 14.0) / 14.0 * 6.28318530718;
            float gust = 0.83 + 0.18 * sin(angle + 0.55) + 0.12 * sin(3.0 * angle - 0.8);
            float s2 = sin(2.0 * angle);
            float c2 = cos(2.0 * angle);
            float phase = p.x * 7.4 - p.y * 6.7;
            float sp = sin(phase);
            float cp = cos(phase);
            float wave = sp * c2 + cp * s2;
            float lift = cp * c2 - sp * s2;
            float ripple = 2.0 * wave * lift;

            float lw = leftW * weight;
            float rw = rightW * weight;
            float dx = 0.019 * gust * (lw * (0.16 + 0.84 * wave + 0.24 * ripple)
                                     + rw * (0.59 * wave - 0.77 * lift - 0.18 * ripple));
            float dy = 0.017 * gust * (lw * (0.10 + 0.63 * lift - 0.69 * wave + 0.23 * ripple)
                                     + rw * (0.86 * lift + 0.20 * ripple));

            vec2 displacedP = clamp(p + vec2(dx, dy), vec2(0.001), vec2(0.999));
            sampleUv = vec2(displacedP.x, 1.0 - displacedP.y);
          }
        }

        vec3 col = texture2D(uMap, sampleUv).rgb;
        vec2 d = (uv - 0.5) * vec2(0.79455, 1.0);
        float dist = length(d);
        float n = noise(uv * 7.0 + uTime * 0.15) * 0.16 + noise(uv * 15.0) * 0.07;
        float radius = uReveal * 1.25;
        float mask = 1.0 - smoothstep(radius - 0.26, radius + 0.04, dist + n);
        float glowEdge = smoothstep(0.05, 0.55, mask) * (1.0 - smoothstep(0.55, 0.98, mask));
        vec3 warmGlow = vec3(1.0, 0.87, 0.62);

        // 边缘轻微柔和过渡
        float softFrame = smoothstep(0.0, 0.014, uv.x) * smoothstep(0.0, 0.014, 1.0 - uv.x)
                        * smoothstep(0.0, 0.014, uv.y) * smoothstep(0.0, 0.014, 1.0 - uv.y);

        vec3 finalCol = col * vec3(1.02, 1.0, 0.96) + warmGlow * glowEdge * 0.52;
        float alpha = mask * softFrame * smoothstep(0.0, 0.06, uReveal);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(finalCol, alpha);
      }
    `
  });
}

/**
 * 尾声三束汇聚暖光的体积光束 Shader
 */
export function createLightBeamMaterial(hex = '#ffdca0') {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(hex) },
      uIntensity: { value: 0 },
      uTime: { value: 0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;

      void main() {
        float facing = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float edge = pow(facing, 1.75);
        // 沿光束长度方向两端柔和淡入淡出
        float along = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.08, vUv.y);
        // 细微流动光波
        float shimmer = 0.82 + 0.18 * sin(vUv.y * 16.0 - uTime * 2.6);
        float alpha = edge * along * shimmer * uIntensity * 0.42;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor * (1.0 + edge * 0.35), alpha);
      }
    `
  });
}

/**
 * 入画穿越时的 3D 油画笔触色彩粒子涌流
 */
export function createPaintSwirlSystem(scene) {
  const count = 260;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4); // angle, radius, speed, phase

  for (let i = 0; i < count; i++) {
    seeds[i * 4] = Math.random() * Math.PI * 2;
    seeds[i * 4 + 1] = 0.25 + Math.random() * 1.45;
    seeds[i * 4 + 2] = 0.65 + Math.random() * 0.95;
    seeds[i * 4 + 3] = Math.random();
  }

  // 生成油画笔触点纹理
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(32, 32, 28, 17, 0.35, 0, Math.PI * 2);
  ctx.fill();
  const brushTex = new THREE.CanvasTexture(canvas);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.24,
    map: brushTex,
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.NormalBlending
  });

  const points = new THREE.Points(geo, mat);
  points.visible = false;
  points.frustumCulled = false;
  scene.add(points);

  const origin = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const tmpColor = new THREE.Color();

  return {
    activate(centerWorld, normalWorld, hexPalette) {
      origin.copy(centerWorld);
      normal.copy(normalWorld).normalize();
      right.crossVectors(up, normal).normalize();
      const palette = (hexPalette || ['#f0c654', '#396aa3', '#e8d8b5']).map(h => new THREE.Color(h));
      for (let i = 0; i < count; i++) {
        tmpColor.copy(palette[i % palette.length]);
        tmpColor.offsetHSL((Math.random() - 0.5) * 0.04, 0, (Math.random() - 0.5) * 0.1);
        colors[i * 3] = tmpColor.r;
        colors[i * 3 + 1] = tmpColor.g;
        colors[i * 3 + 2] = tmpColor.b;
      }
      geo.attributes.color.needsUpdate = true;
      points.visible = true;
      mat.opacity = 0;
    },
    update(progress, cameraPos) {
      if (!points.visible) return;
      const eased = progress * progress * (3 - 2 * progress);
      mat.opacity = Math.min(0.95, Math.sin(Math.min(1, progress) * Math.PI) * 1.45 + progress * 0.5);
      mat.size = 0.18 + eased * 0.42;
      const travelDist = Math.max(2.6, origin.distanceTo(cameraPos) + 0.9);
      for (let i = 0; i < count; i++) {
        const baseAngle = seeds[i * 4];
        const baseR = seeds[i * 4 + 1];
        const speed = seeds[i * 4 + 2];
        const phase = seeds[i * 4 + 3];

        const p = Math.min(1.25, Math.max(0, (progress * 1.25 - phase * 0.35) * speed));
        const swirlAngle = baseAngle + p * 2.8;
        const r = baseR * (1.05 - p * 0.42);
        const along = p * travelDist;

        const px = origin.x + normal.x * along + right.x * Math.cos(swirlAngle) * r * 1.25;
        const py = origin.y + normal.y * along + Math.sin(swirlAngle) * r * 0.92;
        const pz = origin.z + normal.z * along + right.z * Math.cos(swirlAngle) * r * 1.25;

        positions[i * 3] = px;
        positions[i * 3 + 1] = py;
        positions[i * 3 + 2] = pz;
      }
      geo.attributes.position.needsUpdate = true;
    },
    hide() {
      points.visible = false;
      mat.opacity = 0;
      mat.size = 0.24;
    },
    isVisible() {
      return points.visible;
    }
  };
}
