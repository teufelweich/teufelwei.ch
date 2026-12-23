// Safari can resize its visible area separately from the layout viewport.
// Leave pinch zoom to the browser. The existing ResizeObserver resizes WebGL.
const viewportElement = document.querySelector('.viewport');
function fitViewport() {
  const view = window.visualViewport;
  if (view && Math.abs(view.scale - 1) > .01) return;
  const height = view?.height || innerHeight;
  if (height > 0) viewportElement.style.setProperty('--visible-height', Math.round(height) + 'px');
}
window.visualViewport?.addEventListener('resize', fitViewport);
addEventListener('resize', fitViewport);
addEventListener('pageshow', fitViewport);
fitViewport();

const intro = document.querySelector('.intro');
const projects = document.querySelector('#projects');
const frame = document.querySelector('.frame');
const [opening, ending] = document.querySelector('.words').children;
const clamp = n => Math.min(1, Math.max(0, n));
function fade(start, end, progress) {
  const t = clamp((progress - start) / (end - start));
  return t * t * (3 - 2 * t);
}

let drawGlasses = () => {};
let position = 0;
let requestedStop = 0;
let currentStop = 0;
let sweep = null;
let lastWheelTime = -Infinity;
let lastScrollTime = -Infinity;
let usedNativeGesture = false;
let touchStart = null;
let animation = 0;
let ready = false;
const stops = [0, .52, 1];
const scrollStops = [0, .44, 1];
const gesturePause = 180;
const scrollDistance = () => Math.max(1, document.querySelector('main').offsetHeight - document.querySelector('.viewport').offsetHeight);

let lastPainted = -1;
function paint(p) {
  if (p === lastPainted) return;
  lastPainted = p;
  opening.style.opacity = 1 - fade(.12, .43, p);
  ending.style.opacity = fade(.39, .52, p);
  intro.style.opacity = 1 - fade(.87, 1, p);
  const complete = p === 1;
  intro.hidden = complete;
  intro.toggleAttribute('inert', complete);
  projects.toggleAttribute('inert', !complete);
  drawGlasses(p);
}

function tick(now) {
  animation = 0;
  if (!ready) return;
  if (!sweep && currentStop !== requestedStop) {
    const nextStop = currentStop + Math.sign(requestedStop - currentStop);
    sweep = {lastTick: now, elapsed: 0, from: position, to: nextStop};
  }
  if (sweep) {
    const destination = stops[sweep.to];
    // After a slow frame, continue the sweep from the last visible pose.
    sweep.elapsed += Math.min(now - sweep.lastTick, 50);
    sweep.lastTick = now;
    const elapsed = clamp(sweep.elapsed / (sweep.to === 2 ? 1500 : 1250));
    const eased = sweep.to === 2 ? elapsed ** 3 * (10 + elapsed * (-15 + 6 * elapsed)) : fade(0, 1, elapsed);
    position = sweep.from + (destination - sweep.from) * eased;
    if (elapsed === 1) {
      currentStop = sweep.to;
      position = destination;
      sweep = null;
      const checkpoint = scrollStops[currentStop] * scrollDistance();
      if (Math.abs(scrollY - checkpoint) > 2) scrollTo(0, checkpoint);
    }
  }
  paint(position);
  if (sweep || currentStop !== requestedStop) animation = requestAnimationFrame(tick);
}

function stepSection(direction) {
  if (sweep || currentStop !== requestedStop) return;
  const next = Math.min(stops.length - 1, Math.max(0, currentStop + direction));
  if (currentStop === next) return;
  requestedStop = next;
  if (ready && !animation) animation = requestAnimationFrame(tick);
}

function update(event) {
  const scroll = clamp(scrollY / scrollDistance());
  const destination = scroll < .06 ? 0 : scroll < .59 ? 1 : 2;
  if (event?.type === 'scroll') {
    const now = performance.now();
    if (now - lastScrollTime > gesturePause) usedNativeGesture = false;
    lastScrollTime = now;
    if (usedNativeGesture || sweep || destination === currentStop) return;
    usedNativeGesture = true;
  }
  if (destination !== currentStop) stepSection(Math.sign(destination - currentStop));
}

addEventListener('wheel', event => {
  if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  const direction = Math.sign(event.deltaY);
  if (currentStop === 2 && direction > 0 && !sweep) return;
  if (currentStop === 2 && !sweep && event.target instanceof Element) {
    const map = event.target.closest('.map');
    if (map && map.scrollTop > 0 && getComputedStyle(map).overflowY === 'auto') return;
  }
  event.preventDefault();
  const now = performance.now();
  const first = now - lastWheelTime > gesturePause;
  lastWheelTime = now;
  if (first) stepSection(direction);
}, { passive: false });

addEventListener('touchstart', event => {
  touchStart = null;
  if (event.touches.length !== 1 || (currentStop === 2 && !sweep)) return;
  const {clientX, clientY} = event.touches[0];
  touchStart = {x: clientX, y: clientY, used: false};
}, { passive: true });

addEventListener('touchmove', event => {
  if (!touchStart || event.touches.length !== 1) return;
  const {clientX, clientY} = event.touches[0];
  const distance = touchStart.y - clientY;
  if (Math.abs(distance) <= Math.abs(touchStart.x - clientX)) return;
  if (event.cancelable) event.preventDefault();
  if (touchStart.used || Math.abs(distance) < 18) return;
  touchStart.used = true;
  stepSection(Math.sign(distance));
}, { passive: false });

addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey ||
    (event.target instanceof Element && event.target.closest('button, input, textarea, select, [contenteditable]'))) return;
  const direction = ['ArrowDown', 'PageDown'].includes(event.key) || (event.key === ' ' && !event.shiftKey) ? 1 :
    ['ArrowUp', 'PageUp'].includes(event.key) || (event.key === ' ' && event.shiftKey) ? -1 : 0;
  if (!direction || (currentStop === 2 && direction > 0 && !sweep)) return;
  event.preventDefault();
  if (!event.repeat) stepSection(direction);
});

function start() {
  ready = true;
  intro.classList.add('loaded');
  update();
  if (requestedStop !== currentStop && !animation) animation = requestAnimationFrame(tick);
}
intro.classList.add('loaded');
addEventListener('scroll', update, {passive:true});
addEventListener('resize', update);

import("./glasses.js").then(({ createGlasses }) => createGlasses(frame, draw => {
  drawGlasses = draw;
  paint(position);
  start();
}, stops[1])).catch(error => {
  console.warn("Glasses animation unavailable:", error);
  start();
});
