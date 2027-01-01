'use strict'
const $=id=>document.getElementById(id)
const stage=$('stage'), bar=$('bar'), modal=$('modal')
const validKey=key=>/^[A-Za-z0-9_-]{43}$/.test(key)
function invitation() {
  if (!location.hash.startsWith('#join=')) return ''
  const value=location.hash.slice(6)
  history.replaceState(null,'',location.pathname+location.search)
  return validKey(value)?value:''
}
let access=invitation(), loading
let cached
const saveKey=()=>pack?.stream?'melody.cassette.online':'melody.cassette.party1'
const lengths=[3,7,15]
const paths={
 home:'M3 11l9-8 9 8v10h-6v-7H9v7H3z',
 full:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
 help:'M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
 volume:'M11 4L6 8H2v8h4l5 4zM15 8q4 4 0 8m3-11q7 7 0 14',
 upload:'M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6',
 check:'M4 12l5 5L20 6',next:'M4 12h16m-6-6 6 6-6 6',
 back:'M20 12H4m6-6-6 6 6 6', close:'M5 5l14 14M5 19 19 5',
 play:'M6 4v16l14-8z',pause:'M8 5v14m8-14v14',stop:'M5 5h14v14H5z',
 undo:'M4 10h11a5 5 0 1 1 0 10h-3M9 5l-5 5 5 5',
 repeat:'M4 10a8 8 0 1 1 2 8M4 4v6h6',
 host:'M7 11V6a5 5 0 1 1 10 0v5a5 5 0 1 1-10 0zm-4 0a9 9 0 0 0 18 0m-9 9v3m-4 0h8',
 player:'M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM2 21v-2a7 6 0 0 1 14 0v2M17 4a4 4 0 0 1 0 7m1 3q5 1 4 7',
 trophy:'M6 4h12v6a6 6 0 0 1-12 0zm0 2H2q0 7 5 7m11-7h4q0 7-5 7m-5 4v4m-5 0h10'
}
const icon=k=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const button=(action,body,cls='',label='')=>'<button type="button" data-do="'+action+'" class="'+cls+'"'+(label?' aria-label="'+esc(label)+'" title="'+esc(label)+'"':'')+'>'+body+'</button>'
const tool=(action,symbol,label)=>button(action,icon(symbol),'tool',label)
const logo='<div class="logo"><i></i><i></i><i></i><i></i><i></i></div>'
const labelRole=mode=>mode==='host'?'Ведущий':'Участник'
const pad=n=>String(n).padStart(2,'0')
const time=n=>Math.floor(n/60)+':'+pad(Math.floor(n%60))
const clock=()=>performance.now()
const levelName=n=>['Первый раунд','Второй раунд','Супер-блиц'][n]
const brand=logo+'<span>МЕЛОТЕКА</span>'
let pack, state, view, role, teams, sessionSaved=true, offline=false, noticeTimer, audioSession=0, songAttempt=0
let phase='idle', remaining=10, offset=0, endAt=0, timer, frame, fullReady=false
const player=()=>state.role==='player'
const track=()=>pack.tracks.find(t=>t.id===state.order[state.current])
const scores=()=>Game.scores(state)
const turn=()=>Game.turn(state)
const round=()=>Game.round(state)
const deckName=()=>pack?.tracks.length===3?'Проба · 3 песни':'В библиотеке · '+pack.tracks.length
const modeName=()=>labelRole(state.role)
function notice(message) {
  $('toast').textContent=message
  $('toast').classList.add('visible')
  clearTimeout(noticeTimer)
  noticeTimer=setTimeout(()=>$('toast').classList.remove('visible'),4200)
}
function save() {
  try {
    if (state) localStorage.setItem(saveKey(),JSON.stringify(state))
    else localStorage.removeItem(saveKey())
    sessionSaved=true
  } catch { sessionSaved=false }
  $('save-warning').hidden=sessionSaved
}
function show(name,html,head,tools='') {
  if (view!==name) $('toast').classList.remove('visible')
  view=name
  document.body.dataset.page=name
  bar.innerHTML='<div class="bar-main">'+head+'</div><div class="tools">'+tools+
    (document.fullscreenEnabled?tool('full','full','На весь экран'):'')+'</div>'
  stage.innerHTML=html
  window.scrollTo(0,0)
}
function dialog(title,body,action='',label='') {
  modal.innerHTML='<h2 id="modal-title">'+title+'</h2>'+body+'<div class="actions">'+
    button('cancel',action?'Отмена':'Понятно','soft')+(action?button(action,label,'primary'):'')+'</div>'
  modal.showModal()
}
function updateOffline() {
  if ($('offline')) $('offline').textContent=pack?.stream?'Игра онлайн':
    offline&&cached?'Можно играть офлайн':location.protocol==='file:'?'Локальная версия':''
}
function selectPack(next) {
  pack=next
  state=null
  if (pack) {
    try { state=Game.restore(pack,localStorage.getItem(saveKey())) }
    catch { sessionSaved=false; $('save-warning').hidden=false }
  }
  home()
}
function choose(online) {
  if (!online && cached) return selectPack(cached)
  if (access) prepare(null,online)
  else connect(online)
}
function home() {
  resetSound()
  const local=location.protocol==='file:'
  const choices=button('online','<span>Играть онлайн<small>Музыка по запросу</small></span>'+icon('next'),'mode host')+
    button('offline','<span>Играть офлайн<small>'+(cached?'Уже на устройстве':'Скачать всё · ≈1 ГБ')+'</small></span>'+icon('next'),'mode player')
  const roles=[['host','Вы ведёте игру'],['player','Игра ведёт сама']].map(([k,desc])=>
    button('mode:'+k,icon(k)+'<span>'+labelRole(k)+'<small>'+desc+'</small></span>'+icon('next'),'mode '+k)).join('')
  const main=state ? button('resume',icon('play')+'Продолжить игру','primary big')+
      button('new','Новая игра','soft big') : pack ? roles : local ?
      button('file',icon('upload')+'Открыть ZIP','primary big') : choices
  let bundle=local?'':pack?button('choices','Сменить режим','link'):button('file',icon('upload')+'Открыть ZIP','link')
  if (!pack) bundle+=button('help','Как играть?','link')
  if (pack && !pack.stream) {
    bundle+=button('replace',deckName()+' · Сменить комплект','link')
    if (!state && !local) bundle+=button('refresh','Обновить библиотеку','link')
  }
  show('home','<div class="hero"><div class="copy"><div class="eyebrow">'+
    (state?modeName()+' · Сыграно '+state.results.length+' из '+state.order.length:pack && pack.tracks.length>=57?'2 раунда и супер-блиц':'Музыкальная игра')+
    '</div><h1>Угадай<br><em>мелодию</em></h1>'+
    '<div class="modes">'+main+'</div></div><div class="art" aria-hidden="true"><div class="disc"></div>'+
    '<img src="cassette.svg" alt=""><div class="streak"></div></div></div>'+
    '<div class="base">'+bundle+'<span id="offline"></span></div>',
    brand,tool('test','volume','Проверить звук')+tool('help','help','Правила игры'))
  updateOffline()
}
function rules() {
  dialog('Как играть','<p>Онлайн загружается только выбранная музыка. Для игры без сети заранее скачайте библиотеку по Wi-Fi или откройте ZIP. Выберите роль и нажмите «Создать игру». Телефон перемешает песни даже без сети. В двух раундах по 25 карточек, в супер-блице ещё 7.</p><p>Подготовьте комплект до трансляции. Отключите уведомления и включите повтор экрана и звук на ТВ. Для широкого табло поверните телефон.</p>'+
    '<p><b>Ведущий</b> сам запускает фрагменты и открывает ответы. <b>Участник</b> играет со всеми. Игра перемешивает карточки, проигрывает 3, 7 и 15 секунд и даёт по 10 секунд на обсуждение.</p>'+
    '<p>«Ещё» включает следующий фрагмент, «Ответили» показывает разгадку. Первой отвечает команда, выбравшая песню. Назовите её вслух. При ошибке очередь переходит по кругу. До раскрытия у каждой команды одна попытка.</p>'+
    '<p>После раскрытия отметьте первую угадавшую команду или «Никто». Право выбора переходит по кругу. В супер-блице 7 песен по 500 очков. При равном счёте победа общая.</p>')
}
function importFile() {
  $('file').value=''
  $('file').click()
}
function connect(online=false) {
  dialog('Моя библиотека','<p>Введите личный ключ до подключения телевизора. Он действует в этой вкладке.</p>'+
    '<input id="access" type="password" autocomplete="off" spellcheck="false" aria-label="Ключ библиотеки" placeholder="Ключ библиотеки">',online?'authorize:online':'authorize:offline','Подключить')
  $('access').focus()
}
$('file').onchange=()=>{
  const file=$('file').files[0]
  if (file) prepare(file)
}
async function prepare(file=null,online=false) {
  if (loading) return
  loading=new AbortController()
  const signal=loading.signal
  show('import','<section class="center"><div class="eyebrow">'+(file?'С устройства':'Моя библиотека')+
    '</div><h2>'+(online?'Открываем каталог':'Загрузка песен')+'</h2><progress id="load" max="100" value="0"></progress>'+
    '<p id="count" aria-live="polite">Готовим подборку…</p>'+button('abort','Отмена','soft')+'</section>',brand)
  try {
    const next=online ? await Library.online(access,signal) : await Library.load(file,(n,total)=>{
      $('load').value=n/total*100
      $('count').textContent='Готово песен · '+Math.floor(n/2)+' из '+total/2
    },{key:access,signal})
    if (!online) cached=next
    selectPack(next)
  } catch (e) {
    if (!file && e.name==='NotAllowedError') access=''
    home()
    if (signal.aborted) return
    const reason=e.name==='QuotaExceededError'?'Недостаточно места на устройстве.':
      ['Error','NotAllowedError'].includes(e.name)?e.message:file?'Не удалось прочитать архив. Выберите исходный ZIP игры.':
      'Библиотека недоступна. Проверьте подключение к сети.'
    const fallback=!file && cached
    dialog('Загрузка не удалась','<p>'+esc(reason)+'</p>'+(cached?'<p>Прежний комплект сохранён.</p>':''),
      fallback?'cached':'',fallback?'Играть без сети':'')
  } finally { loading=null; $('file').value='' }
}
function setup(count) {
  const options=[2,3,4].map(n=>button('size:'+n,n,n===count?'primary':'soft','Команд: '+n)).join('')
  const fields=teams.slice(0,count).map((name,i)=>'<label><i class="dot c'+i+'"></i>Команда '+(i+1)+
    '<input maxlength="18" autocomplete="off" value="'+esc(name)+'" data-index="'+i+'"></label>').join('')
  show('setup','<section class="center form"><div class="split"><h2>Команды</h2><div class="sizes">'+options+
    '</div></div><div class="fields">'+fields+'</div>'+button('begin','Создать игру '+icon('next'),'primary big')+
    '</section>',tool('home','back','Вернуться')+labelRole(role)+' · '+Math.min(57,pack.tracks.length)+' из '+pack.tracks.length,tool('help','help','Правила'))
}
stage.oninput=e=>{
  if (e.target.matches('[data-index]')) teams[Number(e.target.dataset.index)]=e.target.value
}
function scoreboard() {
  return '<div class="teamline">'+scores().map((score,i)=>
    '<div class="team '+(i===turn()?'current':'')+'"><i class="dot c'+i+'"></i><span>'+esc(state.teams[i])+
    '</span><strong>'+score+'</strong></div>').join('')+'</div>'
}
function header(title) {
  return tool('exit','home','Выйти в меню')+'<span>'+title+'</span>'
}
const undoBtn=()=>state.results.length?button('undo',icon('undo')+'Отменить','soft undo'):''
function board() {
  const [start,end]=Game.limits(state)
  const final=round()===2
  let html=''
  for (let i=start;i<end;i++) {
    const cat=pack.tracks[i].category
    if (!final && i%5===0) html+='<div class="cat">'+esc(cat)+'</div>'
    const price=Game.price(i), done=Game.played(state,i)
    const value=final?'<small>№ '+(i-49)+'</small>'+price:price
    html+=done?'<div class="used">'+icon('check')+'</div>':
      final&&i!==state.results.length?'<div class="locked">'+value+'</div>':
      button('pick:'+i,value,'tile',cat+' · '+price+' очков')
  }
  show('board',scoreboard()+'<section class="board '+(final?'final':'')+'">'+html+'</section>'+
   '<div class="board-foot"><span>Выбирает <b>'+esc(state.teams[turn()])+'</b></span><span class="rotate">Поверните телефон</span><span>'+
   state.results.length+' / '+state.order.length+'</span></div>',header(levelName(round())),undoBtn()+tool('help','help','Правила'))
}
function cardHead() {
  return '<div class="eyebrow">'+esc(round()===2?levelName(2):track().category)+' · '+Game.price(state.current)+' очков</div>'
}
function breakdown() {
  const final=state.screen==='finish'
  const points=scores()
  const order=points.map((_,i)=>i).sort((a,b)=>points[b]-points[a])
  const tied=points[order[0]]===points[order[1]]
  const list=order.map(i=>'<div class="rank"><span>'+ (1+points.filter(n=>n>points[i]).length)+
    '</span><i class="dot c'+i+'"></i><b>'+esc(state.teams[i])+'</b><strong>'+points[i]+'</strong></div>').join('')
  const title=final?(tied?'Общая победа!':'Победа · '+esc(state.teams[order[0]])):'Раунд '+round()+' завершён'
  show('totals','<section class="center standings"><div class="eyebrow">'+icon('trophy')+(final?'Итоги игры':'Текущий счёт')+
    '</div><h2>'+title+'</h2><div class="ranks">'+list+'</div>'+
    (final?button('new','Новая игра '+icon('repeat'),'primary big'):button('next',levelName(round())+icon('next'),'primary big'))+
    '</section>',header(modeName()),undoBtn())
}

