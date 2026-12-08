
export const SCENE = { width: 2268, height: 1600 };

const ROOF = { x: 715, y: 1195, length: 585 };
export const SLOPE = 33 / 585;
const roofY = x => ROOF.y + (x - ROOF.x) * SLOPE;

export const NAME = { text: 'Strohut', x: 735, width: 545, legs: 17, depth: 8 };

const CAP = 112;
export const NAME_BOX = { x: NAME.x, y: roofY(NAME.x) - NAME.legs - CAP, w: NAME.width, h: CAP + NAME.legs + NAME.width * SLOPE };

const signFont = size => `900 ${size}px "Zen Kaku Gothic New"`;
const BOARD_DEPTH = 4;

export const STATUS = { x: 770, y: roofY(770) + 11, w: 474, h: 34, pad: 14, size: 25, sheet: 2048 };

export const LINKS = [
  { key: 'discord', label: 'Discord', href: 'https://discord.com/users/402858450926829568', x: 728, y: 1388 },
  { key: 'steam', label: 'Steam', href: 'https://steamcommunity.com/profiles/76561198814076728/', x: 728, y: 1444 },
].map(link => ({ ...link, w: 140, h: 42, size: 28 }));

export const BILLBOARD = { quad: [[1792, 1028], [2012, 1037], [2006, 1293], [1790, 1290]], w: 220, h: 258 };

export const COVERS = [
  { file: 'cover-jjk.jpg', title: 'Jujutsu Kaisen', href: 'https://anilist.co/manga/101517', focus: 0.3 },
  { file: 'cover-gohs.jpg', title: 'The God of High School', href: 'https://anilist.co/manga/85141', focus: 0.35 },
  { file: 'cover-onepiece.jpg', title: 'One Piece', href: 'https://anilist.co/manga/30013', focus: 0.4 },
];

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function makeCanvas(width, height) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  return [canvas, ctx];
}

function snap(ctx) {
  const { width, height } = ctx.canvas;
  const image = ctx.getImageData(0, 0, width, height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const value = d[i] + d[i + 1] + d[i + 2] >= 384 ? 255 : 0;
    d[i] = d[i + 1] = d[i + 2] = value;
    d[i + 3] = d[i + 3] >= 128 ? 255 : 0;
  }
  ctx.putImageData(image, 0, 0);
}

function checker() {
  const [tile, ctx] = makeCanvas(2, 2);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 2, 2);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1, 1);
  ctx.fillRect(1, 1, 1, 1);
  return tile;
}

