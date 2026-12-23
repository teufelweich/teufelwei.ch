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
  const template = document.querySelector('.card');
  template.remove();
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

  function drawTitle({title, weight}, {x, y, rx, ry}, maxSize) {
    // Scale from one shared viewport size so different weights stay distinct on phones.
    const importance = weight / blobs[0].weight;
    const minSize = Math.max(12, maxSize * .45);
    let size = Math.round(THREE.MathUtils.lerp(minSize, maxSize, importance));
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
    return {height: lines.length * size * 1.13, width: Math.max(...lines.map(line => ink.measureText(line).width)), size};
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

  let safeTop = 0, safeBottom = 0, safeSide = 0;
  let selected = null;
  let pinned = false;
  let closedAt = null;
  // Removing the pinned panel can fire pointerenter on the blob underneath.
  field.addEventListener('pointermove', event => {
    if (!closedAt || event.pointerType !== 'mouse') return;
    if (Math.hypot(event.clientX - closedAt.x, event.clientY - closedAt.y) < 4) return;
    closedAt = null;
    const under = blobs.find(blob => blob.button === event.target);
    if (!pinned && under) show(under);
  });
  // Each opening owns its details until it has folded all the way back.
  // This lets a second project open while the previous one is closing.
  function show(blob, pin = false) {
    if (selected && selected !== blob) {
      selected.card.inert = true;
      selected.card.classList.remove('pinned');
    }
    selected = blob;
    pinned = pin;
    if (!blob) return;
    if (blob.card) {
      blob.card.inert = false;
      blob.card.classList.toggle('pinned', pin);
      return;
    }
    const card = blob.card = template.cloneNode(true);
    card.hidden = false;
    card.style.opacity = '0';
    card.classList.toggle('pinned', pin);
    card.addEventListener('wheel', event => event.stopPropagation());
    card.querySelector('button').onclick = event => {
      closedAt = event.detail ? {x:event.clientX, y:event.clientY} : null;
      show(null);
    };
    projects.append(card);
    const [status, color, accent] = states[blob.state];
    card.style.setProperty('--wash', gradient(color, accent));
    const date = formatDate(blob.consolidation_date);
    card.querySelector('small').textContent = date ? status + ' \u00b7 ' + date : status;
    card.querySelector('p').scrollTop = 0;
    card.querySelector('h2').textContent = blob.title;
    card.querySelector('p').textContent = blob.concept_description || blob.description;
    const title = blob.titleMetrics;
    blob.zoom = Math.min(1.6, 26 / title.size, (card.clientWidth - 86) / Math.max(1,title.width));
    card.style.setProperty('--heading', Math.ceil(title.height * blob.zoom) + 'px');
    const w = card.offsetWidth, h = card.offsetHeight;
    const {x, y} = blob.home;
    const left = THREE.MathUtils.clamp(x - w/2, safeSide + 10, field.clientWidth - w - safeSide - 10);
    const top = THREE.MathUtils.clamp(y - h/2, safeTop + 12, field.clientHeight - h - safeBottom - 16);
    blob.panel = {left, top, w, h};
  }
  function removeCard(blob) {
    blob.card?.remove();
    blob.card = blob.panel = null;
  }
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
        peek: { value: 0 },
        closeMark: { value: new THREE.Vector4() },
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
        uniform float peek;
        uniform vec4 closeMark;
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
          if (peek > 0.0) {
            // The same moving pigment curls around a lighter reading area.
            vec2 q = localPosition * localPosition;
            float edge = mix(sqrt(sqrt(dot(q, q))), length(localPosition), .36)
              + .43 * (.91 - radius) + .022 * sin(5. * across + flow.y);
            float mist = smoothstep(.45, .90, edge + .045 * sin(5. * along + flow.y));
            // Keep the flowing wash under the type. Add grain to the color
            // itself so the neighboring labels cannot bleed through the center.
            float lift = (.32 + .12 * light) * (1. - mist);
            vec3 wash = mix(pigment, vec3(1., .98, .93), lift);
            pigment = mix(pigment, wash + grain * (.083 + .055 * spread), peek);
            float cloud = 1. - smoothstep(.73, 1., edge + grain * .095);
            cloud *= 1. - smoothstep(.91, 1., max(abs(localPosition.x), abs(localPosition.y)));
            opacity = mix(opacity, cloud * (1. + grain * .24 * mist), peek);
          }
          if (closeMark.z > 0.) {
            // Fold both diagonals into a single round-ended stroke in CSS pixels.
            vec2 p = abs(localPosition * closeMark.zw - closeMark.xy);
            float alongMark = min(6.7, (p.x + p.y) * .5);
            float dist = length(p - vec2(alongMark));
            float aa = max(.35, .5 * fwidth(dist));
            float mark = 1. - smoothstep(2.35-aa, 2.35+aa, dist);
            pigment *= 1. - .76 * mark;
            opacity = mix(opacity, 1., mark);
          }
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
      seed: randomPhase(), drift: randomPhase(), orbit: randomPhase(), open: 0,
      rate: (.58 + Math.random() * .86) * (blobs.filter(b => b.state === project.state).length % 2 ? -1 : 1),
      tempo: .31 + Math.random() * .53,
    };
    button.onpointerenter = event => {
      if (!closedAt && !pinned && event.pointerType === 'mouse') show(blob);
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
    const moving = blobs.some(blob => blob === selected ? blob.open < 1 : blob.card);
    if (time - lastTime >= (projects.inert ? 95 : moving ? 0 : 30)) {
      const dt = Math.min(50, time - lastTime);
      lastTime = time;
      const clock = time * .9 * (reduced.matches ? .00048 : .00072);
      for (const blob of blobs) {
        const {radii, seed, mesh, label, motion, rate, home, panel} = blob;
        const wave = clock * rate;
        const direction = t => seed + .82 * Math.sin(t + blob.drift)
          + .51 * Math.cos(blob.tempo * t + blob.orbit) + .28 * t;
        const angle = direction(wave);
        mesh.material.uniforms.flow.value.set(Math.cos(angle), Math.sin(angle));
        const follow = direction(wave - .45 * rate);
        const travel = Math.min(5, home.ry * .04);
        const active = selected === blob;
        const duration = active ? 680 : 560;
        const step = dt / (duration * (reduced.matches ? .78 : 1));
        blob.open = THREE.MathUtils.clamp(blob.open + (active ? step : -step), 0, 1);
        if (!active && !blob.open && blob.card) removeCard(blob);
        const t = THREE.MathUtils.smoothstep(blob.open, 0, 1);
        const mix = (a,b) => a + (b-a)*t;
        mesh.renderOrder = active ? 5 : t ? 3 : 0;
        label.renderOrder = mesh.renderOrder + 1;
        mesh.material.uniforms.peek.value = t;
        let x = home.x, y = home.y, rx = home.rx, ry = home.ry;
        let tx = x + travel * Math.cos(follow), ty = y - travel * Math.sin(follow), scale = 1;
        const mark = mesh.material.uniforms.closeMark.value;
        mark.set(0,0,0,0);
        if (panel && t) {
          const {left,top,w,h} = panel;
          x = mix(x, left + w/2);
          y = mix(y, top + h/2);
          rx = mix(rx, w * (camera.right < 520 ? .63 : .79));
          ry = mix(ry, h * .77);
          tx = mix(tx, left + w/2);
          ty = mix(ty, top + 26 + blob.titleMetrics.height * blob.zoom / 2);
          scale = mix(1, blob.zoom);
          const reveal = THREE.MathUtils.smoothstep(blob.open, .38, .94);
          // Align with the button center (23px radius plus the CSS insets).
          if (active && pinned && reveal > 0) {
            const zoom = mix(reduced.matches ? .9 : .48, 1);
            mark.set((w/2-25)*zoom, (h/2-30)*zoom, rx, ry);
          }
          const style = blob.card.style;
          style.transform = 'translate3d(' + (x-w/2) + 'px,' + (y-h/2) + 'px,0) scale(' + mix(reduced.matches ? .9 : .48, 1) + ')';
          style.opacity = reveal;
          style.clipPath = 'ellipse(80% ' + (110 * reveal) + '% at 50% 0%)';
        }
        mesh.position.set(x, camera.top-y, 0);
        mesh.scale.set(rx, ry, 1);
        label.position.set(tx, camera.top-ty, 0);
        label.scale.set(home.rx*.7*scale,home.ry*.48*scale,1);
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
    const pinnedBlob = pinned ? selected : null;
    const scroll = pinnedBlob?.card.querySelector('p').scrollTop;
    if (selected) show(null);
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
    // Keep the full canvas. Only the interactive layout needs safe margins.
    const style = getComputedStyle(projects);
    safeTop = parseFloat(style.getPropertyValue('--safe-top')) || 0;
    safeBottom = parseFloat(style.getPropertyValue('--safe-bottom')) || 0;
    safeSide = (width - legend.getBoundingClientRect().width) / 2 - width * .02;
    const available = Math.max(1, legend.offsetTop - safeTop);
    const inset = Math.min(width, available) * .026;
    const layout = pack(width - 2 * (safeSide + inset), available - 2 * inset);
    for (const box of layout) {
      box.x += safeSide + inset;
      box.y += safeTop + inset;
    }
    const maxSize = THREE.MathUtils.clamp((layout[0]?.ry ?? 0) * .27, 21, 40);
    layout.forEach((box, i) => {
      const {mesh, button, label} = blobs[i];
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
      blobs[i].home = box;
      removeCard(blobs[i]);
      blobs[i].open = 0;
      blobs[i].titleMetrics = drawTitle(blobs[i], box, maxSize);
    });
    if (pinnedBlob) {
      show(pinnedBlob, true);
      pinnedBlob.open = 1;
      pinnedBlob.card.querySelector('p').scrollTop = scroll;
    }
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
