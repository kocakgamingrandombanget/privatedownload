import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { unzipSync } from "fflate";

const packageCache = new Map();
let activeViewerClose = null;
const faceGroups = [
  { name: "east", group: 0, widthAxis: 2, heightAxis: 1 },
  { name: "west", group: 1, widthAxis: 2, heightAxis: 1 },
  { name: "up", group: 2, widthAxis: 0, heightAxis: 2 },
  { name: "down", group: 3, widthAxis: 0, heightAxis: 2 },
  { name: "south", group: 4, widthAxis: 0, heightAxis: 1 },
  { name: "north", group: 5, widthAxis: 0, heightAxis: 1 },
];

const vec3 = (v, fallback = [0, 0, 0]) =>
  Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) ? [...v] : [...fallback];
const record = (v) => !!v && typeof v === "object" && !Array.isArray(v);

function faceUvMap(raw, size) {
  if (Array.isArray(raw)) {
    const [u, v] = raw;
    const [w, h, d] = size;
    return {
      up: { origin: [u + d, v], size: [w, d], rotation: 0 },
      down: { origin: [u + d + w, v], size: [w, d], rotation: 0 },
      west: { origin: [u, v + d], size: [d, h], rotation: 0 },
      north: { origin: [u + d, v + d], size: [w, h], rotation: 0 },
      east: { origin: [u + d + w, v + d], size: [d, h], rotation: 0 },
      south: { origin: [u + d + w + d, v + d], size: [w, h], rotation: 0 },
    };
  }
  if (!record(raw)) throw new Error("Preview geometry UV is invalid.");
  const result = {};
  for (const face of faceGroups) {
    const spec = raw[face.name];
    if (spec === undefined) continue;
    if (!record(spec) || !Array.isArray(spec.uv)) throw new Error("Preview face UV is invalid.");
    const defaultSize = [size[face.widthAxis], size[face.heightAxis]];
    const uvSize = spec.uv_size === undefined ? defaultSize : spec.uv_size;
    const rotation = spec.uv_rotation ?? 0;
    if (spec.uv.length !== 2 || !spec.uv.every(Number.isFinite) ||
        !Array.isArray(uvSize) || uvSize.length !== 2 || !uvSize.every(Number.isFinite) ||
        ![0, 90, 180, 270].includes(rotation)) throw new Error("Preview face UV values are invalid.");
    result[face.name] = { origin: [...spec.uv], size: [...uvSize], rotation };
  }
  return result;
}

function faceCoordinates(face, x, y, z, min, max) {
  switch (face) {
    case "north": return [x - min[0], max[1] - y];
    case "south": return [max[0] - x, max[1] - y];
    case "east": return [max[2] - z, max[1] - y];
    case "west": return [z - min[2], max[1] - y];
    case "up": return [x - min[0], max[2] - z];
    case "down": return [x - min[0], z - min[2]];
    default: throw new Error("Unknown Bedrock geometry face.");
  }
}

function assignFaceUvs(geometry, faceUvs, textureWidth, textureHeight, min, max, mirror) {
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  const index = geometry.getIndex();
  if (!index) throw new Error("Preview geometry index is missing.");
  for (const face of faceGroups) {
    const spec = faceUvs[face.name];
    if (!spec) continue;
    for (let offset = face.group * 6; offset < face.group * 6 + 6; offset++) {
      const vertex = index.getX(offset);
      const x = position.getX(vertex), y = position.getY(vertex), z = position.getZ(vertex);
      let [u, v] = faceCoordinates(face.name, x, y, z, min, max);
      const faceWidth = max[face.widthAxis] - min[face.widthAxis];
      const faceHeight = max[face.heightAxis] - min[face.heightAxis];
      u = faceWidth === 0 ? 0 : u / faceWidth;
      v = faceHeight === 0 ? 0 : v / faceHeight;
      if (mirror) u = 1 - u;
      if (spec.rotation) {
        const radians = spec.rotation * Math.PI / 180;
        const centeredU = u - 0.5, centeredV = v - 0.5;
        [u, v] = [
          centeredU * Math.cos(radians) - centeredV * Math.sin(radians) + 0.5,
          centeredU * Math.sin(radians) + centeredV * Math.cos(radians) + 0.5,
        ];
      }
      uv.setXY(vertex, (spec.origin[0] + u * spec.size[0]) / textureWidth,
        1 - (spec.origin[1] + v * spec.size[1]) / textureHeight);
    }
  }
  uv.needsUpdate = true;
}

