// The private pack uses only uncompressed, numbered files. Nothing is extracted to disk.
const Library = (() => {
  const rules=typeof module!=='undefined' ? require('./game.js') : Game
  const decoder = new TextDecoder()
  const MB = 1024*1024
  const invalid = () => new Error('Подборка повреждена или не подходит для этой игры.')
  const nameOf = (folder,n) => folder+'/'+String(n).padStart(2,'0')+'.mp3'
  async function digest(bytes) {
    const hash = await crypto.subtle.digest('SHA-256',bytes)
    return Array.from(new Uint8Array(hash),x => x.toString(16).padStart(2,'0')).join('')
  }

  async function inspect(file) {
    if (!globalThis.crypto?.subtle) throw Error('Откройте игру по защищённой ссылке HTTPS.')
    if (!file || file.size < 128 || file.size > 1536*MB) throw invalid()
    const read = async (pos,n) => {
      if (pos<0 || n<0 || pos+n>file.size) throw invalid()
      return new DataView(await file.slice(pos,pos+n).arrayBuffer())
    }
    // ZIP end record with a 64-byte catalogue digest in the comment.
    const end = await read(file.size-86,86)
    const count = end.getUint16(10,true)
    const offset = end.getUint32(16,true)
    const length = end.getUint32(12,true)
    if (end.getUint32(0,true)!==0x06054b50 || end.getUint16(20,true)!==64 ||
        count>513 || end.getUint16(8,true)!==count ||
        length>32768 || offset+length!==file.size-86) throw invalid()
    const directory=await read(offset,length)
    let p=0, next=0
    async function member(name,maxSize) {
      if (p+46>length || directory.getUint32(p,true)!==0x02014b50 ||
          directory.getUint32(p+42,true)!==next || directory.getUint32(p+8,true)!==0 ||
          directory.getUint16(p+28,true)!==name.length ||
          directory.getUint32(p+30,true)!==0 ||
          decoder.decode(directory.buffer.slice(p+46,p+46+name.length))!==name) throw invalid()
      const size=directory.getUint32(p+24,true)
      if (!size || size>maxSize || directory.getUint32(p+20,true)!==size) throw invalid()
      const header=await read(next,30+name.length)
      if (header.getUint32(0,true)!==0x04034b50 || header.getUint32(6,true)!==0 ||
          header.getUint32(18,true)!==size || header.getUint32(22,true)!==size ||
          header.getUint32(26,true)!==name.length ||
          header.getUint32(14,true)!==directory.getUint32(p+16,true) ||
          decoder.decode(header.buffer.slice(30))!==name) throw invalid()
      p+=46+name.length
      const from=next+30+name.length
      next=from+size
      if (next>offset) throw invalid()
      return file.slice(from,next,'audio/mpeg')
    }
    const catalog=await (await member('catalog.json',131072)).arrayBuffer()
    const id=await digest(catalog)
    if (id!==decoder.decode(end.buffer.slice(22))) throw invalid()
    const result=await catalogOf(catalog,count,member,id)
    if (p!==length || next!==offset) throw invalid()
    return result
  }

  async function catalogOf(catalog,count,member,id) {
    const {version,tracks}=JSON.parse(decoder.decode(catalog))
    if (version!==1 || !Array.isArray(tracks) ||
        (member && tracks.length*2+1!==count) ||
        (count!==7 && (tracks.length<57 || tracks.length>256))) throw invalid()
    const files=[]
    // The first 57 slots define the board. Extra songs join an existing category.
    const categories=new Set(tracks.slice(0,57).map(t=>t.category))
    if (categories.size!==(count===7?1:11)) throw invalid()
    const originals=new Set()
    for (const [i,t] of tracks.entries()) {
      const expected=count===7 ? [1,2,6][i] : i+1
      if (t.id!==expected || t.seconds!==15 || t.price!==rules.price(i) ||
          !Number.isFinite(t.gain) || t.gain<=0 || t.gain>1 ||
          [t.title,t.artist,t.category].some(v=>typeof v!=='string'||!v.trim()||v.length>120) ||
          (i<57 && t.category!==tracks[i>=50?50:i-i%5].category) ||
          !categories.has(t.category) || originals.has(t.full.sha256)) {
        throw Error('Проверьте данные карточки № '+expected+'.')
      }
      originals.add(t.full.sha256)
      for (const kind of ['full','hints']) {
        const info=t[kind], name=nameOf(kind,t.id)
        const max=kind==='full'?32*MB:2*MB
        if (!/^[a-f0-9]{64}$/.test(info.sha256) || !Number.isSafeInteger(info.size) ||
            info.size<1 || info.size>max || (member && info.name!==name)) throw invalid()
        const blob=member ? await member(name,max) : null
        if (blob && blob.size!==info.size) throw Error('Неполный файл № '+t.id+'.')
        files.push({blob,name,id:t.id,hash:info.sha256,size:info.size})
      }
    }
    return {pack:{id:id || await digest(catalog),tracks},files}
  }

  let db
  function transaction(mode,work) {
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('records',mode)
      const req=work(tx.objectStore('records'))
      tx.oncomplete=()=>resolve(req?.result)
      tx.onabort=()=>reject(tx.error || Error('Не удалось сохранить данные.'))
    })
  }
  const get=key=>transaction('readonly',s=>s.get(key))
  const write=fn=>transaction('readwrite',fn)

  async function init() {
    db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('melody-cassette-v1',1)
      request.onupgradeneeded=()=>request.result.createObjectStore('records')
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>reject(request.error)
    })
    return exclusive(recover)
  }

  function exclusive(run) {
    return navigator.locks ? navigator.locks.request('melody-pack',run) : run()
  }

  // A killed tab cannot run its error handler. Keep exactly the committed audio.
  async function recover() {
    const active=await get('active')
    if (navigator.locks) {
      const keep=entries(active).paths
      const keys=await transaction('readonly',store=>store.getAllKeys())
      const stale=keys.filter(k=>k!=='active' && !keep.has(k))
      if (stale.length) await write(store=>{ for (const key of stale) store.delete(key) })
    }
    return active
  }

  // Older imports use slot numbers. New packs share immutable content keys.
  function stored(pack,t,kind) {
    return pack.prefix ? pack.prefix+'/'+nameOf(kind,t.id) : 'media/'+t[kind].sha256
  }
  function entries(pack) {
    // Several legacy slots can have identical audio under distinct paths.
    const byHash=new Map(), paths=new Set()
    for (const t of pack?.tracks || []) {
      for (const kind of ['full','hints']) {
        const path=stored(pack,t,kind)
        paths.add(path)
        byHash.set(t[kind].sha256,path)
      }
    }
    return {byHash,paths}
  }

  async function fetchPart(key,path,signal,limit) {
    const timeout=AbortSignal.timeout(45000)
    const res=await fetch('https://audio.elektromah.ru/melody/v1/'+path,{
      headers:{Authorization:'Bearer '+key},cache:'no-store',credentials:'omit',
      redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.any([signal,timeout])
    })
    if (res.status===401 || res.status===403) throw new DOMException('Проверьте ключ библиотеки.','NotAllowedError')
    if (!res.ok || Number(res.headers.get('Content-Length'))>limit) throw Error('Не удалось загрузить подборку.')
    const bytes=await res.arrayBuffer()
    if (bytes.byteLength>limit) throw invalid()
    return bytes
  }

  async function online(key,signal) {
    const {pack}=await catalogOf(await fetchPart(key,'library',signal,131072))
    // Only the in-memory reader holds the key. Never stage online audio.
    pack.stream=async (info,signal)=>{
      const data=await fetchPart(key,'media/'+info.sha256,signal,info.size)
      if (data.byteLength!==info.size || await digest(data)!==info.sha256) throw invalid()
      return data
    }
    return pack
  }

  async function stage(file,progress,{key,signal}) {
    const remote=(path,size)=>fetchPart(key,path,signal,size)
    const {pack,files}=file ? await inspect(file) : await catalogOf(await remote('library',131072))
    const previous=entries(await recover())
    const next=entries(pack)
    const storage=await navigator.storage?.estimate?.().catch(()=>null)
    const required=files.reduce((n,f)=>n+(previous.paths.has(next.byHash.get(f.hash))?0:f.size),0)
    if (storage && storage.quota-storage.usage < required+MB*2)
      throw Error('Недостаточно места. Освободите место в хранилище браузера.')
    const staged=[]
    try {
      for (const [i,f] of files.entries()) {
        signal?.throwIfAborted()
        const target=next.byHash.get(f.hash), existing=previous.byHash.get(f.hash)
        const cached=!file && existing && await get(existing)
        const reuse=cached && cached.byteLength===f.size && await digest(cached)===f.hash
        if (!reuse || target!==existing) {
          let bytes=cached
          if (!reuse) {
            bytes=f.blob ? await f.blob.arrayBuffer() : await remote('media/'+f.hash,f.size)
            if (bytes.byteLength!==f.size || await digest(bytes)!==f.hash)
              throw Error('Повреждена запись № '+f.id+'.')
          }
          await write(s=>s.put(bytes,target))
          if (!previous.paths.has(target)) staged.push(target)
        }
        progress(i+1,files.length)
      }
      signal?.throwIfAborted()
      await write(s=>{
        for (const path of previous.paths) if (!next.paths.has(path)) s.delete(path)
        return s.put(pack,'active')
      })
    } catch (e) {
      if (staged.length) await write(s=>{ for(const path of staged) s.delete(path) }).catch(()=>{})
      throw e
    }
    return pack
  }

  function load(file,progress,options={}) {
    return exclusive(()=>stage(file,progress,options))
  }

  async function read(pack,t,kind,signal) {
    if (pack.stream) return pack.stream(t[kind],signal)
    const data=await get(stored(pack,t,kind))
    if (!data) throw Error('Файл недоступен. Повторите загрузку.')
    return data
  }
  return {init,online,load,read,inspect,digest}
})()

if (typeof module!=='undefined') module.exports=Library
