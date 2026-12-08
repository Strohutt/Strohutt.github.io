import { watchPresence } from './presence.js';
import { SCENE, SLOPE, NAME, NAME_BOX, STATUS, LINKS, BILLBOARD, COVERS, composeScene, printCover, createStatusSheet, setStatusText, loadFonts } from './props.js';
import { VERT, FRAG_LIGHT, FRAG_PRINT, BLOOM } from './shaders.js';

const SCENE_DIR = '/scene/';
const stillness = matchMedia('(prefers-reduced-motion: reduce)');
const reducedMotion = () => stillness.matches;

const LOST = document.body.dataset.page === 'lost';

const canvas = document.querySelector('.city');
const statusText = document.querySelector('.status');
const spots = Object.fromEntries(
  [...document.querySelectorAll('[data-spot]')].map(el => [el.dataset.spot, el]),
);

const SIGN_WHITE = [1.0, 0.9, 0.72];
const RED = [0.89, 0.21, 0.17];
const WARM_WHITE = [1.0, 0.93, 0.8];
const PAPER = [0.975, 0.965, 0.94];

const MOODS = {
  offline: { night: 0, sign: 0, board: 0, city: PAPER, skyTop: PAPER, skyGlow: PAPER, signs: SIGN_WHITE, letters: WARM_WHITE },
  online: { night: 1, sign: 1, board: 1, city: [0.3, 0.355, 0.6], skyTop: [0.32, 0.4, 0.7], skyGlow: [1.0, 0.8, 0.6], signs: SIGN_WHITE, letters: WARM_WHITE },
  playing: { night: 1, sign: 1, board: 1, city: [0.13, 0.155, 0.31], skyTop: [0.12, 0.15, 0.33], skyGlow: [0.4, 0.35, 0.5], signs: SIGN_WHITE, letters: WARM_WHITE },
  listening: { night: 1, sign: 1, board: 1, city: [0.17, 0.2, 0.39], skyTop: [0.17, 0.21, 0.43], skyGlow: [0.62, 0.46, 0.48], signs: SIGN_WHITE, letters: WARM_WHITE },
  idle: { night: 1, sign: 1, board: 1, boardGain: 0.5, city: [0.2, 0.235, 0.42], skyTop: [0.22, 0.27, 0.5], skyGlow: [0.72, 0.52, 0.42], signs: SIGN_WHITE, letters: WARM_WHITE },
  dnd: { night: 1, sign: 1, board: 0, city: [0.07, 0.078, 0.15], skyTop: [0.07, 0.08, 0.17], skyGlow: [0.2, 0.13, 0.17], signs: RED, letters: RED },
};

const mix = (a, b, t) => a + (b - a) * t;
const mixInto = (a, b, t) => { for (let i = 0; i < a.length; i += 1) a[i] = mix(a[i], b[i], t); };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = t => t * t * (3 - 2 * t);
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = t => { const i = Math.floor(t); return mix(hash(i), hash(i + 1), smooth(t - i)); };

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`could not load ${src}`));
    image.src = src;
  });
}

function createProgram(gl, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'aPos');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const locations = new Map();
  const at = name => locations.get(name) ?? locations.set(name, gl.getUniformLocation(program, name)).get(name);
  return { program, at };
}

const UNITS = { uScene: 0, uIds: 1, uState: 2, uMasks: 3, uStatusText: 4, uBloom: 5, uCover0: 6, uCover1: 7, uCover2: 8, uInteriors: 9 };

function createTexture(gl, unit, source, { mips = false, nearest = false } = {}) {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  const filter = nearest ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (mips && source) gl.generateMipmap(gl.TEXTURE_2D);
  return texture;
}

const STATE_WIDTH = 256;
const MOOD_KEY = { online: 'o', playing: 'p', listening: 'l', idle: 'i', dnd: 'd' };
const BROADCAST = [[0.55, 0.7, 1.0], [0.72, 0.86, 1.0], [0.45, 0.55, 0.92], [0.9, 0.8, 0.74], [0.6, 0.9, 0.92]];

