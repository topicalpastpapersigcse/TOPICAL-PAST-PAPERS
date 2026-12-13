/* Study Hub 2.0: local study state and lazy-loaded PDF reader */
(() => {
'use strict';
const q = s => document.querySelector(s);
const saveKey='igcse-saved-topics-v2', recentKey='igcse-recent-topic-v2', completeKey='igcse-completed-topics';
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key)||'null')??fallback}catch{return fallback}};
const write=(key,val)=>{try{localStorage.setItem(key,JSON.stringify(val));return true}catch{showToast('Your browser did not allow saving progress.');return false}};
const setOf=key=>{const value=read(key,[]);return new Set(Array.isArray(value)?value:[])};
const topicLink=t=>'topical-papers.html?subject='+encodeURIComponent(t.subject)+'&build=51&topic='+encodeURIComponent(t.id);
const topicById=id=>topics.find(t=>t.id===id);
function refresh(){
  const completed=setOf(completeKey), saved=setOf(saveKey), done=topics.filter(t=>completed.has(t.id)).length;
  const pct=Math.round(done/topics.length*100);
  updateProgress();
  if(q('#topicCountStat'))q('#topicCountStat').textContent=topics.length;
  if(q('#hubHeroProgress'))q('#hubHeroProgress').textContent=pct+'%';
  if(q('#hubHeroBar'))q('#hubHeroBar').style.width=pct+'%';
  if(q('#hubPlanRing'))q('#hubPlanRing').style.setProperty('--hub-angle',pct*3.6+'deg');
  if(q('#hubDoneCount'))q('#hubDoneCount').textContent=done;
  if(q('#hubSavedCount'))q('#hubSavedCount').textContent=topics.filter(t=>saved.has(t.id)).length;
  document.querySelectorAll('[data-hub-complete]').forEach(b=>{const yes=completed.has(b.dataset.hubComplete);b.setAttribute('aria-pressed',String(yes));b.textContent=yes?'✓ Completed':'○ Mark complete'});
  document.querySelectorAll('[data-hub-save]').forEach(b=>{const yes=saved.has(b.dataset.hubSave);b.setAttribute('aria-pressed',String(yes));b.textContent=yes?'★ Saved':'☆ Save'});
  const resume=q('#hubResume'), recent=read(recentKey,null), last=topicById(recent?.id);
  if(resume&&last){resume.href=topicLink(last);resume.querySelector('small').textContent='CONTINUE STUDYING';resume.querySelector('b').textContent=last.title}
  const box=q('#hubSaved');
  if(box){
    box.replaceChildren();const list=document.createElement('div');list.className='hub-saved-list';
    const selected=topics.filter(t=>saved.has(t.id));
    if(!selected.length){const p=document.createElement('p');p.className='hub-empty';p.textContent='Save topics from any subject to build your personal revision list.';box.append(p)}
    else {for(const t of selected){const row=document.createElement('div');row.className='hub-saved-row';const a=document.createElement('a');a.href=topicLink(t);a.textContent=t.title;const small=document.createElement('small');small.textContent=subjectMeta[t.subject].name;a.append(small);const b=document.createElement('button');b.type='button';b.dataset.hubRemove=t.id;b.textContent='Remove';row.append(a,b);list.append(row)}box.append(list)}
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-hub-complete],[data-hub-save],[data-hub-remove]');if(!b)return;
  const id=b.dataset.hubComplete||b.dataset.hubSave||b.dataset.hubRemove;if(!topicById(id))return;
  const key=b.dataset.hubComplete?completeKey:saveKey;const set=setOf(key);
  if(b.dataset.hubRemove||set.has(id))set.delete(id);else set.add(id);
  if(write(key,[...set]))refresh();
});
new MutationObserver(refresh).observe(q('#topicGrid'),{childList:true});
const search=q('#globalSearch'), results=q('#hubSearchResults');
if(search&&results)search.addEventListener('input',()=>{
  const term=search.value.trim().toLowerCase();results.replaceChildren();results.hidden=!term||!!currentSubject;if(results.hidden)return;
  const found=topics.filter(t=>(t.title+' '+t.subtopics.join(' ')+' '+subjectMeta[t.subject].name+' '+subjectMeta[t.subject].code).toLowerCase().includes(term)).slice(0,12);
  const h=document.createElement('h3');h.textContent=found.length?'Matching topics':'No matching topics';results.append(h);
  for(const t of found){const a=document.createElement('a');a.href=topicLink(t);a.textContent=t.title;const small=document.createElement('small');small.textContent=subjectMeta[t.subject].name+' · '+t.count+' questions';a.append(small);results.append(a)}
});
const requestedTopic=topicById(new URLSearchParams(location.search).get('topic'));
if(requestedTopic&&currentSubject===requestedTopic.subject&&document.body.classList.contains('topical-only-page')){q('#topicSearch').value=requestedTopic.title;renderSubjectPage(currentSubject,requestedTopic.title)}
refresh();
// The same access check in app.js runs before invoking this reader.
const dialog=document.createElement('dialog');dialog.id='hubReader';dialog.setAttribute('aria-label','Study Hub paper reader');
dialog.innerHTML='<div class="hub-reader-shell"><header class="hub-reader-header"><div class="hub-reader-title"><b id="hubReaderTitle">Paper reader</b><small id="hubReaderSubtitle"></small></div><a id="hubReaderNative" target="_blank" rel="noopener noreferrer">Open PDF ↗</a><button type="button" id="hubReaderClose" aria-label="Close reader">Close ×</button></header><div class="hub-reader-toolbar"><button id="hubPrev" type="button" aria-label="Previous page">‹ Prev</button><input id="hubPage" type="number" min="1" value="1" aria-label="Page number"><output id="hubTotal">/ —</output><button id="hubNext" type="button" aria-label="Next page">Next ›</button><button id="hubMinus" type="button" aria-label="Zoom out">−</button><button id="hubZoom" type="button" title="Reset to 100% zoom">100%</button><button id="hubPlus" type="button" aria-label="Zoom in">+</button><button id="hubFit" type="button">Fit width</button><button id="hubSwitch" type="button">Mark scheme</button></div><div class="hub-reader-stage" id="hubStage"><div id="hubStatus" class="hub-reader-status" role="status" aria-live="polite"></div><canvas id="hubCanvas" hidden aria-label="Current PDF page"></canvas></div></div>';
document.body.append(dialog);
const el=id=>document.getElementById(id);
let documentPdf=null, loadTask=null, renderTask=null, generation=0, drawGeneration=0, pageNo=1, scale=1, activeTopic=null, activeKind='questions', pdfLibPromise=null;
const cdn='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/';
function lib(){if(!pdfLibPromise)pdfLibPromise=import(cdn+'pdf.min.mjs').then(m=>{m.GlobalWorkerOptions.workerSrc=cdn+'pdf.worker.min.mjs';return m}).catch(e=>{pdfLibPromise=null;throw e});return pdfLibPromise}
function status(message){el('hubStatus').textContent=message;el('hubStatus').hidden=!message}
function controls(){const total=documentPdf?.numPages||0;el('hubPage').value=pageNo;el('hubPage').max=total||1;el('hubPage').disabled=!total;el('hubTotal').textContent='/ '+(total||'—');el('hubPrev').disabled=!total||pageNo<=1;el('hubNext').disabled=!total||pageNo>=total;el('hubZoom').textContent=Math.round(scale*100)+'%';for(const id of ['hubMinus','hubPlus','hubFit','hubZoom'])el(id).disabled=!total}
async function draw(fit=false){
  if(!documentPdf)return;const token=++drawGeneration, doc=documentPdf;
  if(renderTask){const previous=renderTask;previous.cancel();try{await previous.promise}catch{}if(token!==drawGeneration)return;renderTask=null}
  try{
    const page=await doc.getPage(pageNo);if(token!==drawGeneration||doc!==documentPdf)return;
    const base=page.getViewport({scale:1});
    if(fit)scale=Math.min(2,Math.max(.25,(el('hubStage').clientWidth-36)/(base.width*96/72)));
    const vp=page.getViewport({scale:scale*96/72}), canvas=el('hubCanvas');
    const dpr=Math.min(window.devicePixelRatio||1,2);
    canvas.width=Math.ceil(vp.width*dpr);canvas.height=Math.ceil(vp.height*dpr);canvas.style.width=vp.width+'px';canvas.style.height=vp.height+'px';
    canvas.hidden=false;status('');controls();el('hubStage').scrollTop=0;
    const task=page.render({canvasContext:canvas.getContext('2d'),viewport:vp,transform:dpr===1?null:[dpr,0,0,dpr,0,0]});renderTask=task;await task.promise;if(renderTask===task)renderTask=null;
  }catch(e){if(token===drawGeneration&&e.name!=='RenderingCancelledException'){el('hubCanvas').hidden=true;status('This page could not be rendered. Use Open PDF above.');console.error(e)}}
}
function stop(){generation++;drawGeneration++;if(renderTask){renderTask.cancel();renderTask=null}if(loadTask){loadTask.destroy().catch(()=>{});loadTask=null}documentPdf=null}
async function open(topic,kind){
  if(!(subjectMeta[topic.subject].access==='free'||isPremiumActive())){showPremium();return}
  const file=kind==='answers'?topic.answers:topic.questions;if(!file)return;
  stop();const token=generation;activeTopic=topic;activeKind=kind;pageNo=1;scale=1;
  const url=new URL(file,location.href);url.hash='page=1&zoom=100';el('hubReaderNative').href=url.href;url.hash='';
  el('hubReaderTitle').textContent=topic.title;el('hubReaderSubtitle').textContent=subjectMeta[topic.subject].name+' · '+(kind==='answers'?'Mark scheme':'Question paper');
  el('hubSwitch').hidden=!topic.answers;el('hubSwitch').textContent=kind==='answers'?'Question paper':'Mark scheme';el('hubCanvas').hidden=true;status('Loading paper…');controls();
  if(!dialog.open)dialog.showModal();
  if(write(recentKey,{id:topic.id,kind}))refresh();
  try{const pdfjs=await lib();if(token!==generation)return;const task=pdfjs.getDocument({url:url.href,isEvalSupported:false});loadTask=task;const loaded=await task.promise;if(token!==generation)return;documentPdf=loaded;controls();await draw()}
  catch(e){if(token===generation){status('The built-in reader could not load this file. Open PDF above to continue.');console.error(e)}}
}
window.studyHubOpenPaper=open;
function go(n){if(!documentPdf)return;pageNo=Math.max(1,Math.min(documentPdf.numPages,Math.round(Number(n)||1)));controls();draw()}
function zoom(n){scale=Math.max(.25,Math.min(3,n));controls();draw()}
el('hubPrev').onclick=()=>go(pageNo-1);el('hubNext').onclick=()=>go(pageNo+1);el('hubPage').onchange=e=>go(e.target.value);
el('hubMinus').onclick=()=>zoom(scale-.25);el('hubPlus').onclick=()=>zoom(scale+.25);el('hubZoom').onclick=()=>zoom(1);el('hubFit').onclick=()=>draw(true);
el('hubSwitch').onclick=()=>{if(activeTopic)open(activeTopic,activeKind==='answers'?'questions':'answers')};
el('hubReaderClose').onclick=()=>dialog.close();dialog.addEventListener('close',stop);
dialog.addEventListener('keydown',e=>{if(e.target.tagName==='INPUT')return;if(e.key==='ArrowRight'){e.preventDefault();go(pageNo+1)}if(e.key==='ArrowLeft'){e.preventDefault();go(pageNo-1)}});
})();
