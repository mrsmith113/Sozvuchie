// One player and one clock. A cancelled read must never start sound later.
const Deck = (() => {
  const song = new Audio()
  song.preload = 'metadata'
  let ctx, level, source, url, buffer, bufferKey, testTone
  let token = 0, started = 0
  function wake() {
    if (!ctx) {
      ctx = new AudioContext()
      level = ctx.createGain()
      ctx.createMediaElementSource(song).connect(level).connect(ctx.destination)
    }
    if (ctx.state !== 'running') return ctx.resume()
    return Promise.resolve()
  }

  async function check() {
    await wake()
    testTone?.stop()
    const tone = testTone = ctx.createOscillator()
    const volume = ctx.createGain()
    tone.frequency.value=500
    volume.gain.setValueAtTime(0,ctx.currentTime)
    volume.gain.linearRampToValueAtTime(0.1,ctx.currentTime+0.02)
    volume.gain.linearRampToValueAtTime(0,ctx.currentTime+0.52)
    tone.connect(volume).connect(ctx.destination)
    tone.start()
    tone.stop(ctx.currentTime+0.53)
    tone.onended=()=>{ if(testTone===tone) testTone=null }
  }

  let pending
  function stop() {
    pending?.abort()
    token++
    testTone?.stop()
    if (source) {
      source.onended = null
      source.stop()
      source.disconnect()
      source = null
    }
    song.pause()
    if (url) song.currentTime = 0
  }

  function clear() {
    stop()
    song.onended = song.onerror = song.onloadedmetadata = null
    if (url) {
      song.removeAttribute('src')
      song.load()
      URL.revokeObjectURL(url)
      url = null
    }
    bufferKey = buffer = null
  }

  async function hint(pack,track,seconds,offset,onStart,onEnd) {
    stop()
    const key = token
    await wake()
    if (bufferKey!==track.id) {
      if (key!==token) return
      pending=new AbortController()
      const bytes=await Library.read(pack,track,'hints',pending.signal)
      if (key!==token) return
      const decoded=await ctx.decodeAudioData(bytes)
      if (key!==token) return
      buffer=decoded
      bufferKey=track.id
    }
    if (key!==token) return
    if (buffer.duration+0.03<seconds) throw Error('Подсказка слишком короткая.')
    const node=source=ctx.createBufferSource()
    const gain=ctx.createGain()
    node.buffer=buffer
    node.connect(gain).connect(ctx.destination)
    const now=ctx.currentTime
    started=now-offset
    const end=started+seconds
    gain.gain.setValueAtTime(1,Math.max(now,end-0.045))
    gain.gain.linearRampToValueAtTime(0,end)
    node.onended=()=>{
      if (key!==token) return
      source=null
      node.disconnect()
      onEnd()
    }
    node.start(now,offset,seconds-offset)
    onStart()
  }

  async function prepareSong(pack,track,onEnd,onError,onMetadata) {
    clear()
    const key=token
    pending=new AbortController()
    const data=await Library.read(pack,track,'full',pending.signal)
    if (key!==token) return
    url=URL.createObjectURL(new Blob([data],{type:'audio/mpeg'}))
    song.onended=onEnd
    song.onerror=onError
    song.onloadedmetadata=onMetadata
    song.src=url
  }

  async function play(gain) {
    if (!url) throw Error('Дождитесь загрузки песни.')
    const ready = wake()
    level.gain.value=gain
    await Promise.all([ready,song.play()])
  }

  function seek(seconds) {
    if (url && Number.isFinite(song.duration) && Number.isFinite(seconds))
      song.currentTime=Math.max(0,Math.min(seconds,song.duration))
  }

  return {seek,wake,check,stop,clear,hint,prepareSong,play,pause:()=>song.pause(),
    time:()=>ctx ? ctx.currentTime-started : 0, fullTime:()=>song.currentTime,
    duration:()=>song.duration || 0}
})()
