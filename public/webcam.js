// Pip as the webcam on top of his monitor sees him. Built by docs/art/make-webcam.py: 256x160 cells, four to a row, each part at its own place in the picture.
(() => {
  const W = 256, H = 160, PAWS_UP = 13;
  const cell = { room: 0, body: 1, head: 2, leftEar: 3, rightEar: 4, tiltLeft: 5, tiltRight: 6, eyes: 7, lids: 8, paws: 9, book: 10, mug: 11, asleep: 12, wave: 13, wave2: 14, cheer: 15, sorry: 16 };
  const whole = { asleep: ['asleep'], wave: ['wave', 'wave2'], passed: ['cheer'], failed: ['sorry'] };
  const sheet = new Image(); sheet.src = 'webcam.png';
  const between = (low, high) => low + Math.random() * (high - low);
  const gaze = { x: 0, y: 0, along: 0, tilt: 0, from: 0, until: 0 };
  let blinkAt = 2000, twitchAt = 4000, ear = 'leftEar', paw = { side: 0, start: 0, end: 0, lift: 0 };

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

  function draw(ctx, t, { pose, since, night }) {
    const part = (name, x = 0, y = 0, left = 0, width = W) => ctx.drawImage(sheet, cell[name] % 4 * W + left, Math.floor(cell[name] / 4) * H, width, H, x + left, y, width, H);
    // Each side of the face on its own, for tilts and paws.
    const sides = (name, x, left, right) => { part(name, x, left, 0, W / 2); part(name, x, right, W / 2, W / 2); };
    ctx.fillStyle = night ? '#263443' : '#8fabb0'; ctx.fillRect(0, 0, W, H);
    if (!sheet.complete || !sheet.naturalWidth) return;
    ctx.fillStyle = night ? '#73909988' : '#dfe9e2aa';
    for (let i = 0; i < 26; i++) ctx.fillRect(i * 37 % 100, (i * 53 + t * .045) % 140, 1, 4);
    part('room');
    ctx.fillStyle = night ? '#14122a40' : '#ffe2ad16'; ctx.fillRect(0, 0, W, H);

    const breath = t % 3600 < 1700 ? 0 : 1, poses = whole[pose];
    if (poses) {
      const waving = pose === 'wave' && t % 3400 < 1500 && Math.floor(t / 190) % 2, bounce = pose === 'passed' && t - since < 3000 ? Math.floor(t / 170) % 2 * 3 : breath;
      part(poses[waving ? 1 : 0], 0, pose === 'wave' ? 0 : bounce);
      if (pose === 'asleep') {
        ctx.font = '9px monospace';
        for (let i = 0; i < 3; i++) { const rise = (t / 45 + i * 22) % 66; ctx.fillStyle = `rgba(244,229,200,${(1 - rise / 66) * .9})`; ctx.fillText('z', Math.round(205 + rise / 4 + Math.sin(rise / 9) * 3), Math.round(78 - rise)); }
      }
    } else {
      const { x, y, tilt } = look(t, pose), busy = pose === 'work';
      const sip = pose === 'tea' && (t - since) % 9000 > 6500 && (t - since) % 9000 < 8300 ? 5 : 0;
      const headX = Math.round(x / 3), headY = breath + (busy && t < paw.end && paw.lift > 4 ? 1 : 0);
      part('body');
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
    // The light of his screen, which flickers a little.
    const light = ctx.createRadialGradient(W / 2, H + 30, 10, W / 2, H + 30, 150), strength = (night ? .2 : .09) + Math.sin(t / 700) * .015;
    light.addColorStop(0, `rgba(150,200,235,${strength})`); light.addColorStop(1, 'rgba(150,200,235,0)');
    ctx.fillStyle = light; ctx.fillRect(0, 0, W, H);
  }
  window.pipWebcam = { draw };
})();