function createWindows(list) {
  return list.map((room, i) => {
    const r = n => hash(i * 7.31 + n);
    const program = BROADCAST[i % BROADCAST.length];
    return {
      ...room,
      x: room.at[0],
      y: room.at[1],
      reach: Math.max(...room.size) / 2 + 16,
      slow: r(1),
      on: false,
      switchAt: Infinity,
      away: false,
      heat: 0,
      screen: { until: 0, to: program, color: [...program], gain: 0.9, toGain: 0.9 },
      walkAt: mix(45, 90, r(3)),
      walkFrom: r(4) > 0.5 ? -1 : 1,
      blinkAt: mix(60, 120, r(6)),
      band: Math.floor(r(5) * 3),
    };
  });
}

const STORE_CENTER = 1007;
const BOARD_CENTER = (BILLBOARD.quad[0][0] + BILLBOARD.quad[1][0]) / 2;

const view = { scale: 1, dpr: 1, width: 0, height: 0, home: 0, x: 0, y: 0, offset: 0, drag: 0, tilt: 0, lean: 0, min: 0, max: 0 };

function layout() {
  const box = canvas.getBoundingClientRect();
  const vw = box.width || innerWidth || 1440;
  const vh = box.height || innerHeight || 900;
  view.scale = Math.max(vw / SCENE.width, vh / SCENE.height, Math.min(vh / (SCENE.height * 0.8), (vw * 0.84) / NAME.width));
  view.width = vw / view.scale;
  view.height = vh / view.scale;
  view.y = SCENE.height - view.height;
  view.min = view.width / 2;
  view.max = SCENE.width - view.width / 2;
  const wide = smooth(clamp((view.width / SCENE.width - 0.45) / 0.35, 0, 1));
  view.home = clamp(mix(STORE_CENTER, SCENE.width / 2, wide), view.min, view.max);
  view.dpr = Math.min(window.devicePixelRatio || 1, 2, 1 / view.scale);
  canvas.width = Math.round(vw * view.dpr);
  canvas.height = Math.round(vh * view.dpr);
  view.vw = vw;
  view.vh = vh;
  view.cw = canvas.clientWidth;
  view.ch = canvas.clientHeight;
  view.x = clamp(view.home + view.offset, view.min, view.max) - view.width / 2;
  placeSpots();
}

const toScene = (clientX, clientY) => [view.x + clientX / view.scale, view.y + clientY / view.scale];

function placeSpots() {
  const place = (el, x, y, w, h, pad = 0) => {
    el.style.transform = `translate(${((x - view.x) * view.scale - pad).toFixed(1)}px, ${((y - view.y) * view.scale - pad).toFixed(1)}px)`;
    el.style.width = `${(w * view.scale + pad * 2).toFixed(1)}px`;
    el.style.height = `${(h * view.scale + pad * 2).toFixed(1)}px`;
  };
  for (const link of LINKS) place(spots[link.key], link.x, link.y, link.w, link.h + link.w * SLOPE, 6);
  const [tl, tr, , bl] = BILLBOARD.quad;
  if (spots.board) place(spots.board, tl[0], tl[1], tr[0] - tl[0], bl[1] - tl[1] + 9);
  if (spots.home) place(spots.home, NAME_BOX.x, NAME_BOX.y, NAME_BOX.w, NAME_BOX.h, 6);
}

