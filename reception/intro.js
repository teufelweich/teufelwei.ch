const scene = document.querySelector('#scene');
const landscape = document.querySelector('#landscape');
const intro = document.querySelector('.intro');
const title = document.querySelector('h1');
const transition = document.querySelector('.transition');
const cue = document.querySelector('.cue');
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const field = document.createElement('canvas');
const leftView = document.createElement('canvas');
const rightView = document.createElement('canvas');

const paper = '#f5f0e7';
const focusOverlap = 0.70;
const projects = [
  [.21, .30, .10, .14, '#dc774d'],
  [.43, .41, .13, .16, '#8b78ab'],
  [.68, .28, .09, .09, '#deb657'],
  [.78, .49, .15, .15, '#759880'],
  [.27, .66, .12, .13, '#deb657'],
  [.53, .69, .12, .10, '#dc774d'],
  [.78, .78, .08, .09, '#8b78ab'],
  [.13, .52, .045, .07, '#759880'],
];

const clamp = (value) => Math.max(0, Math.min(value, 1));
const mix = (start, end, amount) => start + (end - start) * amount;
function ease(start, end, progress) {
  const amount = clamp((progress - start) / (end - start));
  return amount * amount * (3 - 2 * amount);
}

function drawField(context, width, height) {
  context.fillStyle = paper;
  context.fillRect(0, 0, width, height);
  const unit = Math.min(width, height * 1.3);
  projects.forEach(([x, y, rx, ry, color], index) => {
    const points = Array.from({ length: 64 }, (_, step) => {
      const angle = step * Math.PI / 32;
      const ripple = 1 + .12 * Math.sin(angle * 3 + index) + .05 * Math.cos(angle * 5 - index);
      return [width * x + Math.cos(angle) * rx * unit * ripple,
        height * y + Math.sin(angle) * ry * unit * ripple];
    });
    trace(context, points);
    context.fillStyle = color;
    context.fill();
  });
}

function trace(context, points, close = true) {
  context.beginPath();
  context.moveTo(...points[0]);
  points.slice(1).forEach((point) => context.lineTo(...point));
  if (close) context.closePath();
}

// Both viewing masks have equal axes during the merge. The exact intersection
// area follows from mapping the ellipses to unit circles.
function lensOverlap(left, right) {
  const halfDistance = Math.min(1, Math.hypot(
    (right.x - left.x) / left.rx,
    (right.y - left.y) / left.ry,
  ) / 2);
  return 2 * (Math.acos(halfDistance) -
    halfDistance * Math.sqrt(1 - halfDistance ** 2)) / Math.PI;
}

function lensPath(context, lens) {
  context.ellipse(lens.x, lens.y, lens.rx, lens.ry, lens.angle, 0, 2 * Math.PI);
}

function drawThrough(context, left, right, width, height, sharp) {
  context.save();
  if (sharp) {
    context.beginPath();
    lensPath(context, left);
    context.moveTo(right.x + right.rx, right.y);
    lensPath(context, right);
    context.clip();
    context.drawImage(field, 0, 0, width, height);
  } else {
    const views = [[left, leftView, right, rightView], [right, rightView, left, leftView]];
    for (const [lens, image, otherLens, otherImage] of views) {
      context.save();
      context.beginPath();
      lensPath(context, lens);
      context.clip();
      context.drawImage(image, 0, 0, width, height);
      context.save();
      context.beginPath();
      lensPath(context, otherLens);
      context.clip();
      context.globalAlpha = .5;
      context.drawImage(otherImage, 0, 0, width, height);
      context.restore();
      context.restore();
    }
  }
  context.restore();
}

function paintFrame(context, points, size, close) {
  trace(context, points, close);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  const gradient = context.createLinearGradient(0, points[0][1] - size, 0, points[0][1] + size * 13);
  gradient.addColorStop(0, '#492b20');
  gradient.addColorStop(.27, '#9c643b');
  gradient.addColorStop(.43, '#6e402b');
  gradient.addColorStop(.65, '#b37c50');
  gradient.addColorStop(1, '#482921');
  context.strokeStyle = '#473026';
  context.lineWidth = size;
  context.stroke();
  context.strokeStyle = gradient;
  context.lineWidth = size * .82;
  context.stroke();
  context.strokeStyle = '#e6b38565';
  context.lineWidth = size * .19;
  context.stroke();
}

