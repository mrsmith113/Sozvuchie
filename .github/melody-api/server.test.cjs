const {test}=require('node:test')
const assert=require('node:assert/strict')
const {randomBytes,createHash}=require('node:crypto')
const {pool,deal,createServer}=require('./server.cjs')
const batch=n=>Array.from({length:57},(_,i)=>({
  title:'Song '+n+'-'+i,artist:'Group',category:String(Math.min(10,Math.floor(i/5))),
  full:{sha256:'f'+n+'-'+i},hints:{sha256:'h'+n+'-'+i}
}))

for(const n of [1,2,3]) test('draw 57 from '+n*57,()=>{
  const groups=pool(Array.from({length:n},(_,i)=>batch(i)))
  const tracks=deal(groups,size=>size-1)
  assert.equal(new Set(tracks.map(t=>t.full.sha256)).size,57)
  assert.equal(tracks.length,57)
  assert.equal(tracks.reduce((a,t)=>a+t.price,0),18500)
  assert.deepEqual(tracks.map(t=>t.category),batch(0).map(t=>t.category))
  // Pick one record from each original pack, then fill the remaining slots.
  let k=0
  const mixed=deal(groups,size=>k++<n ? size-1-(k-1)*4 : 0)
  assert.equal(new Set(mixed.slice(0,5).map(t=>t.title.split('-')[0])).size,n)
  for(let i=0;i<n;i++) assert(mixed.some(t=>t.title.startsWith('Song '+i+'-')))
})
test('reject incomplete, duplicate and mislabelled packs',()=>{
  assert.throws(()=>pool([]))
  assert.throws(()=>pool([batch(1).slice(1)]))
  for(const patch of [{category:'wrong'},{title:'SONg 0 0'},{full:{sha256:'f0-0'}}]){
    const b=batch(1)
    Object.assign(b[0],patch)
    assert.throws(()=>pool([batch(0),b]))
  }
})

test('gate protects both catalog and media, including known addresses',async t=>{
  const key=randomBytes(32).toString('base64url')
  const hash=createHash('sha256').update(key).digest('hex')
  const server=createServer({tracks:batch(0),groups:pool([batch(0)]),media:new Map([['test',new Blob(['test'])]])},hash)
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port+'/melody/v1/'
  const origin='https://mrsmith113.github.io'
  const headers={origin,authorization:'Bearer '+key}
  for(const name of ['deal','library','media/test']) {
    const url=base+name
    assert.equal((await fetch(url,{headers:{origin}})).status,401,'anonymous access')
    assert.equal((await fetch(url,{headers:{origin,authorization:'Bearer '+'X'.repeat(43)}})).status,401)
    assert.equal((await fetch(url,{headers:{...headers,origin:origin+'.example.org'}})).status,403)
    assert.equal((await fetch(url,{headers,method:'POST'})).status,405)
    assert.equal((await fetch(url,{headers:{origin},method:'OPTIONS'})).status,204)
    const res=await fetch(url,{headers})
    assert.equal(res.status,200)
    assert.equal(res.headers.get('access-control-allow-origin'),origin)
    assert.match(res.headers.get('cache-control'),/no-store/)
    if(name!=='media/test') assert.equal((await res.json()).tracks.length,57)
    else assert.equal(await res.text(),'test')
  }
  assert.equal((await fetch(base+'media/not-in-library',{headers})).status,404)
})