const MATERIAL_MODES = [
  { transparent: false, doubleSided: false, emissive: false },
  { transparent: false, doubleSided: false, emissive: false },
  { transparent: false, doubleSided: true, emissive: false },
  { transparent: true, doubleSided: false, emissive: false },
  { transparent: true, doubleSided: false, emissive: false },
  { transparent: true, doubleSided: true, emissive: false },
  { transparent: true, doubleSided: false, emissive: false },
  { transparent: false, doubleSided: false, emissive: true },
  { transparent: true, doubleSided: false, emissive: true },
];

function makeMaterial(mode, texture) {
  if (!Number.isInteger(mode) || mode < 0 || mode >= MATERIAL_MODES.length) {
    throw new Error("NPC preview material mode is invalid.");
  }
  const config = MATERIAL_MODES[mode];
  const options = {
    map: texture,
    transparent: config.transparent,
    alphaTest: config.transparent ? 0 : 0.5,
    depthWrite: !config.transparent,
    side: config.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  };
  if (config.emissive) return new THREE.MeshBasicMaterial(options);
  return new THREE.MeshStandardMaterial({ ...options, roughness: 1, metalness: 0 });
}

function buildModel(geometry, texture, material) {
  const scale = 1 / 16;
  const root = new THREE.Group();
  root.name = geometry.identifier;
  const groups = new Map();
  const bones = new Map();

  for (const bone of geometry.bones) {
    if (!bone.name || groups.has(bone.name)) throw new Error("NPC bone name is invalid.");
    const group = new THREE.Group();
    group.name = bone.name;
    group.userData.boneName = bone.name;
    const rotation = vec3(bone.rotation);
    group.rotation.set(rotation[0] * Math.PI / 180, rotation[1] * Math.PI / 180, rotation[2] * Math.PI / 180, "XYZ");
    groups.set(bone.name, group);
    bones.set(bone.name, bone);
  }

  for (const [name, group] of groups) {
    const bone = bones.get(name);
    const parentName = typeof bone.parent === "string" ? bone.parent : "";
    const parent = parentName ? groups.get(parentName) : null;
    if (parentName && !parent) throw new Error("NPC bone parent is missing.");
    const pivot = vec3(bone.pivot);
    const parentPivot = parent ? vec3(bones.get(parentName).pivot) : [0, 0, 0];
    group.position.set(
      (pivot[0] - parentPivot[0]) * scale,
      (pivot[1] - parentPivot[1]) * scale,
      (pivot[2] - parentPivot[2]) * scale,
    );
    group.userData.basePosition = group.position.toArray();
    group.userData.baseRotation = group.rotation.toArray();
    group.userData.baseScale = group.scale.toArray();
    group.userData.unitScale = scale;
    (parent || root).add(group);

    for (const cube of (bone.neverRender === true ? [] : (bone.cubes || []))) {
      const origin = vec3(cube.origin);
      const size = vec3(cube.size);
      const inflate = typeof cube.inflate === "number" ? cube.inflate :
        (typeof bone.inflate === "number" ? bone.inflate : 0);
      const min = origin.map((v) => v - inflate);
      const max = origin.map((v, i) => v + size[i] + inflate);
      const dimensions = max.map((v, i) => v - min[i]);
      if (dimensions.some((v) => !Number.isFinite(v) || v <= 0)) throw new Error("NPC cube dimensions are invalid.");
      const center = min.map((v, i) => (v + max[i]) / 2);
      const cubePivot = cube.pivot === undefined ? [...center] : vec3(cube.pivot);
      if (cube.pivot !== undefined && geometry.formatVersion === "1.12.0") cubePivot[1] *= -1;
      const cubeGroup = new THREE.Group();
      const bonePivot = vec3(bone.pivot);
      cubeGroup.position.set(
        (cubePivot[0] - bonePivot[0]) * scale,
        (cubePivot[1] - bonePivot[1]) * scale,
        (cubePivot[2] - bonePivot[2]) * scale,
      );
      const rotation = vec3(cube.rotation);
      cubeGroup.rotation.set(rotation[0] * Math.PI / 180, rotation[1] * Math.PI / 180, rotation[2] * Math.PI / 180, "XYZ");
      const box = new THREE.BoxGeometry(dimensions[0] * scale, dimensions[1] * scale, dimensions[2] * scale);
      const faceUvs = faceUvMap(cube.uv, size);
      box.clearGroups();
      for (const face of faceGroups) if (faceUvs[face.name]) box.addGroup(face.group * 6, 6, face.group);
      assignFaceUvs(box, faceUvs, geometry.textureWidth, geometry.textureHeight,
        [-dimensions[0] / 2, -dimensions[1] / 2, -dimensions[2] / 2],
        [dimensions[0] / 2, dimensions[1] / 2, dimensions[2] / 2],
        cube.mirror === true || (cube.mirror === undefined && bone.mirror === true));
      const mesh = new THREE.Mesh(box, faceGroups.map(() => material));
      mesh.position.set(
        (center[0] - cubePivot[0]) * scale,
        (center[1] - cubePivot[1]) * scale,
        (center[2] - cubePivot[2]) * scale,
      );
      cubeGroup.add(mesh);
      group.add(cubeGroup);
    }
  }
  return root;
}