function cancelClock() {
  clearTimeout(timer)
  cancelAnimationFrame(frame)
  audioSession++
}
function resetSound() {
  cancelClock()
  Deck.clear()
  phase='idle'
  fullReady=false
  remaining=10
  offset=0
}
function animate() {
  cancelAnimationFrame(frame)
  const meter=$('meter')
  if (!meter) return
  let seconds=lengths[state.step], position=0, text=seconds+' с'
  if (phase==='thinking' || phase==='thinkPause') {
    seconds=10
    const left=phase==='thinking'?Math.max(0,(endAt-clock())/1000):remaining
    position=10-left
    text=Math.ceil(left)+' с'
  } else if (view==='answer') {
    seconds=Deck.duration()
    position=Deck.fullTime()
    meter.disabled=!fullReady || !Number.isFinite(seconds) || seconds<=0
    if (meter.disabled) seconds=0
    else {
      if (Number(meter.max)!==seconds) meter.max=seconds
      meter.value=position
    }
    text=time(position)+' / '+time(seconds)
  } else {
    position=phase==='playing'?Deck.time():offset
    text=Math.ceil(Math.max(0,seconds-position))+' с'
  }
  if (view!=='answer') meter.style.setProperty('--fraction',Math.max(0,Math.min(1,position/(seconds||1))))
  $('time').textContent=seconds ? text : '—:—'
  if (['playing','thinking','song'].includes(phase)) frame=requestAnimationFrame(animate)
}
function meter() {
  return '<div class="meter" id="meter"><i></i></div>'
}
function controls() {
  const paused=['paused','thinkPause'].includes(phase)
  const active=phase==='playing' || phase==='thinking' || phase==='loading'
  const pause=paused?button('continue',icon('play')+'Продолжить','primary'):
    button('pause',icon('pause')+'Пауза','soft')
  if (player()) {
    return (state.step<2?button('more',icon('next')+'Ещё','soft'):'')+
      (active||paused?pause:button('again',icon('play')+'Слушать','primary'))+
      button('reveal','Ответили '+icon('check'),'primary')
  }
  return '<div class="durations">'+lengths.map((n,i)=>
      button('hint:'+i,icon('play')+n+' с',state.step===i?'primary':'soft')).join('')+'</div>'+
    '<div class="transport">'+tool('again','repeat','Повторить')+
    (paused||active?pause:'')+button('stop',icon('stop')+'Стоп','soft')+'</div>'+
    button('reveal','Показать ответ','primary')
}
function question() {
  const captions={idle:'Слушаем?',playing:'Слушайте',loading:'Подготовка…',thinking:'Обсудите ответ',
                  paused:'Пауза',thinkPause:'Пауза',done:'Угадали?'}
  const active=phase==='playing'
  const bars=Array.from({length:43},(_,i)=>'<i style="--h:'+(13+Math.round(Math.abs(Math.sin(i*9.2)*Math.cos(i*.32))*83))+'%;--d:-'+(i%9)*.12+'s"></i>').join('')
  show('question','<section class="center question">'+cardHead()+'<h2>'+captions[phase]+'</h2>'+
    '<div class="readout"><div class="equalizer '+(active?'moving':'')+'" aria-hidden="true">'+bars+
    '</div><strong id="time"></strong></div>'+meter()+'<div class="steps">'+
    (player()?lengths.map((n,i)=>'<span class="'+(state.step===i?'here':'')+'">'+n+' с</span>').join(''):'')+
    '<span>Ход · '+esc(state.teams[turn()])+'</span></div><div class="actions">'+controls()+'</div></section>',
    header(levelName(round())), '<span class="tag">'+modeName()+'</span>')
  animate()
}
function think(seconds=10) {
  cancelClock()
  phase='thinking'
  endAt=clock()+seconds*1000
  timer=setTimeout(()=>{
    if (document.hidden) return pauseQuestion()
    if (state.step<2) playHint(state.step+1)
    else reveal()
  },seconds*1000)
  question()
}
async function playHint(step,from=0) {
  cancelClock()
  const session=audioSession
  state.step=step
  offset=from
  phase='loading'
  save()
  question()
  try {
    await Deck.hint(pack,track(),lengths[step],from,()=>{
      phase='playing'
      question()
    },()=>{
      if (player()) think()
      else { phase='done'; offset=lengths[step]; question() }
    })
  } catch {
    if (session!==audioSession) return
    Deck.stop()
    phase='paused'
    offset=0
    question()
    notice(pack.stream?'Проверьте интернет и нажмите «Продолжить».':'Не удалось включить подсказку. Нажмите «Продолжить».')
  }
}
function pauseQuestion() {
  if (phase==='thinking') {
    remaining=Math.max(.1,(endAt-clock())/1000)
    phase='thinkPause'
  } else if (phase==='playing'||phase==='loading') {
    offset=phase==='loading'?0:Math.max(0,Math.min(lengths[state.step]-.05,Deck.time()))
    phase='paused'
  } else return
  cancelClock()
  Deck.stop()
  question()
}
function reveal() {
  if (!Game.reveal(state)) return
  save()
  answer()
}
function renderAnswer() {
  const t=track()
  const label=phase==='song'?'Пауза':phase==='songPause'?'Продолжить':'Слушать запись'
  const buttons=state.teams.map((n,i)=>button('award:'+i,'<i class="dot c'+i+'"></i>'+esc(n),'award')).join('')
  const song=pack.stream && phase==='idle' && !fullReady ? button('song','Слушать запись','primary') : fullReady ? button('song',icon(phase==='song'?'pause':'play')+label,'primary')+
    tool('silence','stop','Остановить песню') : phase==='failed'?button('reload','Повторить загрузку','soft'):'<span>Открываем запись…</span>'
  show('answer','<section class="center answer">'+cardHead()+'<div><h2>'+esc(t.title)+'</h2><p>'+esc(t.artist)+'</p></div>'+
    '<div class="song">'+song+'<span id="time"></span></div>'+
    '<input id="meter" type="range" min="0" step="any" value="0" aria-label="Позиция в песне" disabled>'+
    '<div class="award-label">Кто угадал?</div><div class="awards">'+buttons+button('award:-1','Никто','soft')+'</div></section>',
    header('Ответ'),'<span class="tag">'+modeName()+'</span>')
  $('meter').oninput=e=>{
    Deck.seek(e.target.valueAsNumber)
    animate()
  }
  animate()
}
async function answer(play=false) {
  resetSound()
  if (pack.stream && !play) return renderAnswer()
  phase='loading'
  const session=audioSession
  renderAnswer()
  const failure=()=>{
    if (session!==audioSession) return
    fullReady=false; phase='failed'
    renderAnswer()
    notice(pack.stream?'Проверьте интернет и повторите загрузку.':'Песня недоступна. Проверьте комплект.')
  }
  try {
    await Deck.prepareSong(pack,track(),()=>{
      if (session===audioSession) {phase='idle'; renderAnswer()}
    },failure,()=>{ if (view==='answer') animate() })
    if (session===audioSession && phase!=='failed') {
      fullReady=true
      phase='idle'
      if (play && !document.hidden) return songToggle()
      renderAnswer()
    }
  } catch {failure()}
}
async function songToggle() {
  if (!fullReady) return
  const session=audioSession, attempt=++songAttempt
  if (phase==='song') {
    Deck.pause()
    phase='songPause'
    renderAnswer()
  } else {
    phase='song'
    renderAnswer()
    try { await Deck.play(track().gain) }
    catch {
      if (session===audioSession && attempt===songAttempt && phase==='song') {
        phase='idle'
        renderAnswer()
        notice('Нажмите ещё раз, чтобы включить песню.')
      }
    }
  }
}
function resume() {
  if (state.screen==='question') {
    phase=player()?'paused':'idle'
    question()
  } else if (state.screen==='answer') answer()
  else if (state.screen==='board') board()
  else breakdown()
}
function suspend() {
  if (view==='question') pauseQuestion()
  if (view==='answer' && phase==='song') songToggle()
  if (view==='answer' && phase==='loading' && pack.stream) answer()
}
document.addEventListener('visibilitychange',()=>{if (document.hidden) suspend()})
window.addEventListener('pagehide',suspend)
window.addEventListener('pageshow',e=>{if(e.persisted) suspend()})

