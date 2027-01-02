// Pip, and Squeak when he is helping, as the webcam on top of the monitor sees them. Built by docs/art/make-webcam.py: a sheet each, four cells to a row, with each part at its own place in its cell.
(() => {
  const W = 256, H = 160, PAWS_UP = 13;
  // The whole picture, and where their cells go in it. Pip moves over when Squeak comes.
  const SCENE = { width: 432, height: 270, pip: { x: 88, y: 110 }, over: { x: 18, y: 110 }, squeak: { x: 236, y: 170 } };
  // Beside the wall in the sheet: the arm he points with, and his paws up close.
  const ARM = [W + SCENE.width, H * 4, 110, 130], HOLD = [[W + SCENE.width, H * 4 + 130, 72, 80], [W + SCENE.width + 72, H * 4 + 130, 72, 80]];
  // Where things go in the room: the middle, and the top of a string (`hang` long) or the shelf they stand on.
  const PLACES = { rail: { x: 100, y: 19, hang: 16 }, lights: { x: 294, y: 40, hang: 8 }, wall: { x: 258, y: 72, hang: 12 }, top: { x: 408, y: 74 }, shelf: { x: 392, y: 137 }, lamp: { x: 361, y: 200 } };
  const JAR = { width: 44, height: 54 }, jarAtRest = { x: 389, y: 268, size: 1 };
  const cell = { room: 0, body: 1, head: 2, leftEar: 3, rightEar: 4, tiltLeft: 5, tiltRight: 6, eyes: 7, lids: 8, paws: 9, book: 10, mug: 11, asleep: 12, wave: 13, wave2: 14, cheer: 15, sorry: 16 };
  const whole = { asleep: ['asleep'], wave: ['wave', 'wave2'], passed: ['cheer'], failed: ['sorry'] };
  const load = name => { const sheet = new Image(); sheet.src = name; return sheet; }, sheet = load('webcam.png');
  const between = (low, high) => low + Math.random() * (high - low);
  // The letters on his tag: how wide each is, then its seven rows from the top as base 32 digits.
  const letters = { A: '46999f99', B: '4e99e99e', C: '46988896', D: '4e99999e', E: '4f88e88f', F: '4f88e888', G: '4698b996', H: '4999f999', I: '37222227', J: '41111196', K: '499aca99', L: '4888888f', M: '5hrllhhh', N: '49ddbb99', O: '46999996', P: '4e99e888', Q: '469999b7', R: '4e99ea99', S: '4788611e', T: '37222222', U: '49999996', V: '5hhhhaa4', W: '5hhhllrh', X: '49966699', Y: '35552222', Z: '4f11248f', 0: '46999996', 1: '32622227', 2: '4691248f', 3: '4e11611e', 4: '426aaf22', 5: '4f88e11e', 6: '4688e996', 7: '4f112244', 8: '46996996', 9: '46997116', '.': '10000001', ' ': '20000000' };
  const TAG_ROOM = 40, textWidth = text => [...text].reduce((width, letter) => width + Number(letters[letter][0]) + 1, -1);
  /** The short name for his tag, without the maker or the variant: Claude Opus 5.6 Fast is OPUS 5.6. The version stays if there is room. */
  function tagName(model) {
    // An id has dashes for the dots: claude-opus-5-6.
    const words = model.toUpperCase().replace(/(\d)-(\d)(?![\w.])/g, '$1.$2').split(/[\s-]+/).map(word => word.replace(/[^A-Z0-9.]/g, '')).filter(Boolean);
    if (words.length > 1 && ['CLAUDE', 'GOOGLE', 'OPENAI', 'NVIDIA', 'AMAZON', 'OBLITERATUS'].includes(words[0])) words.shift();
    let [name = '', version = ''] = words;
    if (/\d/.test(version) && textWidth(`${name} ${version}`) <= TAG_ROOM) return `${name} ${version}`;
    while (textWidth(name) > TAG_ROOM) name = name.slice(0, -1);
    return name;
  }
  /** Follows his chin and goes up behind it at each side. His head is drawn over it, except in the poses that are one picture (`hides` says what is in front there). */
  function drawCollar(ctx, size, colours, dx, dy, from, to, hides) {
    for (let x = Math.round(from * size); x <= to * size; x++) {
      const across = (x / size - 128) / 52, chin = Math.round((140 - across ** 2 * 9) * size), top = Math.round((140 - across ** 2 * 9 - across ** 6 * 7) * size);
      colours.forEach((colour, row) => {
        if (hides && (top + row < chin || hides(x / size, (top + row) / size))) return;
        ctx.fillStyle = colour; ctx.fillRect(x + dx, top + row + dy, 1, 1);
      });
    }
  }
  /** The tag is the same size on both cats, so it can be read. */
  function drawTag(ctx, size, dx, dy, name) {
    if (!name) return;
    const width = textWidth(name) + 6, middle = Math.round(128 * size) + dx, left = middle - Math.floor(width / 2), top = Math.round(146 * size) + dy;
    const box = (colour, x, y, w, h) => { ctx.fillStyle = colour; ctx.fillRect(x, y, w, h); };
    box('#4a2a17', middle - 2, top - 3, 5, 4); box('#f2d27c', middle - 1, top - 2, 3, 3);
    box('#4a2a17', left + 1, top, width - 2, 12); box('#4a2a17', left, top + 1, width, 10);
    box('#e6b84f', left + 1, top + 1, width - 2, 10); box('#f9e09a', left + 2, top + 1, width - 4, 1); box('#b9852f', left + 2, top + 10, width - 4, 1);
    write(ctx, name, left + 3, top + 2, '#3a1d10');
  }
  function write(ctx, words, x, top, colour) {
    ctx.fillStyle = colour;
    for (const letter of words) {
      const [size, ...rows] = letters[letter];
      rows.forEach((row, y) => { for (let i = 0; i < size; i++) if (parseInt(row, 32) >> (size - 1 - i) & 1) ctx.fillRect(x + i, top + y, 1, 1); });
      x += Number(size) + 1;
    }
  }

  // Bare patches for each stage, from the corner of a cell: the middle, and how far across and down.
  const BARE = [[], [], [[108, 47, 13, 9], [152, 60, 11, 8], [78, 88, 8, 6]], [[129, 44, 43, 25], [72, 94, 10, 7], [188, 90, 8, 6]]], HEADS = ['head', 'leftEar', 'rightEar', 'tiltLeft', 'tiltRight', 'asleep', 'wave', 'wave2', 'cheer', 'sorry'];
  const wornSheets = new Map(), crowns = new Map();
  /** How far down the cell each of his heads begins, so that a hat sits on it. */
  function crownOf(sheet, name, W, H) {
    const key = `${sheet.src} ${name}`;
    if (!crowns.has(key)) {
      const copy = document.createElement('canvas'), ctx = copy.getContext('2d', { willReadFrequently: true }); copy.width = 1; copy.height = H; ctx.drawImage(sheet, cell[name] % 4 * W + W / 2, Math.floor(cell[name] / 4) * H, 1, H, 0, 0, 1, H);
      const { data } = ctx.getImageData(0, 0, 1, H); let crown = 0; while (crown < H / 2 && data[crown * 4 + 3] < 128) crown++; crowns.set(key, crown);
    }
    return crowns.get(key);
  }
  /** His sheet with fur missing, made once for each stage. Every pose has his head in nearly the same place, so the patches follow the top of it. */
  function wornSheet(level) {
    if (!level || !sheet.naturalWidth) return sheet;
    if (wornSheets.has(level)) return wornSheets.get(level);
    const copy = document.createElement('canvas'), ctx = copy.getContext('2d', { willReadFrequently: true }); copy.width = sheet.naturalWidth; copy.height = sheet.naturalHeight; ctx.drawImage(sheet, 0, 0);
    const dot = (colour, x, y, w = 1, h = 1) => { ctx.fillStyle = colour; ctx.fillRect(x, y, w, h); };
    for (const name of HEADS) {
      const left = cell[name] % 4 * W, top = Math.floor(cell[name] / 4) * H, image = ctx.getImageData(left, top, W, H), { data } = image;
      let crown = 0; while (crown < 80 && !data[(crown * W + 128) * 4 + 3]) crown++;
      const down = crown - 32;
      for (const [cx, cy, rx, ry] of BARE[level]) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const at = (y * W + x) * 4, [r, g, b, a] = data.subarray(at, at + 4), away = Math.hypot((x - cx) / rx, (y - cy - down) / ry) + (x * 7 + y * 13) % 5 * .035;
        // Only ginger: not his dark outline, pink ears or white cheeks.
        if (away > 1 || !a || r < 150 || r - b < 60 || g - b < 20) continue;
        const shine = Math.hypot((x - cx + rx * .3) / rx, (y - cy - down + ry * .35) / ry) < .22;
        data.set(shine ? [253, 222, 203] : away > .88 ? [222, 150, 116] : y - cy - down > ry * .45 ? [232, 168, 143] : [242, 187, 163], at);
      }
      ctx.putImageData(image, left, top);
      // Tufts that will not lie down, or the last few hairs.
      for (const [x, lean, long] of level < 3 ? [[106, -.5, 9], [114, .35, 12], [127, -.2, 14], [136, .5, 11], [149, .3, 8]] : [[120, -.45, 13], [129, .15, 17], [137, .55, 12]]) for (let i = -3; i < long; i++) {
        const bend = x + lean * i + (level === 3 ? Math.sin(i / 3) * 1.6 : 0), thick = level < 3 && i < long * .55 ? 3 : 1;
        dot('#7a331b', left + Math.round(bend) - 1, top + crown - i, thick + 2); dot(i % 4 ? '#ec9747' : '#d6702f', left + Math.round(bend), top + crown - i, thick);
      }
      if (name !== 'asleep' && name !== 'cheer') for (const x of [98, 158]) { dot('#b5603a', left + x - 8, top + 116 + down, 16); dot('#c97443', left + x - 6, top + 117 + down, 12); if (level > 1) dot('#a9553a', left + x - 5, top + 119 + down, 10); }
    }
    if (level > 1) {
      // Heavy lids over the top of his eyes.
      const left = cell.eyes % 4 * W, top = Math.floor(cell.eyes / 4) * H, image = ctx.getImageData(left, top, W, H), { data } = image, rows = [];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3]) rows.push([x, y]);
      const first = Math.min(...rows.map(([, y]) => y)), lid = first + (level === 3 ? 9 : 7);
      for (const [x, y] of rows) if (y <= lid) data.set(y === lid ? [70, 30, 24, 255] : [229, 145, 70, 255], (y * W + x) * 4);
      ctx.putImageData(image, left, top);
    }
    wornSheets.set(level, copy); return copy;
  }

  // How wide the jar is at each height, as half of it: a rim, a neck, then round shoulders.
  const jarHalf = v => v < 4 ? 17 : v < 7 ? 15 : v < 12 ? 15 + Math.sqrt(1 - ((12 - v) / 5) ** 2) * 7 : v > 51 ? 22 - (v - 51) : 22;
  const word = [['4e99e99e', 0], ['4009999700', 0], ['411799970', 0], ['400799971e', 0], ['40069f870', 0], ['3227222300', 0]];
  /** His budget jar, with `fill` from 0 to 1 of gold coins. `x` is its middle and `y` its foot. */
  function drawJar(ctx, { x, y, size }, fill) {
    const box = (colour, u, v, w, h) => { const left = Math.round(x + u * size), top = Math.round(y + (v - JAR.height) * size); ctx.fillStyle = colour; ctx.fillRect(left, top, Math.max(1, Math.round(x + (u + w) * size) - left), Math.max(1, Math.round(y + (v + h - JAR.height) * size) - top)); };
    const step = 1 / size, rows = draw => { for (let v = 0; v < JAR.height; v += step) draw(v, jarHalf(v)); };
    rows((v, half) => { box('#2b1a1e', -half, v, half * 2, step); if (v < JAR.height - 1) box(v < 2 ? '#3a4650' : '#4d5f69', 1 - half, v, half * 2 - 2, step); });
    // Rows of five and four coins, from the bottom.
    const many = fill > 0 ? Math.max(1, Math.round(fill * 74)) : 0;
    for (let i = 0; i < many; i++) {
      const pair = i % 9, row = Math.floor(i / 9) * 2 + (pair > 4 ? 1 : 0), along = pair > 4 ? pair - 5 : pair, v = 49 - row * 2.75;
      const wide = pair > 4 ? 4 : 5, room = jarHalf(v) - 2, u = Math.max(-room, Math.min(room - 9, (along - wide / 2) * 8.4 - .3 + (i * 7 % 5 - 2) * .4));
      box('#8a5a1c', u, v, 9, 3); box('#8a5a1c', u + 1, v - 1, 7, 5); box(i % 3 ? '#e9b949' : '#f2c95c', u + 1, v, 7, 2); box('#fbe59a', u + 2, v - .4, 3, .8);
    }
    rows((v, half) => { if (v > 4 && v < 50) { box('rgba(214,236,242,.14)', 1 - half, v, half * 2 - 2, step); box('rgba(240,252,255,.5)', 3 - half, v, v > 14 && v < 20 ? 0.01 : 2, step); } });
    box('#a9bcc2', -16, 1, 32, 1); box('#7d9299', -16, 3, 32, 1);
    // A strip of tape, a little torn at each end.
    box('#b79f6d', -18, 25, 36, 14); box('#eddcb0', -18, 25, 36, 13); box('#f8edcd', -17, 25, 34, 1);
    for (let i = 0; i < 6; i++) { box('#d8c593', -19 + i % 2, 25 + i * 2.2, 1, 2); box('#d8c593', 18 - i % 2, 25 + i * 2.2, 1, 2); }
    let u = -14; for (const [[wide, ...marks]] of word) { marks.forEach((row, v) => { for (let i = 0; i < wide; i++) if (parseInt(row, 32) >> (wide - 1 - i) & 1) box('#4a2f22', u + i, 28 + v, 1, 1); }); u += Number(wide) + 1; }
  }
  // He shows the label up close, then moves the jar back and points inside, then carries on for a while.
  const SHOW = { lift: 700, near: 4000, back: 4800, point: 15_000, again: 40_000 };
  function jarAct(ms, still) {
    if (still) return { stage: 'point', part: 1 };
    const at = ms % SHOW.again;
    return at < SHOW.lift ? { stage: 'near', part: at / SHOW.lift } : at < SHOW.near ? { stage: 'near', part: 1 } : at < SHOW.back ? { stage: 'back', part: (at - SHOW.near) / (SHOW.back - SHOW.near) } : at < SHOW.point ? { stage: 'point', part: 1 } : null;
  }
  const between2 = (a, b, part) => { const eased = part * part * (3 - 2 * part); return { x: a.x + (b.x - a.x) * eased, y: a.y + (b.y - a.y) * eased, size: a.size + (b.size - a.size) * eased }; };
  /** The square a thing takes up in the room. `places` is this room's. */
  function thingBox({ place, picture }, places = PLACES) {
    const { x, y, hang } = places[place];
    return { x: Math.round(x - picture.width / 2), y: hang === undefined ? y - picture.height : y + hang, width: picture.width, height: picture.height };
  }
  function drawThing(ctx, thing, places = PLACES) {
    const at = thingBox(thing, places), { x, y, hang } = places[thing.place];
    if (hang !== undefined) { ctx.fillStyle = '#2b1a1e'; ctx.fillRect(x, y, 1, hang + 1); }
    ctx.drawImage(thing.picture, at.x, at.y);
  }

  /** One cat. Each has his own glances, blinks and paws. `size` is how large he is beside Pip, and `H` the height of his cells. */
  function makeCat(sheet, size, H, collar) {
    const W = Math.round(256 * size), scaled = n => Math.round(n * size), up = scaled(PAWS_UP);
    const gaze = { x: 0, y: 0, along: 0, tilt: 0, from: 0, until: 0 };
    let blinkAt = between(1000, 3000), twitchAt = between(3000, 6000), ear = 'leftEar', paw = { side: 0, start: 0, end: 0, lift: 0 };
    /** Where he looks, in pixels from straight ahead. The camera is above his screen, so mostly a little down. */
    function look(t, pose) {
      if (pose === 'read') {
        // Along a line, quickly back, and down to the next.
        const line = t % 1700;
        return { x: Math.round(line < 1500 ? line / 1500 * 6 - 3 : 3 - (line - 1500) / 200 * 6), y: 3, tilt: 0 };
      }
      // Up at the camera, and down into the jar.
      if (pose === 'jar') return t % 4200 < 2300 ? { x: 5, y: 3, tilt: 0 } : { x: 0, y: -1, tilt: 1 };
      if (pose === 'show') return { x: 0, y: t % 5000 < 1200 ? 4 : -1, tilt: 0 };
      if (t > gaze.until) {
        const busy = pose === 'work';
        // At work he often reads along a line on his screen instead of only glancing at a spot.
        gaze.along = busy && Math.random() < .4 ? between(5, 8) : 0;
        gaze.x = gaze.along ? between(-4.4, -2.5) : between(...busy ? [-4.4, 4.4] : [-3.4, 3.4]); gaze.y = Math.round(between(busy ? -1 : -1.4, 3.4));
        gaze.tilt = !gaze.along && Math.random() < (busy ? .08 : .2) ? Math.sign(gaze.x) : 0;
        gaze.from = t; gaze.until = t + (gaze.along ? between(900, 1600) : busy ? between(250, 1100) : between(700, 3200));
      }
      return { x: Math.round(gaze.x + gaze.along * (t - gaze.from) / (gaze.until - gaze.from)), y: gaze.y, tilt: gaze.tilt };
    }
    function blinking(t) {
      if (t > blinkAt + 140) blinkAt = t + (Math.random() < .2 ? 160 : between(2200, 6000));
      return t > blinkAt;
    }
    function twitching(t) {
      if (t > twitchAt + 260) { twitchAt = t + between(3500, 11000); ear = Math.random() < .5 ? 'leftEar' : 'rightEar'; }
      return t > twitchAt && (t - twitchAt) % 170 < 100;
    }
    return (ctx, t, { pose, since, tag, act, hat, fur = sheet }) => {
      const wear = (name, x, y) => { if (hat) window.pipSeasons.drawHat(ctx, hat, W / 2 + x, crownOf(sheet, name, W, H) + y, size); };
      const part = (name, x = 0, y = 0, left = 0, width = W) => ctx.drawImage(fur, cell[name] % 4 * W + left, Math.floor(cell[name] / 4) * H, width, H, x + left, y, width, H);
      // Each side of the face on its own, for tilts and paws.
      const sides = (name, x, left, right) => { part(name, x, left, 0, W / 2); part(name, x, right, W / 2, W / 2); };
      const breath = t % 3600 < 1700 ? 0 : 1, poses = whole[pose];
      if (poses) {
        const waving = pose === 'wave' && t % 3400 < 1500 && Math.floor(t / 190) % 2, bounce = pose === 'passed' && t - since < 3000 ? Math.floor(t / 170) % 2 * scaled(3) : breath;
        const y = pose === 'wave' ? 0 : bounce;
        part(poses[waving ? 1 : 0], 0, y);
        // His raised arm is in front of it when he waves, and both paws when he is sorry.
        if (pose !== 'asleep') drawCollar(ctx, size, collar, 0, y, 76, pose === 'wave' ? 162 : 180, (x, row) => pose === 'failed' && row > 135.5 + Math.max(0, Math.abs(x - 128.5) - 27) * .6);
        if (pose === 'wave' || pose === 'passed') drawTag(ctx, size, 0, y, tag);
        wear(poses[0], 0, y);
        if (pose === 'asleep') {
          ctx.font = '9px monospace';
          for (let i = 0; i < 3; i++) { const rise = (t / 45 + i * 22) % 66; ctx.fillStyle = `rgba(244,229,200,${(1 - rise / 66) * .9})`; ctx.fillText('z', scaled(205 + rise / 4 + Math.sin(rise / 9) * 3), scaled(78 - rise)); }
        }
      } else {
        const { tilt, ...eyes } = look(t, pose), x = scaled(eyes.x), y = scaled(eyes.y), busy = pose === 'work';
        const sip = pose === 'tea' && (t - since) % 9000 > 6500 && (t - since) % 9000 < 8300 ? 5 : 0;
        const headX = Math.round(x / 3), headY = breath + (busy && t < paw.end && paw.lift > 4 ? 1 : 0);
        part('body'); drawCollar(ctx, size, collar, headX, headY, 74, 182); if (!busy) drawTag(ctx, size, headX, headY, tag);
        if (act?.stage === 'point') ctx.drawImage(sheet, ...ARM, 168, 50 + Math.round(Math.max(0, Math.sin(t / 260)) * 5), ARM[2], ARM[3]);
        part(tilt ? tilt > 0 ? 'tiltRight' : 'tiltLeft' : twitching(t) ? ear : 'head', headX, headY); wear('head', headX + scaled(tilt * 4), headY);
        // His eyes sit about 30 pixels either side of his nose, so a tilt raises one and lowers the other.
        const shut = blinking(t) || sip, name = shut ? 'lids' : 'eyes', eyesX = headX + tilt * 2 + (shut ? 0 : x), eyesY = headY + (shut ? 0 : y);
        sides(name, eyesX, eyesY - tilt * 2, eyesY + tilt * 2);
        if (busy) {
          if (t > paw.end) { const wait = Math.random() < .12 ? between(500, 1400) : between(20, 90); paw = { side: 1 - paw.side, start: t + wait, end: t + wait + between(110, 190), lift: Math.round(between(3, 6)) }; }
          const lift = t > paw.start && t < paw.end ? scaled(paw.lift) : 0;
          sides('paws', 0, up - (paw.side ? 0 : lift), up - (paw.side ? lift : 0)); drawTag(ctx, size, headX, headY, tag);
        }
        if (pose === 'read') part('book', 0, breath);
        if (pose === 'tea') {
          part('mug', 0, up - scaled(sip));
          for (let i = 0; i < 3; i++) { const rise = (t / 60 + i * 9) % 27; ctx.fillStyle = `rgba(244,229,200,${(1 - rise / 27) * .45})`; ctx.fillRect(scaled(118 + i * 9 + Math.sin(rise / 4 + i) * 2), scaled(116 - sip - rise), 2, 4); }
        }
      }
    };
  }
  const drawPip = makeCat(sheet, 1, H, ['#2b7479', '#2b7479', '#2b7479', '#3f9a9a', '#3f9a9a', '#17393f']);
  const grey = load('squeak.png'), drawSqueak = makeCat(grey, .6, 100, ['#a8762a', '#d9a441', '#d9a441', '#54370f']);

  /** Where Pip's cell is: in the middle, or moved over for Squeak. */
  const pipAt = squeak => ({ x: Math.round(SCENE.pip.x + (SCENE.over.x - SCENE.pip.x) * (squeak?.rise || 0)), y: SCENE.pip.y });
  const FOOLED = { x: 139, y: 170 };
  // When something works at last he shakes, spins, and his fur is back.
  const MEND = { shake: 900, done: 1900 };
  /** Squeak's `rise` goes from 0, below the edge, to 1, in his place. `worn` is how hard the chat has been on Pip, and `mending` how long ago that ended. */
  function draw(ctx, t, { pose, since, tag, squeak, jar, things = [], offer, still, worn = 0, mending, day, prop, diary, ...outside }) {
    const { width, height } = SCENE, seasons = window.pipSeasons, { night = 0, warm = 0, sky } = outside;
    seasons.drawSky(ctx, t, { x: 0, y: 0, width: 200, height: 200 }, { ...outside, still, day });
    if (!sheet.complete || !sheet.naturalWidth) return;
    ctx.drawImage(sheet, W, H * 4, width, height, 0, 0, width, height);
    // Something new on the wall takes the place of the fish.
    if (things.some(({ place }) => place === 'wall')) ctx.drawImage(sheet, W + 218, H * 4 + 140, 82, 68, 218, 71, 82, 68);
    for (const thing of things) drawThing(ctx, thing);
    ctx.fillStyle = seasons.mix('#ffe2ad16', '#14122a40', night); ctx.fillRect(0, 0, width, height);
    // A low sun colours the room, and his lamps come into their own as it gets dark.
    if (warm > .01) { ctx.fillStyle = seasons.mix('#ff9a5c00', '#ff9a5c24', warm * (1 - .8 * (sky?.grey ?? 1))); ctx.fillRect(0, 0, width, height); }
    seasons.glow(ctx, 404, 176, 58, '#ffc76e', '38', night); if (!day || day === 'aprilFools') for (const [x, y] of [[224, 42], [251, 51], [282, 51], [307, 42]]) seasons.glow(ctx, x, y, 16, '#ffcf7a', '44', night);

    // What shines is drawn again over the dark, as far as it has come.
    if (night > 0) for (const thing of things) if (thing.glow) {
      ctx.globalAlpha = Number(night);
      const { x, y, width: wide, height: tall } = thingBox(thing), [cx, cy] = [x + wide / 2, y + tall / 2], shine = ctx.createRadialGradient(cx, cy, 6, cx, cy, 46);
      shine.addColorStop(0, `${thing.glow}88`); shine.addColorStop(1, `${thing.glow}00`); ctx.fillStyle = shine; ctx.fillRect(cx - 46, cy - 46, 92, 92); drawThing(ctx, thing); ctx.globalAlpha = 1;
    }

    if (day) { seasons.drawWalls(ctx, t, day, { night, still }); seasons.drawCorner(ctx, t, day, { night, still }); }
    if (diary) seasons.drawDiary(ctx, t, diary.unread, still);
    if (prop) seasons.drawProp(ctx, prop);

    const at = ({ x, y }, cat, state) => { ctx.save(); ctx.translate(x, y); cat(ctx, t, state); ctx.restore(); };
    if (squeak) at({ x: SCENE.squeak.x, y: SCENE.squeak.y + Math.round((1 - squeak.rise) ** 2 * 100) }, drawSqueak, { ...squeak, hat: day });
    // On April Fools' Day it is Squeak in his chair, with a tail that is not his.
    const impostor = day === 'aprilFools' && !squeak && !mending && pose !== 'show' && pose !== 'jar' && grey.complete && grey.naturalWidth;
    const pip = pipAt(squeak), middle = pip.x + W / 2, act = pose === 'jar' && jar ? jarAct(t - since, still) : null;
    const mend = !still && mending?.ms < MEND.done && mending, shaking = mend && mend.ms < MEND.shake, turn = mend && !shaking ? Math.cos((mend.ms - MEND.shake) / (MEND.done - MEND.shake) * Math.PI * 4) : 1;
    if (impostor) { ctx.drawImage(sheet, ...ARM, middle + 24, height - 104, 88, 104); at(FOOLED, drawSqueak, { pose, since, tag: 'PIP' }); } else {
    ctx.save();
    // Turning is his picture getting narrower about its middle, and never quite nothing.
    if (shaking) ctx.translate(Math.floor(mend.ms / 55) % 2 ? 5 : -5, 0); else if (turn !== 1) { ctx.translate(middle, 0); ctx.scale(Math.sign(turn) * Math.max(Math.abs(turn), .08), 1); ctx.translate(-middle, 0); }
    at(pip, drawPip, { pose: shaking ? 'failed' : mend ? 'passed' : pose === 'jar' && !act ? 'watch' : pose, since, tag: pose === 'show' ? '' : tag, act: mend ? null : act, fur: wornSheet(shaking ? mend.worn : mend ? 0 : worn), hat: day });
    ctx.restore(); }
    // Loose hairs: one now and then, or a cloud of them when he shakes.
    const hairs = still || impostor ? 0 : shaking ? 26 : mend ? 0 : [0, 0, 3, 7][worn];
    for (let i = 0; i < hairs; i++) {
      const age = (t / (shaking ? 7 : 42) + i * 47) % 150, x = middle - 62 + i * 53 % 124 + Math.sin(age / 11 + i) * 7 * (shaking ? 2 : 1), y = pip.y + 34 + age;
      ctx.fillStyle = i % 3 ? '#ec9747' : '#c9642b'; ctx.globalAlpha = Math.min(1, (150 - age) / 40); ctx.fillRect(Math.round(x), Math.round(y), 1, 3); ctx.fillRect(Math.round(x) + (i % 2 ? 1 : -1), Math.round(y) + 3, 1, 2); ctx.globalAlpha = 1;
    }
    // His paws are twice as large when they are close, like whatever is between them.
    const hold = (left, right, y) => { ctx.drawImage(sheet, ...HOLD[0], Math.round(left) - 52, Math.round(y), 72, 80); ctx.drawImage(sheet, ...HOLD[1], Math.round(right) - 20, Math.round(y), 72, 80); };
    if (jar) {
      const near = { x: middle, y: height + 4, size: 2.7 }, back = { x: middle + 119, y: height - 2, size: 1.1 };
      const place = !act ? jarAtRest : act.stage === 'point' ? back : act.stage === 'back' ? between2(near, back, act.part) : between2(jarAtRest, near, act.part);
      drawJar(ctx, place, jar.fill);
      if (act?.stage === 'near' && act.part > .8) hold(place.x - 57, place.x + 57, 192);
    }
    if (pose === 'show' && offer) {
      const wide = offer.picture.width * 2, tall = offer.picture.height * 2, top = height - 8 - tall + (still ? 0 : Math.round(Math.sin(t / 500) * 1.4));
      ctx.drawImage(offer.picture, Math.round(middle - wide / 2), top, wide, tall); hold(middle - wide / 2 - 14, middle + wide / 2 + 14, height - 50);
    }
    // The light of the screen, which flickers a little.
    const light = ctx.createRadialGradient(width / 2, height + 30, 10, width / 2, height + 30, width * .6), strength = .09 + night * .11 + Math.sin(t / 700) * .015;
    light.addColorStop(0, `rgba(150,200,235,${strength})`); light.addColorStop(1, 'rgba(150,200,235,0)');
    ctx.fillStyle = light; ctx.fillRect(0, 0, width, height);
  }
  /** What is at a point in the picture, apart from Pip: 'jar', 'diary', 'news', or one of the things. */
  function whatIsAt(x, y, things, jar, { prop, diary } = {}) {
    const inside = at => x >= at.x && x < at.x + at.width && y >= at.y && y < at.y + at.height, { BOOK, propBox } = window.pipSeasons;
    if (diary && inside(BOOK)) return 'diary';
    if (prop && inside(propBox(prop))) return 'news';
    if (jar && Math.abs(x - jarAtRest.x) < JAR.width / 2 && y > jarAtRest.y - JAR.height) return 'jar';
    return things.find(thing => inside(thingBox(thing)));
  }
  window.pipWebcam = { draw, drawThing, write, MEND, whatIsAt, pipAt, tagName, textWidth, TAG_ROOM, SCENE, PLACES };
})();