function paintIntro(progress, width, height) {
  const context = scene.getContext('2d');
  context.fillStyle = paper;
  context.fillRect(0, 0, width, height);

  const turn = ease(.03, .47, progress);
  const approach = ease(.35, .83, progress);
  const merge = ease(.49, .94, progress);
  const reveal = ease(.94, 1, progress);
  const yaw = mix(-.52, Math.PI, turn);
  const roll = mix(.14, 0, turn);
  const scale = Math.min(width * .51, height * .8) * mix(.55, 1.27, approach);
  const centerY = height * mix(.52, .50, turn) + Math.sin(turn * Math.PI) * height * .055;
  function project(x, y, z = 0) {
    const depth = z * Math.cos(yaw) - x * Math.sin(yaw);
    const horizontal = x * Math.cos(yaw) + z * Math.sin(yaw);
    const perspective = 3.6 / (3.6 + depth);
    return [width / 2 + scale * perspective * (horizontal * Math.cos(roll) - y * Math.sin(roll)),
      centerY + scale * perspective * (horizontal * Math.sin(roll) + y * Math.cos(roll))];
  }

  const lenses = [1, -1].map((side) => {
    const [x, y] = project(side * .58, 0);
    return {
      x: mix(x, width / 2, merge),
      y: mix(y, height / 2, merge),
      rx: scale * mix(.48 * Math.max(.14, Math.abs(Math.cos(yaw))), Math.hypot(width, height) * .54 / scale, merge),
      ry: scale * mix(.43, Math.hypot(width, height) * .54 / scale, merge),
      angle: roll,
    };
  });
  const [left, right] = lenses;
  const overlap = turn === 1 ? lensOverlap(left, right) : 0;
  const sharp = overlap > focusOverlap;

  context.save();
  context.globalAlpha = ease(.27, .47, progress);
  drawThrough(context, left, right, width, height, sharp);
  context.restore();

  context.save();
  context.globalAlpha = 1 - ease(.69, .94, progress);
  const templeOpacity = context.globalAlpha * (1 - merge);
  const rimSize = Math.max(2, scale * .058);
  for (const side of [-1, 1]) {
    context.save();
    context.globalAlpha = templeOpacity;
    paintFrame(context, [
      project(side * 1.04, -.19),
      project(side * 1.13, -.19, .20),
      project(side * 1.10, -.18, .85),
      project(side * 1.03, -.13, 1.40),
      project(side, .05, 1.67),
    ], rimSize * .75, false);
    context.restore();
  }
  for (const lens of lenses) {
    const points = Array.from({ length: 97 }, (_, step) => {
      const angle = step * Math.PI / 48;
      const x = Math.cos(angle) * lens.rx;
      const y = Math.sin(angle) * lens.ry;
      return [lens.x + x * Math.cos(roll) - y * Math.sin(roll),
        lens.y + x * Math.sin(roll) + y * Math.cos(roll)];
    });
    paintFrame(context, points, rimSize, true);
  }
  context.globalAlpha *= 1 - merge;
  paintFrame(context, [project(.13, -.12), project(.07, -.15),
    project(-.07, -.15), project(-.13, -.12)], rimSize * .83, false);
  context.restore();

  context.save();
  context.globalAlpha = reveal;
  context.drawImage(field, 0, 0, width, height);
  context.restore();

  title.style.opacity = 1 - ease(.05, .31, progress);
  transition.style.opacity = ease(.22, .35, progress) * (1 - ease(.49, .62, progress));
  cue.style.opacity = 1 - ease(0, .13, progress);
  scene.dataset.focus = sharp ? 'sharp' : 'split';
  scene.dataset.overlap = overlap.toFixed(4);
}

function sizeCanvas(canvas, width, height, density) {
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  canvas.getContext('2d').setTransform(density, 0, 0, density, 0, 0);
}

let frame;
let width;
let height;

function render() {
  frame = undefined;
  const distance = intro.offsetHeight - scene.clientHeight;
  if (distance > 0 && !motionPreference.matches) {
    const progress = clamp(-intro.getBoundingClientRect().top / distance);
    paintIntro(progress, width, height);
  }
}

function resize() {
  const density = Math.min(devicePixelRatio || 1, 2);
  ({ clientWidth: width, clientHeight: height } = landscape);
  for (const canvas of [scene, landscape, field, leftView, rightView]) {
    sizeCanvas(canvas, width, height, density);
  }
  drawField(field.getContext('2d'), width, height);
  landscape.getContext('2d').drawImage(field, 0, 0, width, height);

  // Cache two different optical treatments so scrubbing only composites layers.
  for (const [canvas, direction] of [[leftView, -1], [rightView, 1]]) {
    const context = canvas.getContext('2d');
    context.fillStyle = paper;
    context.fillRect(0, 0, width, height);
    context.translate(width / 2 + direction * width * .045, height / 2);
    context.transform(1.15, direction * .13, direction * .20, 1.16, 0, 0);
    context.filter = 'blur(5px)';
    context.drawImage(field, -width / 2, -height / 2, width, height);
  }
  scheduleRender();
}

function scheduleRender() {
  if (frame === undefined) frame = requestAnimationFrame(render);
}

addEventListener('scroll', scheduleRender, { passive: true });
addEventListener('resize', resize);
motionPreference.addEventListener('change', resize);
resize();