function evaluateTransformMolang(source, context) {
  const tokens = source.match(/(?:\d+(?:\.\d*)?|\.\d+)|(?:q\.[a-z_][a-z0-9_.]*)|(?:math\.[a-z_][a-z0-9_]*)|(?:[()+\-*/%,])/gi) || [];
  if (tokens.join("").replace(/\s/g, "") !== source.replace(/\s/g, "")) throw new Error("Unsupported Molang transform expression.");
  let index = 0;
  const precedence = { "+": 1, "-": 1, "*": 2, "/": 2, "%": 2 };
  const primary = () => {
    const token = tokens[index++];
    if (token === "+" || token === "-") { const v = primary(); return token === "-" ? -v : v; }
    if (token === "(") { const v = expression(0); if (tokens[index++] !== ")") throw new Error("Invalid Molang expression."); return v; }
    if (/^q\./i.test(token || "")) {
      const key = token.toLowerCase().replace(/^q\./, "");
      const values = { anim_time: context.animTime, target_x_rotation: context.targetXRotation || 0, target_y_rotation: context.targetYRotation || 0 };
      if (!(key in values)) throw new Error("Unsupported Molang query.");
      return values[key];
    }
    if (/^math\./i.test(token || "")) {
      const fn = token.toLowerCase(); if (tokens[index++] !== "(") throw new Error("Invalid Molang function.");
      const args = []; if (tokens[index] !== ")") { while (true) { args.push(expression(0)); if (tokens[index] !== ",") break; index++; } }
      if (tokens[index++] !== ")") throw new Error("Invalid Molang function.");
      const functions = {
        "math.sin": (x) => Math.sin(x * Math.PI / 180),
        "math.cos": (x) => Math.cos(x * Math.PI / 180),
        "math.abs": (x) => Math.abs(x),
        "math.clamp": (x, lo, hi) => Math.min(Math.max(x, lo), hi),
        "math.max": (...values) => Math.max(...values),
        "math.min": (...values) => Math.min(...values),
        "math.mod": (x, y) => { if (y === 0) throw new Error("Molang division by zero."); return x % y; },
      };
      const validArity = fn === "math.clamp" ? args.length === 3 : (fn === "math.max" || fn === "math.min") ? args.length >= 1 && args.length <= 4 : fn === "math.mod" ? args.length === 2 : args.length === 1;
      if (!functions[fn] || !validArity) throw new Error("Unsupported Molang function.");
      return functions[fn](...args);
    }
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token || "")) throw new Error("Invalid Molang value.");
    return Number(token);
  };
  const expression = (min) => {
    let left = primary();
    while (precedence[tokens[index]] >= min) {
      const op = tokens[index++], p = precedence[op], right = expression(p + 1);
      if (op === "+") left += right; else if (op === "-") left -= right;
      else if (op === "*") left *= right; else if (op === "/") { if (right === 0) throw new Error("Molang division by zero."); left /= right; }
      else left %= right;
    }
    return left;
  };
  const result = expression(0);
  if (index !== tokens.length || !Number.isFinite(result)) throw new Error("Invalid Molang result.");
  return result;
}