async function start() {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL 2 is not available');

  const [sceneImage, masks, ids, interiors, windowList, , ...coverImages] = await Promise.all([
    loadImage(`${SCENE_DIR}kagoshima.webp`),
    loadImage(`${SCENE_DIR}masks.png`),
    loadImage(`${SCENE_DIR}windows.png`),
    loadImage(`${SCENE_DIR}interiors.png`),
    fetch(`${SCENE_DIR}windows.json`).then(r => r.json()),
    loadFonts(),
    ...COVERS.map(c => loadImage(SCENE_DIR + c.file)),
  ]);

  const scene = composeScene(sceneImage);
  const state = new Uint8Array(STATE_WIDTH * 4);
  const windows = createWindows(windowList);
  const statusSheet = createStatusSheet();

  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  createTexture(gl, UNITS.uScene, scene.canvas, { mips: true });
  createTexture(gl, UNITS.uIds, ids, { nearest: true });
  const stateTexture = createTexture(gl, UNITS.uState, null, { nearest: true });
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, STATE_WIDTH, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, state);
  createTexture(gl, UNITS.uMasks, masks);
  createTexture(gl, UNITS.uInteriors, interiors, { mips: true });
  const statusTexture = createTexture(gl, UNITS.uStatusText, statusSheet, { mips: true });
  coverImages.forEach((image, i) => createTexture(gl, UNITS.uCover0 + i, printCover(image, COVERS[i].focus), { mips: true }));

  const bloomTexture = createTexture(gl, UNITS.uBloom, null, { mips: true });
  gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(BLOOM.width)) + 1, gl.RGBA8, BLOOM.width, BLOOM.height);
  const bloomTarget = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, bloomTarget);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bloomTexture, 0);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const lightPass = createProgram(gl, FRAG_LIGHT);
  const printPass = createProgram(gl, FRAG_PRINT);
  for (const pass of [lightPass, printPass]) {
    gl.useProgram(pass.program);
    for (const [name, unit] of Object.entries(UNITS)) {
      const location = pass.at(name);
      if (location) gl.uniform1i(location, unit);
    }
    gl.uniform1fv(pass.at('uLetterX'), scene.letterEdges);
  }

  const now = { mood: 'offline', target: MOODS.offline, arrived: -1 };
  const grade = { city: [...PAPER], skyTop: [...PAPER], skyGlow: [...PAPER], letters: [...WARM_WHITE], signs: [...SIGN_WHITE], night: 0, signLit: 0, board: 0, boardGain: 0.86, drift: 0, glowX: 0.2 };
  const letters = new Float32Array(7);
  const lettersOnAt = new Float32Array(7).fill(Infinity);
  const pointer = { x: -1, y: -1, active: false, mouse: false, glow: 0.2 };
  const hover = { discord: 0, steam: 0, board: 0 };
  const hoverTarget = { discord: 0, steam: 0, board: 0 };
  const status = { line: '', width: 0, scroll: 0, loop: 0, clock: 0 };
  const flip = { from: 0, to: 0, progress: 1, next: 0 };
  const hint = { at: Infinity, done: false };
  let nextChange = 30;

  function setLine(line) {
    if (line === status.line) return;
    status.line = line;
    statusText.textContent = line;
    loadFonts(line).catch(() => {}).then(() => {
      if (status.line !== line) return;
      status.width = setStatusText(statusSheet, line);
      status.clock = 0;
      gl.activeTexture(gl.TEXTURE0 + UNITS.uStatusText);
      gl.bindTexture(gl.TEXTURE_2D, statusTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, statusSheet);
      gl.generateMipmap(gl.TEXTURE_2D);
    });
  }

  function setMood({ mood, line }, t) {
    const wasNight = now.target.night > 0;
    now.mood = mood;
    now.target = MOODS[mood];
    setLine(line);
    document.body.dataset.mood = mood;
    showCover(flip.to);
    scheduleWindows(t);
    if (now.target.night && !wasNight) {
      for (let i = 0; i < 7; i += 1) lettersOnAt[i] = t + 0.5 + i * 0.12 + hash(i) * 0.06;
      if (!hint.done) hint.at = t + 3.5;
    }
    if (!now.target.night) lettersOnAt.fill(Infinity);
  }

  function strike(age) {
    if (age < 0) return 0;
    if (reducedMotion()) return 1;
    if (age < 0.05) return 1;
    if (age < 0.11) return 0.15;
    if (age < 0.2) return 0.9;
    if (age < 0.25) return 0.4;
    return 1;
  }

  let catchAt = 4;
  function ballast(t) {
    if (t > catchAt + 0.4) catchAt = t + mix(14, 28, hash(t));
    const since = t - catchAt;
    if (since < 0 || since > 0.4) return 1;
    return since < 0.07 ? 0.3 : since < 0.16 ? 1 : since < 0.24 ? 0.45 : 1;
  }

  function stepLetters(t) {
    const moving = !reducedMotion();
    for (let i = 0; i < 7; i += 1) {
      let power = strike(t - lettersOnAt[i]) * now.target.sign;
      if (moving && now.mood === 'listening') power *= 0.8 + 0.2 * Math.sin(t * 0.9);
      if (now.mood === 'idle') {
        power *= 0.88;
        if (i === 4) power *= moving ? ballast(t) : 0.4;
      }
      letters[i] = power;
    }
  }

  function scheduleWindows(t) {
    const key = MOOD_KEY[now.mood];
    const dusk = grade.night < 0.5 ? 1.1 : 0.3;
    for (const w of windows) {
      w.wanted = w.moods.includes(key);
      w.away = false;
      w.switchAt = reducedMotion() ? 0 : t + dusk + w.slow * (w.wanted ? 3 : 2);
    }
  }

  function stepWindows(t, dt) {
    const moving = !reducedMotion();
    const lively = now.mood === 'online' || now.mood === 'playing' || now.mood === 'listening';
    const beat = (t * 1.9) % 1;

    if (pointer.active && now.target.night > 0 && now.mood !== 'dnd') {
      const [px, py] = toScene(pointer.x, pointer.y);
      for (const w of windows) if (Math.hypot(w.x - px, w.y - py) < w.reach) w.heat = 5;
    }

    if (moving && lively && t > nextChange) {
      const movable = windows.filter(w => w.flex && t > w.switchAt);
      if (movable.length) {
        const pick = movable[Math.floor(hash(t) * movable.length)];
        pick.away = !pick.away;
      }
      nextChange = t + mix(20, 40, hash(t + 3));
    }

    windows.forEach((w, i) => {
      w.heat = Math.max(0, w.heat - dt);
      if (t >= w.switchAt) w.on = (w.wanted !== (w.away && lively)) || w.heat > 0;

      let power = w.on ? 1 : 0;
      let color = w.light;
      let walked = 0;
      if (w.on && w.kind === 'tv') {
        const screen = w.screen;
        if (moving && t > screen.until) {
          screen.until = t + mix(5, 11, hash(t + i));
          screen.to = BROADCAST[Math.floor(hash(t * 1.3 + i) * BROADCAST.length)];
          screen.toGain = mix(0.72, 1, hash(t + i * 2.1));
        }
        const ease = moving ? 1 - Math.exp(-dt * 0.9) : 1;
        mixInto(screen.color, screen.to, ease);
        screen.gain = mix(screen.gain, screen.toGain, ease);
        color = screen.color;
        power = screen.gain;
      }
      if (w.on && moving) {
        if (w.hero === 'music' && now.mood === 'listening') {
          const hit = (beat + w.band / 3) % 1;
          power = hit < 0.14 ? 1 : hit < 0.36 ? 0.88 : 0.76;
        }
        if (w.blinks) {
          if (t > w.blinkAt + 0.3) w.blinkAt = t + mix(70, 160, hash(t));
          const since = t - w.blinkAt;
          if (since > 0 && since < 0.22) power = since < 0.08 ? 0.25 : since < 0.14 ? 1 : 0.5;
        }
        if (w.walker) {
          if (t > w.walkAt + 6) { w.walkAt = t + mix(90, 200, hash(t + i)); w.walkFrom = -w.walkFrom; }
          const along = (t - w.walkAt) / 6;
          if (along > 0 && along < 1) walked = clamp(Math.round(128 + w.walkFrom * (along * 2 - 1) * 105), 1, 255);
        }
      }
      const o = (i + 1) * 4;
      state[o] = 255 * power * color[0];
      state[o + 1] = 255 * power * color[1];
      state[o + 2] = 255 * power * color[2];
      state[o + 3] = walked;
    });

    gl.activeTexture(gl.TEXTURE0 + UNITS.uState);
    gl.bindTexture(gl.TEXTURE_2D, stateTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, STATE_WIDTH, 1, gl.RGBA, gl.UNSIGNED_BYTE, state, 0);
  }

  function stepStatus(dt) {
    const room = STATUS.w - STATUS.pad * 2;
    if (status.width <= room) {
      status.scroll = (status.width - room) / 2;
      status.loop = 0;
      return;
    }
    status.clock += dt;
    status.loop = status.width + 90;
    const travelled = reducedMotion() ? Math.floor(status.clock / 5) * (room - 60) : Math.max(0, status.clock - 2.5) * 24;
    status.scroll = travelled % status.loop;
  }

  function stepBoard(t, dt) {
    if (flip.progress < 1) {
      flip.progress = Math.min(1, flip.progress + dt / (reducedMotion() ? 1.2 : 1.9));
      if (flip.progress > 0.5) showCover(flip.to);
    } else if (t > flip.next && grade.board > 0.3 && !hoverTarget.board) {
      flip.from = flip.to;
      flip.to = (flip.to + 1) % COVERS.length;
      flip.progress = 0;
      flip.next = t + 8;
    }
  }

  let shownCover = -1;
  function showCover(index) {
    const lit = now.target.board > 0;
    const key = lit ? index : -2;
    if (key === shownCover) return;
    shownCover = key;
    if (!spots.board) return;
    spots.board.hidden = !lit;
    if (!lit) return;
    spots.board.href = COVERS[index].href;
    spots.board.textContent = `${COVERS[index].title} on AniList`;
  }

  function stepView(t, dt) {
    let drift = 0;
    if (!hint.done && t > hint.at) {
      const away = BOARD_CENTER - 30 - view.home;
      const age = t - hint.at;
      const reachable = now.target.board > 0 && view.max - view.home > 200 && view.home + view.width / 2 < BILLBOARD.quad[1][0] && !reducedMotion();
      if (!reachable || age > 9.5) hint.done = true;
      else drift = away * (age < 3.6 ? smooth(age / 3.6) : age < 6.2 ? 1 : 1 - smooth((age - 6.2) / 3.3));
    }
    const room = view.max - view.min;
    view.lean = mix(view.lean, pointer.mouse && room < 400 ? (pointer.x / view.vw - 0.5) * Math.min(room, 70) : 0, 1 - Math.exp(-dt * 2.5));
    view.drag = clamp(view.drag, view.min - view.home - view.tilt, view.max - view.home - view.tilt);
    const wanted = clamp(view.home + view.drag + view.tilt + drift + view.lean, view.min, view.max);
    view.offset = mix(view.offset, wanted - view.home, reducedMotion() ? 1 : 1 - Math.exp(-dt * 7));
    const x = clamp(view.home + view.offset, view.min, view.max) - view.width / 2;
    if (x !== view.x) {
      view.x = x;
      placeSpots();
    }
  }

  function setShared(pass) {
    gl.uniform1fv(pass.at('uLetter'), letters);
    gl.uniform3fv(pass.at('uLetterColor'), grade.letters);
    gl.uniform3fv(pass.at('uSignColor'), grade.signs);
    gl.uniform1f(pass.at('uSignLit'), grade.signLit);
    gl.uniform1f(pass.at('uBoard'), grade.board);
    gl.uniform1f(pass.at('uBoardGain'), grade.boardGain);
    gl.uniform4f(pass.at('uFlipState'), flip.from, flip.to, smooth(flip.progress), reducedMotion() ? 1 : 0);
    gl.uniform2f(pass.at('uBeacon'), grade.beacons[0], grade.beacons[1]);
  }

  let last = performance.now();
  const began = last;
  function frame(time) {
    const dt = Math.min((time - last) / 1000, 0.1);
    last = time;
    const t = (time - began) / 1000;
    const moving = !reducedMotion();
    const target = now.target;
    if (canvas.clientWidth !== view.cw || canvas.clientHeight !== view.ch) layout();

    const ease = 1 - Math.exp(-dt * (moving ? 2.2 : 4));
    mixInto(grade.city, target.city, ease);
    mixInto(grade.skyTop, target.skyTop, ease);
    mixInto(grade.skyGlow, target.skyGlow, ease);
    mixInto(grade.letters, target.letters, ease * 2);
    mixInto(grade.signs, target.signs, ease * 2);
    grade.night = mix(grade.night, target.night, ease);
    grade.signLit = mix(grade.signLit, target.night, ease);
    const flickerIn = moving && target.board > grade.board + 0.2 ? 0.75 + 0.25 * Math.sign(noise(t * 17) - 0.35) : 1;
    grade.board = mix(grade.board, target.board * (grade.night > 0.6 ? 1 : 0), ease * 1.6);
    grade.boardGain = mix(grade.boardGain, target.boardGain ?? 0.86, ease);
    grade.glowX = mix(grade.glowX, pointer.glow, 1 - Math.exp(-dt * 1.4));
    if (moving) grade.drift += dt / 52;
    const pulse = phase => (moving ? Math.pow(0.5 + 0.5 * Math.sin(t * 1.25 + phase), 3) : 0.7);
    grade.beacons = [grade.night * (0.12 + pulse(0)), grade.night * (0.12 + pulse(2.3))];

    for (const key of Object.keys(hover)) hover[key] = mix(hover[key], hoverTarget[key], 1 - Math.exp(-dt * 12));

    stepView(t, dt);
    stepLetters(t);
    stepWindows(t, dt);
    stepStatus(dt);
    stepBoard(t, dt);

    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomTarget);
    gl.viewport(0, 0, BLOOM.width, BLOOM.height);
    gl.useProgram(lightPass.program);
    gl.uniform1f(lightPass.at('uFlip'), 0);
    setShared(lightPass);
    gl.uniform1f(lightPass.at('uBoard'), grade.board * flickerIn);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0 + UNITS.uBloom);
    gl.bindTexture(gl.TEXTURE_2D, bloomTexture);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(printPass.program);
    gl.uniform1f(printPass.at('uFlip'), 1);
    setShared(printPass);
    const devicePx = view.scale * view.dpr;
    gl.uniform1f(printPass.at('uBoard'), grade.board * flickerIn * (1 + 0.06 * hover.board));
    gl.uniform4f(printPass.at('uView'), view.x, view.y, view.width, view.height);
    gl.uniform1f(printPass.at('uLod'), Math.max(0, -Math.log2(devicePx)) + 0.55);
    gl.uniform1f(printPass.at('uPx'), devicePx);
    gl.uniform1f(printPass.at('uDrift'), moving ? grade.drift : -1);
    gl.uniform3fv(printPass.at('uCity'), grade.city);
    gl.uniform3fv(printPass.at('uSkyTop'), grade.skyTop);
    gl.uniform3fv(printPass.at('uSkyGlow'), grade.skyGlow);
    gl.uniform1f(printPass.at('uGlowX'), grade.glowX);
    gl.uniform3f(printPass.at('uStatus'), status.scroll, status.width, status.loop);
    gl.uniform2f(printPass.at('uLinkHover'), hover.discord, hover.steam);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    requestAnimationFrame(frame);
  }

  let dragFrom = null;
  addEventListener('pointerdown', event => {
    if (!hint.done) {
      hint.done = true;
      view.drag = view.offset - view.tilt;
    }
    if (event.pointerType !== 'mouse') dragFrom = { x: event.clientX, drag: view.drag };
  });
  addEventListener('pointermove', event => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.active = true;
    pointer.mouse = event.pointerType === 'mouse';
    pointer.glow = mix(0.05, 0.45, event.clientX / view.vw);
    if (dragFrom) view.drag = dragFrom.drag - (event.clientX - dragFrom.x) / view.scale;
  });
  const release = () => { dragFrom = null; pointer.active = pointer.mouse; };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  document.documentElement.addEventListener('pointerleave', () => { pointer.active = false; });

  const followTilt = () => addEventListener('deviceorientation', event => {
    if (event.gamma == null) return;
    const lean = clamp(event.gamma / 24, -1, 1);
    if (Math.abs(lean) > 0.25) hint.done = true;
    view.tilt = lean * (view.max - view.min) * 0.6;
    pointer.glow = mix(0.05, 0.45, lean * 0.5 + 0.5);
  });
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    addEventListener('pointerdown', () => DeviceOrientationEvent.requestPermission().then(r => r === 'granted' && followTilt()).catch(() => {}), { once: true });
  } else {
    followTilt();
  }

  for (const [key, el] of Object.entries(spots)) {
    const set = value => () => { hoverTarget[key] = value; };
    el.addEventListener('pointerenter', set(1));
    el.addEventListener('pointerleave', set(0));
    el.addEventListener('focus', set(1));
    el.addEventListener('blur', set(0));
  }

  new ResizeObserver(layout).observe(canvas);
  addEventListener('resize', layout);
  layout();
  showCover(0);
  flip.next = 9;
  requestAnimationFrame(frame);
  const clock = () => (performance.now() - began) / 1000;
  if (LOST) setMood({ mood: 'offline', line: 'Wrong street.' }, clock());
  else watchPresence(presence => setMood(presence, clock()));
}

start().catch(error => {
  console.error(error);
  document.body.classList.add('is-flat');
  if (LOST) return;
  watchPresence(({ mood, line }) => {
    document.body.dataset.mood = mood;
    statusText.textContent = line;
  });
});
