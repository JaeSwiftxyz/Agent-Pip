
(() => {
  const canvas = document.querySelector('#room');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  // Constrained short-height layouts should show art, not canvas-background side bars.
  canvas.style.objectFit = 'fill';
  const $ = s => document.querySelector(s);
  let action = 'idle', time = 'night', started = performance.now(), targetX = 210, toastTimer;
  const actor = {x:246, y:242, facing:1, walking:false, path:[], arrived:true, jump:null};
  const C = {wall:'#3b3037',wall2:'#41343a',floor:'#493832',floorLine:'#5a4034',wood:'#76513d',woodHi:'#93694a',woodDark:'#51382f',ink:'#27242e',cream:'#efd0a0',fox:'#cc8059',foxHi:'#e7a06b',foxDark:'#94523f',cream2:'#f2dbb2',green:'#72895c',greenHi:'#9dae72',blue:'#73909a',red:'#b76d60',gold:'#d9ab64'};
  const p = (x,y,w,h,c) => {ctx.fillStyle=c;ctx.fillRect(Math.round(x),Math.round(y),w,h)};
  const text = (str,x,y,c='#efd0a0',size=6) => {ctx.fillStyle=c;ctx.font=`${size}px monospace`;ctx.fillText(str,x,y)};
  const line = (x,y,w,h,c) => p(x,y,w,h,c);
  function rect(x,y,w,h,fill,stroke){p(x,y,w,h,fill);if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.strokeRect(x+.5,y+.5,w-1,h-1)}}
  function glow(x,y,r,color){const g=ctx.createRadialGradient(x,y,1,x,y,r);g.addColorStop(0,color);g.addColorStop(1,'transparent');ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2)}
  function plant(x,y,s=1){p(x,y+14*s,15*s,11*s,C.red);p(x+2*s,y+24*s,11*s,3*s,'#8b5149');p(x+7*s,y,2*s,15*s,C.green);p(x+2*s,y+3*s,6*s,4*s,C.green);p(x+8*s,y+6*s,6*s,4*s,C.greenHi);p(x+4*s,y-2*s,4*s,5*s,C.greenHi);p(x+1*s,y+9*s,7*s,3*s,'#5b754e')}
  function mug(x,y){p(x,y,8,7,C.cream);p(x+8,y+2,3,4,C.cream);p(x+9,y+3,1,2,C.wall);p(x+1,y+1,6,2,'#86563c');p(x+2,y+8,5,1,C.woodDark)}
  function book(x,y,w,h,c){p(x,y,w,h,c);p(x+1,y+2,w-2,1,C.cream);p(x+1,y+h-3,w-2,1,'#49323a')}
  function drawRoom(t){
    const W=canvas.width;
    ctx.clearRect(0,0,W,300);p(0,0,W,205,C.wall);p(0,0,W,12,'#29242f');p(0,204,W,96,C.floor);
    // Continue the original plank pattern through the old 480px edge, without restarting it.
    for(let y=213;y<300;y+=17){p(0,y,W,2,C.floorLine);for(let x=(y%34?30:110);x<W;x+=145)p(x,y-8,2,8,C.floorLine)}
    // Matching wall boards and skirting tie the whole 720px room together.
    for(let x=0;x<W;x+=48)p(x,12,1,193,'#42343b');
    p(0,196,W,8,'#2e2931');p(0,196,W,2,'#6a4b3e');
    // rainy window
    rect(37,29,118,104,'#292d3d','#83614e');p(43,35,106,92,time==='night'?'#263443':'#78939a');p(96,33,4,96,C.wood);p(41,78,110,4,C.wood);p(33,24,126,5,C.woodDark);p(30,27,6,109,C.wood);p(155,27,6,109,C.wood);p(33,132,129,6,C.woodHi);
    if(time==='night'){p(126,45,9,9,'#d8c497');p(129,44,7,7,'#d8c497');p(123,45,4,4,'#263443')}else{p(123,44,11,11,'#e9c37e')}
    p(49,50,2,2,'#9da7a6');p(73,43,1,1,'#bbc0b0');p(111,61,1,1,'#bbc0b0');p(139,73,2,1,'#bbc0b0');
    for(let i=0;i<22;i++){const x=45+(i*29%101), y=36+((i*17+t*.025)%87);p(x,y,1,4,'#73909988')}
    p(31,34,5,91,'#694e50');p(26,34,5,99,'#805957');p(157,34,5,91,'#694e50');p(162,34,5,99,'#805957');
    // shelves and books
    p(197,32,100,6,C.woodDark);p(197,36,100,3,C.woodHi);p(197,85,100,6,C.woodDark);p(197,88,100,3,C.woodHi);p(194,29,4,65,C.woodDark);p(295,29,4,65,C.woodDark);
    const cols=['#a56856','#758362','#a38a62','#637d83','#b07a59','#786375','#9a7764'];for(let i=0;i<9;i++)book(204+i*9,52-(i%3)*3,6,31+(i%3)*3,cols[i%7]);for(let i=0;i<7;i++)book(205+i*10,68-(i%2)*2,7,17+(i%2)*2,cols[(i+3)%7]);p(272,66,15,3,'#9c765b');p(274,62,12,4,'#69817a');p(270,71,17,12,C.cream);p(273,74,3,3,C.ink);p(280,74,3,3,C.ink);
    // framed print and notes
    rect(327,32,48,58,'#725444','#b07d57');p(333,38,36,46,'#c19b73');p(338,65,26,15,'#6c7d64');p(340,56,10,10,'#79886a');p(352,48,8,18,'#7d8e6a');p(354,45,4,6,'#b7785c');p(332,37,37,2,'#d1ae81');
    p(400,41,24,29,'#d2b17c');p(403,45,16,2,'#9b765a');p(403,50,13,2,'#9b765a');p(403,55,16,2,'#9b765a');p(430,55,20,26,'#a98b73');p(433,59,12,2,'#6e635b');p(433,64,14,2,'#6e635b');
    // lamp glow behind furniture
    if(time==='night')glow(390,127,112,'#d99b4b28');else glow(95,78,150,'#e4d58d20');
    // workbench
    p(185,151,212,9,C.woodHi);p(180,158,220,7,C.woodDark);p(190,164,9,74,C.wood);p(379,164,9,74,C.wood);p(194,169,184,5,C.woodDark);p(211,163,1,65,'#9b6849');p(296,174,83,24,C.wood);p(299,177,77,18,C.woodDark);p(337,182,15,3,C.woodHi);
    // computer
    p(276,105,74,45,C.ink);p(280,109,66,35,'#475657');p(284,113,58,27,'#303f44');p(309,150,6,6,C.ink);p(295,155,36,3,C.ink);p(268,158,52,4,'#382e30');
    for(let i=0;i<5;i++)p(289,118+i*4,18+(i*13%30),1,i===3?'#b69463':'#7b9d8e');
    // lamp
    p(374,151,30,4,C.woodDark);p(387,111,4,42,C.gold);p(375,108,28,5,C.gold);p(380,101,18,9,'#d9aa66');p(376,108,26,4,'#e2b76f');p(384,113,12,3,'#f6d38a');if(time==='night')p(383,116,14,3,'#f5c46a');
    mug(240,143);plant(350,126,.65);
    // pegboard with tools
    p(410,113,49,50,'#65463b');for(let y=118;y<157;y+=7)for(let x=415;x<455;x+=8)p(x,y,1,1,'#8b6150');p(418,120,3,21,'#a68b6b');p(415,117,9,5,'#a0a19a');p(435,121,3,20,'#b69268');p(432,118,9,5,'#9b8d7d');p(447,125,3,17,'#b69268');
    // reading nook
    p(37,169,101,10,C.woodDark);p(42,151,91,24,'#68725b');p(45,143,84,14,'#778065');p(42,151,7,68,C.wood);p(129,151,7,68,C.wood);p(47,174,5,44,C.wood);p(125,174,5,44,C.wood);p(53,155,35,17,'#8f755d');p(91,155,34,17,'#7e6b58');p(53,153,35,2,'#ad8b68');
    // tea table and stove
    p(418,178,49,7,C.woodHi);p(423,185,5,46,C.wood);p(457,185,5,46,C.wood);p(425,153,35,26,'#5e5551');p(429,158,27,15,'#302e33');p(436,161,13,8,'#b9744c');p(438,163,9,5,'#dc9b5c');p(431,149,24,5,'#80716a');p(439,142,13,8,'#8b7e6b');p(441,139,9,3,'#c0a276');mug(405,170);
    // rug
    p(167,234,188,43,'#725047');p(174,239,174,33,'#a06c55');p(179,243,164,25,'#876252');for(let x=186;x<337;x+=16)p(x,252,8,8,'#b18160');p(167,238,3,35,'#b58b65');p(352,238,3,35,'#b58b65');
    // Right alcove: the same window architecture, aligned with the original rather than patched over it.
    rect(517,29,118,104,'#292d3d','#83614e');p(523,35,106,92,time==='night'?'#263443':'#78939a');p(576,33,4,96,C.wood);p(521,78,110,4,C.wood);p(513,24,126,5,C.woodDark);p(510,27,6,109,C.wood);p(635,27,6,109,C.wood);p(513,132,129,6,C.woodHi);
    if(time==='night'){p(606,45,9,9,'#d8c497');p(609,44,7,7,'#d8c497');p(603,45,4,4,'#263443')}else{p(603,44,11,11,'#e9c37e')}
    p(529,50,2,2,'#9da7a6');p(553,43,1,1,'#bbc0b0');p(591,61,1,1,'#bbc0b0');p(619,73,2,1,'#bbc0b0');
    for(let i=0;i<22;i++){const x=525+(i*29%101),y=36+((i*17+t*.025)%87);p(x,y,1,4,'#73909988')}
    p(511,34,5,91,'#694e50');p(506,34,5,99,'#805957');p(637,34,5,91,'#694e50');p(642,34,5,99,'#805957');
    // A low bookcase belongs to the new alcove; it no longer overlaps the original window or shelves.
    p(521,169,124,5,C.woodDark);p(521,173,124,3,C.woodHi);p(518,137,3,39,C.woodDark);p(643,137,3,39,C.woodDark);
    for(let i=0;i<7;i++)book(529+i*15,141-(i%3)*2,9,28+(i%3)*2,['#7e6c61','#61736a','#8d715d','#6d6779','#9a7a62','#607884','#8d6c63'][i]);
    plant(662,236,1.45);p(657,274,32,4,'#68473e');
    // foreground plant
    plant(20,230,1.7);p(11,268,42,4,'#68473e');
    // warm pools
    if(time==='night'){glow(393,148,87,'#e8ae5422');glow(311,150,60,'#81a39a0b')}
    // dust motes
    for(let i=0;i<14;i++){const x=(i*53+Math.sin(t/1700+i)*7)%(W-40)+20,y=105+(i*19%105);p(x,y,1,1,'#e0bb7344')}
  }
  function catHead(t,look='forward'){
    // Layered silhouette, individual ear furnishings and a small cream bib.
    p(-12,-8,25,14,C.foxDark);p(-11,-12,23,17,C.foxHi);p(-12,-5,25,10,C.foxHi);
    p(-11,-14,7,7,C.foxDark);p(6,-14,7,7,C.foxDark);p(-10,-17,4,7,C.fox);p(8,-17,4,7,C.fox);
    p(-9,-15,3,4,'#c5827a');p(9,-15,3,4,'#c5827a');p(-9,-16,1,2,C.cream2);p(9,-16,1,2,C.cream2);
    p(-8,0,8,5,C.cream2);p(2,0,8,5,C.cream2);p(-1,0,4,2,'#a85f61');p(0,2,2,2,C.ink);
    p(-5,-12,2,4,C.foxDark);p(-1,-13,2,5,C.foxDark);p(3,-12,2,4,C.foxDark);
    p(-11,-7,3,1,C.fox);p(9,-7,3,1,C.fox);p(-10,-3,2,1,'#e5ad77');p(9,-3,2,1,'#e5ad77');
    const blink=Math.floor(t/100)%47<2, eyeY=look==='down'?-4:-5;
    p(-7,eyeY,3,blink?1:3,C.ink);p(5,eyeY,3,blink?1:3,C.ink);
    if(!blink){p(-6,eyeY,1,1,'#f8ddae');p(6,eyeY,1,1,'#f8ddae')}
    p(-9,-1,2,1,'#d58c79');p(8,-1,2,1,'#d58c79');
    p(-16,0,6,1,C.cream2);p(-15,3,5,1,C.cream2);p(11,0,6,1,C.cream2);p(11,3,5,1,C.cream2);
  }
  function drawCat(x,y,t,mode){
    const walking=mode==='walk', jumping=mode==='jump', seated=['read','build','test'].includes(mode), frame=Math.floor(t/115)%4;
    const bob=walking?[0,-1,0,-1][frame]:0, flip=actor.facing;
    ctx.save();ctx.translate(Math.round(x),Math.round(y));ctx.scale(flip,1);
    p(-11,29,27,3,'#2d252a88');
    // Tail counterbalances the stride rather than moving with the whole sprite.
    const tail=Math.round(Math.sin(t/330)*2);
    p(-15,14,9,7,C.foxDark);p(-20,10+tail,7,8,C.fox);p(-23,4+tail,6,9,C.foxHi);p(-24,2+tail,5,5,C.foxHi);p(-21,7+tail,2,2,'#edb07a');
    ctx.translate(0,bob);
    p(-9,11,19,14,C.fox);p(-8,20,17,7,C.foxDark);p(-5,13,11,11,C.cream2);p(-3,14,7,3,'#f6e3bd');
    if(walking){
      // Alternating diagonal legs, always with one grounded paw.
      const a=[0,2,0,-2][frame],b=[0,-2,0,2][frame];
      p(-8+a,23,5,5,C.foxDark);p(5+b,23,5,5,C.foxDark);
      p(-9+a,27,7,3,C.cream2);p(4+b,27,7,3,C.cream2);
      p(-8,13,4,9,C.foxHi);p(7,13,4,9,C.foxHi);
    }else if(jumping){
      p(-10,20,7,8,C.foxDark);p(5,20,7,8,C.foxDark);p(-11,26,9,3,C.cream2);p(5,26,9,3,C.cream2);
      p(7,13,8,4,C.foxHi);p(13,12,4,4,C.cream2);
    }else if(seated){
      p(-9,21,8,6,C.foxDark);p(5,21,8,6,C.foxDark);p(-9,26,9,3,C.cream2);p(5,26,9,3,C.cream2);
    }else{
      p(-8,24,6,5,C.foxDark);p(5,24,6,5,C.foxDark);p(-9,27,8,3,C.cream2);p(5,27,8,3,C.cream2);
      p(7,13,5,9,C.foxHi);
    }
    catHead(t,mode==='read'?'down':'forward');
    if(mode==='read'){
      const page=Math.floor(t/1800)%4===0?1:0;
      p(5,14,7,4,C.foxHi);p(11,13,5,4,C.cream2);
      p(10,8,17,12,C.foxDark);p(11,7,8,11,C.red);p(19,7,8,11,'#a95f50');
      p(12,8,6,9,C.cream);p(20,8,6,9,'#ead0a8');p(18,7,2,12,C.woodHi);
      p(13,10,4,1,'#9b7c61');p(13,12,4,1,'#9b7c61');p(21,10,4,1,'#9b7c61');p(21,12,3,1,'#9b7c61');
      if(page)p(21,7,4,2,'#fff0cb');
    }else if(mode==='build'){
      // Separate shoulder, elbow and paw: the hammer pivots at the desk.
      const hit=Math.floor(t/260)%3===0;
      p(6,13,7,4,C.foxHi);p(11,11,4,6,C.cream2);
      if(hit){p(13,8,3,8,C.woodHi);p(11,5,10,5,'#b6aa94');p(12,6,8,2,'#d0c2a7')}
      else{p(13,4,3,11,C.woodHi);p(11,1,10,5,'#b6aa94');p(12,2,8,2,'#d0c2a7')}
      p(15,19,7,2,'#bd9365');p(17,17,2,2,'#dfbd85');
    }else if(mode==='test'){
      const tap=Math.floor(t/160)%2;
      p(6,14,9,3,C.foxHi);p(13,15+tap,4,3,C.cream2);p(17,17,7,2,'#8c7967');
      p(18,16,1,1,'#d2b789');p(20,16,1,1,'#d2b789');p(22,16,1,1,'#d2b789');
    }else if(mode==='tea'){
      const sip=Math.floor(t/1500)%5===0;
      p(7,14,7,4,C.foxHi);p(12,11,4,5,C.cream2);mug(13,sip?4:8);
    }
    ctx.restore();
  }
  function walkTo(destination){
    const spots={idle:{x:246,y:239},read:{x:103,y:172},build:{x:251,y:128},test:{x:283,y:128},tea:{x:408,y:158}};
    const spot=spots[destination], dx=spot.x-actor.x;
    actor.facing=dx<0?-1:1;actor.path=[];actor.arrived=false;
    actor.jump=null;
    if((destination==='build'||destination==='test')&&actor.y>170){
      // Walk to the front of the desk, then take off from the floor.
      actor.path.push({x:spot.x,y:188});
      if(actor.y===188)actor.path.shift();
      actor.path.push({x:spot.x,y:spot.y,jump:true});
    }else{
      if(Math.abs(dx)>4)actor.path.push({x:spot.x,y:actor.y});
      if(Math.abs(actor.y-spot.y)>4)actor.path.push({x:spot.x,y:spot.y,jump:destination==='build'||destination==='test'});
    }
    if(!actor.path.length)actor.arrived=true;
    $('#speech').textContent=Math.abs(dx)>4||Math.abs(actor.y-spot.y)>4?'On my way…':states[destination].speech;
  }
  let previousFrame=0;
  function draw(t){
    const dt=Math.min((t-previousFrame)/1000,.04);previousFrame=t;
    if(actor.jump){
      actor.jump.elapsed+=dt;const j=actor.jump,progress=Math.min(j.elapsed/.65,1);
      actor.y=j.startY-(j.startY-j.endY)*progress-Math.sin(progress*Math.PI)*26;
      if(progress===1){actor.jump=null;actor.arrived=true;$('#speech').textContent=states[action].speech}
    }else if(actor.path.length){
      const dest=actor.path[0],dx=dest.x-actor.x,dy=dest.y-actor.y,dist=Math.hypot(dx,dy),step=76*dt;
      if(dest.jump){actor.jump={startY:actor.y,endY:dest.y,elapsed:0};actor.path.shift()}
      else if(dist<=step){actor.x=dest.x;actor.y=dest.y;actor.path.shift()}
      else{actor.x+=dx/dist*step;actor.y+=dy/dist*step}
      if(!actor.path.length&&!actor.jump){actor.arrived=true;actor.facing=action==='read'?-1:1;$('#speech').textContent=states[action].speech}
      actor.walking=true;
    }else actor.walking=false;
    drawRoom(t);
    if((action==='build'||action==='test')&&actor.arrived){
      // The stool and desk apron occlude his feet: he is seated behind the desk.
      p(actor.x-13,156,27,4,'#5d4034');p(actor.x-10,160,3,14,'#563b31');p(actor.x+8,160,3,14,'#563b31');
      p(185,151,212,8,C.woodHi);p(180,158,220,7,C.woodDark);p(211,159,1,5,'#9b6849');
    }
    if(action==='idle'&&actor.arrived){
      p(167,234,188,43,'#725047');p(174,239,174,33,'#a06c55');p(179,243,164,25,'#876252');
      for(let x=186;x<337;x+=16)p(x,252,8,8,'#b18160');p(167,238,3,35,'#b58b65');p(352,238,3,35,'#b58b65');
      const x=actor.x,y=actor.y,breath=Math.round(Math.sin(t/800));
      p(x-16,y+30,33,3,'#3e302f88');p(x-15,y+19,30,11+breath,C.foxDark);
      p(x-13,y+14+breath,25,13,C.fox);p(x-10,y+11+breath,18,15,C.foxHi);
      // Forepaws tucked under the chin; tail wrapped around the sleeping body.
      p(x-12,y+23,22,5,C.cream2);p(x-15,y+20,5,7,C.fox);p(x-18,y+14,6,9,C.foxHi);
      p(x+2,y+14,15,11,C.foxHi);p(x+3,y+9,5,8,C.fox);p(x+12,y+9,5,8,C.fox);
      p(x+4,y+11,3,4,'#b87470');p(x+13,y+11,3,4,'#b87470');
      p(x+6,y+18,3,1,C.ink);p(x+13,y+18,3,1,C.ink);p(x+11,y+20,2,2,'#8f5552');
      p(x+5,y+22,5,2,C.cream2);p(x+13,y+22,5,2,C.cream2);p(x+1,y+23,4,2,C.foxDark);
      text('z',x+25,y+12-Math.round((t/80)%7),'#d5b795',6);text('z',x+30,y+5-Math.round((t/100)%6),'#b99f88',5);
    }else drawCat(actor.x,actor.y,t,actor.jump?'jump':actor.walking?'walk':action);
    if(action==='tea'&&actor.arrived){const rise=(t/40)%13;p(430,130-rise,2,4,'#d7c6a077');p(434,124-rise,2,4,'#d7c6a055')}
    if(action==='build'&&actor.arrived&&Math.floor(t/260)%3===0){p(269,150,2,2,C.gold);p(273,153,1,1,C.gold);p(266,153,1,1,'#efd39a')}
    requestAnimationFrame(draw)
  }
  const states={
    idle:{label:'asleep on the rug',speech:'Zzz…',working:'Having a little nap',reply:'Nothing to do right now. Pip is curled up on the rug until you need him.'},
    read:{label:'reading project files',speech:'Let’s see what we’ve got…',working:'Reading the project',reply:'Pip pads over to the reading nook, opens a project file and gets comfortable.'},
    build:{label:'at the workbench',speech:'A little tap here…',working:'Making a careful change',reply:'At the workbench, Pip turns the model’s edit into a tiny, very serious construction job.'},
    test:{label:'running the tests',speech:'Moment of truth.',working:'Checking the result',reply:'The terminal wakes up. Pip runs the checks and watches for that lovely little green tick.'},
    tea:{label:'taking a tea break',speech:'You should have one too.',working:'Waiting for you',reply:'When the work is done, the room settles down. Tea, rain, no confetti cannon.'}
  };
  window.pipRoom={
    setAction(name){action=name;const s=states[name]||states.idle;$('#scene-state').textContent=s.label;$('#working-label').textContent=s.working;$('#reply').textContent=s.reply;document.querySelectorAll('[data-action]').forEach(b=>b.classList.toggle('active',b.dataset.action===name));walkTo(states[name]?name:'idle');},
    toast(message){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').classList.add('show');toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),2500)}
  };
  document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('click',()=>window.pipRoom.setAction(b.dataset.action)));
  document.querySelectorAll('[data-time]').forEach(b=>b.addEventListener('click',()=>{time=b.dataset.time;document.querySelectorAll('[data-time]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));$('#weather').textContent=time==='night'?'rainy evening':'soft daylight'}));
  requestAnimationFrame(draw);
})();