function resolveAnimationVector(vector, context) {
  return vector.map((value) => typeof value === "string" ? evaluateTransformMolang(value, context) : value);
}

function sampleTrack(track, time, context = { animTime: time, targetXRotation: 0, targetYRotation: 0 }) {
  const keys = track.keyframes;
  if (time <= keys[0].time) return resolveAnimationVector(keys[0].pre || keys[0].post, context);
  const last = keys[keys.length - 1];
  if (time >= last.time) return resolveAnimationVector(last.post || last.pre, context);
  let leftIndex = 0;
  while (leftIndex < keys.length - 1 && keys[leftIndex + 1].time < time) leftIndex++;
  const left = keys[leftIndex], right = keys[leftIndex + 1];
  const leftPost = resolveAnimationVector(left.post || left.pre, context);
  const rightPre = resolveAnimationVector(right.pre || right.post, context);
  if (left.lerpMode === "step") return leftPost;
  const span = right.time - left.time;
  const t = span <= 0 ? 0 : (time - left.time) / span;
  if (left.lerpMode === "catmullrom") {
    const before = resolveAnimationVector(keys[Math.max(0, leftIndex - 1)].post, context);
    const after = resolveAnimationVector(keys[Math.min(keys.length - 1, leftIndex + 2)].pre || keys[Math.min(keys.length - 1, leftIndex + 2)].post, context);
    const catmull = (p0, p1, p2, p3) => {
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    };
    return [0, 1, 2].map((axis) => catmull(before[axis], leftPost[axis], rightPre[axis], after[axis]));
  }
  return [0, 1, 2].map((axis) => leftPost[axis] + (rightPre[axis] - leftPost[axis]) * t);
}

function applyAnimationPose(root, animation, time) {
  const pose = new Map();
  for (const track of animation.tracks) {
    const bonePose = pose.get(track.boneName) || {};
    bonePose[track.property] = sampleTrack(track, time);
    pose.set(track.boneName, bonePose);
  }
  root.traverse((object) => {
    const name = object.userData?.boneName;
    if (!name) return;
    const basePosition = object.userData.basePosition;
    const baseRotation = object.userData.baseRotation;
    const baseScale = object.userData.baseScale;
    const unitScale = object.userData.unitScale || 1 / 16;
    const transform = pose.get(name) || {};
    const position = transform.position || [0, 0, 0];
    const rotation = transform.rotation || [0, 0, 0];
    const scale = transform.scale || [1, 1, 1];
    object.position.set(
      basePosition[0] + position[0] * unitScale,
      basePosition[1] + position[1] * unitScale,
      basePosition[2] + position[2] * unitScale,
    );
    object.rotation.set(
      baseRotation[0] + rotation[0] * Math.PI / 180,
      baseRotation[1] + rotation[1] * Math.PI / 180,
      baseRotation[2] + rotation[2] * Math.PI / 180,
      baseRotation[3] || "XYZ",
    );
    object.scale.set(baseScale[0] * scale[0], baseScale[1] * scale[1], baseScale[2] * scale[2]);
  });
}

function readEntry(cache, path) {
  if (typeof path !== "string" || path.startsWith("/") || path.split("/").some((part) => part === ".." || part === "")) {
    throw new Error("NPC preview manifest contains an unsafe asset path.");
  }
  const bytes = cache.entries[path];
  if (!bytes) throw new Error("NPC preview asset is missing: " + path);
  return bytes;
}