function drawName() {
  const area = { x: 690, y: 1040, w: 660, h: 210 };
  const [ink, ctx] = makeCanvas(area.w, area.h);
  const [face, faceCtx] = makeCanvas(area.w, area.h);
  const [returns, returnsCtx] = makeCanvas(area.w, area.h);

  const letters = [...NAME.text];
  const tracking = 0.035;
  const fontAt = size => `400 ${size}px "Dela Gothic One"`;
  ctx.font = fontAt(100);
  const natural = letters.reduce((sum, ch) => sum + ctx.measureText(ch).width, 0) + (letters.length - 1) * tracking * 100;
  const size = (NAME.width / natural) * 100;
  ctx.font = fontAt(size);

  let cursor = 0;
  const slots = letters.map(ch => {
    const w = ctx.measureText(ch).width;
    const slot = { ch, x: cursor, w };
    cursor += w + tracking * size;
    return slot;
  });

  const originX = NAME.x - area.x;
  const originY = roofY(NAME.x) - NAME.legs - area.y;
  const stand = (target, dx = 0, dy = 0) => {
    target.setTransform(1, SLOPE, 0, 1, originX + dx, originY + dy);
    target.font = fontAt(size);
    target.lineJoin = 'round';
  };
  const each = draw => slots.forEach(slot => draw(slot.ch, slot.x, 0));

  stand(ctx);
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-9, NAME.legs - 1);
  ctx.lineTo(NAME.width + 9, NAME.legs - 1);
  ctx.moveTo(-5, 1);
  ctx.lineTo(NAME.width + 5, 1);
  for (const { x, w } of slots) {
    const a = x + w * 0.2;
    const b = x + w * 0.8;
    ctx.moveTo(a, 0);
    ctx.lineTo(a, NAME.legs);
    ctx.moveTo(b, 0);
    ctx.lineTo(b, NAME.legs);
    ctx.moveTo(a, 1);
    ctx.lineTo(b, NAME.legs - 1);
  }
  ctx.stroke();

  ctx.lineWidth = 4;
  for (let step = NAME.depth; step >= 0; step -= 1) {
    stand(ctx, step, -step * 0.75);
    each((ch, x, y) => { ctx.strokeText(ch, x, y); ctx.fillStyle = '#000'; ctx.fillText(ch, x, y); });
  }
  for (let step = NAME.depth; step >= 1; step -= 1) {
    stand(returnsCtx, step, -step * 0.75);
    each((ch, x, y) => returnsCtx.fillText(ch, x, y));
  }
  returnsCtx.setTransform(1, 0, 0, 1, 0, 0);
  returnsCtx.globalCompositeOperation = 'source-in';
  returnsCtx.fillStyle = returnsCtx.createPattern(checker(), 'repeat');
  returnsCtx.fillRect(0, 0, area.w, area.h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(returns, 0, 0);

  stand(ctx);
  each((ch, x, y) => { ctx.strokeText(ch, x, y); ctx.fillStyle = '#fff'; ctx.fillText(ch, x, y); });
  stand(faceCtx);
  faceCtx.fillStyle = '#fff';
  each((ch, x, y) => faceCtx.fillText(ch, x, y));

  const [trim, trimCtx] = makeCanvas(area.w, area.h);
  stand(trimCtx);
  trimCtx.fillStyle = '#fff';
  each((ch, x, y) => trimCtx.fillText(ch, x, y));
  trimCtx.globalCompositeOperation = 'source-atop';
  for (const [width, color] of [[9.5, '#000'], [6.5, '#fff']]) {
    trimCtx.lineWidth = width;
    trimCtx.strokeStyle = color;
    each((ch, x, y) => trimCtx.strokeText(ch, x, y));
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(trim, 0, 0);

  snap(ctx);
  snap(faceCtx);

  const edges = slots.map(slot => NAME.x + slot.x - tracking * size * 0.5);
  edges.push(NAME.x + cursor);
  return { ink, face, area, edges };
}

function drawBoard({ w, h, size, label }) {
  const margin = 2;
  const [canvas, ctx] = makeCanvas(w + BOARD_DEPTH + margin * 2, h + BOARD_DEPTH + margin * 2);
  const at = step => [margin + step, margin + BOARD_DEPTH - step * 0.75];
  ctx.fillStyle = '#000';
  for (let step = BOARD_DEPTH; step >= 0; step -= 1) {
    const [x, y] = at(step);
    ctx.fillRect(x - margin, y - margin, w + margin * 2, h + margin * 2);
  }
  ctx.fillStyle = ctx.createPattern(checker(), 'repeat');
  for (let step = BOARD_DEPTH; step >= 1; step -= 1) ctx.fillRect(...at(step), w, h);
  ctx.fillStyle = '#fff';
  ctx.fillRect(...at(0), w, h);
  ctx.fillStyle = '#000';
  const [faceX, faceY] = at(0);
  for (let y = 0; y < h; y += 1) {
    const density = y >= h - 5 ? 7 : y < 2 ? 0 : 2;
    for (let x = 0; x < w; x += 1) if (BAYER[(y & 3) * 4 + (x & 3)] < density) ctx.fillRect(faceX + x, faceY + y, 1, 1);
  }
  if (label) {
    ctx.font = signFont(size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const box = ctx.measureText(label);
    ctx.fillText(label, margin + w / 2, margin + BOARD_DEPTH + (h + box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
  }
  snap(ctx);
  return { canvas, dx: -margin, dy: -margin - BOARD_DEPTH };
}

function tint(source, color) {
  const [canvas, ctx] = makeCanvas(source.width, source.height);
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(source, 0, 0);
  return canvas;
}

// r = print, g = letter faces, b = sign faces
export function composeScene(sceneImage) {
  const [canvas, ctx] = makeCanvas(SCENE.width, SCENE.height);
  ctx.drawImage(sceneImage, 0, 0);

  const name = drawName();
  ctx.drawImage(name.ink, name.area.x, name.area.y);

  const boards = [STATUS, ...LINKS];
  for (const board of boards) {
    const { canvas: drawn, dx, dy } = drawBoard(board);
    ctx.setTransform(1, SLOPE, 0, 1, board.x, board.y);
    ctx.drawImage(drawn, dx, dy);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = '#f00';
  ctx.fillRect(0, 0, SCENE.width, SCENE.height);

  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(tint(name.face, '#0f0'), name.area.x, name.area.y);
  ctx.fillStyle = '#00f';
  for (const board of boards) {
    ctx.setTransform(1, SLOPE, 0, 1, board.x, board.y);
    ctx.fillRect(0, 0, board.w, board.h);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  return { canvas, letterEdges: name.edges };
}

export function printCover(image, focus) {
  const { w, h } = BILLBOARD;
  const [canvas, ctx] = makeCanvas(w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const scale = w / image.width;
  const overflow = image.height * scale - h;
  ctx.drawImage(image, 0, -overflow * focus, w, image.height * scale);

  const inks = 5;
  const print = ctx.getImageData(0, 0, w, h);
  const d = print.data;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const threshold = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
      for (let c = 0; c < 3; c += 1) {
        d[i + c] = (Math.floor((d[i + c] / 255) * inks + threshold) / inks) * 255;
      }
    }
  }
  ctx.putImageData(print, 0, 0);
  return canvas;
}

export function createStatusSheet() {
  return makeCanvas(STATUS.sheet, STATUS.h)[0];
}

export function setStatusText(sheet, text) {
  const ctx = sheet.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.fillStyle = '#fff';
  ctx.font = signFont(STATUS.size);
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 0, STATUS.h / 2 + STATUS.size * 0.36);
  snap(ctx);
  return Math.min(Math.ceil(ctx.measureText(text).width), sheet.width);
}

export async function loadFonts(extraText = '') {
  await Promise.all([
    document.fonts.load('400 100px "Dela Gothic One"', NAME.text),
    document.fonts.load(signFont(STATUS.size), `${LINKS.map(link => link.label).join('')}${extraText}`),
  ]);
}
