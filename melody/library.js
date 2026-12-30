// The private pack uses only uncompressed, numbered files. Nothing is extracted to disk.
const Library = (() => {
  const decoder = new TextDecoder()
  const MB = 1024*1024
  const invalid = () => new Error('Комплект повреждён или не подходит. Выберите исходный ZIP игры.')
  const nameOf = (folder,n) => folder+'/'+String(n).padStart(2,'0')+'.mp3'
  async function digest(bytes) {
    const hash = await crypto.subtle.digest('SHA-256',bytes)
    return Array.from(new Uint8Array(hash),x => x.toString(16).padStart(2,'0')).join('')
  }

  async function inspect(file) {
    if (!globalThis.crypto?.subtle) throw Error('Откройте игру по защищённой ссылке HTTPS.')
    if (!file || file.size < 128 || file.size > 600*MB) throw invalid()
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
        ![7,115].includes(count) || end.getUint16(8,true)!==count ||
        length>16384 || offset+length!==file.size-86) throw invalid()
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
    const catalog=await (await member('catalog.json',65536)).arrayBuffer()
    const id=await digest(catalog)
    if (id!==decoder.decode(end.buffer.slice(22))) throw invalid()
    const {version,tracks}=JSON.parse(decoder.decode(catalog))
    if (version!==1 || !Array.isArray(tracks) || tracks.length*2+1!==count) throw invalid()
    const files=[]
    const originals=new Set()
    for (const [i,t] of tracks.entries()) {
      const expected=count===7 ? [1,2,6][i] : i+1
      if (t.id!==expected || t.seconds!==15 || t.price!==Game.price(i) ||
          !Number.isFinite(t.gain) || t.gain<=0 || t.gain>1 ||
          [t.title,t.artist,t.category].some(v=>typeof v!=='string'||!v.trim()||v.length>120) ||
          t.category!==tracks[i>=50?50:i-i%5].category || originals.has(t.full.sha256)) {
        throw Error('Проверьте данные карточки № '+expected+'.')
      }
      originals.add(t.full.sha256)
      for (const kind of ['full','hints']) {
        const info=t[kind], name=nameOf(kind,t.id)
        if (info.name!==name) throw invalid()
        const blob=await member(name,kind==='full'?32*MB:2*MB)
        if (blob.size!==info.size) throw Error('Неполный файл № '+t.id+'.')
        files.push({blob,name,id:t.id,hash:info.sha256})
      }
    }
    if (p!==length || next!==offset) throw invalid()
    return {pack:{id,tracks},files}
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
  const drop=prefix=>write(s=>s.delete(IDBKeyRange.bound(prefix+'/',prefix+'/\uffff')))

  async function init() {
    db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('melody-cassette-v1',1)
      request.onupgradeneeded=()=>request.result.createObjectStore('records')
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>reject(request.error)
    })
    return get('active')
  }

  async function stage(file,progress) {
    const {pack,files}=await inspect(file)
    const storage=await navigator.storage?.estimate?.().catch(()=>null)
    if (storage && storage.quota-storage.usage < file.size+MB*2)
      throw Error('Недостаточно места. Освободите место в хранилище браузера.')
    const previous=await get('active')
    const prefix=crypto.randomUUID()
    pack.prefix=prefix
    try {
      for (const [i,f] of files.entries()) {
        const bytes=await f.blob.arrayBuffer()
        if (await digest(bytes)!==f.hash) throw Error('Повреждена запись № '+f.id+'.')
        await write(s=>s.put(bytes,prefix+'/'+f.name))
        progress(i+1,files.length)
      }
      await write(s=>s.put(pack,'active'))
    } catch (e) {
      await drop(prefix).catch(()=>{})
      throw e
    }
    if (previous) await drop(previous.prefix).catch(()=>{})
    return pack
  }
  function load(file,progress) {
    return navigator.locks ? navigator.locks.request('melody-pack',()=>stage(file,progress)) : stage(file,progress)
  }

  async function read(pack,t,kind) {
    const data=await get(pack.prefix+'/'+nameOf(kind,t.id))
    if (!data) throw Error('Файл недоступен. Повторите импорт комплекта.')
    return data
  }
  return {init,load,read}
})()
