import * as THREE from "three";

/*
 * Two small shaders, lit from one sun. A surface that lies flat on the paper
 * gets exactly its base colour, so the flat view matches the brand frame.
 * Surfaces that turn toward or away from the sun get lighter or darker, which
 * gives the bow and the opening flaps their 3D shape.
 */

/** The sun, from the upper left of the screen. World: x right, -z up, +y to the viewer. */
export const SUN = new THREE.Vector3(-0.45, 1, -0.6).normalize();

const vertex = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const satinFragment = /* glsl */ `
  uniform vec3 uSun;
  uniform vec3 uLight;
  uniform vec3 uDark;
  uniform vec2 uView;
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uOpacity;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;

  void main() {
    vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    // The brand silver: pink-white at the upper left, grey at the lower right.
    float t = 0.58 * (vWorld.x / uView.x + 0.5) + 0.42 * (vWorld.z / uView.y + 0.5);
    vec3 base = mix(uLight, uDark, smoothstep(0.1, 0.85, t));
    if (uHasMap > 0.5) {
      vec4 print = texture2D(uMap, vUv);
      base = mix(base, print.rgb, print.a * 0.82);
    }
    // Flat on the paper = 1. Turned to the sun: lighter. Turned away: darker.
    float k = dot(n, uSun) / uSun.y;
    float shade = mix(0.58, 1.0, clamp(k, 0.0, 1.0)) + 0.12 * clamp(k - 1.0, 0.0, 1.0);
    // A soft satin sheen that moves with the angle to the eye.
    vec3 eye = normalize(cameraPosition - vWorld);
    float sheen = pow(max(dot(n, normalize(uSun + eye)), 0.0), 28.0);
    float rim = pow(1.0 - max(dot(n, eye), 0.0), 3.0);
    vec3 color = base * shade + vec3(0.22) * sheen * (1.0 - smoothstep(0.98, 1.0, n.y)) + vec3(0.06) * rim;
    gl_FragColor = vec4(color, uOpacity);
    #include <colorspace_fragment>
  }
`;

const paperFragment = /* glsl */ `
  uniform vec3 uSun;
  uniform sampler2D uMap;
  uniform vec3 uBack;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;

  void main() {
    vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 base = gl_FrontFacing ? texture2D(uMap, vUv).rgb : uBack;
    float k = dot(n, uSun) / uSun.y;
    float shade = mix(0.78, 1.0, clamp(k, 0.0, 1.0)) + 0.08 * clamp(k - 1.0, 0.0, 1.0);
    gl_FragColor = vec4(base * shade, 1.0);
    #include <colorspace_fragment>
  }
`;

export function satinMaterial(view: { vw: number; vh: number }, map: THREE.Texture | null = null) {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: satinFragment,
    side: THREE.DoubleSide,
    transparent: false,
    uniforms: {
      uSun: { value: SUN },
      uLight: { value: new THREE.Color("#fdf7f8") },
      uDark: { value: new THREE.Color("#bcbcbc") },
      uView: { value: new THREE.Vector2(view.vw, view.vh) },
      uMap: { value: map },
      uHasMap: { value: map ? 1 : 0 },
      uOpacity: { value: 1 },
    },
  });
}

export function paperMaterial(map: THREE.Texture) {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: paperFragment,
    side: THREE.DoubleSide,
    uniforms: {
      uSun: { value: SUN },
      uMap: { value: map },
      uBack: { value: new THREE.Color("#eef6fd") },
    },
  });
}
