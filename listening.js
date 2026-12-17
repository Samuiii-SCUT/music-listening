'use strict';
const $ = id => document.getElementById(id);
const study = JSON.parse($('data').textContent);
$('data').remove();
const dims=['REL','CON','OMQ'];
const SLOTS=9, PER_ROUND=6, ROUNDS=3, PER_SET=SLOTS*PER_ROUND, TOTAL=PER_SET*ROUNDS;
const key='listening.online.'+study.version;
const seq=n=>Array.from({length:n},(_,i)=>i);
const rnd=q=>Math.floor(q/PER_ROUND)+1;
const tasks=study.tasks;
function shuffle(a) {
  for(let i=a.length-1;i>0;i--){
    const j=Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*(i+1));
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}
function fresh(){
  const order=shuffle([1,2,3]).flatMap(block=>
    shuffle(seq(tasks.length).filter(i=>tasks[i].block===block)).map(i=>({i,slots:shuffle(seq(SLOTS).map(j=>j+1))})));
  return {version:study.version,id:Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join(''),
    order,q:0,a:0,unlocked:1,phase:'playing',answers:{},heard:{},volume:1,
    en:new URLSearchParams(location.search).get('lang')==='en',started:false};
}
function valid(s){
  const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n;
  const dict=obj=>!!obj&&typeof obj==='object'&&!Array.isArray(obj);
  if(!dict(s)||s.version!==study.version||!s.started||typeof s.en!=='boolean'||
     typeof s.id!=='string'||!/^[0-9a-f]{24}$/.test(s.id)||!dict(s.answers)||!dict(s.heard)||
     !Number.isFinite(s.volume)||s.volume<0||s.volume>1||!Number.isInteger(s.unlocked)||!index(s.unlocked-1,ROUNDS)||
     !index(s.q,s.unlocked*PER_ROUND)||!index(s.a,SLOTS)||!['playing','break','done'].includes(s.phase)||
     (s.phase==='break'&&s.unlocked===ROUNDS)||(s.phase==='done'&&s.unlocked!==ROUNDS))return false;
  if(!Array.isArray(s.order)||s.order.length!==tasks.length||new Set(s.order.map(x=>x.i)).size!==tasks.length)return false;
  const allowed=new Set(),edits=new Set();
  for(const [q,x] of s.order.entries()){
    if(!index(x.i,tasks.length)||!Array.isArray(x.slots)||x.slots.length!==SLOTS||
      new Set(x.slots).size!==SLOTS||!x.slots.every(k=>Number.isInteger(k)&&k>=1&&k<=SLOTS))return false;
    if(q%PER_ROUND&&tasks[x.i].block!==tasks[s.order[q-1].i].block)return false;
    if(rnd(q)>s.unlocked)continue;
    const prefix=tasks[x.i].code+'_';
    allowed.add(prefix+0);
    for(const k of x.slots){
      const token=prefix+k;
      allowed.add(token);edits.add(token);
      if(rnd(q)<s.unlocked||s.phase!=='playing'){
        if(!s.heard[prefix+0]||!s.heard[token]||!dims.every(d=>Object.hasOwn(s.answers[token]||{},d)))return false;
      }
    }
  }
  return Object.entries(s.heard).every(([k,v])=>allowed.has(k)&&v===true)&&
    Object.entries(s.answers).every(([k,r])=>edits.has(k)&&dict(r)&&Object.entries(r).every(
      ([d,v])=>dims.includes(d)&&(v===null||(Number.isInteger(v)&&v>=1&&v<=5))));
}
let state=fresh(), canSave=true;
try{
  const stored=JSON.parse(localStorage.getItem(key));
  if(valid(stored))state=stored;
}catch{canSave=false}
const t=(cn,en)=>state.en?en:cn;
const safe=str=>str.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const code=(q,a)=>tasks[state.order[q].i].code+'_'+(a<0?0:state.order[q].slots[a]);
const current=(a=state.a)=>code(state.q,a);
const scores=(q,a)=>state.answers[code(q,a)]||{};
const filled=(q,a)=>dims.every(d=>Object.hasOwn(scores(q,a),d));
const ready=(q,a)=>!!(state.heard[code(q,-1)]&&state.heard[code(q,a)]&&filled(q,a));
const nDone=q=>seq(SLOTS).filter(a=>ready(q,a)).length;
const roundDone=r=>seq(PER_ROUND).reduce((n,i)=>n+nDone((r-1)*PER_ROUND+i),0);
const total=()=>seq(ROUNDS).reduce((n,i)=>n+roundDone(i+1),0);
function save(){
  scheduleSync();
  if(state.started&&canSave){
    try{localStorage.setItem(key,JSON.stringify(state))}catch{canSave=false}
  }
  $('storage').hidden=canSave;
  $('storage').textContent=t('浏览器未允许本地保存。离开前请下载进度备份。','Local saving is unavailable. Download a progress backup before closing.');
}
let view=state.phase==='playing'?'intro':state.phase,tracks=[];
const playback=new Map();
function pauseAll(except){
  for(const p of tracks)if(p!==except&&!p.paused)p.pause();
}
function detach(){
  pauseAll();
  for(const p of tracks){
    p.capture();
    p.onplay=p.onpause=p.onended=p.ontimeupdate=p.onerror=p.onloadedmetadata=p.onvolumechange=null;
    p.removeAttribute('src');
    p.load();
  }
  tracks=[];
}
function render(){
  document.documentElement.lang=t('zh-CN','en');
  $('list').textContent=t('全量听评 · 3 轮','Full study · 3 rounds');
  $('lang').textContent=t('English','中文');
  $('help').hidden=view==='intro';
  $('help').textContent=t('听评说明','Instructions');
  document.title=t('音乐编辑盲听','Music Editing Listening Test')+' · '+$('list').textContent;
  if(view==='intro')intro();
  else if(view==='task')task();
  else if(view==='done'||view==='stopped')finish();
  else rest();
  syncControls();
  save();
}
function openView(next){
  detach();view=next;render();scrollTo(0,0);
}
$('lang').onclick=()=>{detach();state.en=!state.en;render()};
function instructions(){
  return t(`<h1 id="modalTitle">听评说明</h1>
   <p>欢迎参加这次听评！我们想请你听几段编辑后的音乐，你的评价对我们很有帮助。</p>
   <p><strong>听评步骤</strong></p>
   <ul>
   <li><strong>先听“原曲”</strong>，这是需要编辑的音乐片段。</li>
   <li><strong>阅读“原曲描述”</strong>，了解原来的音乐是什么样的。例如，“一段饱含感情的男声演唱”。</li>
   <li><strong>阅读“目标描述”</strong>，了解音乐需要变成什么样。例如，“一段音色明亮的长笛演奏”。</li>
   <li><strong>再听“编辑结果”</strong>，这是计算机尝试按要求编辑后的音乐。请你判断编辑效果如何。</li>
   </ul>
   <p><strong>听评提示</strong>　听到足以判断时就可以继续，无需等音频播完。不同版本听起来可能很相似，这是正常的。请相信自己的听感，独立评价每个结果。</p>
   <p><strong>请佩戴耳机</strong>，以获得更好的聆听体验。答案没有对错，我们重视你的真实感受。谢谢你的帮助！</p>`,
   `<h1 id="modalTitle">Instructions</h1>
   <p>Welcome! In this listening test, you'll help us evaluate some edited music clips. Your evaluation will be of great help to us.</p>
   <p><strong>What you'll do:</strong></p>
   <ul>
   <li><strong>First, you'll hear the "Source Music"</strong> — this is the original music clip that we want to modify.</li>
   <li><strong>You'll see a "Source Prompt"</strong> — a text description of what the original music sounds like (e.g., "A recording of soulful male vocals").</li>
   <li><strong>You'll see a "Target Prompt"</strong> — a description of how we want to change the music (e.g., "A recording of bright flute").</li>
   <li><strong>Then, you'll hear an "Edited Result"</strong> — this is the computer's attempt to apply that change. Your task is to judge how well it worked.</li>
   </ul>
   <p><strong>Listening tips</strong> You may move on as soon as you can judge a clip. You may hear very similar audio clips across different results. This is normal and expected. Please trust your intuition and rate each result based on what you hear.</p>
   <p><strong>Please use headphones</strong> for the best listening experience. There are no right or wrong answers—we value your honest opinion. Thank you for your help!</p>`);
}
function showDialog(reset){
  pauseAll();
  const modal=$('modal');
  modal.innerHTML=`<div class="guide">${reset?
    `<h1 id="modalTitle">${t('重新开始？','Start over?')}</h1><p>${t('这会清除此浏览器中本卷的评分和进度。已下载的文件仍然保留。','This clears the saved ratings for this form. Downloaded files are unaffected.')}</p>`:
    instructions()}
    <div class="actions"><button id="close" class="${reset?'':'primary'}">${reset?t('取消','Cancel'):t('返回听评','Close')}</button>
    ${reset?`<button class="primary" id="confirm">${t('清除并重新开始','Clear and restart')}</button>`:''}</div></div>`;
  $('close').onclick=()=>modal.close();
  if(reset)$('confirm').onclick=()=>{
    modal.close();
    detach();
    try{localStorage.removeItem(key)}catch{}
    state={...fresh(),en:state.en};playback.clear();view='intro';render();scrollTo(0,0);
  };
  modal.showModal();
}
$('help').onclick=()=>showDialog(false);
function download(name,type,body){
  const link=document.createElement('a');
  link.download=name;link.href=URL.createObjectURL(new Blob([body],{type}));
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
function backupPanel(){
  return `<div class="filetools">
    ${state.started?`<button class="link" id="backup">${t('下载进度备份','Download progress backup')}</button>`:''}
    <button class="link" id="import">${t('从备份恢复','Restore progress')}</button>
    <input type="file" id="file" accept=".json" hidden>
    <span role="status" id="transfer"></span>
  </div>`;
}
function bindFiles(){
  if($('backup'))$('backup').onclick=()=>{
    download('progress-'+state.id+'.json','application/json',JSON.stringify(state));
    $('transfer').textContent=t('请保留 JSON 文件，供恢复进度时使用。','Keep this JSON file to restore progress.');
  };
  $('import').onclick=()=>$('file').click();
  $('file').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    if(!file)return;
    try{
      if(file.size>100000)throw Error();
      const s=JSON.parse(await file.text());
      if(!valid(s)||s.phase==='done')throw Error();
      if(state.started&&!confirm(t('恢复备份将替换当前进度。继续吗？','Replace your current progress with this backup?')))return;
      detach();playback.clear();state=s;state.syncEnabled=false;openView(s.phase==='playing'?'intro':s.phase);
      if($('transfer'))$('transfer').textContent=t('进度已恢复。','Progress restored.');
    }catch{
      if($('transfer'))$('transfer').textContent=t('请选择本版问卷下载的进度 JSON。','Please select a progress JSON from this study.');
    }
  };
}
function intro(){
  $('screen').innerHTML=`<section class="guide">${instructions()}
    <div class="note">${t('最多 3 轮，每轮 6 题，每题 9 个编辑结果。每题的原曲和各个编辑结果都要播放。听到足以判断时即可评分并继续，无需听满 10 秒。请保持音量一致，可随时重听。每轮结束后请休息。进度保存在当前浏览器。请用同一链接继续，换网站前请先下载进度备份。开始或继续后，每个听过且评完三项的结果都会自动提交，包括已有进度中的结果。只收集随机编号、呈现顺序和评分。可以随时结束。不需要填写姓名或邮箱。',
    'Rate up to 3 rounds of 6 tasks, with 9 edited results per task. Play the source and each edited result. Once you can judge a clip, you can rate it and move on without waiting for all 10 seconds. Keep the volume steady and replay as needed. Take a break between rounds. Progress is saved in this browser for this site. Use the same link to resume. Starting or resuming sends completed ratings automatically, including previous progress. Only your random ID, presentation order and ratings are collected. You can finish at any time. No name or email is required.')}</div>
    <div class="actions">${state.started?`<button class="link" id="reset">${t('重新开始','Start over')}</button> <span>${total()} / 162 ${t('已完成','completed')}</span>`:''}
    <button class="primary" id="start">${state.started?t('继续第 '+rnd(state.q)+' 轮','Resume round '+rnd(state.q)):t('开始第 1 轮','Start round 1')}</button></div>
    ${backupPanel()}
  </section>`;
  if(state.started)$('reset').hidden=true;
  $('start').onclick=()=>{state.started=true;state.syncEnabled=true;openView('task')};
  bindFiles();
}
function rest(){
  const done=state.phase==='break',r=state.unlocked;
  $('screen').innerHTML=`<section class="done">
    <h1>${done?t('第 '+r+' 轮已完成','Round '+r+' complete'):t('听评已暂停','Listening paused')}</h1>
    <p>${t('已完成 '+total()+' / 162 个编辑结果。',total()+' of 162 results rated.')}</p>
    <p>${done?t('请休息一会儿，准备好后再开始下一轮。','Please take a break before the next round. '):''}
    ${canSave?t('进度已保存在此浏览器中。下次用同一浏览器打开此链接即可继续。','Your progress is saved in this browser. Reopen this link here to continue.'):''}</p>
    <p>${t('若要换设备或清理浏览器，请先下载进度备份。用问卷首页的“从备份恢复”继续。','Before changing devices or clearing browser data, download a progress backup. Use “Restore progress” on the instructions page to continue.')}</p>
    <div class="actions"><button id="review">${t('检查本轮评分','Review this round')}</button>
    <button class="primary" id="continue">${done?t('开始第 '+(r+1)+' 轮','Start round '+(r+1)):t('继续评测','Resume')}</button></div>
    ${backupPanel()}</section>`;
  bindFiles();
  $('review').onclick=()=>{state.syncEnabled=true;state.phase='playing';move((rnd(state.q)-1)*PER_SET)};
  $('continue').onclick=()=>{
    state.syncEnabled=true;
    if(done){
      state.q=state.unlocked*PER_ROUND;state.a=0;state.unlocked++;state.phase='playing';
    }
    openView('task');
  };
}
function wire(id,a){
  const p=$(id),token=current(a);
  tracks.push(p);
  const memory=playback.get(token)||{time:0};
  playback.set(token,memory);
  p.capture=()=>{
    if(!p.duration)return;
    memory.time=p.ended?0:p.currentTime;
    if(state.heard[token])return;
    // A real played interval counts. Seeking or loading metadata alone does not.
    const played=p.played;
    for(let i=0;i<played.length;i++){
      if(played.end(i)>played.start(i)){
        state.heard[token]=true;
        save();update();
        return;
      }
    }
  };
  p.onloadedmetadata=()=>{if(memory.time>0&&memory.time<p.duration-.02)p.currentTime=memory.time};
  p.volume=state.volume;
  p.onvolumechange=()=>{
    if(p.volume===state.volume)return;
    state.volume=p.volume;save();
    for(const other of tracks)if(other!==p)other.volume=state.volume;
  };
  p.onplay=()=>pauseAll(p);
  p.ontimeupdate=p.onpause=p.onended=p.capture;
  p.onerror=()=>message(t('音频加载失败。请检查网络并刷新页面。','Audio failed to load. Check your connection and reload.'),true);
  p.src='./audio/'+token+'.wav';
}
function metric(d,i){
  const questions=[
   [t('目标达成度','Relevance'),t('编辑结果在多大程度上实现了目标描述中的变化？','To what extent does the edited audio achieve the requested change?'),t('如果能清楚、持续地听到目标描述要求的变化，请给高分。','A high score means the change specified by the target prompt is clearly audible and consistently realized.')],
   [t('内容保留度','Consistency'),t('除要求改变的部分外，原曲的音乐内容和演奏结构保留得如何？','Apart from the attributes that the instruction asks to change, to what extent does the edited audio preserve the musical content and performance structure of the source?'),t('更换乐器时，请关注旋律、节奏与乐句。目标明确要求的变化不扣分。','For instrument changes, focus on melody, rhythm, and phrasing. Do not penalize changes explicitly requested by the instruction.')],
   [t('整体音乐质量','Overall Musical Quality'),t('考虑失真、噪音和不自然的中断，编辑后的音乐听起来有多清晰、自然、连贯？','How clear, natural, and coherent does the edited audio sound, considering distortion, noise, and unnatural interruptions?'),t('根据实际听感评判音质，避免个人曲风偏好影响打分。音乐连贯且听感缺陷少时，请给高分。','Judge audible quality rather than personal style preference. A high score means coherent music with few audible defects.')]
  ];
  const [name,question,hint]=questions[i];
  const scale=t(['很差','较差','一般','良好','优秀'],['Bad','Poor','Fair','Good','Excellent']);
  const picked=scores(state.q,state.a)[d];
  return `<section class="question" id="m${d}" role="radiogroup" aria-labelledby="title${d}" aria-describedby="hint${d}">
    <p id="title${d}"><strong>${t('问题 '+(i+1)+'（'+name+'，'+d+'）','Question '+(i+1)+' ('+name+', '+d+'):')}</strong> ${question}</p>
    <div class="hint" id="hint${d}">${hint}</div>
    <div class="choices">${scale.map((s,j)=>`<label><span>${j+1}: <span>${s}</span></span><input type="radio" name="${d}" value="${j+1}" ${picked===j+1?'checked':''}></label>`).join('')}</div>
    <div class="status" id="na${d}" ${picked===null?'':'hidden'}>${t('已选“无法判断”','Marked as unable to judge')}</div>
  </section>`;
}
function task(){
  const x=study.tasks[state.order[state.q].i];
  const prompt=(k,i,title)=>`<p><strong>${title}</strong></p><div class="prompt">${!state.en&&x.zh[i]?safe(x.zh[i])+'<small lang="en">'+safe(x[k])+'</small>':safe(x[k])}</div>`;
  $('screen').innerHTML=`<article class="result">
    <div class="position">${t('第 '+rnd(state.q)+' / 3 轮　 第 '+(state.q%6+1)+' / 6 题','Round '+rnd(state.q)+' of 3　·　Task '+(state.q%6+1)+' of 6')}</div>
    <h3>${t('编辑结果 ','Edited Result ')}${state.a+1}</h3>
    <h4>${t('原曲与提示文本','Source Music &amp; Prompts')}</h4>
    <p><strong>${t('原曲','Source Music:')}</strong></p>
    <audio controls preload="auto" id="source" aria-label="${t('原曲','Source Music')}"></audio>
    ${prompt('source',0,t('原曲描述','Source Prompt:'))}
    ${prompt('target',1,t('目标描述','Target Prompt:'))}
    <div class="edited"><span class="editpos">${state.a+1} / 9</span><h4>${t('编辑结果','Edited Result')}</h4>
    <audio controls preload="auto" id="edit" aria-label="${t('编辑结果','Edited Result')}"></audio></div>
    <div class="ratings">${dims.map(metric).join('')}</div>
  </article>
  <details ${Object.values(scores(state.q,state.a)).includes(null)?'open':''}>
    <summary>${t('有无法判断的项目？','Unable to judge a question?')}</summary>
    <p>${t('仅勾选无法判断的项目。选择 1–5 分即可取消该标记。','Mark only the questions you cannot judge. Choose a numeric score to undo this choice.')}</p>
    <div class="missing">${dims.map((d,i)=>`<label><input type="radio" name="${d}" value="NA" ${scores(state.q,state.a)[d]===null?'checked':''}>${t('问题 ','Question ')}${i+1} (${d})</label>`).join('')}</div>
  </details>
  <div class="navline"><div class="switch">
    <select id="jump" aria-label="${t('跳至题目','Jump to task')}"></select>
    <select id="slot" aria-label="${t('切换结果','Jump to result')}"></select>
  </div><span id="count"></span></div>
  <div class="status" role="status" id="msg"></div>
  <div class="actions"><button id="prev" ${state.q===0&&!state.a?'disabled':''}>${t('上一个','Previous')}</button>
  <button class="link" id="pause">${t('暂停并保存','Save &amp; pause')}</button>
  <button id="next" class="primary"></button></div>`;
  wire('source',-1);wire('edit',state.a);
  $('jump').onchange=()=>{
    const q=+$('jump').value;
    move(q*SLOTS+(seq(SLOTS).find(a=>!ready(q,a))??0));
  };
  $('slot').onchange=()=>move(state.q*SLOTS+ +$('slot').value,true);
  $('pause').onclick=()=>openView('pause');
  for(const input of document.querySelectorAll('input[type=radio]'))input.onchange=()=>{
    const response=state.answers[current()]??={};
    response[input.name]=input.value==='NA'?null:+input.value;
    $('m'+input.name).classList.remove('invalid');
    $('na'+input.name).hidden=input.value!=='NA';
    save();update();
  };
  $('prev').onclick=()=>move(state.q*SLOTS+state.a-1,true);
  $('next').onclick=advance;
  update();
}
function message(text,error=false){
  $('msg').textContent=text;
  $('msg').classList.toggle('error',error);
}
function update(){
  if(!$('count'))return;
  const n=total(),r=rnd(state.q);
  $('count').textContent=t('本轮 '+roundDone(r)+' / 54　共 '+n+' / 162','Round '+roundDone(r)+' / 54　Total '+n+' / 162');
  $('jump').replaceChildren();
  for(let q=0;q<state.unlocked*PER_ROUND;q++){
    const title=t('第 '+rnd(q)+' 轮 · 第 '+(q%PER_ROUND+1)+' 题','Round '+rnd(q)+' · Task '+(q%PER_ROUND+1));
    $('jump').add(new Option(title+(nDone(q)===SLOTS?' ✓':''),String(q),false,q===state.q));
  }
  $('slot').replaceChildren();
  for(let a=0;a<SLOTS;a++){
    const name=t('结果 ','Result ')+(a+1)+(ready(state.q,a)?' ✓':'');
    $('slot').add(new Option(name,String(a),false,a===state.a));
  }
  const pos=nextPosition();
  $('next').textContent=n===TOTAL?t('结束评测','Finish'):
      pos<0?t('完成本轮','Finish round'):
      Math.floor(pos/SLOTS)===state.q?t('下一个结果','Next result'):t('下一题','Next task');
  message(!state.heard[current(-1)]?t('请先播放原曲，听到能判断即可。','Play the source until you can judge it.'):
          !state.heard[current()]?t('请播放当前编辑结果，听到能判断即可。','Play the edited result until you can judge it.'):
          !filled(state.q,state.a)?t('请完成三项评分。','Please answer all three questions.'):t('已完成本次评分。','All three questions answered.'));
}
function move(pos,focusEdit=false){
  const same=!!$('edit')&&state.q===Math.floor(pos/SLOTS);
  detach();
  state.q=Math.floor(pos/SLOTS);state.a=pos%SLOTS;
  view='task';render();
  if(same&&focusEdit&&state.heard[current(-1)]){
    const heading=document.querySelector('.edited');
    scrollTo(0,Math.max(0,heading.getBoundingClientRect().top+scrollY-128));
  }else scrollTo(0,0);
}
function nextPosition(){
  const i=state.q*SLOTS+state.a, limit=state.unlocked*PER_SET;
  for(let step=1;step<=limit;step++){
    const idx=(i+step)%limit;
    if(!ready(Math.floor(idx/SLOTS),idx%SLOTS))return idx;
  }
  return -1;
}
function advance(){
  pauseAll();
  for(const p of tracks)p.capture();
  if(!state.heard[current(-1)] || !state.heard[current()]){
    const source=!state.heard[current(-1)];
    message(source?t('请先播放原曲。','Please play the source clip first.'):t('请先播放当前编辑结果。','Please play the edited result first.'),true);
    const p=$(source?'source':'edit');
    if(p.ended)p.currentTime=0;
    p.focus();p.scrollIntoView({block:'center'});
    return;
  }
  const missing=dims.filter(d=>!Object.hasOwn(scores(state.q,state.a),d));
  if(missing.length){
    for(const d of missing)$('m'+d).classList.add('invalid');
    message(t('请补全评分。','Please complete the missing ratings.'),true);
    $('m'+missing[0]).querySelector('input').focus();
    return;
  }
  const pos=nextPosition();
  if(pos>=0){move(pos,true);return}
  state.phase=total()===TOTAL?'done':'break';
  // The review button should return to the just-completed round.
  detach();state.q=state.unlocked*PER_ROUND-1;state.a=SLOTS-1;
  openView(state.phase);
}
// A snapshot keeps the 162 display positions. Empty positions are never scored.
let waiting=false, busy=false, failure=0, retryTimer, flightTicket=null;
let observed='', confirmed='', currentOwner=null, pending=null;
function rowsForUpload(){
  return state.order.flatMap(({i,slots},q)=>slots.map((slot,a)=>ready(q,a)?[
    tasks[i].code,slot,...dims.map(d=>scores(q,a)[d])
  ]:null));
}
function backupRatings(){
  if(!total()||!valid(state))return;
  const rows=['anonymous_id,form,version,round,question,candidate,task_order,display_slot,REL,CON,OMQ'];
  rowsForUpload().forEach((row,i)=>{
    if(!row)return;
    const [question,alias,...values]=row;
    rows.push([state.id,study.form,study.version,1+Math.floor(i/PER_SET),question,alias,1+Math.floor(i/SLOTS),i%9+1,...values].join(','));
  });
  download('ratings-full180-'+state.id+'.csv','text/csv;charset=utf-8',rows.join('\r\n')+'\r\n');
}
async function post(path,data){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),16000);
  try{
    const res=await fetch('https://listening-study-180.steelytune64.chatgpt.site/api/'+path,{method:'POST',cache:'no-store',credentials:'omit',keepalive:true,
      headers:{'Content-Type':'application/json','X-Listening-Study':study.version},
      body:JSON.stringify(data),signal:controller.signal});
    if(!res.ok)throw Error(String(res.status));
    return await res.json();
  }finally{clearTimeout(timer)}
}
async function proof(s){
  // The original random presentation order survives restoring a pre-update backup.
  const seed=[s.id,s.version,s.order.map(x=>[x.i,x.slots])];
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(seed)));
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
function showSync(){
  const box=$('syncInfo');
  if(!box)return;
  const n=total(), ok=state.submitted===true||(!!confirmed&&confirmed===observed);
  const stop=view==='stopped'||view==='done';
  const failed=failure!==0;
  $('syncText').textContent=!n?t('每评完一个结果，三项评分会自动提交。','Each completed result is submitted automatically.'):
    ok?t('已同步 '+n+' 个结果。'+(stop?'感谢你的参与，可以关闭页面了。':''),n+' results saved online.'+(stop?' Thank you! You can close this page.':'')):
    !state.syncEnabled?t('已有 '+n+' 个结果。继续或提交时会同步已有评分。',n+' results ready. Resume or submit to sync these ratings.'):
    failure===409?t('服务器已有另一份进度，未覆盖。请下载 CSV 交给邀请人。','Existing progress was preserved. Send the CSV backup to the organizer.'):
    failed?t('同步未确认，请检查网络并重试，或下载 CSV 交给邀请人。','Sync not confirmed. Retry or send the backup CSV to the organizer.'):
    t('正在同步 '+n+' 个结果，请等到显示“已同步”后再关闭。','Saving '+n+' results. Wait for confirmation before closing.');
  $('syncText').classList.toggle('error',failed);
  $('early').hidden=!n||stop;
  $('retry').hidden=!failed||busy;
  $('export').hidden=!n||(!stop&&!failed);
  if($('finishTitle'))$('finishTitle').textContent=ok?t('评分已提交','Ratings received'):t('本次听评结束','End of session');
}
function syncControls(){
  const el=document.createElement('div');
  el.id='syncInfo';el.className='filetools';
  el.innerHTML='<span id="syncText" role="status"></span><button class="link" id="early" hidden></button><button id="retry" hidden></button><button class="link" id="export" hidden></button>';
  $('screen').append(el);
  $('early').textContent=t('提交已有评分并结束','Submit current ratings & finish');
  $('early').onclick=()=>{pauseAll();if(!total())return;state.syncEnabled=true;openView('stopped');retrySync()};
  $('retry').textContent=t('重新同步','Try again');
  $('retry').onclick=retrySync;
  $('export').textContent=t('下载评分备份 CSV','Save a copy (CSV)');
  $('export').onclick=backupRatings;
}
function finish(){
  $('screen').innerHTML='<section class="done"><h1 id="finishTitle"></h1><p>'+t('已评价 ','Rated ')+total()+' / 162</p><p>'+t('匿名编号 ','Anonymous ID ')+state.id+'</p>'+
    (state.phase==='done'?'':'<button id="resume">'+t('继续评测','Resume')+'</button>')+'</section>';
  if($('resume'))$('resume').onclick=()=>openView(state.phase==='break'?'break':'task');
}
function retrySync(){
  clearTimeout(retryTimer);failure=0;flightTicket=null;
  scheduleSync();
}
function scheduleSync(){
  if(currentOwner!==state){
    clearTimeout(retryTimer);
    currentOwner=state;observed=confirmed='';failure=0;pending=null;flightTicket=null;
  }
  if(!state.started||state.submitted===true||!state.syncEnabled||!total()){showSync();return}
  const rows=rowsForUpload(),fingerprint=JSON.stringify(rows);
  if(observed!==fingerprint){
    observed=fingerprint;
    state.revision=Math.max(Date.now(),Number.isSafeInteger(state.revision)?state.revision+1:1);
    if(canSave)try{localStorage.setItem(key,JSON.stringify(state))}catch{canSave=false}
    pending={s:state,rows,rev:state.revision,fingerprint};
    failure=0;clearTimeout(retryTimer);
  }
  if(!busy&&!failure&&pending&&!waiting){
    waiting=true;
    queueMicrotask(()=>{waiting=false;sendPending()});
  }
  showSync();
}
async function sendPending(){
  if(busy||!pending||failure)return;
  const item=pending,{s,rows,rev,fingerprint}=item,{id}=s;
  busy=true;showSync();
  try{
    const syncKey=await proof(s);
    let tok=flightTicket;
    if(!tok||tok.id!==id||Date.now()-tok.start>480000){
      tok={...await post('ticket',{id}),id,start:Date.now()};
      flightTicket=tok;
    }
    const reply=await post('submit',{id,version:study.version,form:study.form,time:tok.time,sig:tok.sig,syncKey,rev,rows});
    if(!reply.ok||reply.id!==id||reply.count!==rows.filter(Boolean).length)throw Error();
    if(s===state){
      confirmed=fingerprint;
      if(item===pending)pending=null;
      failure=0;
    }
  }catch(e){
    if(item===pending&&state===s){
      flightTicket=null;failure=Number(e.message)||-1;
      if(failure!==409){clearTimeout(retryTimer);retryTimer=setTimeout(retrySync,12000)}
    }
  }finally{
    busy=false;
    if(!failure&&pending)sendPending();
    showSync();
  }
}
window.addEventListener('online',retrySync);
window.addEventListener('pageshow',()=>{if(failure&&failure!==409)retrySync()});
if(state.phase==='done'&&!state.submitted)state.syncEnabled=true;
render();