export async function loadPackage(packageId, previewUrl, accessToken) {
  if (typeof accessToken !== "string" || !/^[a-f0-9]{64}$/.test(accessToken)) throw new Error("NPC preview session is missing or invalid.");
  const existing = packageCache.get(packageId);
  if (existing) return existing;
  const response = await fetch(previewUrl, {
    cache: "no-store",
    credentials: "same-origin",
    headers: { Authorization: "Bearer " + accessToken },
  });
  if (!response.ok) throw new Error("Could not load the private NPC preview package (" + response.status + ").");
  const archive = new Uint8Array(await response.arrayBuffer());
  if (archive.byteLength > 100 * 1024 * 1024) throw new Error("NPC preview archive exceeds the browser limit.");
  const entries = unzipSync(archive);
  if (Object.keys(entries).length > 20000) throw new Error("NPC preview archive contains too many files.");
  const totalBytes = Object.values(entries).reduce((sum, bytes) => sum + bytes.byteLength, 0);
  if (totalBytes > 256 * 1024 * 1024) throw new Error("NPC preview archive expands beyond the browser limit.");
  const manifestBytes = entries["preview-manifest.json"];
  if (!manifestBytes || manifestBytes.byteLength > 8 * 1024 * 1024) throw new Error("NPC preview manifest is missing or too large.");
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.entities)) throw new Error("NPC preview manifest version is unsupported.");
  const cache = { packageId, entries, manifest, urls: new Map() };
  packageCache.set(packageId, cache);
  return cache;
}

function objectUrl(cache, path) {
  if (cache.urls.has(path)) return cache.urls.get(path);
  const bytes = readEntry(cache, path);
  const type = path.toLowerCase().endsWith(".png") ? "image/png" : "application/octet-stream";
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  cache.urls.set(path, url);
  return url;
}

let thumbnailRenderer = null;
let thumbnailQueue = Promise.resolve();

function getThumbnailRenderer() {
  if (!thumbnailRenderer) {
    thumbnailRenderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "low-power",
    });
    thumbnailRenderer.setPixelRatio(1);
    thumbnailRenderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  return thumbnailRenderer;
}

async function renderStaticThumbnail(cache, manifestEntity, canvas) {
  const task = async () => {
    if (!canvas.isConnected) return;
    const selection = manifestEntity.defaultSelection;
    const geometryPath = manifestEntity.geometries?.[selection.geometryIdentifier];
    const texturePath = manifestEntity.textures?.[selection.textureIdentifier];
    if (!geometryPath || !texturePath) throw new Error("NPC thumbnail assets are missing.");
    const geometry = JSON.parse(new TextDecoder().decode(readEntry(cache, geometryPath)));
    const texture = await new THREE.TextureLoader().loadAsync(objectUrl(cache, texturePath));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.flipY = true;
    const material = makeMaterial(selection.materialMode, texture);
    const model = buildModel(geometry, texture, material);
    const animationPath = manifestEntity.animations?.[manifestEntity.defaultAnimation];
    if (animationPath) {
      const animation = JSON.parse(new TextDecoder().decode(readEntry(cache, animationPath)));
      applyAnimationPose(model, animation, 0);
    }
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111820);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x59616b, 2));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-3, 5, 6);
    scene.add(key);
    const bounds = new THREE.Box3().setFromObject(model);
    if (bounds.isEmpty()) throw new Error("NPC thumbnail model is empty.");
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.5, 0.05);
    model.position.sub(center);
    scene.add(model);
    const width = 320, height = 220;
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.01, Math.max(100, radius * 30));
    const distance = Math.max(radius / Math.tan((camera.fov * Math.PI / 180) / 2) * 1.25, 0.2);
    camera.position.set(0, 0, distance);
    camera.lookAt(0, 0, 0);
    const renderer = getThumbnailRenderer();
    renderer.setSize(width, height, false);
    renderer.render(scene, camera);
    if (canvas.isConnected) {
      const thumbnail = document.createElement("img");
      thumbnail.className = "npc-preview-thumb";
      thumbnail.alt = canvas.getAttribute("aria-label") || "NPC 3D thumbnail";
      thumbnail.src = renderer.domElement.toDataURL("image/png");
      canvas.replaceWith(thumbnail);
    }
    scene.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
    });
    material.dispose();
    texture.dispose();
  };
  const queued = thumbnailQueue.then(task, task);
  thumbnailQueue = queued.catch(() => {});
  return queued;
}

