'use strict'
const http = require('node:http')
const {openAsBlob,readFileSync,readdirSync} = require('node:fs')
const {join} = require('node:path')
const {pipeline} = require('node:stream')
const {createHash,randomInt,timingSafeEqual} = require('node:crypto')
const {inspect,digest} = require('../../melody/library.js')
const {price} = require('../../melody/game.js')

const origin = 'https://mrsmith113.github.io'
const base = '/melody/v1/'
const normalize = s => s.normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]/gu,'')

function pool(packs) {
  const groups=Array.from({length:11},()=>[])
  const seen=new Set()
  for (const tracks of packs) {
    if (tracks.length<57) throw Error('Incomplete pack')
    tracks.forEach((track,i)=>{
      const group=i<57 ? groups[Math.min(10,Math.floor(i/5))] :
        groups.find(g=>g[0].category===track.category)
      if (!group) throw Error('Unknown category')
      if (group.length && group[0].category!==track.category) throw Error('Category mismatch')
      const identity=normalize(track.artist)+'/'+normalize(track.title)
      for (const key of [identity,track.full.sha256,track.hints.sha256]) {
        if (seen.has(key)) throw Error('Duplicate track')
        seen.add(key)
      }
      group.push(track)
    })
  }
  if (new Set(groups.map(g=>g[0]?.category)).size!==11) throw Error('Missing category')
  return groups
}

function deal(groups,draw=randomInt) {
  return groups.flatMap((group,index)=>{
    const bag=group.slice()
    return Array.from({length:index===10?7:5},()=>{
      const [song]=bag.splice(draw(bag.length),1)
      return song
    })
  }).map((song,i)=>{
    const {artist,title,category,gain,seconds}=song
    const media=kind=>({size:song[kind].size,sha256:song[kind].sha256})
    return {id:i+1,price:price(i),artist,title,category,gain,seconds,full:media('full'),hints:media('hints')}
  })
}

// Only validated slices of known files are reachable. No path comes from the request.
async function load(directory) {
  const media=new Map(), packs=[]
  for (const name of readdirSync(directory).filter(n=>n.endsWith('.zip')).sort()) {
    const {pack,files}=await inspect(await openAsBlob(join(directory,name)))
    for (const {blob,hash} of files) {
      if (await digest(await blob.arrayBuffer())!==hash) throw Error('Damaged audio')
      media.set(hash,blob)
    }
    packs.push(pack.tracks)
  }
  const tracks=packs.flat().map((t,i)=>({...t,id:i+1,price:price(i)}))
  if (tracks.length>256) throw Error('Library too large')
  return {groups:pool(packs),tracks,media}
}

function createServer({groups,tracks,media},expected) {
  if (!/^[0-9a-f]{64}$/.test(expected)) throw Error('Invalid access configuration')
  const fingerprint=Buffer.from(expected,'hex')
  return http.createServer((req,res)=>{
    const stop=code=>res.writeHead(code).end()
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Vary','Origin')
    if (req.headers.origin!==origin) return stop(403)
    res.setHeader('Access-Control-Allow-Origin',origin)
    if (req.method==='OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods','GET')
      res.setHeader('Access-Control-Allow-Headers','Authorization')
      res.setHeader('Access-Control-Max-Age','600')
      return stop(204)
    }
    if (req.method!=='GET') return stop(405)
    const key=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization||'')?.[1]
    if (!key || !timingSafeEqual(createHash('sha256').update(key).digest(),fingerprint)) return stop(401)
    if (req.url===base+'deal' || req.url===base+'library') {
      const json=JSON.stringify({version:1,tracks:req.url===base+'library'?tracks:deal(groups)})
      res.writeHead(200,{'Content-Type':'application/json','Content-Length':Buffer.byteLength(json)})
      return res.end(json)
    }
    const prefix=base+'media/'
    const blob=req.url.startsWith(prefix) && media.get(req.url.slice(prefix.length))
    if (!blob) return stop(404)
    res.writeHead(200,{'Content-Type':'audio/mpeg','Content-Length':blob.size})
    pipeline(blob.stream(),res,()=>{})
  })
}

if (require.main===module) {
  load('/srv/melody/packs').then(data=>{
    const hash=readFileSync('/srv/melody/access.sha256','utf8').trim()
    createServer(data,hash).listen(8047,'127.0.0.1')
  }).catch(()=>{console.error('Cannot load private library');process.exitCode=1})
}
module.exports={pool,deal,load,createServer}