function dispatch(action,value) {
  switch(action) {
    case 'full':
      (document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen())
        .catch(()=>notice('Полноэкранный режим недоступен.'))
      break
    case 'help': rules(); break
    case 'test': Deck.check().then(()=>notice('Проверьте, откуда звучит сигнал.')).catch(()=>notice('Звук недоступен.'));break
    case 'file': importFile(); break
    case 'choices': selectPack(null); break
    case 'online': choose(true); break
    case 'offline': choose(false); break
    case 'authorize': {
      const enteredKey=$('access').value.trim()
      $('access').value=''
      if (!validKey(enteredKey)) { notice('Проверьте ключ библиотеки.'); break }
      access=enteredKey
      prepare(null,value==='online')
      break
    }
    case 'abort': loading?.abort(); break
    case 'refresh': access?prepare():connect(); break
    case 'cached': selectPack(cached); break
    case 'replace': dialog('Сменить комплект?', '<p>Выберите новый архив. При загрузке другого комплекта текущая партия сбросится.</p>','file','Выбрать ZIP'); break
    case 'exit': suspend(); dialog('Выйти в меню?', sessionSaved?'<p>Игра сохранится на этом устройстве.</p>':'<p>Не удалось сохранить партию. Продолжить можно только в этой вкладке. Не закрывайте её.</p>','home','Выйти');break
    case 'home': home(); break
    case 'new': dialog('Начать заново?', '<p>Счёт и сыгранные карточки сбросятся. Песни останутся.</p>','clear','Сбросить');break
    case 'clear':
      state=null; save(); home()
      break
    case 'resume': resume();break
    case 'mode':
      role=value
      teams=['Команда 1','Команда 2','Команда 3','Команда 4']
      setup(2)
      break
    case 'size': setup(Number(value));break
    case 'begin':
      try {state=Game.start(pack,role,teams.slice(0,stage.querySelectorAll('input').length))}
      catch(e) {notice(e.message);return}
      save(); board();break
    case 'pick':
      if (!Game.open(state,Number(value))) return
      save()
      if (player()) playHint(0)
      else question()
      break
    case 'hint': playHint(Number(value));break
    case 'again': playHint(state.step);break
    case 'more': if (state.step<2) playHint(state.step+1);break
    case 'pause': pauseQuestion();break
    case 'continue': if (phase==='thinkPause') think(remaining); else playHint(state.step,offset);break
    case 'stop': resetSound();question();break
    case 'reveal': reveal();break
    case 'song': fullReady?songToggle():answer(true);break
    case 'silence': songAttempt++;Deck.stop();phase='idle';renderAnswer();break
    case 'reload': answer(!!pack.stream);break
    case 'award':
      if (!Game.award(state,Number(value))) return
      resetSound(); save(); resume();break
    case 'undo': if (Game.undo(state)) {save();answer()}break
    case 'next':
      if (state.screen==='break') {state.screen='board';save();board()}
      break
  }
}

