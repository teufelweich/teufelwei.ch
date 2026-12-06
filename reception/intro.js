const intro = document.querySelector('.intro');
const projects = document.querySelector('#projects');
const frame = document.querySelector('.frame');
const [opening, ending] = document.querySelector('.words').children;
const back = document.querySelector('.back');
const skip = document.querySelector('.skip');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = n => Math.min(1, Math.max(0, n));
function fade(start, end, progress) {
  const t = clamp((progress - start) / (end - start));
  return t * t * (3 - 2 * t);
}

const frameCount = 96;
const frameURL = index => 'frames/frame-' + String(index + 1).padStart(4, '0') + '.webp';
const frames = Array(frameCount);
frames[0] = true;
let loading = 0;
let shown = 0;
let position = 0;
let requestedStop = 0;
let currentStop = 0;
let sweep = null;
let pauseUntil = 0;
let animation = 0;
let ready = false;
const stops = [0, .52, 1];

function loadFrames() {
  if (!ready) return;
  for (let index = 1; index < frameCount && loading < 6; index++) {
    if (frames[index] !== undefined) continue;
    const image = new Image();
    frames[index] = false;
    loading++;
    image.src = frameURL(index);
    image.decode().then(() => { frames[index] = image; }).catch(() => {}).finally(() => {
      loading--;
      paint(position);
      loadFrames();
    });
  }
}

function paint(p) {
  const target = Math.round(p * (frameCount - 1));
  let index = target;
  while (!frames[index]) index--;
  if (index !== shown) {
    frame.src = frameURL(index);
    shown = index;
  }
  opening.style.opacity = 1 - fade(.12, .43, p);
  ending.style.opacity = fade(.39, .52, p);
  intro.style.opacity = 1 - fade(.74, 1, p);
  const complete = p === 1;
  intro.hidden = complete;
  intro.toggleAttribute('inert', complete);
  projects.toggleAttribute('inert', !complete);
  back.hidden = !complete;
}

function tick(now) {
  animation = 0;
  if (!ready) return;
  if (!sweep && currentStop !== requestedStop && now >= pauseUntil) {
    const nextStop = currentStop + Math.sign(requestedStop - currentStop);
    sweep = {start: now, from: position, to: nextStop};
  }
  if (sweep) {
    const destination = stops[sweep.to];
    const elapsed = clamp((now - sweep.start) / (sweep.to === 2 ? 1500 : 1250));
    const eased = elapsed ** 3 * (10 + elapsed * (-15 + 6 * elapsed));
    position = sweep.from + (destination - sweep.from) * eased;
    if (elapsed === 1) {
      currentStop = sweep.to;
      position = destination;
      pauseUntil = currentStop === 1 ? now + 380 : now;
      sweep = null;
    }
  }
  paint(position);
  if (sweep || currentStop !== requestedStop) animation = requestAnimationFrame(tick);
}

function update() {
  const distance = document.querySelector('main').offsetHeight - document.querySelector('.viewport').offsetHeight;
  const scroll = clamp(scrollY / Math.max(1, distance));
  requestedStop = scroll < .06 ? 0 : scroll < .59 ? 1 : 2;
  if (reduced.matches) {
    cancelAnimationFrame(animation);
    animation = 0;
    sweep = null;
    pauseUntil = 0;
    currentStop = requestedStop;
    // Keep the intro directly tied to intentional scrolling with no momentum.
    position = scroll >= .999 ? 1 : scroll;
    paint(position);
  } else if (!animation) {
    animation = requestAnimationFrame(tick);
  }
}

function jump(stop, top, focus) {
  cancelAnimationFrame(animation);
  animation = 0;
  sweep = null;
  pauseUntil = 0;
  currentStop = requestedStop = stop;
  position = stops[stop];
  scrollTo(0, top);
  paint(position);
  focus.focus({preventScroll:true});
}

function start() {
  ready = true;
  intro.classList.add('loaded');
  loadFrames();
  update();
}
if (frame.complete) requestAnimationFrame(start);
else {
  frame.addEventListener('load', start, {once:true});
  frame.addEventListener('error', start, {once:true});
}
skip.onclick = () => jump(2, document.body.scrollHeight, back);
back.onclick = () => jump(0, 0, skip);
addEventListener('scroll', update, {passive:true});
addEventListener('resize', update);
reduced.addEventListener('change', update);
