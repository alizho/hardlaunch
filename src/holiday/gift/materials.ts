import * as THREE from "three";

/*
 * The paper is a small shader, lit from one sun: where it lies flat it gets
 * exactly its base colour, so the flat view matches the brand frame. The
 * ribbon is a physical satin material, lit by the scene.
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

/**
 * White satin: a soft, directional sheen along the weave, a faint gloss, and
 * real light and shadow from the scene. The print, if any, sits in the weave.
 */
export function satinMaterial(map: THREE.Texture | null = null) {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#b4b1b8"),
    map,
    roughness: 0.38,
    metalness: 0,
    anisotropy: 0.75,
    anisotropyRotation: 0,
    sheen: 0.15,
    sheenRoughness: 0.32,
    sheenColor: new THREE.Color("#ffffff"),
    specularIntensity: 0.55,
    envMapIntensity: 0.12,
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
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
