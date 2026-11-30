(() => {
  const svg = document.querySelector('.map svg');
  const map = svg.parentElement;
  const card = document.querySelector('.card');
  const mobile = matchMedia('(max-width:700px)');
  const states = {
    idea: ['Idee', '#e5b951'], concept: ['Konzept', '#b19bca'],
    wip: ['In Arbeit', '#eb9674'], realized: ['Realisiert', '#91b9a1']
  };
  const blobs = [];
  let selected = null, pinned = false, animation = 0, lastTime = 0;

  function element(tag) { return document.createElementNS(svg.namespaceURI, tag); }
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
  map.addEventListener('click', e => { if (e.target === svg) close(); });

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
  function outline(blob, time) {
    const vertices = Array.from({length:10}, (_, i) => {
      const a = i * Math.PI / 5;
      const wave = 1 + .095 * Math.sin(3*a + blob.seed) + .035 * Math.cos(2*a - time * .65 + blob.seed);
      return [Math.cos(a) * blob.radius * wave, Math.sin(a) * blob.radius * .85 * wave];
    });
    const midpoint = (a,b) => [(a[0]+b[0])/2,(a[1]+b[1])/2];
    let path = 'M' + midpoint(vertices[9],vertices[0]);
    vertices.forEach((v,i) => { path += 'Q' + v + ' ' + midpoint(v,vertices[(i+1)%10]); });
    return path + 'Z';
  }
  function draw(time) {
    animation = 0;
    const step = Math.min((time - lastTime) / 16.67, 2);
    lastTime = time;
    const still = reduced.matches;
    for (const b of blobs) {
      b.scale += ((b === selected ? 1.12 : 1) - b.scale) * (still ? 1 : .12 * step);
      let fx = (b.homeX - b.x) * .025, fy = (b.homeY - b.y) * .025;
      for (const other of blobs) {
        if (b === other) continue;
        const dx = b.x - other.x, dy = b.y - other.y;
        const d = Math.max(1, Math.hypot(dx,dy/.85));
        const pressure = Math.max(0, b.radius*b.scale + other.radius*other.scale + 10 - d) * .039;
        fx += pressure * dx / d; fy += pressure * dy / d;
      }
      if (!still) {
        b.vx = (b.vx + fx*step) * .82 ** step; b.x += b.vx*step;
        b.vy = (b.vy + fy*step) * .82 ** step; b.y += b.vy*step;
      }
      b.group.setAttribute('transform', 'translate('+b.x+' '+b.y+') scale('+b.scale+')');
      b.path.setAttribute('d', outline(b, still ? 0 : time/1000));
    }
    if (!still && !document.hidden && !projects.inert) animation = requestAnimationFrame(draw);
  }
  function wake() { if (!animation) animation = requestAnimationFrame(draw); }

  function centerSelection() {
    if (!mobile.matches || pinned || projects.inert) return;
    const rect = map.getBoundingClientRect();
    const match = document.elementsFromPoint(rect.width/2,rect.top + rect.height/2)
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
      const group = element('g'), path = element('path'), label = element('text');
      const radius = Math.min(1080/cols,640/bands) * .15 * Math.sqrt(Math.max(1,Number(project.importance)));
      const blob = {...project, group, path, homeX:x,homeY:y,x,y,vx:0,vy:0,scale:1,radius,seed:i*1.4};
      group.classList.add('blob');
      group.setAttribute('tabindex','0'); group.setAttribute('role','button');
      group.setAttribute('aria-label', project.title + ', ' + states[project.state][0]);
      path.setAttribute('fill',states[project.state][1]); label.textContent = project.title;
      group.append(path,label); svg.append(group); blobs.push(blob);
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
      group.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') {e.preventDefault(); toggle();} };
    }
    for (const [label,color] of Object.values(states)) {
      const li = document.createElement('li'), dot = document.createElement('i');
      dot.style.background = color; li.append(dot,label); document.querySelector('.legend').append(li);
    }
    if (mobile.matches) map.scrollTo((map.scrollWidth-map.clientWidth)/2,(map.scrollHeight-map.clientHeight)/2);
    wake();
  }
  build().catch(() => { document.querySelector('.error').hidden = false; });
})();
