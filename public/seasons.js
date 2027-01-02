// What is outside Pip's window, the days he dresses up for, and what he wears and puts out on them. All drawn here, with no pictures to load.
(() => {
  const DAYS = {
    christmas: { name: 'Christmas', when: '1 to 26 December', says: 'Ho ho ho! Does this hat suit me?' }, halloween: { name: 'Halloween', when: '24 to 31 October', says: 'Boo! Did I get you?' },
    birthday: { name: 'Your birthday', says: 'Happy birthday! I saved you some cake.' }, aprilFools: { name: 'April Fools’ Day', when: '1 April', says: 'I’m Pip. Obviously.' },
  };
  /** The day he dresses up for, if it is one the user keeps. Their birthday comes first. */
  function dayFor(date, { birthday, christmas, halloween, aprilFools }) {
    const month = date.getMonth() + 1, day = date.getDate(), leap = new Date(date.getFullYear(), 2, 0).getDate() === 29;
    // Somebody born on 29 February has a birthday every year.
    const [theirMonth, theirDay] = (birthday === '02-29' && !leap ? '02-28' : birthday || '').split('-').map(Number);
    if (theirMonth === month && theirDay === day) return 'birthday';
    if (aprilFools && month === 4 && day === 1) return 'aprilFools';
    if (halloween && month === 10 && day >= 24) return 'halloween';
    return christmas && month === 12 && day <= 26 ? 'christmas' : null;
  }

  const box = (ctx, colour, x, y, w = 1, h = 1) => { ctx.fillStyle = colour; ctx.fillRect(Math.round(x), Math.round(y), w, h); };
  const oval = (ctx, colour, cx, cy, rx, ry = rx) => { for (let y = -Math.floor(ry); y <= ry; y++) { const half = Math.round(rx * Math.sqrt(1 - (y / (ry + .5)) ** 2)); box(ctx, colour, cx - half, cy + y, half * 2 + 1); } };
  function glow(ctx, x, y, r, colour, strength = '66') { const light = ctx.createRadialGradient(x, y, 1, x, y, r); light.addColorStop(0, colour + strength); light.addColorStop(1, `${colour}00`); ctx.fillStyle = light; ctx.fillRect(x - r, y - r, r * 2, r * 2); }

  const SKY = { clear: ['#8cc3dc', '#18223d'], cloud: ['#98abb3', '#27303f'], fog: ['#b3bcbb', '#3a444c'], rain: ['#8fabb0', '#263443'], snow: ['#b3c5ce', '#2d394f'], storm: ['#5d6e7b', '#1a212e'] };
  /** The view, filling a box. With no weather known, it rains as it always has. */
  function drawSky(ctx, t, { x, y, width, height }, { weather, night, still, day }) {
    const kind = weather?.kind || 'rain', at = still ? 0 : t, wet = kind === 'rain' || kind === 'storm';
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, width, height); ctx.clip();
    box(ctx, SKY[kind][night ? 1 : 0], x, y, width, height);
    if (kind === 'clear') {
      const cx = x + width * .72, cy = y + height * .3;
      if (night) { for (let i = 0; i < 34; i++) if (still || (Math.floor(at / 700) + i) % 9) box(ctx, i % 4 ? '#c7cde0' : '#fff3cf', x + i * 47 % width, y + i * 31 % height, i % 7 ? 1 : 2, i % 7 ? 1 : 2); glow(ctx, cx, cy, 34, '#f4e5c0', '44'); oval(ctx, '#f2e6c6', cx, cy, 10); oval(ctx, SKY.clear[1], cx + 5, cy - 3, 9); }
      else { glow(ctx, cx, cy, 44, '#fff0b8', 'aa'); oval(ctx, '#ffe08a', cx, cy, 11); oval(ctx, '#fff0b5', cx - 2, cy - 2, 7); }
    }
    // Clouds drift along and come round again.
    const many = { clear: night ? 0 : 2, cloud: 10, rain: weather ? 7 : 0, storm: 9, snow: 5 }[kind] || 0, [pale, deep] = night ? ['#3d4859', '#333d4d'] : kind === 'storm' ? ['#4d5c68', '#43505b'] : wet ? ['#a9bcc0', '#9aafb4'] : ['#e3ecee', '#cbd9dd'];
    for (let i = 0; i < many; i++) { const wide = 15 + i * 7 % 12, cx = x - 40 + (i * 61 + at * (.0016 + i % 3 * .0008)) % (width + 80), cy = y + height * (.1 + i * 17 % 40 / 100); oval(ctx, deep, cx, cy + 3, wide, 5); oval(ctx, pale, cx, cy, wide, 5); oval(ctx, pale, cx - wide * .3, cy - 4, wide * .45, 6); oval(ctx, pale, cx + wide * .35, cy - 3, wide * .4, 5); }
    if (kind === 'fog') for (let i = 0; i < 16; i++) oval(ctx, night ? '#7d8a9222' : '#eef2f02e', x + i * 53 % width + Math.sin(at / 6000 + i * 2) * 18, y + i * 29 % height, 44 + i * 11 % 24, 9 + i % 4 * 3);
    if (wet) { ctx.fillStyle = night ? weather ? '#9db6c4aa' : '#73909988' : '#dfe9e2aa'; for (let i = 0; i < (kind === 'storm' ? 110 : weather ? 80 : 30); i++) ctx.fillRect(Math.round(x + i * 37 % width), Math.round(y + (i * 53 + at * (kind === 'storm' ? .09 : .045)) % (height + 4) - 4), 1, kind === 'storm' ? 6 : 4); }
    // One flash now and then, and none with animations off.
    if (kind === 'storm' && !still && t % 11_000 < 130) { box(ctx, '#dbe6f599', x, y, width, height); let bx = x + width * .35; for (let i = 0; i < 9; i++) { box(ctx, '#fff7d6', bx, y + i * 8, 2, 8); bx += [5, -3, 4, -6][i % 4]; } }
    if (kind === 'snow') for (let i = 0; i < 130; i++) { const big = i % 3 === 0; box(ctx, night ? '#dfe7f3' : '#ffffff', x + (i * 41 + Math.sin(at / 900 + i) * 5 + width) % width, y + (i * 67 + at * (big ? .016 : .011)) % height, big ? 2 : 1, big ? 2 : 1); }
    if (day === 'halloween') for (let i = 0; i < 3; i++) { const bx = x - 20 + (i * 83 + at * (.018 + i * .004)) % (width + 40), by = y + height * (.25 + i * .18) + Math.sin(at / 400 + i * 2) * 7, up = still || Math.floor(at / 140 + i) % 2; for (const side of [-1, 1]) for (let w = 1; w < 8; w++) box(ctx, '#120e1c', bx + side * w, by + (up ? -w * .6 : w * .35) + Math.abs(w - 4) * .4, 1, 3); box(ctx, '#120e1c', bx - 1, by - 2, 3, 5); }
    ctx.restore();
  }
  const WORDS = { clear: ['sunny', 'clear skies'], cloud: ['cloudy', 'cloudy'], fog: ['foggy', 'foggy'], rain: ['raining', 'raining'], snow: ['snowing', 'snowing'], storm: ['stormy', 'stormy'] };
  const skyWords = (weather, night) => weather ? `${WORDS[weather.kind][night ? 1 : 0]} in ${weather.town}` : night ? 'rainy evening' : 'soft daylight';

  const HAT = { width: 104, height: 76, foot: 62 }, hats = new Map();
  /** A curve of discs that get smaller, for the soft part of a hat. */
  function cone(ctx, from, bend, to, wide, colours, paint) {
    const at = s => [(1 - s) ** 2 * from[0] + 2 * s * (1 - s) * bend[0] + s * s * to[0], (1 - s) ** 2 * from[1] + 2 * s * (1 - s) * bend[1] + s * s * to[1], wide(s)];
    for (const [grow, colour, shift] of [[2, colours[0], 0], [0, colours[1], 0], [-.45, colours[2], -.22]]) for (let s = 0; s <= 1; s += .01) { const [x, y, r] = at(s), size = grow < 0 ? r * (1 + grow) : r + grow; if (size > .5) oval(ctx, paint && grow <= 0 ? paint(s, colour, grow) : colour, x + r * shift, y, size, Math.min(size, 7)); }
  }
  /** A hat, with the middle of its brim at half its width and `foot` down. */
  function hatFor(day) {
    if (hats.has(day)) return hats.get(day);
    const hat = document.createElement('canvas'), ctx = hat.getContext('2d'); hat.width = HAT.width; hat.height = HAT.height; const mid = HAT.width / 2;
    if (day === 'christmas') {
      cone(ctx, [mid, 50], [mid + 2, -12], [mid + 38, 30], s => 29 * (1 - s) ** .85 + 3, ['#5d1a22', '#c03a3c', '#d95a52']);
      oval(ctx, '#8d7c74', mid + 39, 35, 9); oval(ctx, '#f6efe2', mid + 39, 35, 7.5); oval(ctx, '#ffffff', mid + 37, 33, 4);
      for (const [colour, grow] of [['#8d7c74', 2], ['#eee4d3', 0]]) for (let x = -31; x <= 31; x += 2) oval(ctx, colour, mid + x, 57 - (x / 31) ** 2 * -3, 6 + grow + (x % 4 ? 0 : .6));
      for (let x = -30; x <= 24; x += 9) oval(ctx, '#ffffff', mid + x, 54 + (x / 31) ** 2 * 3, 4, 3);
    } else if (day === 'halloween') {
      oval(ctx, '#15101d', mid, 59, 48, 9); oval(ctx, '#3c2e52', mid, 58, 46, 7); oval(ctx, '#4f3f69', mid - 8, 56, 32, 3);
      cone(ctx, [mid, 52], [mid - 6, 16], [mid + 20, 6], s => 25 * (1 - s) ** .9 + 1.5, ['#15101d', '#3c2e52', '#54436f']);
      for (let x = -26; x <= 26; x++) box(ctx, x < -12 ? '#f09a4a' : '#d9762e', mid + x, 47 + Math.sqrt(Math.max(0, 1 - (x / 27) ** 2)) * 5, 1, 7);
      box(ctx, '#6b4a14', mid - 6, 50, 13, 10); box(ctx, '#f2d27c', mid - 5, 51, 11, 8); box(ctx, '#3c2e52', mid - 2, 53, 5, 4);
    } else if (day === 'birthday') {
      const stripes = ['#4fa3a5', '#f2c95c', '#d9605a', '#f3e6cf'];
      cone(ctx, [mid, 58], [mid + 1, 34], [mid + 5, 12], s => 21 * (1 - s) + 1, ['#43262b', '#4fa3a5', '#78c0bd'], (s, colour, grow) => grow < 0 && Math.floor(s * 11) % 4 === 0 ? colour : stripes[Math.floor(s * 11) % 4]);
      for (let i = 0; i < 9; i++) { const turn = i / 9 * Math.PI * 2; oval(ctx, i % 2 ? '#f2c95c' : '#db817b', mid + 5 + Math.cos(turn) * 6, 10 + Math.sin(turn) * 6, 2.4); } oval(ctx, '#fbe59a', mid + 5, 10, 4);
    }
    hats.set(day, hat); return hat;
  }
  /** Puts his hat on. `x` and `y` are the top of his head, and `size` is how large he is beside Pip. */
  function drawHat(ctx, day, x, y, size = 1) {
    if (!DAYS[day] || day === 'aprilFools') return;
    ctx.drawImage(hatFor(day), Math.round(x - HAT.width / 2 * size), Math.round(y - (HAT.foot - 9) * size), Math.round(HAT.width * size), Math.round(HAT.height * size));
  }

  const LIGHTS = { christmas: ['#e2554f', '#5fb36a', '#f2c95c', '#5a9fd4'], halloween: ['#ef8a34', '#9a6bc9', '#ef8a34', '#9a6bc9'], birthday: ['#db817b', '#4fa3a5', '#f2c95c', '#9a7bbd'] };
  function pumpkin(ctx, t, cx, cy, rx, ry, { night, still }) {
    const flicker = still ? 0 : Math.sin(t / 130) * .5 + Math.sin(t / 71) * .5;
    oval(ctx, '#4a2413', cx, cy, rx + 1, ry + 1);
    for (const [along, colour] of [[-.62, '#c9651f'], [.62, '#b75618'], [-.32, '#de7a29'], [.34, '#cf6a20'], [0, '#ea8d35']]) oval(ctx, colour, cx + rx * along, cy, rx * .4, ry - Math.abs(along) * 4);
    box(ctx, '#3f4c24', cx - 2, cy - ry - 6, 5, 8); box(ctx, '#6d8040', cx - 1, cy - ry - 5, 2, 6);
    const lit = night ? flicker > 0 ? '#ffe28a' : '#ffd265' : '#40200f', eye = Math.max(3, Math.round(rx * .24));
    for (const side of [-1, 1]) for (let i = 0; i < eye; i++) box(ctx, lit, cx + side * rx * .38 - i, cy - ry * .42 + i, i * 2 + 1);
    for (let x = -Math.round(rx * .55); x <= rx * .55; x++) { const deep = Math.round(Math.sqrt(Math.max(0, 1 - (x / (rx * .6)) ** 2)) * ry * .5); if (Math.floor((x + 60) / 4) % 3 !== 1 || Math.abs(x) > rx * .3) box(ctx, lit, cx + x, cy + ry * .12, 1, Math.max(1, deep)); else box(ctx, lit, cx + x, cy + ry * .12 + 3, 1, Math.max(1, deep - 3)); }
    if (night) glow(ctx, cx, cy, Math.round(rx * 1.7), '#ffb347', flicker > 0 ? '55' : '48');
  }
  /** What he puts out on the floor, 70 pixels wide with its foot at 268. */
  function drawCorner(ctx, t, day, look) {
    const { night, still } = look, blink = still ? 0 : Math.floor(t / 650);
    if (day === 'christmas') {
      box(ctx, '#4b2f22', 30, 244, 9, 14); oval(ctx, '#1d121755', 34, 268, 30, 2); box(ctx, '#3a1c1c', 21, 252, 27, 16); box(ctx, '#a13d3a', 22, 253, 25, 14); box(ctx, '#c45a50', 22, 253, 25, 3);
      const tiers = [[134, 168, 15], [154, 197, 23], [180, 225, 29], [206, 250, 34]], lights = LIGHTS.christmas;
      for (const [grow, colours] of [[1, ['#16281f', '#16281f']], [0, ['#3f7048', '#2c5439']]]) for (const [top, foot, half] of [...tiers].reverse()) for (let y = top - grow; y <= foot + grow; y++) { const part = (y - top) / (foot - top), wide = Math.max(1, Math.round(half * part + (y % 5 === 0 ? -2 : y % 5 === 4 ? 1 : 0))) + grow; box(ctx, colours[0], 34 - wide, y, wide * 2 + 1); box(ctx, colours[1], 34 + Math.round(wide * .25), y, Math.round(wide * .75) + 1); if (!grow && part > .88) box(ctx, '#24462f', 34 - wide, y, wide * 2 + 1); }
      tiers.forEach(([, foot, half], row) => { for (let i = 0; i <= row + 2; i++) { const part = i / (row + 2) * 2 - 1, x = 34 + part * half * .72, y = foot - 9 + (1 - part * part) * 5, colour = lights[(i + row) % 4], on = (blink + i + row) % 3; box(ctx, on ? colour : '#5b4a3d', x - 1, y, 3, 3); if (on) { box(ctx, '#fff6dc', x - 1, y); if (night) glow(ctx, x, y + 1, 8, colour, '77'); } } });
      for (const [x, y, colour] of [[26, 191, '#d9605a'], [45, 217, '#f2c95c'], [20, 238, '#5a9fd4'], [37, 162, '#f2c95c'], [47, 243, '#d9605a']]) { oval(ctx, '#1b120f', x, y, 4); oval(ctx, colour, x, y, 3); box(ctx, '#ffffffbb', x - 1, y - 2, 2, 1); }
      if (night) glow(ctx, 34, 130, 20, '#ffe08a', '88'); for (const [x, y, w] of [[34, 122, 1], [33, 124, 3], [33, 126, 3], [26, 128, 17], [29, 130, 11], [31, 132, 7], [30, 134, 3], [36, 134, 3], [29, 136, 3], [37, 136, 3]]) box(ctx, '#f6cf5c', x, y, w, 2);
      for (const [x, y, w, h, colour, ribbon] of [[1, 250, 19, 18, '#4f7fa8', '#f2e6c6'], [47, 247, 22, 21, '#7d4a84', '#f2c95c']]) { box(ctx, '#22161a', x - 1, y - 1, w + 2, h + 2); box(ctx, colour, x, y, w, h); box(ctx, '#ffffff33', x, y, w, 2); box(ctx, ribbon, x + w / 2 - 2, y, 4, h); box(ctx, ribbon, x, y + 7, w, 3); oval(ctx, ribbon, x + w / 2 - 4, y - 3, 3, 2); oval(ctx, ribbon, x + w / 2 + 3, y - 3, 3, 2); }
    }
    if (day === 'halloween') { pumpkin(ctx, t, 30, 243, 27, 22, look); pumpkin(ctx, t + 400, 61, 256, 13, 10, look); }
    if (day === 'birthday') {
      [[14, 150, '#d9605a'], [50, 158, '#4fa3a5'], [32, 134, '#f2c95c']].forEach(([x, y, colour], i) => { const sway = still ? 0 : Math.sin(t / 1300 + i * 2) * 3, up = still ? 0 : Math.sin(t / 1700 + i) * 2; for (let s = 0; s < 60; s++) box(ctx, '#d9c8ab88', x + sway * (1 - s / 60) + (32 - x) * s / 60, y + 15 + up + s); oval(ctx, '#3a2024', x + sway, y + up, 13, 16); oval(ctx, colour, x + sway, y + up, 12, 15); oval(ctx, '#ffffff66', x + sway - 4, y + up - 6, 3, 4); box(ctx, colour, x + sway - 1, y + up + 15, 3, 2); });
      oval(ctx, '#3a2024', 34, 264, 33, 4); oval(ctx, '#e7d9c1', 34, 263, 32, 3);
      for (const [x, y, w, h] of [[8, 238, 53, 24], [18, 221, 33, 18]]) { box(ctx, '#3a2024', x - 1, y - 1, w + 2, h + 2); box(ctx, '#e9a6a0', x, y, w, h); box(ctx, '#d48a86', x + w - 6, y, 6, h); box(ctx, '#fbf1e0', x, y, w, 5); for (let i = 0; i < w; i += 6) box(ctx, '#fbf1e0', x + i, y + 5, 3, 2 + i * 7 % 4); }
      for (let i = 0; i < 8; i++) box(ctx, ['#4fa3a5', '#f2c95c', '#d9605a'][i % 3], 12 + i * 6, 252 + i % 2 * 3, 2, 2);
      for (const x of [25, 34, 43]) { box(ctx, '#4fa3a5', x, 211, 3, 10); box(ctx, '#f3e6cf', x, 214, 3, 2); const lean = still ? 0 : Math.round(Math.sin(t / 110 + x)); box(ctx, '#f09a3c', x + lean, 205, 3, 6); box(ctx, '#ffe89a', x + 1, 207, 1, 3); glow(ctx, x + 1, 208, night ? 16 : 9, '#ffcf6a', '77'); }
    }
  }
  const PARTY = 'HAPPY BIRTHDAY';
  /** What goes on the walls in front of his webcam. */
  function drawWalls(ctx, t, day, { night, still }) {
    const colours = LIGHTS[day]; if (!colours) return;
    [[224, 42], [251, 51], [282, 51], [307, 42]].forEach(([x, y], i) => { const on = still || day !== 'christmas' || (Math.floor(t / 650) + i) % 4; oval(ctx, '#2b1a1e', x, y, 4, 5); oval(ctx, on ? colours[i] : '#5b4a3d', x, y, 3, 4); if (on) { box(ctx, '#fff6dc', x - 1, y - 2, 2, 2); glow(ctx, x, y, night ? 22 : 12, colours[i], '77'); } });
    if (day === 'christmas') for (const [x, y, w] of [[31, 189, 36], [77, 189, 42], [129, 189, 40], [31, 143, 34], [77, 143, 42], [31, 88, 26], [129, 88, 30]]) for (let i = 0; i < w; i++) { const deep = 2 + Math.round(Math.sin(i / w * Math.PI) * 3 + Math.sin(i * 1.7) * .8); box(ctx, i % 7 ? '#f2f6fa' : '#d6e2ee', x + i, y - deep, 1, deep); }
    if (day === 'halloween') { const drop = 62 + (still ? 0 : Math.round(Math.sin(t / 1600) * 12)), x = 200; box(ctx, '#b9a9b4aa', x, 14, 1, drop - 14); oval(ctx, '#17111c', x, drop + 4, 5); oval(ctx, '#17111c', x, drop - 2, 3); for (const side of [-1, 1]) for (let i = 0; i < 4; i++) { box(ctx, '#17111c', x + side * 5, drop + i * 3 - 2, side * 4, 1); box(ctx, '#17111c', x + side * 9, drop + i * 3 - 2, 1, i < 2 ? -4 : 4); } box(ctx, '#e25b4a', x - 2, drop - 3); box(ctx, '#e25b4a', x + 1, drop - 3); }
    if (day === 'birthday') [...PARTY].forEach((letter, i) => { const x = 178 + i * 10, sag = Math.round(Math.sin(i / (PARTY.length - 1) * Math.PI) * 9), y = 62 + sag + (still ? 0 : Math.round(Math.sin(t / 900 + i * .6))); box(ctx, '#e8d8b8', x - 1, y, 11); if (letter === ' ') return; box(ctx, '#3a2024', x - 1, y + 1, 10, 12); box(ctx, ['#d9605a', '#3f8f92', '#c98a2c', '#82609f'][i % 4], x, y + 1, 8, 11); window.pipWebcam.write(ctx, letter, x + (letter === 'I' ? 3 : 2), y + 3, '#fff6e3'); });
  }

  const BOOK = { x: 332, y: 236, width: 25, height: 32 }, PROP = { x: 99, y: 269, size: 2 };
  /** His diary, leaning on the cupboard. A ribbon and a star mean there is a page to read. */
  function drawDiary(ctx, t, unread, still) {
    const { x, y, width, height } = BOOK;
    box(ctx, '#1d121766', x - 2, y + height - 1, width + 5, 3); box(ctx, '#2a1620', x, y, width, height); box(ctx, '#efe0c2', x + 2, y + height - 4, width - 3, 3); box(ctx, '#7d4a63', x + 1, y + 1, width - 2, height - 5); box(ctx, '#96607a', x + 1, y + 1, width - 2, 1); box(ctx, '#5d344a', x + 1, y + 1, 4, height - 5);
    oval(ctx, '#f0d9a8', x + 14, y + 16, 3, 2); for (const [dx, dy] of [[-5, -3], [-2, -6], [2, -6], [5, -3]]) box(ctx, '#f0d9a8', x + 13 + dx, y + 15 + dy, 2, 2);
    box(ctx, '#d9605a', x + 18, y + height - 4, 3, 7);
    if (unread) { const lift = still ? 0 : Math.round(Math.sin(t / 420) * 2); for (const [dx, dy, w] of [[3, 0, 1], [2, 1, 3], [0, 2, 7], [1, 3, 5], [1, 4, 2], [4, 4, 2]]) box(ctx, '#f6cf5c', x + 9 + dx, y - 11 + dy + lift, w, 1); glow(ctx, x + 12, y - 8 + lift, 13, '#ffe08a', '66'); }
  }
  /** Something from today's news, beside him on the other side. */
  const propBox = ({ picture }) => ({ x: PROP.x - picture.width * PROP.size / 2, y: PROP.y - picture.height * PROP.size, width: picture.width * PROP.size, height: picture.height * PROP.size });
  function drawProp(ctx, prop) { const at = propBox(prop); box(ctx, '#1d121766', at.x + 1, PROP.y - 1, at.width - 2, 3); ctx.drawImage(prop.picture, at.x, at.y, at.width, at.height); }
  window.pipSeasons = { DAYS, BOOK, dayFor, drawSky, skyWords, drawHat, drawCorner, drawWalls, drawDiary, drawProp, propBox };
})();