function disposeThumbnailRenderer() {
  const dispose = () => {
    if (!thumbnailRenderer) return;
    thumbnailRenderer.dispose();
    thumbnailRenderer.forceContextLoss();
    thumbnailRenderer = null;
  };
  thumbnailQueue = thumbnailQueue.then(dispose, dispose);
}

export function renderEntityGrid(container, cache, entities, onPreview, translateLabel = (label) => label) {
  container.replaceChildren();
  if (!entities.length) {
    container.innerHTML = '<div class="npc-preview-empty"><span class="lang-en">No NPC entities were found.</span><span class="lang-id">Tidak ada NPC yang ditemukan.</span></div>';
    return;
  }
  const manifestByKey = new Map(cache.manifest.entities.map((item) => [item.entityKey, item]));
  const pageSize = 36;
  let offset = 0;

  const appendCard = (entity) => {
    const manifestEntity = manifestByKey.get(entity.entity_key || entity.entityKey);
    const card = document.createElement("article");
    card.className = "npc-preview-card";
    const image = document.createElement("canvas");
    image.className = "npc-preview-thumb";
    image.setAttribute("role", "img");
    image.setAttribute("aria-label", String(entity.displayName || "NPC") + " 3D thumbnail");
    image.width = 320;
    image.height = 220;
    if (manifestEntity) {
      const texturePath = manifestEntity.textures?.[manifestEntity.defaultSelection?.textureIdentifier];
      if (texturePath) image.style.backgroundImage = "url('" + objectUrl(cache, texturePath) + "')";
      const draw = () => renderStaticThumbnail(cache, manifestEntity, image).catch(() => {
        image.classList.add("npc-preview-thumb-fallback");
      });
      if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer.disconnect();
            draw();
          }
        }, { rootMargin: "120px" });
        observer.observe(image);
      } else draw();
    }
    const body = document.createElement("div");
    body.className = "npc-preview-card-body";
    const title = document.createElement("h3");
    title.textContent = String(entity.displayName || "NPC");
    const meta = document.createElement("p");
    meta.textContent = String(entity.category || "NPC") + " · " + String(translateLabel(manifestEntity?.animationLabels?.[manifestEntity.defaultAnimation] || "3D Preview"));
    const button = document.createElement("button");
    button.type = "button";
    button.className = "studio-btn primary npc-preview-open";
    button.innerHTML = '<i class="fa-solid fa-cube"></i> <span class="lang-en">Open 3D Preview</span><span class="lang-id">Buka Preview 3D</span>';
    button.disabled = !manifestEntity;
    button.addEventListener("click", () => onPreview(entity, manifestEntity));
    body.append(title, meta, button);
    card.append(image, body);
    container.append(card);
  };

  const appendNextBatch = () => {
    const end = Math.min(offset + pageSize, entities.length);
    for (; offset < end; offset++) appendCard(entities[offset]);
    if (offset < entities.length) {
      const more = document.createElement("div");
      more.className = "npc-preview-load-more";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "studio-btn";
      button.innerHTML = '<span class="lang-en">Show more NPCs</span><span class="lang-id">Tampilkan NPC lainnya</span>';
      button.addEventListener("click", () => {
        more.remove();
        appendNextBatch();
      }, { once: true });
      more.append(button);
      container.append(more);
    }
  };
  appendNextBatch();
}

