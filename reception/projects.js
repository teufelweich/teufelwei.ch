import * as THREE from 'three';

export function createProjects(renderer, onDraw) {
  const projects = document.querySelector('#projects');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const field = projects.querySelector('.map-field');
  const map = field.parentElement;
  const world = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, 1080, 640, 0, .1, 100);
  camera.position.z = 10;
  const target = new THREE.WebGLRenderTarget(1080, 640, { depthBuffer: false });
  const layerRadii = [.95, .98, .93, .96];
  const blobPlane = new THREE.PlaneGeometry(2.4, 2.4);
  const card = document.querySelector('.card');
  const mobile = matchMedia('(max-width:700px)');
  const states = {
    idea: ['Idee', '#e5b951'], concept: ['Konzept', '#b19bca'],
    wip: ['In Arbeit', '#eb9674'], realized: ['Realisiert', '#91b9a1']
  };
  const blobs = [];
  let selected = null, pinned = false, animation = 0, lastTime = 0;

  function show(blob) {
    if (blob === selected) return;
    selected = blob;
    card.hidden = !blob;
    if (blob) {
      card.querySelector('small').textContent = states[blob.state][0];
      card.querySelector('h2').textContent = blob.title;
      card.querySelector('p').textContent = blob.description;
    }
  }
  function close() { pinned = false; show(null); }
  card.querySelector('button').onclick = close;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  map.addEventListener('click', e => { if (e.target === field) close(); });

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
  function driftLayers(blob, time) {
    blob.centers.forEach((center, index) => {
      const phase = blob.seed + index * Math.PI / 2;
      const x = .115 * Math.cos(phase + time * .24) + .035 * Math.sin(time * .62 + phase);
      const y = .115 * Math.sin(phase - time * .19) + .04 * Math.cos(time * .49 + phase);
      center.set(x, -y);
    });
  }

  function draw(time) {
    animation = 0;
    if (!reduced.matches && time - lastTime < (projects.inert ? 47 : 30)) {
      wake();
      return;
    }
    const step = Math.min((time - lastTime) / 16.67, 3);
    lastTime = time;
    const still = reduced.matches;
    for (const blob of blobs) {
      blob.scale += ((blob === selected ? 1.16 : 1) - blob.scale) * (still ? 1 : .13 * step);
      blob.fx = (blob.homeX - blob.x) * .045;
      blob.fy = (blob.homeY - blob.y) * .045;
    }
    if (!still) {
      for (let i = 0; i < blobs.length; i++) {
        const a = blobs[i];
        for (let j = i + 1; j < blobs.length; j++) {
          const b = blobs[j];
          const dx = a.x - b.x, dy = a.y - b.y;
          const distance = Math.max(1, Math.hypot(dx, dy));
          const activePair = a === selected || b === selected;
          const clearance = a.radius * a.scale + b.radius * b.scale + (activePair ? 65 : 28);
          const pressure = Math.max(0, clearance - distance) * .078;
          const fx = pressure * dx / distance, fy = pressure * dy / distance;
          a.fx += fx; a.fy += fy;
          b.fx -= fx; b.fy -= fy;
        }
      }
      for (const blob of blobs) {
        blob.vx = (blob.vx + blob.fx * step) * .74 ** step;
        blob.vy = (blob.vy + blob.fy * step) * .74 ** step;
        blob.x += blob.vx * step;
        blob.y += blob.vy * step;
      }
    }
    for (const blob of blobs) {
      blob.mesh.position.set(blob.x, 640 - blob.y, 0);
      blob.mesh.scale.setScalar(blob.scale);
      blob.group.style.left = blob.x / 10.8 + '%';
      blob.group.style.top = blob.y / 6.4 + '%';
      blob.group.style.scale = blob.scale;
      driftLayers(blob, still ? 0 : time / 1000);
    }
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(world, camera);
    renderer.setRenderTarget(previous);
    onDraw();
    if (!still && !document.hidden) animation = requestAnimationFrame(draw);
  }
  function wake() { if (!animation) animation = requestAnimationFrame(draw); }

  function centerSelection() {
    if (!mobile.matches || pinned || projects.inert) return;
    const rect = map.getBoundingClientRect();
    const match = document.elementsFromPoint(rect.left + rect.width/2,rect.top + rect.height/2)
      .map(el => el.closest('.blob')).find(Boolean);
    show(blobs.find(b => b.group === match) || null);
  }
  map.addEventListener('scroll', centerSelection, {passive:true});
  new MutationObserver(() => { if (projects.inert) close(); else centerSelection(); wake(); })
    .observe(projects, {attributes:true, attributeFilter:['inert']});
  reduced.addEventListener('change', wake);
  document.addEventListener('visibilitychange', wake);

  async function build() {
    const response = await fetch('projects.csv');
    if (!response.ok) throw Error('CSV');
    const entries = rows(await response.text());
    const cols = Math.ceil(Math.sqrt(entries.length * 1.5));
    const bands = Math.ceil(entries.length/cols);
    for (const [i, project] of entries.entries()) {
      const col = i % cols, row = Math.floor(i/cols);
      const x = 540 + (col - (cols-1)/2 + .18*(row%2 - .5) + .07*Math.sin(i*1.7)) * 810/cols;
      const y = 320 + (row - (bands-1)/2 + .09*Math.sin(i*2.1)) * 414/bands;
      const group = document.createElement('button');
      const mesh = new THREE.Group();
      const radius = Math.min(1080/cols,640/bands) * .18 * Math.sqrt(Math.max(1,Number(project.importance)));
      const color = states[project.state][1];
      const centers = layerRadii.map(() => new THREE.Vector2());
      const material = new THREE.ShaderMaterial({
        uniforms: {
          tint: { value: new THREE.Color(color) },
          radii: { value: layerRadii },
          centers: { value: centers },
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
          uniform float radii[4];
          uniform vec2 centers[4];
          varying vec2 localPosition;
          void main() {
            // Composite the four same-color, translucent layers in one draw.
            float uncovered = 1.0;
            for (int i = 0; i < 4; i++) {
              float edge = length(localPosition - centers[i]) - radii[i];
              float aa = max(fwidth(edge) * .5, .0001);
              uncovered *= 1.0 - .43 * (1.0 - smoothstep(-aa, aa, edge));
            }
            gl_FragColor = vec4(tint, 1.0 - uncovered);
            #include <colorspace_fragment>
          }
        `,
      });
      const fieldBlob = new THREE.Mesh(blobPlane, material);
      fieldBlob.scale.setScalar(radius);
      mesh.add(fieldBlob);
      const bitmap = document.createElement('canvas');
      bitmap.width = 1024;
      bitmap.height = 128;
      const ink = bitmap.getContext('2d');
      ink.font = '60px Georgia, serif';
      ink.fillStyle = '#29231e';
      ink.textAlign = 'center';
      ink.textBaseline = 'middle';
      ink.fillText(project.title, 512, 64, 1000);
      const labelMap = new THREE.CanvasTexture(bitmap);
      labelMap.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelMap, depthTest: false, toneMapped: false }));
      label.scale.set(256, 32, 1);
      mesh.add(label);
      const blob = {...project, group, mesh, centers, labelMap, homeX:x, homeY:y, x, y, vx:0, vy:0, scale:1, radius, seed:i*1.4};
      group.type = 'button';
      group.className = 'blob';
      group.setAttribute('aria-label', project.title + ', ' + states[blob.state][0]);
      group.style.width = 2.08 * radius / 10.8 + '%';
      group.style.height = 2.08 * radius / 6.4 + '%';
      field.append(group);
      world.add(mesh);
      blobs.push(blob);
      group.onpointerenter = e => { if (e.pointerType !== 'touch' && !pinned) {show(blob); wake();} };
      group.onpointerleave = () => { if (!pinned && document.activeElement !== group) show(null); };
      group.onfocus = () => { if (!pinned) show(blob); wake(); };
      group.onblur = () => { if (!pinned) show(null); };
      function toggle() {
        if (selected === blob && pinned) close();
        else { show(blob); pinned = true; }
        wake();
      }
      group.onclick = toggle;
    }
    for (const [label,color] of Object.values(states)) {
      const li = document.createElement('li'), dot = document.createElement('i');
      dot.style.background = color; li.append(dot,label); document.querySelector('.legend').append(li);
    }
    if (mobile.matches) map.scrollTo((map.scrollWidth-map.clientWidth)/2,(map.scrollHeight-map.clientHeight)/2);
    wake();
  }
  build().catch(() => { document.querySelector('.error').hidden = false; });
  return {
    texture: target.texture,
    restore() {
      for (const { labelMap } of blobs) labelMap.needsUpdate = true;
      wake();
    },
    resize(width, height, pixelRatio) {
      const density = Math.min(2, renderer.capabilities.maxTextureSize / 1080, Math.max(4 / 3, width * pixelRatio / 1080, height * pixelRatio / 640));
      target.setSize(Math.round(1080 * density), Math.round(640 * density));
      wake();
    },
  };
}
