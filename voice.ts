import {icon as i} from './icons'
import type {Snapshot} from './model'
import {formats, MAX_AUDIO, MAX_TEXT, MAX_SECONDS, CLIENT_MS, type DraftResult} from './draft-model'
import {reviewMarkup, bindReview} from './review-ui'

const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const time=(sec:number)=>[Math.floor(sec/60),Math.floor(sec%60)].map(n=>String(n).padStart(2,'0')).join(':')
const tools=[['record','mic','Record'],['upload','upload','Upload audio'],['text','edit','Type note'],['sample','play','Replay sample']]
const wave=()=>`<span class="wave" aria-hidden="true">${[6,13,23,12,17,8,21,29,15,10,20,11,6].map((h,k)=>`<b style="height:${h}px;animation-delay:-${k*117}ms"></b>`).join('')}</span>`
export function captureBar(){
  return `<section class="card capturebar" aria-labelledby="capTitle">
  <button class="pf-mic" data-do="voice" data-id="record" aria-label="Record a visit note">${i('mic',40)}</button>
  <div class="pf-captext"><h2 id="capTitle">Record a visit</h2><sub>Speak in Hindi, English or Hinglish. You review and confirm every field before anything is saved.</sub></div>
  <div class="source-choices" role="group" aria-label="Other ways to add a visit note">${tools.slice(1).map(([mode,icon,label])=>`<button data-do="voice" data-id="${mode}">${i(icon,17)}${mode==='sample'?'Sample replay (demo)':label}</button>`).join('')}</div></section>`
}

export function micProblem(name:string){
  if(['NotAllowedError','PermissionDeniedError','SecurityError'].includes(name))return 'Microphone permission denied. Allow microphone access for this site, or upload audio or type a note.'
  if(name==='NotFoundError')return 'No microphone found. Connect a microphone or use another input.'
  if(name==='NotReadableError')return 'The microphone is busy. Close other recording apps and retry.'
  return 'Recording is unavailable here. Try a browser with microphone support on localhost or HTTPS.'
}

// The editable review screen now lives in review-ui.ts.

type Display=(title:string,body:string)=>void
const button=(act:string,label:string,icon:string,style='white')=>`<button type="button" class="btn ${style}" data-note="${act}">${i(icon)}${label}</button>`
const privacy='<sub class="privacy">Create live draft sends the note and fictional catalog to Gemini. Audio stays in memory for up to two minutes after a temporary error so you can retry. Close to discard.</sub>'
const tabs=(mode:string)=>`<div class="note-tabs">${tools.map(([v,icon,label])=>
  `<button data-note="${v==='record'?'idle':v}" aria-pressed="${v===mode}">${i(icon,16)}${label}</button>`).join('')}</div>`

