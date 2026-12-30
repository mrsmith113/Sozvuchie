/* The deck stores numbers only. Answers never appear in a saved game. */
const Game = (() => {
  function shuffled(items, random) {
    const result = items.slice()
    for (let i = result.length - 1; i > 0; --i) {
      const j = Math.floor(random() * (i + 1))
      ;[result[i], result[j]] = [result[j], result[i]]
    }
    return result
  }

  function start(pack, role, names, random = Math.random) {
    const teams = names.map(n => n.trim())
    if (!['host','player'].includes(role) || teams.length < 2 || teams.length > 4 ||
        teams.some(n => !n || n.length > 18) ||
        new Set(teams.map(n => n.toLowerCase())).size !== teams.length) {
      throw Error('Названия команд должны отличаться. В каждом от 1 до 18 символов.')
    }
    const order = []
    for (let pos = 0; pos < pack.tracks.length; pos += 5) {
      const group = pack.tracks.slice(pos, pos === 50 ? 57 : pos + 5).map(t => t.id)
      order.push(...(role === 'host' ? group : shuffled(group, random)))
      if (pos === 50) break
    }
    return {pack:pack.id, role, teams, order, results:[], screen:'board', current:null, step:0}
  }

  const round = state => Math.min(2, Math.floor(state.results.length / 25))
  const turn = state => state.results.length % state.teams.length
  const limits = state => [round(state)*25, Math.min((round(state)+1)*25,state.order.length)]
  const played = (state,slot) => state.results.some(r => r.slot === slot)
  const price = slot => slot >= 50 ? 500 : (slot%5+1)*100
  function scores(state) {
    const points = state.teams.map(() => 0)
    for (const {slot,team} of state.results) if (team >= 0) points[team] += price(slot)
    return points
  }

  function open(state, slot) {
    const [first,end] = limits(state)
    if (state.screen !== 'board' || !Number.isInteger(slot) || slot < first || slot >= end ||
        played(state, slot) || (first === 50 && slot !== state.results.length)) return false
    Object.assign(state, {screen:'question', current:slot, step:0})
    return true
  }

  function reveal(state) {
    if (state.screen !== 'question') return false
    state.screen = 'answer'
    return true
  }

  function award(state, team) {
    if (state.screen !== 'answer' || !Number.isInteger(team) || team < -1 ||
        team >= state.teams.length || played(state,state.current)) return false
    state.results.push({slot:state.current,team})
    state.current = null
    const total = state.results.length
    state.screen = total === state.order.length ? 'finish' : total%25 === 0 ? 'break' : 'board'
    return true
  }

  function undo(state) {
    if (!['board','break','finish'].includes(state.screen) || !state.results.length) return false
    state.current = state.results.pop().slot
    state.screen = 'answer'
    return true
  }

  function restore(pack, raw) {
    if (!raw) return null
    try {
      const s = JSON.parse(raw)
      if (s.pack !== pack.id) return null
      const state = start(pack,s.role,s.teams)
      if (s.order.length !== state.order.length || new Set(s.order).size !== s.order.length ||
          s.order.some((id,i) => {
            const t = pack.tracks.find(t => t.id === id)
            return !t || (s.role === 'host' ? t.id !== pack.tracks[i].id : t.category !== pack.tracks[i].category)
          })) return null
      state.order = s.order
      for (const r of s.results) {
        if (state.screen === 'break') state.screen = 'board'
        if (!open(state,r.slot) || !reveal(state) || !award(state,r.team)) return null
      }
      if (state.screen === 'break' && s.screen !== 'break') state.screen = 'board'
      if (s.screen === 'question' || s.screen === 'answer') {
        if (!open(state,s.current)) return null
        if (s.screen === 'answer') reveal(state)
      }
      if (s.screen !== state.screen || ![0,1,2].includes(s.step)) return null
      state.step=s.step
      return state
    } catch { return null }
  }

  return {start,round,turn,limits,played,price,scores,open,reveal,award,undo,restore}
})()
if (typeof module !== 'undefined') module.exports = Game
