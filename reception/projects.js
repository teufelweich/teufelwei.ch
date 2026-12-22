import * as THREE from 'three';

export function createProjects(renderer, onDraw) {
  const projects = document.querySelector('#projects');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const field = projects.querySelector('.map-field');
  const world = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, 1080, 640, 0, .1, 100);
  camera.position.z = 10;
  const target = new THREE.WebGLRenderTarget(1080, 640, { depthBuffer: false });
  const edges = 7;
  const smoothness = 7;
  const plane = new THREE.PlaneGeometry(2, 2);
  const card = document.querySelector('.card');
  const states = {
    idea: ['Idee', '#ffbc32', '#ef43cc'],
    concept: ['Konzept', '#7242ed', '#38dafa'],
    wip: ['In Arbeit', '#ff5040', '#ffc64a'],
    realized: ['Realisiert', '#18ad88', '#c4f96c'],
  };
  // CSV fields can contain escaped quotes, embedded commas and newlines.
  function rows(text) {
    const result = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') { field += '"'; i++; }
        else quoted = !quoted;
      } else if (!quoted && c === ',') { row.push(field); field = ''; }
      else if (!quoted && c === '\n') {
        row.push(field); result.push(row); row = []; field = '';
      } else field += c;
    }
    if (field || row.length) { row.push(field); result.push(row); }
    const keys = result.shift();
    return result.filter(r => r.length === keys.length)
      .map(cells => Object.fromEntries(keys.map((key, i) => [key.trim(), cells[i].trim()])));
  }

  const blobs = [];
  const labels = document.createElement('canvas');
  const ink = labels.getContext('2d');
  const labelMap = new THREE.CanvasTexture(labels);
  labelMap.colorSpace = THREE.SRGBColorSpace;
  labelMap.generateMipmaps = false;
  labelMap.minFilter = THREE.LinearFilter;
  const labelMaterial = new THREE.MeshBasicMaterial({
    map: labelMap, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });

  // Pack the largest projects first. Each reserved ellipse encloses every
  // animated pose, so the layout never needs to respond to pointer movement.
  function pack(width, height) {
    const stretch = THREE.MathUtils.clamp(Math.sqrt(width / height), .94, 1.32);
    const w = width / stretch;
    const gap = Math.max(4, Math.min(7, w * .01));
    const sizes = blobs.map(blob => .54 + .46 * Math.sqrt(blob.weight / blobs[0].weight));
    const candidates = [];
    const step = Math.min(w, height) / 85;
    for (let x = 0; x <= w / 2; x += step) {
      for (let y = 0; y <= height / 2; y += step) {
        const distance = (x / w) ** 2 + (y / height) ** 2;
        for (const signX of x ? [-1, 1] : [1]) {
          for (const signY of y ? [-1, 1] : [1]) {
            candidates.push({x: signX * x, y: signY * y, distance});
          }
        }
      }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    function fit(scale) {
      const placed = [];
      for (const size of sizes) {
        const r = scale * size;
        const center = candidates.find(({x, y}) =>
          Math.abs(x) + r + gap <= w / 2 && Math.abs(y) + r + gap <= height / 2 &&
          placed.every(other => (x - other.x) ** 2 + (y - other.y) ** 2 >= (r + other.r + gap) ** 2));
        if (!center) return null;
        placed.push({...center, r});
      }
      return placed;
    }
    let low = 0, high = Math.min(w, height) / 2;
    let best = [];
    for (let i = 0; i < 12; i++) {
      const scale = (low + high) / 2;
      const result = fit(scale);
      if (result) {
        low = scale;
        best = result;
      } else high = scale;
    }
    // Pull each center inward only as far as the surrounding envelopes allow.
    for (const blob of best) {
      const distance = Math.hypot(blob.x, blob.y);
      if (!distance) continue;
      const dx = blob.x / distance, dy = blob.y / distance;
      for (let step = 0; step < distance - 1; step++) {
        const x = blob.x - dx, y = blob.y - dy;
        if (best.some(other => other !== blob &&
          (x - other.x) ** 2 + (y - other.y) ** 2 < (blob.r + other.r + gap) ** 2)) break;
        blob.x = x;
        blob.y = y;
      }
    }
    return best.map(({x, y, r}) => ({
      x: width / 2 + x * stretch, y: height / 2 + y, rx: r * stretch, ry: r,
    }));
  }

  function wrap(title, maxWidth) {
    const lines = [];
    let line = '';
    for (const word of title.trim().split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (ink.measureText(next).width <= maxWidth) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (line && ink.measureText(line + char).width > maxWidth) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawTitle(title, {x, y, rx, ry}) {
    let size = Math.round(Math.min(32, Math.max(14, ry * .215)));
    const minWordSize = Math.max(11, Math.floor(size * .72));
    let lines;
    for (; size > 1; size--) {
      ink.font = '550 ' + size + 'px Fraunces, Georgia, serif';
      // Try a slightly smaller label before splitting a single word.
      if (size > minWordSize && title.split(/\s+/).some(word => ink.measureText(word).width > rx * 1.29)) continue;
      lines = wrap(title, rx * 1.29);
      if (lines.length * size * 1.13 <= ry * .82) break;
    }
    lines.forEach((line, index) => {
      const offset = (index - (lines.length - 1) / 2) * size * 1.13;
      ink.fillText(line, Math.round(x), Math.round(y + offset));
    });
  }

  const gradient = (color, accent) => `linear-gradient(120deg, ${color}, ${accent})`;
  const monthYear = new Intl.DateTimeFormat('de-CH', {month:'long', year:'numeric'});
  function formatDate(value) {
    const parts = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
    if (!parts) return '';
    const [, day, month, year] = parts.map(Number);
    const date = new Date(year, month - 1, day);
    if (date.getMonth() !== month - 1 || date.getDate() !== day) return '';
    return monthYear.format(date);
  }

  let selected = null;
  let pinned = false;
  function show(blob, pin = false) {
    pinned = pin;
    selected = blob;
    card.hidden = !blob;
    card.classList.toggle('pinned', pin);
    if (!blob) return;
    const [status, color, accent] = states[blob.state];
    card.style.setProperty('--wash', gradient(color, accent));
    const date = formatDate(blob.consolidation_date);
    card.querySelector('small').textContent = date ? status + ' · ' + date : status;
    card.scrollTop = 0;
    card.querySelector('h2').textContent = blob.title;
    card.querySelector('p').textContent = blob.concept_description || blob.description;
  }
  card.querySelector('button').onclick = () => show(null);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') show(null); });
  field.onclick = event => { if (event.target === field) show(null); };
  new MutationObserver(() => { if (projects.inert) show(null); })
    .observe(projects, {attributes:true, attributeFilter:['inert']});

  function addProject(project) {
    const [, color, accent] = states[project.state];
    const radii = new Float32Array(edges);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        tint: { value: new THREE.Color(color) },
        accent: { value: new THREE.Color(accent) },
        flow: { value: new THREE.Vector2() },
        radii: { value: radii },
        rounding: { value: smoothness / 10 },
      },
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: `
        varying vec2 localPosition;
        void main() {
          localPosition = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 tint;
        uniform vec3 accent;
        uniform vec2 flow;
        uniform float radii[${edges}];
        uniform float rounding;
        varying vec2 localPosition;
        void main() {
          // Periodic cubic interpolation keeps the tangent continuous at each control point.
          float angle = atan(localPosition.y, localPosition.x + 0.000001);
          float sector = fract(angle / 6.28318530718) * ${edges}.0;
          int i = int(sector) % ${edges};
          float t = fract(sector);
          float a = radii[(i + ${edges - 1}) % ${edges}];
          float b = radii[i];
          float c = radii[(i + 1) % ${edges}];
          float d = radii[(i + 2) % ${edges}];
          float radius = mix(b, c, t * t * (3.0 - 2.0 * t));
          radius += .5 * rounding * t * (1.0 - t) * ((1.0 - t) * (c - a) - t * (d - b));
          // Anchor the grain to screen pixels so the moving washes never flicker.
          vec2 pixel = floor(gl_FragCoord.xy);
          float grain = fract(52.982 * fract(dot(pixel, vec2(.06711056, .00583715)))) - .5;
          vec2 direction = normalize(flow);
          vec2 normal = vec2(-direction.y, direction.x);
          float across = dot(localPosition, direction);
          float along = dot(localPosition, normal);
          float spread = smoothstep(-.65, .68, along + .28 * across);
          float blend = smoothstep(-.6, .6, across + .24 * sin(3.0 * along + flow.y));
          // A curved ribbon of denser pigment follows the direction of the wash.
          float fold = across + .38 * sin(3.2 * along + flow.x) - .17;
          float ribbon = exp(-12.0 * fold * fold);
          vec3 pigment = mix(tint, accent, blend);
          pigment = mix(pigment, tint * .6, .48 * ribbon);
          float light = exp(-4.3 * dot(localPosition, localPosition));
          pigment = mix(pigment, vec3(1., .96, .91), .26 * light);
          float distanceToEdge = length(localPosition) - clamp(radius, .62, .99);
          float feather = mix(.085, .68, spread);
          float coverage = 1.0 - smoothstep(-feather, .01, distanceToEdge);
          float opacity = coverage * (.97 - .47 * spread + .12 * ribbon);
          opacity += grain * (.19 + .27 * spread) * coverage;
          gl_FragColor = vec4(pigment, clamp(opacity, 0.0, 1.0));
          #include <colorspace_fragment>
        }
      `,
    });

    const mesh = new THREE.Mesh(plane, material);
    world.add(mesh);
    // Each title samples its own part of the shared high-resolution texture.
    const label = new THREE.Mesh(plane.clone(), labelMaterial);
    label.renderOrder = 1;
    world.add(label);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'blob';
    button.setAttribute('aria-label', project.title + ', ' + states[project.state][0]);
    const randomPhase = () => Math.random() * Math.PI * 2;
    const motion = Array.from({length: edges}, () => ({
      phase: randomPhase(), rate: .58 + Math.random() * .84,
      offset: randomPhase(), secondaryRate: .36 + Math.random() * .67,
    }));
    const blob = {
      ...project, button, mesh, label, radii, motion,
      seed: randomPhase(), rate: .73 + Math.random() * .54,
    };
    button.onpointerenter = event => {
      if (!pinned && event.pointerType === 'mouse') show(blob);
    };
    button.onpointerleave = () => {
      if (!pinned && selected === blob && !button.matches(':focus-visible')) show(null);
    };
    button.onfocus = () => { if (!pinned && button.matches(':focus-visible')) show(blob); };
    button.onblur = () => { if (!pinned && selected === blob) show(null); };
    button.onclick = () => {
      if (selected === blob && pinned) show(null);
      else show(blob, true);
    };
    field.append(button);
    blobs.push(blob);
  }

  let animation = 0, lastTime = -Infinity;
  function wake() {
    if (!animation && !document.hidden) animation = requestAnimationFrame(draw);
  }
  function draw(time) {
    animation = 0;
    if (document.hidden || !blobs.length) return;
    if (time - lastTime >= (projects.inert ? 95 : 30)) {
      lastTime = time;
      const clock = time * .9 * (reduced.matches ? .00048 : .00072);
      for (const {radii, seed, mesh, label, motion, rate} of blobs) {
        const wave = clock * rate;
        const angle = seed + .85 * Math.sin(wave + seed) + .36 * Math.cos(.57 * wave - seed);
        mesh.material.uniforms.flow.value.set(Math.cos(angle), Math.sin(angle));
        const delayed = wave - .45;
        const follow = seed + .85 * Math.sin(delayed + seed) + .36 * Math.cos(.57 * delayed - seed);
        const travel = Math.min(5, mesh.scale.y * .04);
        label.position.set(mesh.position.x + travel * Math.cos(follow),
          mesh.position.y + travel * Math.sin(follow), 0);
        for (let i = 0; i < edges; i++) {
          const phase = i * Math.PI * 2 / edges;
          const base = .91 + .085 * Math.sin(2 * phase + seed) + .07 * Math.cos(3 * phase - seed);
          const point = motion[i];
          radii[i] = base + .8 * (.105 * Math.sin(point.phase + wave * point.rate)
            + .058 * Math.cos(point.offset + wave * point.secondaryRate + angle));
        }
      }
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.setClearColor(0, 0);
      renderer.clear();
      renderer.render(world, camera);
      renderer.setRenderTarget(previous);
      onDraw();
    }
    wake();
  }
  document.addEventListener('visibilitychange', wake);

  function resize() {
    const {width, height} = field.getBoundingClientRect();
    if (!width || !height || !blobs.length) return;
    const pixels = renderer.getDrawingBufferSize(new THREE.Vector2());
    target.setSize(pixels.x, pixels.y);
    // Reallocate GPU storage when the label atlas changes dimensions.
    if (labels.width !== pixels.x || labels.height !== pixels.y) labelMap.dispose();
    labels.width = pixels.x;
    labels.height = pixels.y;
    ink.setTransform(pixels.x / width, 0, 0, pixels.y / height, 0, 0);
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    ink.fillStyle = 'rgba(39, 27, 38, .94)';
    ink.shadowColor = 'rgba(255, 249, 235, .76)';
    ink.shadowBlur = 2.4 * pixels.x / width;
    camera.right = width;
    camera.top = height;
    camera.updateProjectionMatrix();
    const legend = projects.querySelector('.legend');
    const available = Math.max(1, height - legend.offsetHeight - height * .03);
    const inset = Math.min(width, available) * .026;
    const layout = pack(width - 2 * inset, available - 2 * inset);
    for (const box of layout) {
      box.x += inset;
      box.y += inset;
    }
    layout.forEach((box, i) => {
      const {mesh, button, title, label} = blobs[i];
      const halfWidth = box.rx * .7;
      const halfHeight = box.ry * .48;
      label.scale.set(halfWidth, halfHeight, 1);
      const {position, uv} = label.geometry.attributes;
      for (let corner = 0; corner < position.count; corner++) {
        const u = (box.x + position.getX(corner) * halfWidth) / width;
        const v = 1 - (box.y - position.getY(corner) * halfHeight) / height;
        uv.setXY(corner, u, v);
      }
      uv.needsUpdate = true;
      mesh.position.set(box.x, height - box.y, 0);
      mesh.scale.set(box.rx, box.ry, 1);
      Object.assign(button.style, {
        left: box.x + 'px', top: box.y + 'px',
        width: 2 * box.rx + 'px', height: 2 * box.ry + 'px',
      });
      drawTitle(title, box);
    });
    labelMap.needsUpdate = true;
    lastTime = -Infinity;
    wake();
  }

  async function build() {
    const fontReady = document.fonts.load('550 20px Fraunces').catch(() => []);
    const response = await fetch('projects.csv');
    if (!response.ok) throw Error('CSV');
    const entries = rows(await response.text());
    await fontReady;
    for (const project of entries) project.weight = Math.max(1, Number(project.importance) || 1);
    entries.sort((a, b) => b.weight - a.weight).forEach(addProject);
    for (const [label, color, accent] of Object.values(states)) {
      const li = document.createElement('li');
      const dot = document.createElement('i');
      dot.style.background = gradient(color, accent);
      li.append(dot, label);
      projects.querySelector('.legend').append(li);
    }
    resize();
  }
  build().catch(() => { document.querySelector('.error').hidden = false; });
  return {texture: target.texture, resize, restore: resize};
}