// A session belongs to exactly one open dialog. No binary data in storage, logs or databases.
export function openNote(dialog:HTMLDialogElement,show:Display,db:Snapshot,repId:string,initial:string) {
  const session=new AbortController()
  const {signal}=session
  let generation=0
  let recorder:MediaRecorder|undefined
  let stream:MediaStream|undefined
  let timer:number|undefined
  let audio:Blob|undefined
  let expiry:number|undefined
  let objectURL=''
  let audioCtx:AudioContext|undefined
  let raf=0
  let text=''
  let mode='record'
  let request:AbortController|undefined
  const get=<T extends HTMLElement=HTMLElement>(selector:string)=>dialog.querySelector<T>(selector)!
  const display=(html:string,title='Visit note')=>show(title,`<div class="note-panel">${html}</div>`)
  const stopTracks=()=>{if(raf&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(raf);raf=0;audioCtx?.close().catch(()=>{});audioCtx=undefined;stream?.getTracks().forEach(track=>track.stop());stream=undefined}
  function release(keepAudio=false){
    if(expiry!==undefined){window.clearTimeout(expiry);expiry=undefined}
    window.clearInterval(timer)
    if(recorder){
      recorder.onstop=recorder.ondataavailable=recorder.onerror=null
      if(recorder.state!=='inactive') recorder.stop()
      recorder=undefined
    }
    stopTracks()
    if(!keepAudio)audio=undefined
    if(objectURL){
      const player=get<HTMLAudioElement>('audio')
      if(player){ player.pause(); player.removeAttribute('src'); player.load() }
      URL.revokeObjectURL(objectURL)
      objectURL=''
    }
  }
  function cleanup(){
    generation++
    request?.abort()
    release()
    text=''
    session.abort()
    if(!dialog.open)dialog.replaceChildren()
  }
  dialog.addEventListener('close',cleanup,{signal})
  window.addEventListener('pagehide',cleanup,{signal})
  function error(message:string,retry=false){
    if(retry && audio){
      const token=generation
      display(`<div role="alert">${escape(message)}</div>
        <p>No visit saved. Audio is held only in this tab for two minutes. Closing discards it.</p>
        <div class="note-buttons">${button('analyze','Retry same recording','reset','primary')}${button('discard','Discard','x')}
        ${button('text','Type note','edit')}${button('sample','Replay sample','play')}</div>`,'Live draft unavailable')
      expiry=window.setTimeout(()=>{
        if(token===generation && dialog.open)error('The retry window expired. Record again or choose a file.')
      },120000)
      return
    }
    release()
    display(`<div role="alert">${escape(message)}</div>
      <p>No visit has been saved.${mode==='record'||mode==='upload'?' Audio has been discarded.':''}</p>
      <div class="note-buttons">${button(mode,mode==='record'?'Record again':mode==='upload'?'Choose another file':'Try again','reset','primary')}
      ${mode!=='text'?button('text','Type note','edit'):''}${mode!=='sample'?button('sample','Replay sample','play'):''}</div>`,
      mode==='sample'?'Sample unavailable':'Live draft unavailable')
  }

  function preview(blob:Blob,duration?:number){
    const mime=blob.type.split(';')[0].toLowerCase()
    if(!blob.size)return error('Empty audio. Try again.')
    if(blob.size>MAX_AUDIO)return error('Choose a file of 8 MB or less.')
    if(!formats.includes(mime))return error('Unsupported audio type. Choose WebM, MP3, OGG, M4A, FLAC or WAV.')
    audio=blob
    objectURL=URL.createObjectURL(blob)
    display(`<div class="draft-meta"><span class="tag sky">Audio ready · ${mode==='record'?'Recorded':'Uploaded'}</span>
      <span id="duration">${duration!==undefined?time(duration):''}</span></div>
      <audio controls preload="metadata" src="${objectURL}"></audio>
      <sub>${escape(mime)} · ${Math.ceil(blob.size/1024)} KB</sub>
      ${privacy}<div class="note-buttons">${button('analyze','Create live draft','pulse','primary')}
      ${button(mode,mode==='record'?'Record again':'Replace','reset')}${button('discard','Discard','x')}</div>`)
    const player=get<HTMLAudioElement>('audio')
    player.onloadedmetadata=()=>{
      if(Number.isFinite(player.duration))get('#duration').textContent=time(player.duration)
    }
  }
  async function record(){
    mode='record'
    const token=++generation
    display(`<div class="record-zone"><span class="pf-state">Requesting permission</span><span class="pf-spin" aria-hidden="true"></span><h3>Waiting for microphone access…</h3><sub>Allow the microphone in your browser prompt.</sub>
      ${button('discard','Cancel','x')}</div>`)
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)return error(micProblem('unsupported'))
    try{
      const input=await navigator.mediaDevices.getUserMedia({audio:true})
      if(token!==generation||!dialog.open){input.getTracks().forEach(track=>track.stop());return}
      stream=input
      const mimeType=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t))
      const rec=new MediaRecorder(input,mimeType?{mimeType}:undefined)
      recorder=rec
      const chunks:Blob[]=[]
      let size=0
      const start=performance.now()
      const seconds=()=>Math.floor((performance.now()-start)/1000)
      const stop=()=>{if(rec.state==='recording')rec.stop();stopTracks();window.clearInterval(timer)}
      rec.ondataavailable=e=>{
        if(e.data.size)chunks.push(e.data)
        size+=e.data.size
        if(size>MAX_AUDIO)stop()
      }
      rec.onerror=()=>error('Recording failed. Please check your microphone.')
      rec.onstop=()=>{
        if(token!==generation||!dialog.open)return
        window.clearInterval(timer)
        stopTracks()
        const blob=new Blob(chunks,{type:chunks[0]?.type||rec.mimeType})
        chunks.length=0
        recorder=undefined
        preview(blob,seconds())
      }
      rec.start(500)
      display(`<div class="record-zone recording"><span class="pf-recdot" role="status">Recording on this device</span>
        <b id="elapsed" aria-label="Elapsed recording time">00:00</b>
        <div class="pf-meter" id="pf-meter" hidden><i id="pf-level"></i></div>
        <sub id="pf-meter-note">Audio level is unavailable in this browser. Recording is still active.</sub>
        <sub>Speak naturally in Hindi, English or both. Up to 2 minutes.</sub>
        <div class="note-buttons">${button('stop','Stop recording','stop','danger')}${button('discard','Discard','x')}</div></div>`)
      get('[data-note="stop"]').onclick=stop
      // Real input level from the local microphone stream. Nothing here is simulated or uploaded.
      try{
        const Ctx=window.AudioContext||(window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext
        if(Ctx){
          const ctx=new Ctx()
          audioCtx=ctx
          const analyser=ctx.createAnalyser()
          analyser.fftSize=512
          ctx.createMediaStreamSource(input).connect(analyser)
          const data=new Uint8Array(analyser.fftSize)
          const level=get('#pf-level')
          get('#pf-meter').hidden=false
          get('#pf-meter-note').textContent='Live microphone level'
          const tick=()=>{
            analyser.getByteTimeDomainData(data)
            let peak=0
            for(const v of data)peak=Math.max(peak,Math.abs(v-128))
            level.style.transform='scaleX('+Math.min(1,peak/56)+')'
            raf=requestAnimationFrame(tick)
          }
          tick()
        }
      }catch{}
      timer=window.setInterval(()=>{
        const sec=seconds()
        get('#elapsed').textContent=time(sec)
        if(sec>=MAX_SECONDS)stop()
      },250)
    }catch(e){if(token===generation&&dialog.open)error(micProblem((e as Error).name))}
  }

  async function processNote(sample=false) {
    const token=++generation
    if(sample)mode='sample'
    if(mode==='text'){
      text=get<HTMLTextAreaElement>('#visitText').value.trim()
      if(!text){get('#visitText').focus();return}
    }
    const source=sample?'sample':audio?'audio':'text'
    const options:RequestInit=sample?{}:{method:'POST',headers:{'X-PhaseField':'draft','Content-Type':audio?.type||'application/json'},body:audio||JSON.stringify({text})}
    release(source==='audio')
    const controller=new AbortController()
    request=controller
    const timeout=window.setTimeout(()=>controller.abort(),CLIENT_MS)
    const started=performance.now()
    display(`<div class="record-zone" aria-busy="true"><span class="pf-state">${sample?'Sample · demonstration data':'Processing'}</span><span class="pf-spin" aria-hidden="true"></span>
      <h3>${sample?'Opening a saved sample visit…':'Gemini is preparing an editable review…'}</h3>
      <sub>${sample?'This is a stored example. No live AI call is made.':'Nothing is saved yet. You will check every field before confirming.'}</sub>
      <sub id="draft-wait" role="status">Draft only · No CRM changes</sub>${button('cancel','Cancel','x')}</div>`)
    const clock=window.setInterval(()=>{
      const label=get('#draft-wait')
      if(label && !sample)label.textContent='Waiting for Gemini · '+time((performance.now()-started)/1000)+' · No CRM changes'
    },1000)
    try{
      const res=await fetch(sample?'/api/drafts/sample?rep='+encodeURIComponent(repId):'/api/drafts?rep='+encodeURIComponent(repId),{...options,signal:controller.signal})
      const result=await res.json().catch(()=>null)
      if(token!==generation||!dialog.open)return
      if(!res.ok||result?.source!==source)return error(result?.error||(res.status===413?'Audio is above the 8 MB limit.':'The local draft service is unavailable. Restart PhaseField and try again.'),
        ['quota','timeout','network','provider','invalid_draft'].includes(result?.code) || (!result?.code && res.status>=500))
      release()
      text=result.draft.transcript
      display(reviewMarkup(result,db,repId), sample?'Sample visit draft':'Live visit draft')
      bindReview(dialog,result,db,repId,signal,(title,html)=>display(html,title))
    }catch{
      if(token===generation&&dialog.open)error(controller.signal.aborted?'Request timed out. Try a shorter note.':'Could not reach PhaseField. Check the local server.',true)
    }finally{window.clearInterval(clock);window.clearTimeout(timeout);options.body=null;request=undefined}
  }

  function choose(action:string){
    if(action==='analyze')return request ? undefined : processNote()
    if(action==='stop')return
    if(action==='cancel'){request?.abort();dialog.close();return}
    if(action==='sample')return processNote(true)
    generation++
    release()
    if(action==='record')return record()
    if(action==='discard'){dialog.close();return}
    if(action==='text'){
      mode='text'
      display(`${tabs(mode)}<label class="note-label">Editable visit note
        <textarea id="visitText" maxlength="${MAX_TEXT}" rows="6" placeholder="Gupta General Store gaya tha…">${escape(text)}</textarea></label>
        ${privacy}<div class="note-buttons">${button('analyze','Create live draft','pulse','primary') }${button('discard','Discard','x')}</div>`)
      const input=get<HTMLTextAreaElement>('#visitText')
      const update=()=>{text=input.value;get<HTMLButtonElement>('[data-note="analyze"]').disabled=!text.trim()}
      input.oninput=update
      update()
      input.focus()
    }else if(action==='upload'){
      mode='upload'
      display(`${tabs(mode)}<div class="record-zone">${i('upload',30)}<h3>Choose an audio note</h3>
        <sub>WebM, WAV, MP3, M4A, OGG, AAC or FLAC · Up to 8 MB</sub>
        <input type="file" id="audioFile" aria-label="Upload audio note" accept="audio/*,.webm,.m4a,.wav,.mp3,.ogg">
        <sub>Preview before sending to Gemini.</sub></div>`)
      const input=get<HTMLInputElement>('#audioFile')
      input.onchange=()=>{
        const file=input.files?.[0]
        if(!file)return
        // Some operating systems label audio-only WebM and Ogg containers as video.
        const aliases:Record<string,string>={'video/webm':'audio/webm','application/ogg':'audio/ogg'}
        const short=file.name.split('.').pop()?.toLowerCase()
        const mime=aliases[file.type]||file.type||('audio/'+short)
        preview(file.slice(0,file.size,mime))
      }
    }else{
      mode='record'
      display(`${tabs(mode)}<div class="record-zone"><span class="pf-state">Ready to record</span><h3>Record a visit</h3>
        <sub>Up to 2 minutes. You can listen before sending.</sub>${button('record','Start recording','mic','primary')}</div>`)
    }
  }
  dialog.addEventListener('click',e=>{
    const action=(e.target as Element).closest<HTMLElement>('[data-note]')?.dataset.note
    if(action)choose(action)
  },{signal})
  choose(initial)
}
