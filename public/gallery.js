// The gallery beside Pip's webcam: shelves of everything made together, the scrap box, and Pip looking up at them. Also how hard a chat has been on him.
(() => {
  const COLUMNS = 7, SHELVES = [64, 118, 172], PER_WALL = COLUMNS * SHELVES.length, HEAP = 18, FLOOR = 196, PIP = { x: 52, y: 260 };
  const wallsFor = count => Math.max(1, Math.ceil(count / PER_WALL));
  /** Where the middle of a thing's foot goes on its wall, in the picture's pixels. */
  const shelfSpot = index => ({ x: 57 + index % COLUMNS * 53, y: SHELVES[Math.floor(index / COLUMNS) % SHELVES.length] });
  const heapSpot = index => ({ x: 122 + index % 6 * 47 + index * 7 % 11 - 5, y: 256 - Math.floor(index / 6) * 43 + index * 5 % 9 - 4 });
  const BOX = { x: 338, y: 210, width: 78, height: 52 };
  /** What can be seen and clicked, each with the corner of its picture. Tipping the box covers the shelves. */
  function layout({ shelf, scrap }, wall, tipped) {
    // shortcut: the box tips out the newest 18, add a second heap if anyone scraps more.
    const shown = tipped ? scrap.slice(0, HEAP) : shelf.slice(wall * PER_WALL, (wall + 1) * PER_WALL), spot = tipped ? heapSpot : shelfSpot;
    return shown.map((thing, index) => { const { x, y } = spot(index), { width, height } = thing.picture; return { thing, x: Math.round(x - width / 2), y: y - height, width, height }; });
  }

  /** How hard a chat has been: failures in a row now, the most there were in a row, and all of them. Passing tests, a command that failed before and now works, or a reply that ends on one that works, clears the row. */
  function history(events) {
    let count = 0, worst = 0, failures = 0, worked = null; const failed = new Set(), clear = () => { count = 0; failed.clear(); }, fail = () => { failures++; worst = Math.max(worst, ++count); };
    for (const { type, text, data } of events) {
      if (type === 'error') { fail(); worked = false; }
      else if (type === 'activity' && text === 'passed') clear();
      else if (type === 'done') { if (worked && !text) clear(); worked = null; }
      else if (type === 'tool' && data.tool === 'run_command') {
        const code = /\nExit code: (\d+)$/.exec(`\n${data.result || ''}`.split('\n\nThe user\'s hook (')[0])?.[1], command = JSON.stringify(data.args.argv);
        // Searching and comparing end with 1 when there is nothing to report.
        if (code === undefined || (code === '1' && /^(.*\/)?(e?grep|rg|diff|cmp|test)$/.test(data.args.argv?.[0]))) continue;
        worked = code === '0';
        if (!worked) { fail(); failed.add(command); } else if (failed.has(command)) clear();
      }
    }
    return { count, worst, failures };
  }
  const strain = events => history(events).count;
  /** 0 is his usual self, 1 ruffled, 2 scruffy and 3 nearly bald. */
  const wornBy = count => count >= 10 ? 3 : count >= 6 ? 2 : count >= 3 ? 1 : 0;

  const backs = new Map();
  /** Pip from behind, sitting. Drawn here as there is no picture of it. His tail is a sprite of its own. */
  function backOf(worn) {
    if (backs.has(worn)) return backs.get(worn);
    const picture = document.createElement('canvas'), ctx = picture.getContext('2d'), W = picture.width = 42, H = picture.height = 50;
    const within = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
    const ear = (x, y) => { const along = x < 21 ? x : 41 - x; return y >= 2 && y < 16 && along >= (y < 4 ? 6 : 5) && along <= 9 + (y - 2) * .8; };
    const head = (x, y) => within(x, y, 20.5, 19, 17, 11.5), body = (x, y) => y < 49 && within(x, y, 20.5, 38, 13.5, 14);
    const solid = (x, y) => ear(x, y) || head(x, y) || body(x, y);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!solid(x, y)) { if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) { ctx.fillStyle = '#54241a'; ctx.fillRect(x, y, 1, 1); } continue; }
      const aside = Math.abs(x - 20.5), onHead = head(x, y), inEar = !onHead && !body(x, y), bald = worn === 3 && within(x, y, 20.5, 12, 9, 5) || worn > 1 && within(x, y, 27, 20, 3, 2);
      const stripe = onHead ? y < 17 && (aside < 1.6 || (aside > 4.5 && aside < 7)) : body(x, y) && y > 29 && (y - Math.round(aside * .25)) % 6 < 2 && aside < 9;
      ctx.fillStyle = bald ? '#f0b8a0' : inEar ? '#dd7c36' : stripe ? '#d6702f' : !onHead && y < 31 && aside < 12 ? '#d98440' : x < 17 && y < (onHead ? 17 : 40) ? '#f5ae60' : x > 29 ? '#e08a40' : '#ee9a4a';
      ctx.fillRect(x, y, 1, 1);
    }
    backs.set(worn, picture); return picture;
  }

  /** One wall, in the webcam's 432 by 270. `talking` turns him round, and `sprites` is his sheet for the workshop. */
  function draw(ctx, t, { items, wall, tipped, hovered, night = 0, sprites, talking, worn, still, day }) {
    const box = (x, y, w, h, colour) => { ctx.fillStyle = colour; ctx.fillRect(Math.round(x), Math.round(y), w, h); }, { width, height } = window.pipWebcam.SCENE;
    box(0, 0, width, FLOOR, '#4b2d35'); for (let x = 0; x < width; x += 36) box(x, 0, 1, FLOOR, '#54343b');
    box(0, 0, width, 7, '#33202a'); box(0, 7, width, 1, '#6b4439');
    box(0, FLOOR, width, height - FLOOR, '#5a3a2f'); box(0, FLOOR - 6, width, 6, '#37222a'); box(0, FLOOR - 6, width, 1, '#7a5142');
    for (let row = 0; row < 5; row++) { const y = FLOOR + 3 + row * 16; box(0, y, width, 1, '#6d4838'); for (let x = row % 2 ? 50 : 120; x < width; x += 140) box(x, y, 1, 16, '#6d4838'); }
    box(14, 224, 250, 42, '#6f4038'); box(18, 227, 242, 36, '#87554a'); box(22, 230, 234, 30, '#7a4a42');
    for (const y of SHELVES) { box(14, y + 6, width - 28, 4, '#2c1b22'); box(12, y, width - 24, 6, '#7c4f38'); box(12, y, width - 24, 1, '#a87350'); for (const x of [26, 214, 402]) box(x, y + 6, 4, 7, '#5d3a2c'); }
    // Fairy lights along the top.
    for (let i = 0; i < 12; i++) { const x = 20 + i * 36, y = 14 + [0, 3, 4, 3][i % 4]; box(x, y, 3, 4, window.pipSeasons.mix('#d8b878', '#ffd98a', night)); if (night > 0) { ctx.globalAlpha = night; const shine = ctx.createRadialGradient(x + 1, y + 2, 1, x + 1, y + 2, 20); shine.addColorStop(0, '#ffcf7a44'); shine.addColorStop(1, '#ffcf7a00'); ctx.fillStyle = shine; ctx.fillRect(x - 20, y - 18, 42, 42); ctx.globalAlpha = 1; } }
    const show = ({ thing, x, y, width: wide, height: tall }) => {
      if (night > 0 && thing.glow && !thing.scrapped) { ctx.globalAlpha = night; const cx = x + wide / 2, cy = y + tall / 2, shine = ctx.createRadialGradient(cx, cy, 5, cx, cy, 34); shine.addColorStop(0, `${thing.glow}88`); shine.addColorStop(1, `${thing.glow}00`); ctx.fillStyle = shine; ctx.fillRect(cx - 34, cy - 34, 68, 68); ctx.globalAlpha = 1; }
      const lift = hovered === thing.id ? 3 : 0;
      box(x + 2, y + tall, wide - 4, 1, '#1d121766'); ctx.save();
      if (thing.scrapped && !lift) ctx.filter = 'grayscale(.55) brightness(.85)';
      ctx.drawImage(thing.picture, x, y - lift); ctx.restore();
    };
    for (const each of layout(items, wall, false)) show(each);
    box(0, 0, width, height, window.pipSeasons.mix('#ffe2ad12', '#14122a33', night));
    if (tipped) box(0, 0, width, height, '#120d14a6');
    drawBox(ctx, box, items.scrap, tipped);
    if (tipped) for (const each of layout(items, wall, true)) show(each);

    const beat = still ? 0 : [0, 0, 0, 1, 0, 2, 0, 1][Math.floor(t / 320) % 8], left = PIP.x - 36, top = PIP.y - 58;
    if (!sprites.complete || !sprites.naturalWidth) return;
    box(PIP.x - 18, PIP.y - 2, 36, 3, '#1d121777'); ctx.drawImage(sprites, beat * 72, 13 * 60, 72, 60, left, top, 72, 60);
    if (talking) ctx.drawImage(sprites, 0, 7 * 60, 72, 60, left, top, 72, 60); else ctx.drawImage(backOf(worn), PIP.x - 21, PIP.y - 49);
    window.pipSeasons.drawHat(ctx, day, PIP.x, PIP.y - 43, .42);
  }
  /** An old cardboard box, upright with a few things poking out, or on its side. */
  function drawBox(ctx, box, scrap, tipped) {
    const { x, y, width, height } = BOX;
    if (tipped) { const left = x + 30, top = y + 4; box(left - 1, top - 1, 50, 50, '#3a2417'); box(left, top, 48, 48, '#a97a4c'); box(left, top, 16, 48, '#4f321f'); box(left + 16, top, 32, 2, '#c9975f'); box(left - 12, top + 2, 12, 3, '#b98852'); box(left - 14, top + 44, 14, 3, '#8b6039'); return; }
    box(x + 4, y + height, width - 4, 2, '#1d121777'); box(x + 5, y + 12, width - 10, 8, '#4f321f');
    scrap.slice(0, 3).forEach(({ picture }, index) => { ctx.save(); ctx.beginPath(); ctx.rect(x, 0, width, y + 18); ctx.clip(); ctx.filter = 'grayscale(.55) brightness(.85)'; ctx.drawImage(picture, x + 9 + index * 20, y + 17 - Math.min(picture.height, 15 + index % 2 * 4)); ctx.restore(); });
    box(x + 3, y + 17, width - 6, height - 17, '#3a2417'); box(x + 4, y + 18, width - 8, height - 19, '#a97a4c'); box(x + 4, y + 18, width - 8, 2, '#c9975f'); box(x + width - 14, y + 20, 10, height - 21, '#966a40');
    box(x - 3, y + 14, 12, 4, '#b98852'); box(x + width - 9, y + 13, 12, 4, '#8b6039'); box(x + 9, y + 40, 9, 1, '#80582f'); box(x + 54, y + 27, 6, 1, '#80582f');
    window.pipWebcam.write(ctx, 'SCRAP', x + 24, y + 29, '#4a2f1b');
  }
  window.pipGallery = { PER_WALL, BOX, wallsFor, layout, history, strain, wornBy, draw };
})();