let lastTap
document.addEventListener('click',e=>{
  const b=e.target.closest('button[data-do]')
  if (!b) return
  // Do not let a second tap on a disappearing button hit the next screen.
  if (e.detail && lastTap && clock()-lastTap.at<330 &&
      Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<24 && lastTap.view!==view) return
  lastTap={at:clock(),x:e.clientX,y:e.clientY,view}
  if (modal.open) {
    if ($('access') && !b.dataset.do.startsWith('authorize:')) $('access').value=''
    modal.close()
  }
  dispatch(...b.dataset.do.split(':'))
})
async function boot() {
  if ('serviceWorker' in navigator && location.protocol!=='file:') {
    navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{
      offline=true; updateOffline()
    }).catch(()=>notice('Сохранить игру офлайн не удалось. Проверьте сеть.'))
  }
  try {
    cached=await Library.init()
  } catch {
    notice('Нет доступа к памяти. Офлайн-режим недоступен.')
  }
  selectPack(location.protocol==='file:'?cached:null)
}
modal.addEventListener('cancel',()=>{ if ($('access')) $('access').value='' })
window.addEventListener('hashchange',()=>{
  const key=invitation()
  if (!key || loading) return
  access=key
  if (view==='home' && !state && !modal.open) selectPack(null)
})
boot()
