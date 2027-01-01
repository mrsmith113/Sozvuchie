const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const g=require('../melody/game.js')
const pack={id:'test',tracks:Array.from({length:57},(_,i)=>({id:i+1,category:Math.min(Math.floor(i/5),10)}))}
const game=(role='host')=>g.start(pack,role,['A','B','C','D'],()=>.36)
const save=s=>g.restore(pack,JSON.stringify(s))
function play(s,slot,team) {
  assert(g.open(s,slot))
  assert(!g.award(s,team))
  assert(g.reveal(s))
  assert(g.award(s,team))
  assert(!g.award(s,team))
}
test('team names are distinct and required',()=>{
  for (const teams of [['A'],['A',' '],['A',' a '],['1','2','3','4','5']]) {
    assert.throws(()=>g.start(pack,'host',teams))
  }
  assert.equal(g.start(pack,'host',['A','B']).teams.length,2)
})
test('each deck is a stable permutation inside the categories and final',()=>{
  const host=game(),p=game('player')
  assert.notDeepEqual(host.order,pack.tracks.map(t=>t.id))
  assert.deepEqual(save(host),host)
  assert.equal(new Set(p.order).size,57)
  for (const [slot,id] of p.order.entries()) assert.equal(pack.tracks[slot].category,pack.tracks[id-1].category)
  assert.deepEqual(save(p),p)
  assert.equal(save({...p,order:p.order.map(()=>1)}),null)
})
test('skips, wrong rounds, replay, undo, reload, tie',()=>{
  const s=game()
  assert(!g.open(s,25))
  play(s,4,1)
  assert.equal(g.turn(s),1)
  assert(!g.open(s,4))
  assert.deepEqual(g.scores(s),[0,500,0,0])
  assert(g.undo(s))
  assert.equal(s.screen,'answer')
  assert.equal(g.turn(s),0)
  assert(!g.award(s,4))
  assert(g.award(s,-1))
  assert.deepEqual(g.scores(s),[0,0,0,0])
  assert(g.open(s,0))
  assert.deepEqual(save(s),s)
  assert(g.reveal(s))
  assert.deepEqual(save(s),s)
  assert.equal(save({...s,results:[{slot:0,team:2}]}),null)
})
test('25 + 25 + 7 and one correction at each boundary',()=>{
  let s=game('player')
  for(let slot=0;slot<57;slot++) {
    if (slot===50) assert(!g.open(s,51))
    play(s,slot,0)
    const expected={24:7500,49:15000,56:18500}[slot]
    if(expected){
      assert.equal(g.scores(s)[0],expected)
      assert.equal(s.screen,slot===56?'finish':'break')
      s=save(s)
      assert(g.undo(s))
      assert.equal(s.current,slot)
      assert(g.award(s,0))
      if (s.screen==='break') s.screen='board'
    }
  }
  assert.equal(g.scores(s)[0],18500)
  assert(g.undo(s))
  assert(g.award(s,-1))
  assert.equal(g.scores(s)[0],18000)
})
test('a game with all skips still finishes',()=>{
  const s=game()
  for(let slot=0;slot<57;slot++) {
    if (s.screen==='break') s.screen='board'
    play(s,slot,-1)
  }
  assert.equal(s.screen,'finish')
  assert.deepEqual(g.scores(s),[0,0,0,0])
})
test('offline resources are present, private archives and media excluded',()=>{
  const dir=path.join(__dirname,'../melody')
  const worker=fs.readFileSync(path.join(dir,'sw.js'),'utf8')
  const assets=[...worker.matchAll(/'([^']+\.(?:js|html|css|woff2|png|svg|webmanifest))'/g)].map(m=>m[1])
  assert(assets.length>=10)
  for (const f of assets) assert(fs.existsSync(path.join(dir,f)),f)
  const files=fs.readdirSync(dir,{recursive:true})
  for(const f of files) {
    if(['sw.js','fonts'].includes(f)||/^fonts\/[^/]+-LICENSE\.txt$/.test(f)) continue
    assert(assets.includes(f),f)
    assert(fs.statSync(path.join(dir,f)).size<250000,f)
  }
})

for (const role of ['host','player']) test(role+' deals from the full offline library',()=>{
  const lib={...pack,tracks:Array.from({length:171},(_,i)=>({...pack.tracks[i%57],id:i+1}))}
  const first=g.start(lib,role,['A','B'],()=>0)
  const second=g.start(lib,role,['A','B'],()=>.99)
  assert.equal(first.order.length,57)
  assert.equal(new Set(first.order).size,57)
  assert(first.order.some(id=>id>57))
  assert.notDeepEqual(first.order,second.order)
  assert.deepEqual(g.restore(lib,JSON.stringify(first)),first)
  first.order[0]=171
  assert.equal(g.restore(lib,JSON.stringify(first)),null)
})

test('hiding a tab cancels pending online playback even after return',async ()=>{
  const vm=require('node:vm')
  const code=fs.readFileSync(path.join(__dirname,'../melody/app.js'),'utf8')
  let finish,plays=0
  const element={addEventListener(){}}
  const context=vm.createContext({
    location:{hash:''},window:element,
    document:{getElementById:()=>element,addEventListener(){},hidden:false},
    clearTimeout,cancelAnimationFrame(){},
    Deck:{clear(){},prepareSong:()=>new Promise(resolve=>{finish=resolve}),play(){plays++}}
  })
  vm.runInContext(code.replace(/boot\(\)\s*$/, '')+`
    renderAnswer=()=>{}
    pack={stream:true,tracks:[{id:1}]}
    state={current:0,order:[1]}
    view='answer'
  `,context)
  const pending=context.answer(true)
  context.document.hidden=true
  context.suspend()
  context.document.hidden=false
  finish()
  await pending
  assert.equal(plays,0)
  const retry=context.answer(true)
  finish()
  await retry
  assert.equal(plays,1)
})
