// Pip, and Squeak when he is helping, as the webcam on top of the monitor sees them. Built by docs/art/make-webcam.py: 256x160 cells, four to a row, each part at its own place in the picture.
(() => {
  const W = 256, H = 160, PAWS_UP = 13;
  // With two cats the picture is larger, which makes them smaller on the page, as if the camera had moved back. Pip and Squeak are at these places in it.
  const WIDE = { width: 368, height: 230, pip: { x: -41, y: 70 }, squeak: { x: 138, y: 70 } };
  const cell = { room: 0, body: 1, head: 2, leftEar: 3, rightEar: 4, tiltLeft: 5, tiltRight: 6, eyes: 7, lids: 8, paws: 9, book: 10, mug: 11, asleep: 12, wave: 13, wave2: 14, cheer: 15, sorry: 16 };
  const whole = { asleep: ['asleep'], wave: ['wave', 'wave2'], passed: ['cheer'], failed: ['sorry'] };
  const sheet = new Image(); sheet.src = 'webcam.png';
  const between = (low, high) => low + Math.random() * (high - low);
  /** The sheet with blue-grey fur for ginger. Pink, cream and dark lines stay close to what they were. */
  function greyFur() {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d'); canvas.width = W * 4; canvas.height = H * 5;
    ctx.drawImage(sheet, 0, 0);
    const picture = ctx.getImageData(0, 0, canvas.width, canvas.height), { data } = picture;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = data.subarray(i, i + 3), light = (r * .3 + g * .59 + b * .11) / 255;
      const much = g - b > r * .1 ? Math.min(1, Math.max(0, ((r - b) / r - .22) / .2)) : r < 110 ? .7 : 0;
      [.84 * light * 255 - 2, .93 * light * 255 + 3, 1.02 * light * 255 + 14].forEach((grey, part) => { data[i + part] += (grey - data[i + part]) * much; });
    }
    ctx.putImageData(picture, 0, 0); return canvas;
  }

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
  function drawCollar(ctx, colours, dx, dy, from, to, hides) {
    for (let x = from; x <= to; x++) {
      const across = (x - 128) / 52, chin = Math.round(140 - across ** 2 * 9), top = Math.round(140 - across ** 2 * 9 - across ** 6 * 7);
      colours.forEach((colour, row) => {
        if (hides && (top + row < chin || hides(x, top + row))) return;
        ctx.fillStyle = colour; ctx.fillRect(x + dx, top + row + dy, 1, 1);
      });
    }
  }
  function drawTag(ctx, dx, dy, name) {
    if (!name) return;
    const width = textWidth(name) + 6, left = 128 - Math.floor(width / 2) + dx, top = 146 + dy;
    const box = (colour, x, y, w, h) => { ctx.fillStyle = colour; ctx.fillRect(x, y, w, h); };
    box('#4a2a17', 126 + dx, top - 3, 5, 4); box('#f2d27c', 127 + dx, top - 2, 3, 3);
    box('#4a2a17', left + 1, top, width - 2, 12); box('#4a2a17', left, top + 1, width, 10);
    box('#e6b84f', left + 1, top + 1, width - 2, 10); box('#f9e09a', left + 2, top + 1, width - 4, 1); box('#b9852f', left + 2, top + 10, width - 4, 1);
    let x = left + 3; ctx.fillStyle = '#3a1d10';
    for (const letter of name) {
      const [size, ...rows] = letters[letter];
      rows.forEach((row, y) => { for (let i = 0; i < size; i++) if (parseInt(row, 32) >> (size - 1 - i) & 1) ctx.fillRect(x + i, top + 2 + y, 1, 1); });
      x += Number(size) + 1;
    }
  }

  /** One cat. Each has his own glances, blinks and paws. `fur` gives the sheet he is drawn from. */
  function makeCat(fur, collar) {
    const gaze = { x: 0, y: 0, along: 0, tilt: 0, from: 0, until: 0 };
    let blinkAt = between(1000, 3000), twitchAt = between(3000, 6000), ear = 'leftEar', paw = { side: 0, start: 0, end: 0, lift: 0 };
    /** Where he looks, in pixels from straight ahead. The camera is above his screen, so mostly a little down. */
    function look(t, pose) {
      if (pose === 'read') {
        // Along a line, quickly back, and down to the next.
        const line = t % 1700;
        return { x: Math.round(line < 1500 ? line / 1500 * 6 - 3 : 3 - (line - 1500) / 200 * 6), y: 3, tilt: 0 };
      }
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
    return (ctx, t, { pose, since, tag }) => {
      const from = fur();
      const part = (name, x = 0, y = 0, left = 0, width = W) => ctx.drawImage(from, cell[name] % 4 * W + left, Math.floor(cell[name] / 4) * H, width, H, x + left, y, width, H);
      // Each side of the face on its own, for tilts and paws.
      const sides = (name, x, left, right) => { part(name, x, left, 0, W / 2); part(name, x, right, W / 2, W / 2); };
      const breath = t % 3600 < 1700 ? 0 : 1, poses = whole[pose];
      if (poses) {
        const waving = pose === 'wave' && t % 3400 < 1500 && Math.floor(t / 190) % 2, bounce = pose === 'passed' && t - since < 3000 ? Math.floor(t / 170) % 2 * 3 : breath;
        const y = pose === 'wave' ? 0 : bounce;
        part(poses[waving ? 1 : 0], 0, y);
        // His raised arm is in front of it when he waves, and both paws when he is sorry.
        if (pose !== 'asleep') drawCollar(ctx, collar, 0, y, 76, pose === 'wave' ? 162 : 180, (x, row) => pose === 'failed' && row > 135.5 + Math.max(0, Math.abs(x - 128.5) - 27) * .6);
        if (pose === 'wave' || pose === 'passed') drawTag(ctx, 0, y, tag);
        if (pose === 'asleep') {
          ctx.font = '9px monospace';
          for (let i = 0; i < 3; i++) { const rise = (t / 45 + i * 22) % 66; ctx.fillStyle = `rgba(244,229,200,${(1 - rise / 66) * .9})`; ctx.fillText('z', Math.round(205 + rise / 4 + Math.sin(rise / 9) * 3), Math.round(78 - rise)); }
        }
      } else {
        const { x, y, tilt } = look(t, pose), busy = pose === 'work';
        const sip = pose === 'tea' && (t - since) % 9000 > 6500 && (t - since) % 9000 < 8300 ? 5 : 0;
        const headX = Math.round(x / 3), headY = breath + (busy && t < paw.end && paw.lift > 4 ? 1 : 0);
        part('body'); drawCollar(ctx, collar, headX, headY, 74, 182); drawTag(ctx, headX, headY, tag);
        part(tilt ? tilt > 0 ? 'tiltRight' : 'tiltLeft' : twitching(t) ? ear : 'head', headX, headY);
        // His eyes sit about 30 pixels either side of his nose, so a tilt raises one and lowers the other.
        const shut = blinking(t) || sip, name = shut ? 'lids' : 'eyes', eyesX = headX + tilt * 2 + (shut ? 0 : x), eyesY = headY + (shut ? 0 : y);
        sides(name, eyesX, eyesY - tilt * 2, eyesY + tilt * 2);
        if (busy) {
          if (t > paw.end) { const wait = Math.random() < .12 ? between(500, 1400) : between(20, 90); paw = { side: 1 - paw.side, start: t + wait, end: t + wait + between(110, 190), lift: Math.round(between(3, 6)) }; }
          const up = t > paw.start && t < paw.end ? paw.lift : 0;
          sides('paws', 0, PAWS_UP - (paw.side ? 0 : up), PAWS_UP - (paw.side ? up : 0));
        }
        if (pose === 'read') part('book', 0, breath);
        if (pose === 'tea') {
          part('mug', 0, PAWS_UP - sip);
          for (let i = 0; i < 3; i++) { const rise = (t / 60 + i * 9) % 27; ctx.fillStyle = `rgba(244,229,200,${(1 - rise / 27) * .45})`; ctx.fillRect(Math.round(118 + i * 9 + Math.sin(rise / 4 + i) * 2), Math.round(116 - sip - rise), 2, 4); }
        }
      }
    };
  }
  let grey;
  const drawPip = makeCat(() => sheet, ['#2b7479', '#2b7479', '#2b7479', '#3f9a9a', '#3f9a9a', '#17393f']);
  const drawSqueak = makeCat(() => grey ||= greyFur(), ['#a8762a', '#a8762a', '#a8762a', '#d9a441', '#d9a441', '#54370f']);

  /** With `squeak` the picture is WIDE. His `rise` goes from 0, below the edge, to 1, in his place. */
  function draw(ctx, t, { pose, since, night, tag, squeak }) {
    const [width, height] = squeak ? [WIDE.width, WIDE.height] : [W, H];
    ctx.fillStyle = night ? '#263443' : '#8fabb0'; ctx.fillRect(0, 0, width, height);
    if (!sheet.complete || !sheet.naturalWidth) return;
    ctx.fillStyle = night ? '#73909988' : '#dfe9e2aa';
    for (let i = 0; i < 26; i++) ctx.fillRect(i * 37 % (squeak ? 150 : 100), (i * 53 + t * .045) % 140, 1, 4);
    if (squeak) ctx.drawImage(sheet, W, H * 4, width, height, 0, 0, width, height); else ctx.drawImage(sheet, 0, 0, W, H, 0, 0, W, H);
    ctx.fillStyle = night ? '#14122a40' : '#ffe2ad16'; ctx.fillRect(0, 0, width, height);

    const at = ({ x, y }, cat, state) => { ctx.save(); ctx.translate(x, y); cat(ctx, t, state); ctx.restore(); };
    if (squeak) {
      at({ x: WIDE.squeak.x, y: WIDE.squeak.y + Math.round((1 - squeak.rise) ** 2 * H) }, drawSqueak, squeak);
      at(WIDE.pip, drawPip, { pose, since, tag });
    } else drawPip(ctx, t, { pose, since, tag });
    // The light of the screen, which flickers a little.
    const light = ctx.createRadialGradient(width / 2, height + 30, 10, width / 2, height + 30, width * .6), strength = (night ? .2 : .09) + Math.sin(t / 700) * .015;
    light.addColorStop(0, `rgba(150,200,235,${strength})`); light.addColorStop(1, 'rgba(150,200,235,0)');
    ctx.fillStyle = light; ctx.fillRect(0, 0, width, height);
  }
  window.pipWebcam = { draw, tagName, textWidth, TAG_ROOM, WIDE };
})();
