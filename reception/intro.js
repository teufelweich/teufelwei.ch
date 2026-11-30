const intro = document.querySelector('.intro');
const projects = document.querySelector('#projects');
const frame = document.querySelector('.frame');
const [opening, ending] = document.querySelector('.words').children;
const back = document.querySelector('.back');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const play = document.querySelector('.play');
let enableMotion = false;
const clamp = n => Math.min(1, Math.max(0, n));
function fade(start, end, progress) {
  const t = clamp((progress - start) / (end - start));
  return t * t * (3 - 2 * t);
}

const frames = Array(96);
frames[0] = frame;
const waiting = new Set();
let target = 0;
let active = 0;
let shown = 0;
let direction = 1;

function nextFrames() {
  if ((reduced.matches && !enableMotion) || !projects.inert) return;
  // Fetch nearest frames first, including after a long jump or a reversal.
  for (let distance = 0; distance < frames.length && waiting.size < 4; distance++) {
    for (const index of [target + direction * distance, target - direction * distance]) {
      if (index < 0 || index >= frames.length || frames[index] || waiting.has(index) || waiting.size >= 4) continue;
      waiting.add(index);
      const image = new Image();
      image.onload = () => {
        frames[index] = image;
        waiting.delete(index);
        paintFrame();
        nextFrames();
      };
      image.onerror = () => { frames[index] = null; waiting.delete(index); };
      image.src = 'frames/frame-' + String(index + 1).padStart(4, '0') + '.webp';
    }
  }
}
function paintFrame() {
  if (target === shown) return;
  // Frame zero has a stable URL even after the visible image changes.
  const index = frames[target] ? target : frames.reduce((best, image, i) =>
    image && Math.abs(i - target) < Math.abs(best - target) ? i : best, shown);
  if (index !== shown) {
    frame.src = index ? frames[index].src : 'frames/frame-0001.webp';
    shown = index;
  }
}
function update() {
  active = 0;
  const distance = document.querySelector('main').offsetHeight - document.querySelector('.viewport').offsetHeight;
  const staticIntro = reduced.matches && !enableMotion;
  play.hidden = !staticIntro;
  const p = clamp(scrollY / Math.max(1, distance));
  const next = staticIntro ? 0 : Math.round(p * 95);
  if (target !== next) direction = Math.sign(next - target);
  target = next;
  opening.style.opacity = staticIntro ? 1 : 1 - fade(.12, .40, p);
  ending.style.opacity = staticIntro ? 0 : fade(.38, .56, p);
  intro.style.opacity = staticIntro ? 1 : 1 - fade(.73, 1, p);
  const complete = p >= .999;
  intro.hidden = complete;
  intro.inert = complete;
  projects.inert = !complete;
  back.hidden = !complete;
  paintFrame();
  if (intro.classList.contains('loaded')) nextFrames();
}
function schedule() { if (!active) active = requestAnimationFrame(update); }
function ready() { intro.classList.add('loaded'); update(); }
if (frame.complete && frame.naturalWidth) requestAnimationFrame(() => requestAnimationFrame(ready));
else frame.addEventListener('load', ready, {once:true});
play.onclick = () => {
  enableMotion = true;
  scrollTo(0, 0);
  update();
  document.querySelector('.skip').focus({preventScroll:true});
};
document.querySelector('.skip').onclick = () => { scrollTo(0, document.body.scrollHeight); update(); back.focus({preventScroll:true}); };
back.onclick = () => { scrollTo(0, 0); update(); document.querySelector('.skip').focus({preventScroll:true}); };
addEventListener('scroll', schedule, {passive:true});
addEventListener('resize', schedule);
reduced.addEventListener('change', () => { enableMotion = false; schedule(); });
update();
