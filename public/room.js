
(() => {
  const canvas = document.querySelector('#room');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const $ = s => document.querySelector(s);
  const seasons = window.pipSeasons;
  // The light and the sky as they are drawn, which move towards what they should be. `picked` is the lighting button pressed, or null to follow the sun.
  let light = null, sky = null, lightNow = null, skyNow = null, picked = null;
  let model = '', action = 'idle', asking = false, webcam = false, squeak = null, pipAt = { x: 0, y: 0 }, deskBound = false, since = 0, pastime = 'watch', pastimeUntil = 0, boopUntil = 0, boopWave = false, boopText = '', toastTimer;
  // `coins` moves towards how full the jar is, so they can be seen going in and out. `offer` is something new he holds up.
  let jar = null, coins = 0, things = [], offer = null;
  // What is outside, the days the user keeps and which of them it is, something from the news, and his diary once there is a page in it.
  let weather = null, days = {}, day = null, news = null, diary = null;
  // The webcam is 0, and the gallery's walls follow to its right. `slide` is where the picture is on the way from one to another.
  let gallery = { shelf: [], scrap: [] }, wall = 0, slide = 0, slideFrom = 0, slidAt = 0, tipped = false, hovered = null, laidOut = '', worn = 0, mending = null;
  // Where his things go in the workshop, as in webcam.js.
  const shopPlaces = { rail: { x: 76, y: 29, hang: 8 }, lights: { x: 553, y: 29, hang: 8 }, wall: { x: 484, y: 34, hang: 8 }, top: { x: 222, y: 32 }, shelf: { x: 270, y: 32 }, lamp: { x: 612, y: 132 } };
  const actor = {x:261, y:266, facing:1, travel:0, path:[], arrived:true, since:0, jump:null};
  const C = {wall:'#3b3037',wall2:'#41343a',floor:'#493832',floorLine:'#5a4034',wood:'#76513d',woodHi:'#93694a',woodDark:'#51382f',ink:'#27242e',cream:'#efd0a0',fox:'#cc8059',foxHi:'#e7a06b',foxDark:'#94523f',cream2:'#f2dbb2',green:'#72895c',greenHi:'#9dae72',blue:'#73909a',red:'#b76d60',gold:'#d9ab64'};
  const p = (x,y,w,h,c) => {ctx.fillStyle=c;ctx.fillRect(Math.round(x),Math.round(y),w,h)};
  const text = (str,x,y,c='#efd0a0',size=6) => {ctx.fillStyle=c;ctx.font=`${size}px monospace`;ctx.fillText(str,x,y)};
  const line = (x,y,w,h,c) => p(x,y,w,h,c);
  function rect(x,y,w,h,fill,stroke){p(x,y,w,h,fill);if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.strokeRect(x+.5,y+.5,w-1,h-1)}}
  function glow(x,y,r,color){const g=ctx.createRadialGradient(x,y,1,x,y,r);g.addColorStop(0,color);g.addColorStop(1,'transparent');ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2)}
  function plant(x,y,s=1){p(x,y+14*s,15*s,11*s,C.red);p(x+2*s,y+24*s,11*s,3*s,'#8b5149');p(x+7*s,y,2*s,15*s,C.green);p(x+2*s,y+3*s,6*s,4*s,C.green);p(x+8*s,y+6*s,6*s,4*s,C.greenHi);p(x+4*s,y-2*s,4*s,5*s,C.greenHi);p(x+1*s,y+9*s,7*s,3*s,'#5b754e')}
  function mug(x,y){p(x,y,8,7,C.cream);p(x+8,y+2,3,4,C.cream);p(x+9,y+3,1,2,C.wall);p(x+1,y+1,6,2,'#86563c');p(x+2,y+8,5,1,C.woodDark)}
  function book(x,y,w,h,c){p(x,y,w,h,c);p(x+1,y+2,w-2,1,C.cream);p(x+1,y+h-3,w-2,1,'#49323a')}
  const view=(x,t)=>seasons.drawSky(ctx,t,{x,y:35,width:106,height:92},{...light,sky,still:!animations,day});
  function drawRoom(t){
    const W=canvas.width;
    ctx.clearRect(0,0,W,300);p(0,0,W,205,C.wall);p(0,0,W,12,'#29242f');p(0,204,W,96,C.floor);
    // Continue the original plank pattern through the old 480px edge, without restarting it.
    for(let y=213;y<300;y+=17){p(0,y,W,2,C.floorLine);for(let x=(y%34?30:110);x<W;x+=145)p(x,y-8,2,8,C.floorLine)}
    // Matching wall boards and skirting tie the whole 720px room together.
    for(let x=0;x<W;x+=48)p(x,12,1,193,'#42343b');
    p(0,196,W,8,'#2e2931');p(0,196,W,2,'#6a4b3e');
    // window
    rect(37,29,118,104,'#292d3d','#83614e');view(43,t);p(96,33,4,96,C.wood);p(41,78,110,4,C.wood);p(33,24,126,5,C.woodDark);p(30,27,6,109,C.wood);p(155,27,6,109,C.wood);p(33,132,129,6,C.woodHi);
    p(31,34,5,91,'#694e50');p(26,34,5,99,'#805957');p(157,34,5,91,'#694e50');p(162,34,5,99,'#805957');
    // shelves and books
    p(197,32,100,6,C.woodDark);p(197,36,100,3,C.woodHi);p(197,85,100,6,C.woodDark);p(197,88,100,3,C.woodHi);p(194,29,4,65,C.woodDark);p(295,29,4,65,C.woodDark);
    const cols=['#a56856','#758362','#a38a62','#637d83','#b07a59','#786375','#9a7764'];for(let i=0;i<9;i++)book(204+i*9,52-(i%3)*3,6,31+(i%3)*3,cols[i%7]);for(let i=0;i<7;i++)book(205+i*10,68-(i%2)*2,7,17+(i%2)*2,cols[(i+3)%7]);p(272,66,15,3,'#9c765b');p(274,62,12,4,'#69817a');p(270,71,17,12,C.cream);p(273,74,3,3,C.ink);p(280,74,3,3,C.ink);
    // framed print and notes
    rect(327,32,48,58,'#725444','#b07d57');p(333,38,36,46,'#c19b73');p(338,65,26,15,'#6c7d64');p(340,56,10,10,'#79886a');p(352,48,8,18,'#7d8e6a');p(354,45,4,6,'#b7785c');p(332,37,37,2,'#d1ae81');
    p(400,41,24,29,'#d2b17c');p(403,45,16,2,'#9b765a');p(403,50,13,2,'#9b765a');p(403,55,16,2,'#9b765a');p(430,55,20,26,'#a98b73');p(433,59,12,2,'#6e635b');p(433,64,14,2,'#6e635b');
    // lamp glow behind furniture
    const {night,warm}=light,lit=(colour,much)=>seasons.mix(`${colour.slice(0,7)}00`,colour,much);
    glow(390,127,112,lit('#d99b4b28',night));glow(95,78,150,lit('#e4d58d20',1-night));glow(95,78,170,lit('#ff9a5c38',warm*(1-.8*sky.grey)));glow(576,78,170,lit('#ff9a5c38',warm*(1-.8*sky.grey)));
    // workbench
    p(185,151,212,9,C.woodHi);p(180,158,220,7,C.woodDark);p(190,164,9,74,C.wood);p(379,164,9,74,C.wood);p(194,169,184,5,C.woodDark);p(211,163,1,65,'#9b6849');p(296,174,83,24,C.wood);p(299,177,77,18,C.woodDark);p(337,182,15,3,C.woodHi);
    // computer
    p(276,105,74,45,C.ink);p(280,109,66,35,'#475657');p(284,113,58,27,'#303f44');p(309,150,6,6,C.ink);p(295,155,36,3,C.ink);p(268,158,52,4,'#382e30');
    for(let i=0;i<5;i++)p(289,118+i*4,18+(i*13%30),1,i===3?'#b69463':'#7b9d8e');
    // lamp
    p(374,151,30,4,C.woodDark);p(387,111,4,42,C.gold);p(375,108,28,5,C.gold);p(380,101,18,9,'#d9aa66');p(376,108,26,4,'#e2b76f');p(384,113,12,3,'#f6d38a');p(383,116,14,3,lit('#f5c46aff',night));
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
    rect(517,29,118,104,'#292d3d','#83614e');view(523,t);p(576,33,4,96,C.wood);p(521,78,110,4,C.wood);p(513,24,126,5,C.woodDark);p(510,27,6,109,C.wood);p(635,27,6,109,C.wood);p(513,132,129,6,C.woodHi);
    p(511,34,5,91,'#694e50');p(506,34,5,99,'#805957');p(637,34,5,91,'#694e50');p(642,34,5,99,'#805957');
    // A low bookcase belongs to the new alcove; it no longer overlaps the original window or shelves.
    p(521,169,124,5,C.woodDark);p(521,173,124,3,C.woodHi);p(518,137,3,39,C.woodDark);p(643,137,3,39,C.woodDark);
    for(let i=0;i<7;i++)book(529+i*15,141-(i%3)*2,9,28+(i%3)*2,['#7e6c61','#61736a','#8d715d','#6d6779','#9a7a62','#607884','#8d6c63'][i]);
    plant(662,236,1.45);p(657,274,32,4,'#68473e');
    // foreground plant
    plant(20,230,1.7);p(11,268,42,4,'#68473e');
    // warm pools
    glow(393,148,87,lit('#e8ae5422',night));glow(311,150,60,lit('#81a39a0b',night));
    // dust motes
    for(let i=0;i<14;i++){const x=(i*53+Math.sin(t/1700+i)*7)%(W-40)+20,y=105+(i*19%105);p(x,y,1,1,'#e0bb7344')}
  }
  // Built by docs/art/make-sprites.py: one animation per row, 72x60 per frame, feet at (36,58), facing left.
  // Sitting poses: which row, how many frames before the same ones with his eyes shut, and the row of his tail.
  const sitting={build:{row:3,frames:4,tail:10},test:{row:4,frames:3,tail:11},read:{row:5,frames:2,tail:12},tea:{row:6,frames:2,tail:12},wave:{row:7,frames:2,tail:13},cheer:{row:8,tail:14},sorry:{row:9,tail:15}};
  const sprites=new Image();sprites.src='pip.png';
  function drawCat(t){
    if(!sprites.complete||!sprites.naturalWidth)return;
    const beat=ms=>Math.floor(t/ms),pose=boopUntil>t&&actor.arrived&&!asking?(boopWave?'wave':'cheer'):actor.jump?'jump':!actor.arrived?'walk':asking?'wave':deskBound?'test':states[action].pose||action;
    const seat=sitting[pose],hop=pose==='cheer'&&t-actor.since<3000&&beat(200)%2;
    let column={idle:beat(1400)%2,walk:Math.floor(actor.travel/4)%8,jump:0,build:[0,1,1,2,3,3][beat(130)%6],test:[1,0,2,0,1,2,0,0][beat(120)%8],wave:beat(240)%14<6?beat(240)%2:0}[pose]??beat(1500)%2;
    if(seat?.frames&&t%4300<150)column+=seat.frames;
    const row=seat?.row??{idle:0,walk:1,jump:2}[pose];
    const x=Math.round(actor.x),y=Math.round(actor.y)-(hop?3:0),flip=(pose==='walk'||pose==='jump')&&actor.facing>0?-1:1;
    if(pose!=='jump')p(x-24,Math.round(actor.y)-1,48,3,'#2d252a66');
    ctx.save();ctx.translate(x,y);ctx.scale(flip,1);
    const cell=(column,row)=>ctx.drawImage(sprites,column*72,row*60,72,60,-36,-58,72,60);
    if(seat)cell([0,0,0,1,0,2,0,1][beat(320)%8],seat.tail);
    cell(column,row);ctx.restore();
  }
  // Coordinates are where his feet rest. Perches are furniture, so he jumps on and off them.
  const FLOOR=222,spots={idle:{x:261,y:266},read:{x:88,y:180,perch:true},build:{x:226,y:154,perch:true},test:{x:238,y:154,perch:true},tea:{x:388,y:234}};
  spots.web=spots.read;spots.screen=spots.run=spots.passed=spots.failed=spots.test;
  function walkTo(destination){
    const spot=spots[destination];
    actor.path=[];actor.jump=null;
    if(actor.x===spot.x&&actor.y===spot.y)return arrive();
    actor.arrived=false;
    if(actor.y!==spot.y){
      if(actor.y<FLOOR-10)actor.path.push({x:actor.x,y:FLOOR,jump:true});
      if(spot.perch)actor.path.push({x:spot.x,y:FLOOR},{x:spot.x,y:spot.y,jump:true});
    }
    if(!spot.perch||actor.y===spot.y)actor.path.push({x:spot.x,y:spot.y});
    speak();
  }
  function speak(){
    const showing=webcam&&!asking&&action==='idle'&&(offer?{label:'showing you something',speech:'Look what I made!'}:jar?.low&&{label:'asking about his budget',speech:'My jar’s nearly empty…'});
    if(boopUntil>performance.now()){$('#speech').textContent=boopText;$('#speech').hidden=false;$('#scene-state').textContent=mending?'good as new':webcam?'saying hello':'being fussed over';stillDrawn=false;return;}
    // At his desk he does not walk anywhere.
    const idle=pastime==='watch'&&{...pastimes.watch,speech:canvas.offsetWidth<300?'':news?.line||seasons.DAYS[day]?.says};
    const state=showing||(webcam||deskBound?action==='idle'?idle||pastimes[pastime]:{...states[action],...atDesk[action]}:states[action]);
    $('#speech').textContent=!webcam&&!actor.arrived?'On my way…':asking?'Is this all right?':state.speech||'';
    $('#speech').hidden=!state.speech&&!asking;
    $('#scene-state').textContent=asking?'waiting for your answer':state.label;
  }
  function arrive(){actor.arrived=true;actor.since=performance.now();speak();if(deskBound&&!webcam)setTimeout(()=>showWebcam(true),700)}
  // His first piece of work wakes him and he goes to his computer. From then on, in every view, he is seen through its webcam.
  function settleAtDesk(){deskBound=true;sessionStorage.setItem('pip-at-desk','1');}
  function goToDesk(){
    if(deskBound)return;
    settleAtDesk();
    if(animations)walkTo('test');else showWebcam(true);
  }
  function showWebcam(on){
    webcam=on;settle();sizePicture();
    canvas.parentElement.classList.toggle('webcam',webcam);window.pipRoom?.onPicture?.();
    $('#scene-name').textContent=webcam?'Pip’s webcam':'Pip’s workshop';
    describe();
    speak();showArrows();
  }
  function sizePicture(){
    const scene=window.pipWebcam.SCENE;stillDrawn=false;
    [canvas.width,canvas.height]=webcam?[scene.width,scene.height]:[720,300];ctx.imageSmoothingEnabled=false;
  }
  function describe(){
    canvas.setAttribute('aria-label',wall?'Pip’s gallery: shelves of what you have made together, with Pip on the floor looking up at them.':webcam?`Pip, a ginger pixel-art kitten, face on at his computer, as his webcam sees him.${['',' His fur is a bit ruffled.',' He looks worn out, and his fur is patchy.',' He has hardly any fur left on his head.'][worn]}${model&&` The tag on his collar says ${model}.`}${squeak?` Squeak, his blue-grey helper, sits beside him.${squeak.tag&&` His tag says ${squeak.tag}.`}`:''}${jar?` His budget jar is ${Math.round(jar.fill*100)}% full.`:''}${things.length?` In the room: ${things.map(thing=>thing.name).join(', ')}.`:''}${seasons.DAYS[day]?` He is dressed up for ${seasons.DAYS[day].name}.`:''}${news?` He has something from today’s news: ${news.line}`:''}`:'A cosy pixel-art workshop. Pip, a small cat companion, moves between the bookshelf, workbench and terminal.');
  }
  let previousFrame=0,animations=true,stillDrawn=false;
  function draw(t){
    if(!animations){if(stillDrawn){previousFrame=t;return requestAnimationFrame(draw)}stillDrawn=true}else stillDrawn=false;
    const dt=Math.min((t-previousFrame)/1000,.04);previousFrame=t;
    light=seasons.ease(light,lightNow,animations?1-Math.exp(-dt/.8):1);sky=seasons.ease(sky,skyNow,animations?1-Math.exp(-dt/5):1);
    if(actor.jump){
      actor.jump.elapsed+=dt;const j=actor.jump,progress=Math.min(j.elapsed/.55,1);
      actor.y=j.startY-(j.startY-j.endY)*progress-Math.sin(progress*Math.PI)*22;
      if(progress===1){actor.jump=null;actor.y=j.endY;if(!actor.path.length)arrive()}
    }else if(actor.path.length){
      const dest=actor.path[0],dx=dest.x-actor.x,dy=dest.y-actor.y,dist=Math.hypot(dx,dy),step=64*dt;
      if(Math.abs(dx)>1)actor.facing=dx<0?-1:1;
      if(dest.jump){actor.jump={startY:actor.y,endY:dest.y,elapsed:0};actor.path.shift()}
      else if(dist<=step){actor.x=dest.x;actor.y=dest.y;actor.path.shift();if(!actor.path.length)arrive()}
      else{actor.x+=dx/dist*step;actor.y+=dy/dist*step;actor.travel+=step}
    }
    if(mending&&boopText==='Brrrrr!'&&t-mending.at>window.pipWebcam.MEND.shake){boopText='Ahh. Good as new!';speak();}
    if(boopUntil&&t>=boopUntil){boopUntil=0;mending=null;speak();}
    if(jar)coins=animations?coins+Math.sign(jar.fill-coins)*Math.min(Math.abs(jar.fill-coins),dt*.3):jar.fill;
    if(webcam){
      if(action==='idle'&&t>pastimeUntil){
        const others=['watch','tea','read',...(t-since>90_000?['asleep']:[])].filter(name=>name!==pastime);
        pastime=others[Math.floor(Math.random()*others.length)];pastimeUntil=t+25_000+Math.random()*35_000;speak();
      }
      // His paws are empty while he works. He is pleased or sorry for a moment, then carries on.
      const doing=action==='idle'?offer?'show':jar?.low?'jar':pastime:['passed','failed'].includes(action)&&t-since<4000?action:'work';
      if(squeak?.left&&(!animations||t-squeak.left>450)){squeak=null;describe();}
      const rise=!squeak||!animations?1:squeak.left?1-(t-squeak.left)/450:Math.min(1,Math.max(0,(t-squeak.came)/450));
      const helping=squeak&&{...squeak,rise:Math.max(0,rise)};pipAt=window.pipWebcam.pipAt(helping);
      const gone=animations?Math.min(Math.max((t-slidAt)/650,0),1):1;slide=slideFrom+(wall-slideFrom)*gone*gone*(3-2*gone);
      const panel=(at,paint)=>{if(Math.abs(at-slide)>=1)return;ctx.save();ctx.translate(Math.round((at-slide)*canvas.width),0);ctx.beginPath();ctx.rect(0,0,canvas.width,canvas.height);ctx.clip();paint();ctx.restore()};
      panel(0,()=>window.pipWebcam.draw(ctx,t,{pose:boopUntil>t?boopWave?'wave':'passed':asking?'wave':doing,since,...light,sky,tag:model,squeak:helping,day,prop:news,diary,jar:jar&&{fill:coins},things,offer,still:!animations,worn,mending:mending&&{ms:t-mending.at,worn:mending.worn}}));
      for(const at of new Set([Math.floor(slide),Math.ceil(slide)]))if(at>0)panel(at,()=>window.pipGallery.draw(ctx,t,{items:gallery,wall:at-1,tipped,hovered,night:light.night,sprites,talking:hovered!==null,worn,day,still:!animations}));
      if(wall&&slide===wall)layOut();
      const speech=$('#speech'),scale=canvas.offsetWidth/canvas.width;
      speech.style.left=`${Math.round(canvas.offsetLeft+(128+pipAt.x)*scale)}px`;speech.style.top=`${Math.round(canvas.offsetTop+((doing==='asleep'&&!asking?46:28)-(day?day==='aprilFools'?-44:42:0)+pipAt.y)*scale)}px`;
      return requestAnimationFrame(draw);
    }
    drawRoom(t);
    for(const thing of things)window.pipWebcam.drawThing(ctx,thing,shopPlaces);
    if(jar){const high=Math.ceil(9*coins);p(254,139,11,12,C.ink);p(255,140,9,10,'#4d5f69');p(255,150-high,9,high,C.gold);p(255,139,9,1,'#a9bcc2')}
    drawCat(t);
    const x=actor.x,y=actor.y;
    if(action==='idle'&&actor.arrived&&!deskBound){text('z',x+33,y-26-Math.round((t/80)%7),'#d5b795',6);text('z',x+38,y-33-Math.round((t/100)%6),'#b99f88',5)}
    if(action==='build'&&actor.arrived&&!deskBound&&!asking&&[4,5].includes(Math.floor(t/130)%6)){p(x-36,y-14,2,2,C.gold);p(x-31,y-18,1,1,C.gold);p(x-38,y-19,1,1,'#efd39a')}
    if(action==='tea'&&actor.arrived&&!deskBound&&!asking){
      const rise=(t/40)%13;p(x+14,y-24-rise,2,4,'#d7c6a077');p(x+18,y-30-rise,2,4,'#d7c6a055');
    }
    placeSpeech();
    requestAnimationFrame(draw)
  }
  function placeSpeech(){
    const speech=$('#speech'),scale=canvas.offsetWidth/canvas.width,asleep=action==='idle'&&actor.arrived&&!deskBound;
    const half=speech.offsetWidth/2+6,x=(actor.x+(asleep?12:0))*scale;
    speech.style.left=`${Math.round(canvas.offsetLeft+Math.min(Math.max(x,half),canvas.offsetWidth-half))}px`;
    speech.style.top=`${Math.round(canvas.offsetTop+(actor.y-(asleep?37:56))*scale)}px`;
  }
  const states={
    idle:{label:'asleep on the rug',speech:'Zzz…'},
    read:{label:'reading project files',speech:'Let’s see what we’ve got…'},
    web:{label:'looking things up',speech:'I’m sure I read about this…',pose:'read'},
    build:{label:'at the workbench',speech:'A little tap here…'},
    run:{label:'running a command',speech:'Let’s see what this does…',pose:'test'},
    screen:{label:'using his computer',speech:'Click, click…',pose:'test'},
    test:{label:'running the tests',speech:'Moment of truth.'},
    passed:{label:'tests passed',speech:'They pass!',pose:'cheer'},
    failed:{label:'tests failed',speech:'Oh dear.',pose:'sorry'},
    tea:{label:'taking a tea break',speech:'You should have one too.'}
  };
  // What he is called and says at his desk, where it differs from the workshop, and what he does there with nothing to do.
  const atDesk={tea:{label:'thinking it over',speech:'Hmm, let me see…'},build:{label:'making something'}};
  const pastimes={watch:{label:'watching his screen'},tea:states.tea,read:{label:'reading a good book',speech:'Just one more chapter…'},asleep:{label:'asleep at his desk',speech:'Zzz…'}};
  // He always starts by watching his screen, so nothing is in his paws the moment he finishes.
  function settle(){since=performance.now();pastime='watch';pastimeUntil=since+15_000+Math.random()*20_000;}
  window.pipRoom={
    // Beside his desktop he is at his computer already.
    setView(view){if(view==='both')settleAtDesk();if(deskBound!==webcam)showWebcam(deskBound);},
    setAction(name){
      action=states[name]?name:'idle';settle();
      if(deskBound||action!=='idle')goToDesk();else walkTo(action);
      speak();
    },
    setModel(name){model=window.pipWebcam.tagName(name);describe();stillDrawn=false;},
    /** The helper at work beside Pip: its model, what it is doing, and whether it needs an answer. Null when there is none. */
    setHelper(helper){
      if(!helper){if(squeak&&!squeak.left){squeak.left=performance.now();stillDrawn=false;}return;}
      const was=squeak&&!squeak.left?squeak:null,tag=window.pipWebcam.tagName(helper.model),pose=helper.asking?'wave':['passed','failed'].includes(helper.doing)?helper.doing:'work';
      if(was?.tag===tag&&was.pose===pose)return;
      goToDesk();
      const now=performance.now();squeak={tag,pose,came:was?was.came:now,since:now};
      stillDrawn=false;
      describe();
    },
    /** The jar, or null when nobody knows the credit; the things in his room; and one he is holding up, if any. */
    setRoom(next){
      const was=offer?.id||jar?.low;if(!jar&&next.jar)coins=next.jar.fill;
      ({jar,things,offer,gallery,weather=null,news=null,diary=null}=next);follow();if(wall>window.pipGallery.wallsFor(gallery.shelf.length))showWall(wall-1);if(!gallery.scrap.length)tipped=false;showArrows();
      if((offer?.id||jar?.low)!==was&&action==='idle'){settle();if(offer||jar?.low)goToDesk();}
      stillDrawn=false;describe();speak();
    },
    setAsking(on){if(asking!==on){asking=on;if(on)showWall(0);speak();}},
    /** How many failures in a row the open chat has had. `fresh` is another chat, where nothing has just got better. */
    setStrain(count,fresh){
      const next=window.pipGallery.wornBy(count);if(next===worn&&!fresh)return;
      if(fresh)mending=null;
      else if(worn&&!next){mending={at:performance.now(),worn};boopUntil=mending.at+window.pipWebcam.MEND.done+1800;boopWave=false;boopText='Brrrrr!';}
      worn=next;stillDrawn=false;describe();speak();
    },
    /** The days the user keeps, from Settings. */
    setDays(next){days=next;follow();speak();describe();},
    /** How the room looks now, for a picture of it. */
    look:()=>({...light,sky,day}),
    showWall,
    toast(message){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').classList.add('show');toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),2500)}
  };
  // A boop makes him look up happily; two clicks and he waves. It also wakes him from a nap.
  function boop(wave){
    boopUntil=performance.now()+(wave?6000:4200);boopWave=!!wave;
    const lines=wave?['Hello!','Hi there!','Lovely to see you!','Miaow!']:['Mrow!','Oh, hello!','Purr…','Hey!','Careful, I’m working.'];
    if(!wave&&webcam&&action==='idle'&&pastime==='asleep')lines.push('Mmm, five more minutes.');
    boopText=lines[Math.floor(Math.random()*lines.length)];
    if(webcam&&action==='idle'){pastime='watch';pastimeUntil=boopUntil+3000;}
    actor.since=performance.now();speak();
  }
  const inGallery=$('#gallery'),says=$('#gallery-says'),next=$('#wall-next'),back=$('#wall-back');
  function showArrows(){
    next.hidden=wall>=window.pipGallery.wallsFor(gallery.shelf.length);back.hidden=!wall;
    const ahead=wall?'More of what you have made':'See everything you have made together',behind=wall>1?'Back to the last wall':'Back to Pip’s webcam';
    next.title=ahead;next.setAttribute('aria-label',ahead);back.title=behind;back.setAttribute('aria-label',behind);
  }
  function showWall(to){
    if(to===wall)return;
    // Asleep in his workshop, he gets up to show you.
    if(to&&!webcam){settleAtDesk();showWebcam(true);}
    slideFrom=slide;wall=to;slidAt=performance.now();tipped=false;hovered=null;laidOut='';stillDrawn=false;
    inGallery.hidden=true;inGallery.replaceChildren();says.textContent='';canvas.parentElement.classList.toggle('gallery',wall>0);
    const focused=document.activeElement;showArrows();if([next,back].includes(focused)&&focused.hidden)(next.hidden?back:next).focus();
    $('#scene-name').textContent=wall?'Pip’s gallery':webcam?'Pip’s webcam':'Pip’s workshop';describe();
  }
  const quiet=()=>tipped?'The ones that got away. Shall we give any of them another go?':gallery.shelf.length?`Look at it all. ${gallery.shelf.length===1?'One thing':`${gallery.shelf.length} things`} we made together.`:'Nothing on the shelves yet. Let’s make something!';
  /** Real buttons over the picture, so the gallery works from a keyboard and for screen readers too. */
  function layOut(){
    canvas.parentElement.classList.toggle('small',canvas.offsetWidth<300);
    const shown=window.pipGallery.layout(gallery,wall-1,tipped),key=JSON.stringify([wall,tipped,gallery.scrap.length,gallery.shelf.length,shown.map(({thing})=>[thing.id,thing.says])]);
    if(key===laidOut)return;laidOut=key;
    const focused=inGallery.contains(document.activeElement)?document.activeElement.dataset.id:null;
    const place=(id,label,says_,{x,y,width,height},onClick)=>{
      const button=document.createElement('button');button.type='button';button.dataset.id=id;button.setAttribute('aria-label',label);
      for(const [side,part,whole] of [['left',x-3,canvas.width],['top',y-4,canvas.height],['width',width+6,canvas.width],['height',height+6,canvas.height]])button.style[side]=`${part/whole*100}%`;
      const look=()=>{hovered=id;says.textContent=says_;stillDrawn=false},away=()=>{if(hovered===id){hovered=null;says.textContent=quiet();stillDrawn=false}};
      button.addEventListener('pointerenter',look);button.addEventListener('focus',look);button.addEventListener('pointerleave',away);button.addEventListener('blur',away);
      button.addEventListener('click',onClick);return button;
    };
    const many=gallery.scrap.length;
    canvas.parentElement.classList.toggle('tipped',tipped);
    inGallery.replaceChildren(...shown.map(({thing,...at})=>place(thing.id,`${thing.name}. ${thing.says}`,`${thing.name}. ${thing.says}`,at,()=>window.pipRoom.onProject?.(thing))),
      place('box',many?`Scrap box, ${many} ${many===1?'project':'projects'}`:'Scrap box, empty',tipped?'Shall I put them back in the box?':many?`The scrap box. ${many===1?'One project':`${many} projects`} we gave up on.`:'The scrap box. It’s empty. Long may that last!',window.pipGallery.BOX,()=>{if(many){tipped=!tipped;hovered=null;stillDrawn=false}}));
    hovered=null;says.textContent=quiet();inGallery.hidden=false;stillDrawn=false;
    if(focused)inGallery.querySelector(`[data-id="${focused}"]`)?.focus();
  }
  next.addEventListener('click',()=>showWall(wall+1));back.addEventListener('click',()=>showWall(wall-1));
  const pointAt=event=>[event.offsetX*canvas.width/canvas.clientWidth,event.offsetY*canvas.height/canvas.clientHeight];
  const onPip=(x,y)=>{const dx=(x-pipAt.x-128)/70,dy=(y-pipAt.y-78)/62;return dx*dx+dy*dy<1};
  const under=(x,y)=>webcam&&!onPip(x,y)?window.pipWebcam.whatIsAt(x,y,things,jar,{prop:news,diary}):null;
  canvas.addEventListener('mousemove',event=>{
    const found=under(...pointAt(event)),title=found==='jar'?jar.about:found==='diary'?'Read Pip’s diary':found==='news'?news.title:found?.name||'Give Pip a boop';
    if(canvas.title!==title)canvas.title=title;
  });
  canvas.addEventListener('click',event=>{
    const [x,y]=pointAt(event),found=under(x,y);
    if(found==='diary'||found==='news')return window.pipRoom[found==='news'?'onNews':'onDiary']?.();
    if(found)return found==='jar'?window.pipRoom.onJar?.():window.pipRoom.onThing?.(found.id);
    if(webcam){if(onPip(x,y))boop(event.detail>=2);}
    else if(Math.abs(x-actor.x)<40&&y>actor.y-62&&y<actor.y+8)boop(event.detail>=2);
  });
  window.pipRoom.boop=boop;
  window.pipRoom.setAnimations=on=>{animations=!!on;if(!on&&deskBound&&!webcam)showWebcam(true)};
  /** What the light and the sky should be now. They start there, and after that they get there gradually. */
  function follow(){
    const was=day,now=new Date();day=seasons.dayFor(now,days);
    lightNow=seasons.lightAt(picked,now,days.town);skyNow=seasons.skyOf(weather);light??=lightNow;sky??=skyNow;
    $('#weather').textContent=seasons.skyWords(weather,lightNow);stillDrawn=false;
    document.querySelectorAll('[data-time]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.time===(picked||'live'))));
    if(was!==day){speak();describe()}
  }
  follow();setInterval(follow,60_000);window.addEventListener?.('resize',speak);
  document.querySelectorAll('[data-time]').forEach(button=>button.addEventListener('click',()=>{picked=button.dataset.time==='live'?null:button.dataset.time;follow()}));
  // Kept until the app is opened again, so reloading or visiting Pip’s PC does not send him back to sleep.
  if(sessionStorage.getItem('pip-at-desk')){deskBound=true;showWebcam(true)}
  showArrows();requestAnimationFrame(draw);
})();
