import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshoptimizer-0.22.0/meshopt_decoder.module.js';
import { createProjects } from './projects.js';

const clamp = THREE.MathUtils.clamp;
function ease(start, end, progress) {
  const t = clamp((progress - start) / (end - start), 0, 1);
  return t ** 3 * (10 + t * (-15 + 6 * t));
}

function floorShadow() {
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 128;
  const context = stamp.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, '#46301c66');
  gradient.addColorStop(.42, '#46301c38');
  gradient.addColorStop(1, '#46301c00');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(stamp);
  texture.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 4.4), new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, toneMapped: false,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, -1.05, -.74);
  return shadow;
}

export async function createGlasses(poster, onReady, middleStop) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  const canvas = renderer.domElement;
  canvas.className = 'frame glasses-render';
  canvas.setAttribute('aria-hidden', 'true');
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const viewport = poster.closest('.viewport');
  const intro = poster.closest('.intro');
  canvas.style.visibility = 'hidden';
  viewport.append(canvas);
  let fillFrame = 0;
  let ready = false;

  try {
    const lensFill = poster.querySelector('.lens-progress');
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
    function paintProgress(progress) {
      const fraction = clamp(progress, 0, 1);
      lensFill.setAttribute('y', String(291 - 140 * fraction));
      poster.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
    }
    // Use measured bytes for the download and reserve the last part for
    // decoding, layout, shader compilation, and the GPU's first completed frame.
    let goal = 0;
    let displayed = 0;
    let previous = performance.now();
    function advanceFill(now) {
      const dt = Math.max(0, now - previous);
      previous = now;
      displayed += (goal - displayed) * (1 - Math.exp(-dt / 145));
      paintProgress(displayed);
      fillFrame = requestAnimationFrame(advanceFill);
    }
    fillFrame = requestAnimationFrame(advanceFill);
    const model = new URL('./glasses-optical.meshopt.glb', import.meta.url);
    const { scene: glasses } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(model.href, event => {
      // The pinned asset size is available even when the response omits Content-Length.
      goal = .74 * Math.min(1, event.loaded / (event.total || 3091052));
    });
    goal = .81;
    await nextFrame();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(39, 1.6, .025, 50);
    camera.position.set(0, .35, 7.7);
    camera.lookAt(0, -.02, 0);
    const rig = new THREE.Group();
    glasses.position.set(0, .025, -1.68);
    glasses.scale.setScalar(1.78);
    const pivot = new THREE.Group();
    new THREE.Box3().setFromObject(glasses).getCenter(pivot.position);
    glasses.position.sub(pivot.position);
    pivot.add(glasses);
    rig.add(pivot);
    const shadow = floorShadow();
    scene.add(rig, shadow, new THREE.HemisphereLight(0xfff5e6, 0x918583, 2));
    for (const [position, intensity] of [[[3, 5, 6], 3], [[-5, 2, -3], 2]]) {
      const light = new THREE.DirectionalLight(0xfff2e5, intensity);
      light.position.fromArray(position);
      scene.add(light);
    }

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let progress = 0;
    let pendingFrame = 0;
    function requestDraw() {
      if (!ready || pendingFrame) return;
      pendingFrame = requestAnimationFrame(() => {
        pendingFrame = 0;
        draw(progress);
        if ((progress === 0 || progress === middleStop) && !document.hidden) requestDraw();
      });
    }
    const pointer = new THREE.Vector2();
    const ray = new THREE.Raycaster();
    const turn = Math.PI * 2;
    let drag = null;
    let coast = null;

    // A front-facing ray can miss the reverse side of a transparent lens.
    // Include both projected apertures and the bridge from either viewing side.
    const hitBounds = new THREE.Box2();
    const screenPoint = new THREE.Vector3();
    function hitsGlasses(event) {
      const rect = canvas.getBoundingClientRect();
      pointer.set(2 * (event.clientX - rect.left) / rect.width - 1,
        1 - 2 * (event.clientY - rect.top) / rect.height);
      hitBounds.makeEmpty();
      for (const {lens, positions, indices} of outlines) {
        for (const index of indices) {
          screenPoint.fromBufferAttribute(positions, index).applyMatrix4(lens.matrixWorld).project(camera);
          hitBounds.expandByPoint(screenPoint);
        }
      }
      const padding = event.pointerType === 'touch' ? 22 : 12;
      hitBounds.expandByVector(new THREE.Vector2(2 * padding / rect.width, 2 * padding / rect.height));
      if (hitBounds.containsPoint(pointer)) return true;
      ray.setFromCamera(pointer, camera);
      return ray.intersectObject(glasses, true).length > 0;
    }

    function startDrag(event) {
      if (!ready || !event.isPrimary || event.button !== 0 || (progress !== 0 && progress !== middleStop)) return;
      if (!hitsGlasses(event)) return;
      const rect = canvas.getBoundingClientRect();
      event.preventDefault();
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add('spinning');
      viewport.style.cursor = 'grabbing';
      coast = null;
      drag = {
        id: event.pointerId, startX: event.clientX, startY: event.clientY,
        tilt: pivot.rotation.x, angle: pivot.rotation.y, previousX: event.clientX, time: event.timeStamp,
        velocity: 0, radiansPerPixel: turn / clamp(rect.width * .38, 210, 510),
      };
    }

    function moveDrag(event) {
      if (!drag && progress !== 0 && progress !== middleStop) return;
      if (!drag && event.pointerType === 'mouse' && viewport.contains(event.target)) {
        viewport.style.cursor = (progress === 0 || progress === middleStop) && hitsGlasses(event) ? 'grab' : '';
        return;
      }
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (event.pointerType === 'touch' && Math.abs(dy) > Math.max(10, Math.abs(dx))) {
        finishDrag(event, true);
        return;
      }
      const elapsed = Math.max(8, event.timeStamp - drag.time);
      const speed = (event.clientX - drag.previousX) * drag.radiansPerPixel / elapsed;
      drag.velocity = .4 * drag.velocity + .6 * speed;
      drag.previousX = event.clientX;
      drag.time = event.timeStamp;
      pivot.rotation.y = drag.angle + dx * drag.radiansPerPixel;
      pivot.rotation.x = clamp(drag.tilt + dy * drag.radiansPerPixel * .48, -.6, .6);
      requestDraw();
    }

    function finishDrag(event, cancelled = false) {
      if (drag?.id !== event.pointerId) return;
      viewport.style.cursor = '';
      viewport.classList.remove('spinning');
      const gesture = drag;
      drag = null;
      if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
      const start = pivot.rotation.y;
      const dx = event.clientX - gesture.startX;
      const tap = !cancelled && Math.hypot(dx, event.clientY - gesture.startY) < 8;
      const velocity = event.timeStamp - gesture.time > 100 ? 0 : gesture.velocity;
      const direction = tap ? 1 : Math.sign(Math.abs(velocity) > .003 ? velocity : dx);
      let target = Math.round(start / turn) * turn;
      if (tap || (!cancelled && (Math.abs(dx) > 24 || Math.abs(velocity) > .003))) {
        target = direction > 0 ? Math.ceil(start / turn) * turn : Math.floor(start / turn) * turn;
        if (Math.abs(target - start) < .35) target += direction * turn;
      }
      const speed = tap ? .008 : clamp(Math.abs(velocity), .005, .014);
      const duration = clamp(2 * Math.abs(target - start) / speed, 380, 1900);
      coast = {start, target, tilt: pivot.rotation.x, time: performance.now(), duration, tap};
      requestDraw();
    }

    function animateSpin(now, p) {
      if (coast) {
        const t = clamp((now - coast.time) / coast.duration, 0, 1);
        const eased = coast.tap ? t * t * (3 - 2 * t) : t * (2 - t);
        pivot.rotation.x = coast.tilt * (1 - ease(0, .65, t));
        pivot.rotation.y = THREE.MathUtils.lerp(coast.start, coast.target, eased);
        if (t === 1) {
          pivot.rotation.y = 0;
          coast = null;
        }
      }
      if (p !== 0 && p !== middleStop && (drag || coast)) {
        viewport.classList.remove('spinning');
        if (drag && viewport.hasPointerCapture(drag.id)) viewport.releasePointerCapture(drag.id);
        drag = null;
        const angle = pivot.rotation.y;
        if (!coast?.returning) coast = {
          start: angle, tilt: pivot.rotation.x, target: Math.round(angle / turn) * turn,
          time: now, duration: 300, returning: true,
        };
      }
    }

    const resolution = new THREE.Vector2();
    const paper = new THREE.Color('#f5efe6');
    scene.background = paper;
    const studio = new THREE.Scene();
    studio.background = new THREE.Color(0x99928a);
    const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
    const probe = new THREE.CubeCamera(.025, 30, target);
    let studioDirty = true;
    const projectArtwork = createProjects(renderer, () => {
      studioDirty = true;
      requestDraw();
    });
    const texture = projectArtwork.texture;
    // The map is a real surface in the environment sampled by the moving glass.
    const environmentMap = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 6.4),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, toneMapped: false }));
    environmentMap.position.set(0, .35, 3.8);
    studio.add(environmentMap);


    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, metalness: 0, roughness: .035, ior: 1.56,
      transmission: 1, thickness: .062, envMap: target.texture, envMapIntensity: 2.8, specularIntensity: 1.8,
      clearcoat: .7, clearcoatRoughness: .04, toneMapped: false, transparent: true,
    });
    const backdrop = new THREE.ShaderMaterial({
      uniforms: {
        artwork: { value: texture },
        mapBounds: { value: new THREE.Vector4(0, 0, 1, 1) },
        amount: { value: 0 }, paper: { value: paper }, passVisible: { value: false },
      },
      vertexShader: `
        varying vec2 screenUv;
        void main() {
          screenUv = uv;
          gl_Position = vec4(position.xy, .99999, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D artwork;
        varying vec2 screenUv;
        uniform vec4 mapBounds;
        uniform float amount;
        uniform vec3 paper;
        uniform bool passVisible;
        void main() {
          if (!passVisible) discard;
          vec2 uv = (screenUv - mapBounds.xy) / mapBounds.zw;
          vec4 project = texture2D(artwork, clamp(uv, 0.0, 1.0));
          float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          float coverage = project.a * inside * amount;
          gl_FragColor = vec4(paper * (1.0 - coverage) + project.rgb * inside * amount, 1.0);
          #include <colorspace_fragment>
        }`,
      depthTest: false, depthWrite: false,
    });
    const pageSurface = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), backdrop);
    pageSurface.frustumCulled = false;
    pageSurface.renderOrder = -100;
    pageSurface.onBeforeRender = activeRenderer => {
      const transmissionPass = activeRenderer.getRenderTarget() !== null;
      backdrop.uniforms.passVisible.value = transmissionPass || progress >= .80;
      // While floating, only the reflected environment should show projects.
      // Fade the fixed page in through the lenses during the approach.
      backdrop.uniforms.amount.value = transmissionPass
        ? ease(middleStop, .88, progress)
        : ease(.80, .91, progress);
      backdrop.uniformsNeedUpdate = true;
    };
    scene.add(pageSurface);
    const apertures = [];
    const lenses = [];
    for (const name of ['OpticalLensLeft', 'OpticalLensRight']) {
      const lens = glasses.getObjectByName(name);
      if (!lens?.isMesh) throw new Error('Missing optical lens: ' + name);
      lens.material = glass;
      lenses.push(lens);
      apertures.push(lens.geometry.attributes.position);
    }

    // Remove opaque scraps left inside the imported lens openings, at lens depth only.
    const frame = glasses.getObjectByName('AcetateFrame');
    const directions = Array.from({ length: 32 }, (_, i) =>
      new THREE.Vector2(Math.cos(i * Math.PI / 16), Math.sin(i * Math.PI / 16)));
    const bounds = apertures.map(points => {
      const limits = directions.map(() => -Infinity);
      let minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < points.count; i++) {
        minZ = Math.min(minZ, points.getZ(i));
        maxZ = Math.max(maxZ, points.getZ(i));
        directions.forEach(({ x, y }, j) => {
          limits[j] = Math.max(limits[j], points.getX(i) * x + points.getY(i) * y);
        });
      }
      return { limits, minZ, maxZ };
    });
    frame.material.onBeforeCompile = shader => {
      shader.vertexShader = 'varying vec3 framePoint;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nframePoint = position;',
      );
      const holes = bounds.map(({ limits, minZ, maxZ }) => {
        const inside = directions.map(({ x, y }, i) =>
          'dot(framePoint.xy, vec2(' + x.toFixed(7) + ',' + y.toFixed(7) + ')) < ' + (limits[i] - .003).toFixed(7));
        return 'if (framePoint.z > ' + (minZ - .07).toFixed(7) + ' && framePoint.z < ' +
          (maxZ + .07).toFixed(7) + ' && ' + inside.join(' && ') + ') discard;';
      }).join('\n');
      shader.fragmentShader = 'varying vec3 framePoint;\n' + shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + holes,
      );
    };

    const reflectedLettering = document.createElement('canvas');
    const reflectedInk = reflectedLettering.getContext('2d');
    const reflectedTexture = new THREE.CanvasTexture(reflectedLettering);
    reflectedTexture.colorSpace = THREE.SRGBColorSpace;
    const words = [...intro.querySelector('.words').children];
    const textPlane = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 5.2),
      new THREE.MeshBasicMaterial({ map: reflectedTexture, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    textPlane.position.copy(environmentMap.position);
    textPlane.position.z -= .04;
    textPlane.position.y += 1.48;
    textPlane.scale.setScalar(1.22);
    studio.add(textPlane);
    // Place a broad reflection card along the reflected viewing ray of the opening pose.
    const openingCard = new THREE.Group();
    openingCard.position.set(-2.85, .55, 2.9);
    openingCard.lookAt(0, .1, 0);
    const openingLettering = new THREE.Mesh(new THREE.PlaneGeometry(7.7, 4.65), textPlane.material);
    openingLettering.position.y = 1.12;
    openingCard.add(openingLettering);
    studio.add(openingCard);
    for (const [source, distance] of [[environmentMap, 3.8], [textPlane, 3.76]]) {
      for (const angle of [Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const wall = source.clone();
        wall.position.x = Math.sin(angle) * distance;
        wall.position.z = Math.cos(angle) * distance;
        wall.rotation.y = angle;
        studio.add(wall);
      }
    }

    const overlay = new THREE.Scene();
    const screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    screenCamera.position.z = 1.9999;
    renderer.autoClear = false;
    const maskStart = middleStop;
    const maskEnd = .95;
    const maskSteps = 86;
    const maskColumns = 96;
    const rimEdge = { value: new Float32Array(maskColumns + 1) };
    const lettering = words.map((word, i) => {
      const bitmap = document.createElement('canvas');
      const texture = new THREE.CanvasTexture(bitmap);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      const material = new THREE.MeshBasicMaterial({
        map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      });
      if (i === 1) {
        material.onBeforeCompile = shader => {
          Object.assign(shader.uniforms, { rimEdge, screenSize: { value: resolution } });
          shader.fragmentShader = `
            uniform float rimEdge[${maskColumns + 1}];
            uniform vec2 screenSize;
          ` + shader.fragmentShader.replace('#include <map_fragment>', `
            #include <map_fragment>
            vec2 screen = gl_FragCoord.xy / screenSize;
            float column = clamp(screen.x, 0.0, 1.0) * ${maskColumns}.0;
            int left = min(int(column), ${maskColumns - 1});
            float boundary = mix(rimEdge[left], rimEdge[left + 1], column - float(left));
            diffuseColor.a *= smoothstep(boundary - .5 / screenSize.y, boundary + .5 / screenSize.y, 1.0 - screen.y);
          `);
        };
      }
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      mesh.visible = false;
      if (i === 1) overlay.add(mesh);
      return { word, bitmap, texture, mesh, material };
    });
    let textLayout = null;
    let rimSweep;
    let firstRimContact = maskEnd;
    let lastReflection = '';
    let lastMaskProgress = -1;

    function placeRig(p, swing = 0, bob = 0) {
      const rise = ease(0, .49, p);
      const turn = ease(.04, .65, p);
      const approach = ease(.38, 1, p);
      const settle = ease(.45, .90, p);
      rig.rotation.set(.16 * (1 - rise) + .025 * bob,
        -.44 + (Math.PI + .44) * turn + .14 * swing, -.14 * (1 - turn) + .085 * swing);
      rig.position.set(.82 * settle + .185 * swing,
        -.08 + .52 * rise - .12 * settle + .135 * bob, -.6 + 8.38 * approach);
    }

    // Keep only support vertices around the rim. Interior lens vertices
    // contribute nothing to the projected boundary in the front-facing approach.
    const outlines = lenses.map(lens => {
      const positions = lens.geometry.attributes.position;
      const indices = new Set();
      for (let i = 0; i < 128; i++) {
        const angle = i * Math.PI / 64;
        const x = Math.cos(angle), y = Math.sin(angle);
        let best = -Infinity, index = 0;
        for (let j = 0; j < positions.count; j++) {
          const distance = x * positions.getX(j) + y * positions.getY(j);
          if (distance > best) {
            best = distance;
            index = j;
          }
        }
        indices.add(index);
      }
      return {lens, positions, indices};
    });

    function measureRimSweep() {
      const rect = viewport.getBoundingClientRect();
      const bounds = words[1].getBoundingClientRect();
      const textTop = bounds.top - rect.top;
      const initialEdge = textTop - 2;
      const edge = new Float32Array(maskColumns + 1).fill(initialEdge);
      const modelView = new THREE.Matrix4();
      const point = new THREE.Vector3();
      const turn = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      firstRimContact = maskEnd;

      // Sample the projected borders of the actual lens meshes. Keep the furthest
      // sweep at each column so passing the rim cannot uncover the lettering.
      rimSweep = Array.from({ length: maskSteps + 1 }, (_, step) => {
        const sample = THREE.MathUtils.lerp(maskStart, maskEnd, step / maskSteps);
        placeRig(sample);
        for (const {lens, positions, indices} of outlines) {
          lens.updateWorldMatrix(true, false);
          modelView.multiplyMatrices(camera.matrixWorldInverse, lens.matrixWorld);
          const points = [];
          for (const i of indices) {
            point.fromBufferAttribute(positions, i).applyMatrix4(modelView);
            if (point.z >= -camera.near) continue;
            point.applyMatrix4(camera.projectionMatrix);
            points.push({ x: (point.x + 1) * maskColumns / 2, y: (1 - point.y) * rect.height / 2 });
          }
          points.sort((a, b) => a.x - b.x || a.y - b.y);
          const lower = [];
          for (const p of points) {
            while (lower.length > 1 && turn(lower.at(-2), lower.at(-1), p) >= 0) lower.pop();
            lower.push(p);
          }
          for (let i = 1; i < lower.length; i++) {
            const a = lower[i - 1];
            const b = lower[i];
            if (a.x === b.x) continue;
            const start = Math.max(0, Math.ceil(a.x));
            const end = Math.min(maskColumns, Math.floor(b.x));
            for (let column = start; column <= end; column++) {
              const y = THREE.MathUtils.lerp(a.y, b.y, (column - a.x) / (b.x - a.x));
              edge[column] = Math.max(edge[column], Math.min(bounds.bottom - rect.top + 2, y));
            }
          }
        }
        if (firstRimContact === maskEnd && edge.some((y, column) =>
          column > maskColumns * .2 && column < maskColumns * .8 && y >= textTop)) {
          firstRimContact = sample;
        }
        return edge.slice();
      });
    }

    function layoutLettering() {
      const rect = viewport.getBoundingClientRect();
      const bounds = intro.querySelector('.words').getBoundingClientRect();
      const reflectScale = Math.min(1, 960 / rect.width);
      reflectedLettering.width = Math.max(1, Math.round(rect.width * reflectScale));
      reflectedLettering.height = Math.max(1, Math.round(rect.height * reflectScale));
      for (const item of lettering) {
        const { word, bitmap, mesh, texture } = item;
        const ink = bitmap.getContext('2d');
        const style = getComputedStyle(word);
        item.top = word.getBoundingClientRect().top - rect.top;
        item.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
        item.spacing = style.letterSpacing;
        item.lineHeight = parseFloat(style.lineHeight);
        item.strokeWidth = Math.max(2.2, parseFloat(style.fontSize) * .11);
        ink.font = item.font;
        ink.letterSpacing = item.spacing;
        item.lines = [''];
        for (const token of word.textContent.trim().split(/[ \t\r\n]+/)) {
          const last = item.lines.length - 1;
          const line = item.lines[last] ? item.lines[last] + ' ' + token : token;
          if (item.lines[last] && ink.measureText(line).width > bounds.width) item.lines.push(token);
          else item.lines[last] = line;
        }
        if (word === words[0]) continue;
        const band = Math.ceil(item.lineHeight * item.lines.length + 8);
        const scale = Math.min(2, Math.max(1.5, renderer.getPixelRatio()), renderer.capabilities.maxTextureSize / rect.width);
        bitmap.width = Math.ceil(rect.width * scale);
        bitmap.height = Math.ceil(band * scale);
        ink.setTransform(bitmap.width / rect.width, 0, 0, bitmap.height / band, 0, 0);
        ink.font = item.font;
        ink.letterSpacing = item.spacing;
        ink.fillStyle = style.color;
        ink.textAlign = 'center';
        ink.textBaseline = 'top';
        item.lines.forEach((line, i) => ink.fillText(line, rect.width / 2, i * item.lineHeight));
        mesh.scale.y = band / rect.height;
        mesh.position.y = 1 - (2 * item.top + band) / rect.height;
        texture.needsUpdate = true;
      }
      textLayout = { width: rect.width, height: rect.height };
      lastReflection = '';
      lastMaskProgress = -1;
    }

    function prepareLettering() {
      layoutLettering();
      measureRimSweep();
    }

    function drawLettering(p) {
      const opening = 1 - ease(.12, .43, p);
      const ending = ease(.39, .52, p) * (1 - ease(.87, 1, p));
      lettering[1].mesh.visible = ending > 0 && p < maskEnd;
      lettering[1].material.opacity = ending;
      lettering[1].material.depthTest = p >= maskStart;
      if (lettering[1].mesh.visible && lastMaskProgress !== p) {
        const sample = clamp((p - maskStart) / (maskEnd - maskStart), 0, 1) * maskSteps;
        const before = rimSweep[Math.floor(sample)];
        const after = rimSweep[Math.ceil(sample)];
        for (let column = 0; column <= maskColumns; column++) {
          rimEdge.value[column] = THREE.MathUtils.lerp(before[column], after[column], sample % 1) / textLayout.height;
        }
        lastMaskProgress = p;
      }
      return [opening, ending * (1 - ease(firstRimContact - .045, firstRimContact, p))];
    }

    let lastProbe = -Infinity;
    let openingCardVisible = null;
    function updateReflection(alpha, time, cardVisible) {
      const key = alpha.map(a => Math.round(a * 24)).join(',');
      const textChanged = key !== lastReflection;
      const layoutChanged = lastReflection === '';
      const cardChanged = cardVisible !== openingCardVisible;
      if (!(textChanged || cardChanged || studioDirty)) return;
      // Only force a refresh when the approaching rim must erase the reflection.
      const clearing = progress >= firstRimContact && textChanged && key === '0,0';
      if (!layoutChanged && !clearing && time - lastProbe < 165) return;
      if (textChanged) {
        const { width, height } = textLayout;
        reflectedInk.setTransform(reflectedLettering.width / width, 0, 0, reflectedLettering.height / height, 0, 0);
        reflectedInk.clearRect(0, 0, width, height);
        lettering.forEach(({font, spacing, strokeWidth, lines, lineHeight, top}, i) => {
          if (alpha[i] < 1 / 48) return;
          reflectedInk.font = font;
          reflectedInk.letterSpacing = spacing;
          reflectedInk.textAlign = 'center';
          reflectedInk.textBaseline = 'top';
          reflectedInk.globalAlpha = Math.min(1, alpha[i] * 2.2);
          reflectedInk.fillStyle = reflectedInk.strokeStyle = '#000000';
          reflectedInk.lineWidth = strokeWidth;
          reflectedInk.lineJoin = 'round';
          lines.forEach((line, row) => {
            const y = top + row * lineHeight;
            reflectedInk.strokeText(line, width / 2, y);
            reflectedInk.fillText(line, width / 2, y);
          });
        });
        reflectedTexture.needsUpdate = true;
      }
      openingCard.visible = openingCardVisible = cardVisible;
      probe.update(renderer, studio);
      lastReflection = key;
      lastProbe = time;
      studioDirty = false;
    }

    function draw(p) {
      // The motion overlaps the rise, turn, and approach instead of dividing them into shots.
      // Keep the floating pose live as scrolling begins, then ease its contribution away.
      const openingFloat = 1 - ease(0, .23, p);
      const middleFloat = ease(.42, middleStop, p) * (1 - ease(middleStop, .65, p));
      const time = performance.now() / 1000;
      animateSpin(time * 1000, p);
      const amplitude = reduced.matches ? .65 : 1;
      const swing = amplitude * (1.2 * openingFloat * Math.sin(time * 1.03) + .72 * middleFloat * Math.sin(time * .92));
      const bob = amplitude * (1.2 * openingFloat * Math.cos(time * 1.03) + .72 * middleFloat * Math.cos(time * .92));
      if (p < 1) {
        if (!textLayout) prepareLettering();
        placeRig(p, swing, bob);
      }
      shadow.position.x = .085 * swing;
      shadow.material.opacity = (.76 - .06 * bob) * (1 - ease(.18, .73, p));

      // Match the live map before the camera clears the last visible rim.
      const opticalPower = 1 - ease(.54, .91, p);
      const lensOpacity = 1 - ease(.89, .95, p);
      glass.opacity = lensOpacity;
      for (const lens of lenses) lens.visible = lensOpacity > 0;
      glass.ior = 1 + .56 * opticalPower;
      glass.thickness = .062 * opticalPower;
      glass.roughness = .035 * opticalPower;
      glass.envMapIntensity = 2.8 * opticalPower;
      glass.specularIntensity = 1.8 * opticalPower;
      glass.clearcoat = Math.max(.0001, .7 * opticalPower);
      rig.visible = p < 1;
      shadow.visible = shadow.material.opacity > 0 && p < 1;
      if (p < 1) {
        const alpha = drawLettering(p);
        if (opticalPower > 0) updateReflection(alpha, time * 1000, p < .33);
      }
      renderer.setRenderTarget(null);
      renderer.clear();
      renderer.render(scene, camera);
      if (p < 1 && lettering.some(({mesh}) => mesh.visible)) renderer.render(overlay, screenCamera);
    }

    const map = document.querySelector('.map-field');
    function alignProjectView() {
      const rect = viewport.getBoundingClientRect();
      const bounds = map.getBoundingClientRect();
      backdrop.uniforms.mapBounds.value.set(
        (bounds.left - rect.left) / rect.width,
        (rect.bottom - bounds.bottom) / rect.height,
        bounds.width / rect.width,
        bounds.height / rect.height,
      );
    }
    function resize() {
      const { width, height } = viewport.getBoundingClientRect();
      camera.aspect = Math.max(1, width) / Math.max(1, height);
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(39 / 2)) * Math.max(1, 1.35 / camera.aspect)));
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      textLayout = null;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2,
        Math.sqrt(4200000 / Math.max(1, width * height)));
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(Math.max(1, width), Math.max(1, height), false);
      renderer.getDrawingBufferSize(resolution);
      // Allocate once per viewport size, including when reversing the approach.
      renderer.transmissionResolutionScale = Math.min(1, Math.sqrt(1600000 / Math.max(1, resolution.x * resolution.y)));
      projectArtwork.resize();
      alignProjectView();
      if (ready) requestDraw();
    }

    resize();
    goal = .86;
    await nextFrame();
    prepareLettering();
    placeRig(0);
    goal = .91;
    await nextFrame();
    renderer.compile(scene, camera);
    // Warm both GPU depth states with the glasses, transmission and reflected
    // second sentence together. The canvas stays hidden until the fence below.
    for (const pose of [.46, middleStop]) {
      progress = pose;
      lastReflection = '';
      draw(pose);
    }
    progress = 0;
    lastReflection = '';
    goal = .96;
    await nextFrame();
    draw(0);

    // Poll without blocking the browser while it finishes the first render.
    const gl = renderer.getContext();
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (fence) {
      gl.flush();
      while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
        goal += (.99 - goal) * .014;
        await nextFrame();
      }
      gl.deleteSync(fence);
    }
    if (gl.isContextLost()) throw Error('WebGL context lost during startup');
    cancelAnimationFrame(fillFrame);
    paintProgress(1);
    ready = true;
    draw(0);
    requestDraw();
    let lastSize = [renderer.domElement.clientWidth, renderer.domElement.clientHeight];
    new ResizeObserver(() => {
      const size = [viewport.clientWidth, viewport.clientHeight];
      if (size[0] === lastSize[0] && size[1] === lastSize[1]) return;
      lastSize = size;
      resize();
    }).observe(viewport);
    canvas.style.visibility = 'visible';
    viewport.classList.add('three-page');
    poster.classList.add('poster-hidden');
    viewport.addEventListener('pointerdown', startDrag);
    window.addEventListener('pointermove', moveDrag, true);
    window.addEventListener('pointerup', event => finishDrag(event), true);
    window.addEventListener('pointercancel', event => finishDrag(event, true), true);
    viewport.addEventListener('lostpointercapture', event => finishDrag(event, true));
    reduced.addEventListener('change', requestDraw);
    map.parentElement.addEventListener('scroll', () => { alignProjectView(); requestDraw(); }, { passive: true });
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      viewport.classList.remove('three-page');
      poster.classList.remove('poster-hidden');
    });
    canvas.addEventListener('webglcontextrestored', () => {
      projectArtwork.restore();
      resize();
      viewport.classList.add('three-page');
      poster.classList.add('poster-hidden');
    });
    if (!document.fonts.check("16px Metal")) Promise.allSettled(words.map(word => {
      const style = getComputedStyle(word);
      return document.fonts.load(style.fontStyle + ' 400 ' + style.fontSize + ' Metal', word.textContent);
    })).then(() => {
      textLayout = null;
      requestDraw();
    });
    onReady(value => {
      if (progress === value && value !== 0) return;
      viewport.style.cursor = '';
      progress = value;
      requestDraw();
    });
  } catch (error) {
    cancelAnimationFrame(fillFrame);
    canvas.remove();
    renderer.dispose();
    throw error;
  }
}