export async function openViewer(cache, entityMeta, manifestEntity, translateLabel = (label) => label) {
  if (activeViewerClose) activeViewerClose();
  if (!manifestEntity) throw new Error("NPC preview entity data is unavailable.");
  const selection = manifestEntity.defaultSelection;
  const geometryPath = manifestEntity.geometries?.[selection.geometryIdentifier];
  const texturePath = manifestEntity.textures?.[selection.textureIdentifier];
  if (!geometryPath || !texturePath) throw new Error("NPC default geometry or texture is missing.");
  const geometry = JSON.parse(new TextDecoder().decode(readEntry(cache, geometryPath)));
  const textureUrl = objectUrl(cache, texturePath);
  const texture = await new THREE.TextureLoader().loadAsync(textureUrl);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.flipY = true;
  texture.needsUpdate = true;
  const material = makeMaterial(selection.materialMode, texture);
  const model = buildModel(geometry, texture, material);

  const animations = new Map();
  for (const [identifier, path] of Object.entries(manifestEntity.animations || {})) {
    const animation = JSON.parse(new TextDecoder().decode(readEntry(cache, path)));
    animations.set(identifier, animation);
  }
  const defaultAnimationIds = Array.isArray(manifestEntity.defaultAnimations) && manifestEntity.defaultAnimations.length
    ? manifestEntity.defaultAnimations : [manifestEntity.defaultAnimation];
  const defaultAnimations = defaultAnimationIds.map((id) => animations.get(id));
  if (!defaultAnimations.length || defaultAnimations.some((animation) => !animation)) throw new Error("NPC default animation layer is missing.");

  const modal = document.createElement("div");
  modal.className = "npc-preview-modal";
  modal.innerHTML = `
    <div class="npc-preview-dialog" role="dialog" aria-modal="true" aria-label="NPC 3D Preview">
      <div class="npc-preview-modal-head">
        <div><h2></h2><p></p></div>
        <button type="button" class="npc-preview-close" aria-label="Close preview"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="npc-preview-stage"></div>
      <div class="npc-preview-modal-foot">
        <label><span class="lang-en">Animation</span><span class="lang-id">Animasi</span>
          <select class="npc-preview-animation-select"></select>
        </label>
        <p><span class="lang-en">Drag horizontally to rotate · scroll or pinch to zoom</span><span class="lang-id">Geser horizontal untuk memutar · scroll atau pinch untuk zoom</span></p>
      </div>
    </div>`;
  const title = modal.querySelector("h2");
  const subtitle = modal.querySelector(".npc-preview-modal-head p");
  title.textContent = String(entityMeta.displayName || "NPC");
  subtitle.textContent = String(entityMeta.category || "NPC");
  const stage = modal.querySelector(".npc-preview-stage");
  const select = modal.querySelector("select");
  const defaultOption = document.createElement("option");
  defaultOption.value = "__default__";
  defaultOption.textContent = translateLabel("Default");
  select.append(defaultOption);
  let animationOptionIndex = 0;
  for (const identifier of animations.keys()) {
    const option = document.createElement("option");
    option.value = identifier;
    option.textContent = translateLabel(manifestEntity.animationLabels?.[identifier] || "Animation " + (++animationOptionIndex));
    select.append(option);
  }
  select.value = "__default__";

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x151a20);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x59616b, 2));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(-3, 5, 6);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.65);
  fill.position.set(4, 1, -4);
  scene.add(fill);

  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) throw new Error("NPC model is empty.");
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const radius = Math.max(size.length() * 0.5, 0.05);
  model.position.sub(center);
  scene.add(model);

  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, Math.max(100, radius * 30));
  const distance = Math.max(radius / Math.tan((camera.fov * Math.PI / 180) / 2) * 1.15, 0.2);
  camera.position.set(0, 0, distance);
  camera.lookAt(0, 0, 0);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute("aria-label", "3D NPC preview");
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.display = "block";
  renderer.domElement.style.touchAction = "none";
  stage.append(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minPolarAngle = Math.PI / 2;
  controls.maxPolarAngle = Math.PI / 2;
  controls.minDistance = Math.max(radius * 0.55, 0.12);
  controls.maxDistance = Math.max(radius * 8, controls.minDistance + 0.1);
  controls.update();

  let currentAnimations = [...defaultAnimations];
  let animationTime = 0;
  let running = !document.hidden;
  let frameHandle = 0;
  let lastTime = 0;
  const resize = () => {
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  resize();

  const apply = () => {
    const pose = new Map();
    for (const currentAnimation of currentAnimations) {
      const time = animationTime % currentAnimation.length;
      for (const track of currentAnimation.tracks) {
        const bonePose = pose.get(track.boneName) || {};
        const value = sampleTrack(track, time, { animTime: time, targetXRotation: 0, targetYRotation: 0 });
        const previous = bonePose[track.property];
        if (!previous) bonePose[track.property] = [...value];
        else if (track.property === "scale") bonePose[track.property] = previous.map((v, i) => v * value[i]);
        else bonePose[track.property] = previous.map((v, i) => v + value[i]);
        pose.set(track.boneName, bonePose);
      }
    }
    model.traverse((object) => {
      const name = object.userData?.boneName;
      if (!name) return;
      const basePosition = object.userData.basePosition;
      const baseRotation = object.userData.baseRotation;
      const baseScale = object.userData.baseScale;
      const unitScale = object.userData.unitScale || 1 / 16;
      const transform = pose.get(name) || {};
      const position = transform.position || [0, 0, 0];
      const rotation = transform.rotation || [0, 0, 0];
      const scale = transform.scale || [1, 1, 1];
      object.position.set(
        basePosition[0] + position[0] * unitScale,
        basePosition[1] + position[1] * unitScale,
        basePosition[2] + position[2] * unitScale,
      );
      object.rotation.set(
        baseRotation[0] + rotation[0] * Math.PI / 180,
        baseRotation[1] + rotation[1] * Math.PI / 180,
        baseRotation[2] + rotation[2] * Math.PI / 180,
        baseRotation[3] || "XYZ",
      );
      object.scale.set(baseScale[0] * scale[0], baseScale[1] * scale[1], baseScale[2] * scale[2]);
    });
  };

  const render = (timestamp) => {
    if (!running) return;
    frameHandle = requestAnimationFrame(render);
    const delta = lastTime ? Math.min((timestamp - lastTime) / 1000, 0.1) : 0;
    lastTime = timestamp;
    animationTime += delta;
    apply();
    controls.update();
    renderer.render(scene, camera);
  };
  const pause = () => {
    running = false;
    cancelAnimationFrame(frameHandle);
    lastTime = 0;
  };
  const resume = () => {
    if (running || document.hidden) return;
    running = true;
    lastTime = 0;
    frameHandle = requestAnimationFrame(render);
  };
  const visibility = () => document.hidden ? pause() : resume();
  document.addEventListener("visibilitychange", visibility);

  select.addEventListener("change", () => {
    if (select.value === "__default__") currentAnimations = [...defaultAnimations];
    else {
      const next = animations.get(select.value);
      if (!next) return;
      currentAnimations = [next];
    }
    animationTime = 0;
    apply();
  });

  let escapeHandler = null;
  const close = () => {
    pause();
    document.removeEventListener("visibilitychange", visibility);
    if (escapeHandler) document.removeEventListener("keydown", escapeHandler);
    resizeObserver.disconnect();
    controls.dispose();
    const disposedMaterials = new Set();
    scene.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (Array.isArray(object.material)) {
        object.material.forEach((item) => { if (!disposedMaterials.has(item)) { disposedMaterials.add(item); item.dispose(); } });
      } else if (object.material && !disposedMaterials.has(object.material)) {
        disposedMaterials.add(object.material);
        object.material.dispose();
      }
    });
    texture.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    modal.remove();
    if (activeViewerClose === close) activeViewerClose = null;
  };
  activeViewerClose = close;
  modal.querySelector(".npc-preview-close").addEventListener("click", close);
  modal.addEventListener("click", (event) => { if (event.target === modal) close(); });
  escapeHandler = (event) => { if (event.key === "Escape") close(); };
  document.addEventListener("keydown", escapeHandler);
  document.body.append(modal);
  requestAnimationFrame(() => modal.classList.add("show"));
  apply();
  if (running) frameHandle = requestAnimationFrame(render);
  return close;
}

window.NpcPreview = {
  loadPackage,
  renderEntityGrid,
  openViewer,
  clearPackageCache(packageId) {
    const cache = packageCache.get(packageId);
    if (cache) for (const url of cache.urls.values()) URL.revokeObjectURL(url);
    packageCache.delete(packageId);
  },
  clearAllPackageCache() {
    if (activeViewerClose) activeViewerClose();
    for (const cache of packageCache.values()) {
      for (const url of cache.urls.values()) URL.revokeObjectURL(url);
    }
    packageCache.clear();
    disposeThumbnailRenderer();
    document.querySelectorAll(".npc-preview-modal").forEach((modal) => modal.remove());
  },
};
