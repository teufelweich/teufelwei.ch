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
  function driftLayers(blob, time) {
    blob.layers.forEach((layer, index) => {
      const phase = blob.seed + index * Math.PI / 2;
      const x = blob.radius * (.115 * Math.cos(phase + time * .24) + .035 * Math.sin(time * .62 + phase));
      const y = blob.radius * (.115 * Math.sin(phase - time * .19) + .04 * Math.cos(time * .49 + phase));
      layer.setAttribute('cx', x);
      layer.setAttribute('cy', y);
    });
  }

  function draw(time) {
    animation = 0;
    const step = Math.min((time - lastTime) / 16.67, 2);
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
      blob.group.setAttribute('transform', 'translate(' + blob.x + ' ' + blob.y + ') scale(' + blob.scale + ')');
      driftLayers(blob, still ? 0 : time / 1000);
    }
    if (!still && !document.hidden && !projects.inert) animation = requestAnimationFrame(draw);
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
      const group = element('g'), hitArea = element('circle'), label = element('text');
      const radius = Math.min(1080/cols,640/bands) * .18 * Math.sqrt(Math.max(1,Number(project.importance)));
      const color = states[project.state][1];
      const layers = [.95, .98, .93, .96].map(scale => {
        const circle = element('circle');
        circle.setAttribute('r', radius * scale);
        circle.setAttribute('fill', color);
        circle.setAttribute('fill-opacity', .43);
        circle.setAttribute('pointer-events', 'none');
        return circle;
      });
      const blob = {...project, group, layers, homeX:x,homeY:y,x,y,vx:0,vy:0,scale:1,radius,seed:i*1.4};
      group.classList.add('blob');
      group.setAttribute('tabindex','0'); group.setAttribute('role','button');
      group.setAttribute('aria-label', project.title + ', ' + states[project.state][0]);
      hitArea.classList.add('hit-area');
      hitArea.setAttribute('r', radius * 1.04);
      hitArea.setAttribute('fill', 'transparent');
      label.textContent = project.title;
      group.append(...layers, hitArea, label); svg.append(group); blobs.push(blob);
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
