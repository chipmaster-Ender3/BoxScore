/* BoxScore — shared/bgcore.js (7.37)
   O "miolo" de marcar um ponto, desfazer e montar as frases da narração, sem tela.
   Usado:
     - pelo Placar (point() e undo() chamam applyPoint/applyUndo; a tela, o som e o salvamento ficam no Placar);
     - pelo iPhone com a tela bloqueada: o app nativo roda este arquivo + engine.js no JavaScriptCore
       (session*), recebe os toques da pulseira, fala as frases e devolve a partida ao Placar quando a tela volta.
   Depende de TennisEngine (engine.js) e de T, Tf e I18N globais. Não toca em DOM, timers ou rede. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.BXCore = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  function E() { return root.TennisEngine; }
  function T(k) { return root.T(k); }
  function Tf() { return root.Tf.apply(null, arguments); }

  var LOCK_MS = 450;
  // gestos da pulseira (protocolo v1): 1 curto, 2 duplo, 3 longo — o mesmo MODES do Placar
  var MODES = { fast: { point: 'short', undo: 'long' }, safe: { point: 'long', undo: 'double' }, dbl: { point: 'double', undo: 'long' }, ace: { point: 'short', undo: 'double', ace: 'long' } };
  var GN = { 1: 'short', 2: 'double', 3: 'long' };

  /* ---------- frases ---------- */
  var UN = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  var TENS = { 20: 'vinte', 30: 'trinta', 40: 'quarenta', 50: 'cinquenta' };
  function w59(n) { if (root.I18N.lang().indexOf('pt') !== 0) return String(n); if (n < 20) return UN[n]; var t = Math.floor(n / 10) * 10, u = n % 10; return TENS[t] + (u ? ' e ' + UN[u] : ''); }
  function spokenDur(sec) {
    var m = Math.floor(sec / 60), s = sec % 60, out = [];
    if (m) out.push(m === 1 ? T("um minuto") : Tf("{0} minutos", w59(m)));
    if (s) out.push(s === 1 ? T("um segundo") : Tf("{0} segundos", w59(s)));
    return out.join(' ' + T('conj§e') + ' ');
  }
  function restCfg(meta) { return meta.rest || { on: false, change: 90, set: 120 }; }
  function restLine(meta, kind) { var c = restCfg(meta); return kind === 'set' ? Tf('Intervalo de {0}.', spokenDur(c.set)) : Tf('Descanso de {0}.', spokenDur(c.change)); }
  function speakNames(meta) { return meta.names.map(function (n) { return String(n).replace(/ \/ /g, ' e '); }); }
  function alertInfo(s) {
    if (s.winner !== null || s.tb) return null;
    var sv = s.server, rc = 1 - sv;
    function wins(p) { return E().pointWon(s, p).events.some(function (e) { return e.type === 'game' && e.winner === p; }); }
    var gs = wins(sv), gr = wins(rc);
    if (gs && gr) return null;          // ponto decisivo: os dois podem ganhar o game
    if (gr) return { type: 'bp', player: rc };
    if (gs) return { type: 'gp', player: sv };
    return null;
  }
  function alertText(s, meta, settings) {
    var k = E().stakes(s);
    if (k.matchPoint[0] || k.matchPoint[1] || k.setPoint[0] || k.setPoint[1]) return '';   // match point e set point têm prioridade
    var al = alertInfo(s); if (!al) return '';
    var nm = speakNames(meta)[al.player];
    if (al.type === 'bp' && settings.alertBP) return Tf("Break point, {0}.", nm);
    if (al.type === 'gp' && settings.alertGP) return Tf("Game point, {0}.", nm);
    return '';
  }
  // fala curta: "Ana saca pela direita." (nome do jogador que saca e o lado)
  function serveLine(s, meta) {
    var d = E().display(s);
    var who = s.cfg.mode === 'doubles' ? (meta.players[d.server] || [])[d.serverPlayer] : meta.names[d.server];
    who = String(who || '').replace(/ \/ /g, ' e ');
    if (!who) return d.serveSide === 'right' ? T('Saque pela direita') + '.' : T('Saque pela esquerda') + '.';
    return (d.serveSide === 'right' ? Tf('{0} saca pela direita', who) : Tf('{0} saca pela esquerda', who)) + '.';
  }
  function setText(r) {
    var n = function (x) { return +x | 0; }, g = r.games || [0, 0];
    if (r.kind === 'super' && r.tb) return '[' + n(r.tb[0]) + '-' + n(r.tb[1]) + ']';
    if (r.tb) return n(g[0]) + '-' + n(g[1]) + '(' + Math.min(n(r.tb[0]), n(r.tb[1])) + ')';
    return n(g[0]) + '-' + n(g[1]);
  }

  /* ---------- ponto e desfazer (o mesmo que o Placar fazia dentro de point() e undo()) ---------- */
  // G = { state, past, meta }. Devolve o novo G e o que falar. Não confere bloqueios (tela aberta, aquecimento etc.).
  function applyPoint(G, w, ace, now, settings) {
    var meta = G.meta;
    if (!meta.playStart) meta.playStart = now;
    if (!meta.limitStart) meta.limitStart = now;
    var prev = G.state;
    // break point: o devolvedor ganha o game se ganhar este ponto (fora do tie-break)
    var tbk = prev.tb ? (prev.tb.kind === 'super' ? 2 : 1) : 0, bp = 0;
    if (!tbk) { var rc0 = 1 - prev.server; bp = E().pointWon(prev, rc0).events.some(function (e) { return e.type === 'game' && e.winner === rc0; }) ? 1 : 0; }
    ace = !!ace && prev.server === w;   // ace só vale para quem estava sacando
    var r = E().addPoint(G, w);
    var evT = r.events.map(function (e) { return e.type; });
    if (evT.indexOf('game') >= 0 || evT.indexOf('set') >= 0) meta.marks = (meta.marks || []).concat([{ k: 'g', t: now, n: r.game.state.pointsPlayed }]);
    if (evT.indexOf('set') >= 0) meta.marks = meta.marks.concat([{ k: 's', t: now, n: r.game.state.pointsPlayed }]);
    // registro ponto a ponto: [vencedor, sacador, games0, games1, pontos0, pontos1, tb, breakPoint, set, segundos, fim (1 game, 2 set), ace, winner (8.13)]
    if (meta.plog && meta.plog.length === prev.pointsPlayed) {
      meta.plog.push([w, prev.server, prev.games[0], prev.games[1], prev.points[0], prev.points[1], tbk, bp, prev.sets.length,
        Math.round((now - meta.playStart) / 1000), ((evT.indexOf('game') >= 0 || evT.indexOf('set') >= 0) ? 1 : 0) | (evT.indexOf('set') >= 0 ? 2 : 0), ace ? 1 : 0]);
    } else if (meta.plog !== undefined) { meta.plog = null; }
    // descanso: troca de lado (não após o 1º game do set nem no tie-break) e intervalo entre sets
    var rs = meta.rest, restKind = null;
    if (rs && rs.on && r.game.state.winner === null) {
      if (evT.indexOf('set') >= 0) restKind = 'set';
      else if (evT.indexOf('changeEnds') >= 0 && !prev.tb && (prev.games[0] + prev.games[1]) > 0) restKind = 'change';
    }
    var NG = { state: r.game.state, past: r.game.past, meta: meta };
    var parts = E().announce(NG.state, r.events, speakNames(meta), { nameOnPoint: settings.nameOnPoint, stakes: settings.stakes });
    if (ace && settings.aceSay !== false) parts.unshift(T("Ace!"));
    var sc = settings.serveCall || 'game';
    if (NG.state.winner === null && (sc === 'point' || (sc === 'game' && (prev.server !== NG.state.server || prev.serverPlayer !== NG.state.serverPlayer)))) parts.push(serveLine(NG.state, meta));
    var at = alertText(NG.state, meta, settings); if (at) parts.push(at);
    if (restKind) parts.push(restLine(meta, restKind));
    return { G: NG, prev: prev, events: r.events, restKind: restKind, ace: ace, parts: parts };
  }
  // 8.13 (relógio 1.10): Ace ou Winner do relógio (só relógios antigos: voz até o Wear OS 1.21, botões até o 1.22 / Apple Watch 0.8) marca o ÚLTIMO ponto, se foi do lado indicado (não marca ponto novo).
  // Ace só vale se quem ganhou o ponto estava sacando. Devolve { ok, kind, w, parts } (parts: "Ace!" quando a fala de ace está ligada).
  function markLast(G, side, kind, settings) {
    var L = G && G.meta && G.meta.plog, x = L && L.length ? L[L.length - 1] : null, out = { ok: false, kind: kind, w: side, parts: [] };
    if (!x || L.length !== G.state.pointsPlayed || x[0] !== side) return out;   // último ponto foi do outro lado ou já foi desfeito
    if (kind === 'ace') { if (x[1] !== side) return out; x[11] = 1; if (!settings || settings.aceSay !== false) out.parts = [T("Ace!")]; }
    else if (kind === 'winner') { while (x.length < 12) x.push(0); x[12] = 1; }
    else return out;
    out.ok = true; return out;
  }
  function applyUndo(G) {
    if (!G.past.length) return null;
    var meta = G.meta, wasDone = G.state.winner !== null;
    if (meta.restRun) meta.restRun = null;
    var u = E().undo(G);
    var NG = { state: u.state, past: u.past, meta: meta };
    if (wasDone) delete meta.endedAt;
    meta.marks = (meta.marks || []).filter(function (m) { return m.n <= NG.state.pointsPlayed; });
    if (meta.plog) meta.plog.length = Math.min(meta.plog.length, NG.state.pointsPlayed);
    return { G: NG, wasDone: wasDone, parts: [T("Ponto desfeito."), E().scoreText(NG.state, speakNames(meta))] };
  }

  // Texto da notificação / Live Activity (o mesmo do Android).
  function info(G) {
    var s = G.state, m = G.meta, d = E().display(s), nm = function (i) { return m.names[i] || Tf('Jogador {0}', i + 1); };
    var sets = d.sets.map(setText).join(' '), sv = d.server, over = s.winner !== null;
    return {
      title: over ? Tf("Vitória de {0}", nm(s.winner)) : nm(0) + '  ' + d.points[0] + ' × ' + d.points[1] + '  ' + nm(1),
      text: [sets ? Tf('Sets {0}', sets) : '', over ? '' : Tf('Games {0}-{1}', d.games[0], d.games[1]), over ? '' : Tf('Saque: {0}', nm(sv))].filter(Boolean).join(' · '),
      n0: nm(0), n1: nm(1), p0: over ? '' : String(d.points[0]), p1: over ? '' : String(d.points[1]),
      g0: d.games[0], g1: d.games[1], s0: d.setsWon[0], s1: d.setsWon[1], server: over ? -1 : sv, over: over,
      undo: T('Desfazer'), point: T('Ponto'), channel: T('Partida em andamento')
    };
  }

  /* ---------- sessão com a tela bloqueada (iPhone) ----------
     O Placar entrega { G, settings, bands: [{ id, team }], mode, at } ao ir para segundo plano.
     O nativo chama sessionGesture(id, código do gesto) a cada toque e sessionAction('p0'|'p1'|'undo') nos botões.
     Cada chamada devolve JSON { ok, parts: [frases], info, over, changed }. */
  var S = null;
  function sessionStart(json) {
    var o = typeof json === 'string' ? JSON.parse(json) : json;
    S = { G: o.G, settings: o.settings || {}, bands: o.bands || [], mode: MODES[o.mode] ? o.mode : 'fast', lock: 0, changed: false, n: 0, live: o.live || null,
      wid: String((o.wear && o.wear.id) || ''), wq: +((o.wear && o.wear.q) || 0), look: o.look || null,   // 7.94: placar do relógio (id e contador continuam da página)
      duo: o.duo && o.duo.sid ? { sid: String(o.duo.sid), q: +o.duo.q || 1, last: '', hb: 0 } : null,   // 8.16: dois celulares (principal com a tela bloqueada)
      sec: o.sec && o.sec.sid ? { sid: String(o.sec.sid), n: +o.sec.n || 0, by: String(o.sec.by || ''), d: String(o.sec.d || '').slice(0, 40), out: [], lastG: '' } : null };   // 8.18: secundário com a tela bloqueada
    return JSON.stringify({ ok: true, info: info(S.G) });
  }
  function teamOf(id) {
    if (id === 'side:0' || id === 'side:1') return +id.charAt(5);   // 7.93: relógio (Wear OS): o lado vem do próprio relógio
    for (var i = 0; i < S.bands.length; i++) if (S.bands[i].id === id) return S.bands[i].team; return -1;
  }
  /* 8.18: secundário com a tela bloqueada — nada é aplicado aqui: cada toque vira um evento (o mesmo do duoSend da página)
     que o nativo manda para sync/{sid}/ev; o placar mostrado (notificação, relógio) vem do documento do principal (sessionSecDoc). */
  function secEv(k, s, now) {
    var out = { ok: false, parts: [], changed: false, over: S.G.state.winner !== null };
    if (s !== 0 && s !== 1) return out;
    if (k === 'p' || k === 'a') { if (now < S.lock) return out; S.lock = now + LOCK_MS; }
    S.sec.out.push({ k: k, s: s, n: ++S.sec.n });
    out.ok = true; out.sent = true; out.info = info(S.G);
    return out;
  }
  function run(team, act, now) {
    if (S.sec) return secEv(act === 'undo' ? 'u' : act === 'ace' ? 'a' : 'p', act === 'undo' ? 0 : team, now);
    var G = S.G, out = { ok: false, parts: [], over: G.state.winner !== null, changed: false };
    if (act === 'undo') {
      var u = applyUndo(G); if (!u) return out;
      S.G = u.G; S.lock = 0; out.parts = u.parts;
    } else {
      if (G.state.winner !== null) return out;
      if (G.meta.warm && !G.meta.warm.done) return out;                // aquecimento: só na tela
      if (G.meta.restRun) { G.meta.restRun = null; S.lock = now + 900; S.changed = true; out.ok = true; out.changed = true; out.info = info(S.G); return out; }   // ponto durante o descanso: encerra o descanso
      if (now < S.lock) return out;
      S.lock = now + LOCK_MS;
      var r = applyPoint(G, team, act === 'ace', now, S.settings);
      S.G = r.G; out.parts = r.parts;
      if (r.restKind) S.G.meta.restRun = { kind: r.restKind, sec: r.restKind === 'set' ? restCfg(S.G.meta).set : restCfg(S.G.meta).change, start: now, extra: 0 };
      if (S.G.state.winner !== null) S.G.meta.endedAt = now;
    }
    S.changed = true; S.n++;
    out.ok = true; out.changed = true; out.over = S.G.state.winner !== null; out.info = info(S.G);
    if (S.settings.voice === false) out.parts = [];
    out.parts = out.parts.map(say);
    return out;
  }
  function sessionGesture(id, code, now) {
    if (!S) return JSON.stringify({ ok: false });
    if (code === 5 || code === 6) {   // 8.13: Ace (5) / Winner (6) do relógio: marca o último ponto
      if (S.sec) return JSON.stringify(secEv(code === 5 ? 'ka' : 'kw', teamOf(id), now || Date.now()));   // 8.18: quem marca é o principal
      var mk = markLast(S.G, teamOf(id), code === 5 ? 'ace' : 'winner', S.settings);
      if (!mk.ok) return JSON.stringify({ ok: false });
      S.changed = true; S.n++;
      return JSON.stringify({ ok: true, changed: true, over: S.G.state.winner !== null, info: info(S.G), parts: S.settings.voice === false ? [] : mk.parts.map(say) });
    }
    var team = teamOf(id), g = GN[code]; if (team < 0 || !g) return JSON.stringify({ ok: false });
    var m = MODES[S.mode], act = m.point === g ? 'point' : m.undo === g ? 'undo' : m.ace === g ? 'ace' : null;
    if (!act) return JSON.stringify({ ok: false });
    return JSON.stringify(run(team, act, now || Date.now()));
  }
  function sessionAction(a, now) {
    if (!S) return JSON.stringify({ ok: false });
    if (a === 'score') {   // 8.49: "Falar o placar" do Apple Watch (/bx/sayreq) com a tela bloqueada
      var st = S.G.state, ps = [E().fullText(st, speakNames(S.G.meta))]; if (st.winner === null && serveLine) ps.push(serveLine(st, S.G.meta));
      return JSON.stringify({ ok: true, changed: false, parts: ps.map(say) });
    }
    return JSON.stringify(a === 'undo' ? run(0, 'undo', now || Date.now()) : (a === 'p0' || a === 'p1') ? run(a === 'p0' ? 0 : 1, 'point', now || Date.now()) : { ok: false });
  }
  /* ---------- 7.49: placar ao vivo (documento live/{id}) ----------
     O mesmo formato que o Placar grava (ver shared/live.js). base = { owner, ownerName, ann, aud[], startedAt, endedAt }.
     Com a tela bloqueada, o nativo pede sessionLive() a cada ponto e grava pelo Firestore REST (o corpo já sai no formato REST). */
  var LIVE_MS = 6 * 3600e3, AFTER_MS = 3 * 3600e3;
  // 7.50: números da partida a partir do registro ponto a ponto (o mesmo que o Placar usa nas estatísticas)
  function liveStats(m) {
    var L = m.plog, z = function () { return [0, 0]; }, st = { pts: z(), ace: z(), sp: z(), spw: z(), rp: z(), rpw: z(), bpO: z(), bpC: z() };
    if (!L || !L.length) return { st: st, last: null };
    L.forEach(function (x) {
      var w = x[0], sv = x[1], rc = 1 - sv; if ((w !== 0 && w !== 1) || (sv !== 0 && sv !== 1)) return;
      st.pts[w]++; st.sp[sv]++; st.rp[rc]++;
      if (w === sv) { st.spw[sv]++; if (x[11]) st.ace[sv]++; } else st.rpw[rc]++;
      if (x[7]) { st.bpO[rc]++; if (w === rc) st.bpC[rc]++; }
    });
    var l = L[L.length - 1];
    return { st: st, last: { w: l[0], ace: !!l[11], n: L.length } };
  }
  // 7.56: momento decisivo para a página ao vivo: match point > set point > break point (t = '' quando não há)
  function liveStake(s) {
    if (s.winner !== null) return { t: '', p: -1 };
    var k = E().stakes(s);
    for (var i = 0; i < 2; i++) if (k.matchPoint[i]) return { t: 'mp', p: i };
    for (i = 0; i < 2; i++) if (k.setPoint[i]) return { t: 'sp', p: i };
    var al = alertInfo(s); if (al && al.type === 'bp') return { t: 'bp', p: al.player };
    return { t: '', p: -1 };
  }
  function liveDoc(base, G, now, ins) {
    var s = G.state, m = G.meta, d = E().display(s), over = s.winner !== null, ended = over ? (base.endedAt || now) : 0, ls = liveStats(m);
    return {
      owner: String(base.owner || ''), ownerName: String(base.ownerName || '').slice(0, 80), on: true, ann: !!base.ann,
      audience: base.ann ? (base.aud || []).slice(0, 400) : [], names: [String(m.names[0] || '').slice(0, 80), String(m.names[1] || '').slice(0, 80)],
      mode: s.cfg.mode === 'doubles' ? 'doubles' : 'singles', place: String(m.place || '').slice(0, 80),
      sc: { sets: (s.sets || []).map(setText), g: s.games.slice(), p: over ? ['', ''] : [String(d.points[0]), String(d.points[1])], srv: over ? -1 : d.server, tb: !!d.tiebreak, w: over ? s.winner : -1, sw: s.setsWon.slice(),
        st: ls.st, last: ls.last || { w: -1, ace: false, n: 0 }, k: liveStake(s) },
      sport: 'tennis', surf: String(m.surface || '').slice(0, 20), playAt: m.playStart || m.startedAt || base.startedAt || now,
      ins: over ? (ins || []) : [], startedAt: base.startedAt || now, updatedAt: now, endedAt: ended,
      expAt: over ? ended + AFTER_MS : now + LIVE_MS
    };
  }
  function restVal(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return (isFinite(v) && v % 1 === 0) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === 'string') return { stringValue: v };
    if (Object.prototype.toString.call(v) === '[object Array]') return { arrayValue: v.length ? { values: v.map(restVal) } : {} };
    var f = {}; Object.keys(v).forEach(function (k) { f[k] = restVal(v[k]); }); return { mapValue: { fields: f } };
  }
  function liveRest(doc) { return JSON.stringify({ fields: restVal(doc).mapValue.fields }); }
  function sessionLive(now) {
    if (!S || !S.live || !S.live.id) return 'null';
    now = now || Date.now();
    if (S.G.state.winner !== null) { if (!S.live.endedAt) S.live.endedAt = now; } else S.live.endedAt = 0;
    return JSON.stringify({ id: S.live.id, body: liveRest(liveDoc(S.live, S.G, now, [])) });
  }
  function sessionTake() { if (!S) return JSON.stringify({ ok: false }); var o = { ok: true, changed: S.changed, points: S.n, G: S.G, wq: S.wq, dq: S.duo ? S.duo.q : 0 };
    if (S.sec) { o.secOut = S.sec.out.splice(0); o.sn = S.sec.n; o.changed = false; }   // 8.18: o que ainda não foi enviado volta para a página mandar
    return JSON.stringify(o); }
  // 8.18: eventos do secundário para mandar (o nativo grava cada um em sync/{sid}/ev, com at = hora do servidor)
  function sessionSecOut() {
    if (!S || !S.sec) return 'null';
    return JSON.stringify({ sid: S.sec.sid, by: S.sec.by, d: S.sec.d, items: S.sec.out.splice(0) });
  }
  // 8.18: placar do principal (campo g de sync/{sid}) para a notificação e o relógio do secundário
  /* 8.50: no celular secundário só o principal fala; o relógio do secundário (Apple Watch) também precisa das frases.
     Compara o placar anterior com o novo que veio do principal: um ponto a mais → as frases desse ponto (refaz o ponto numa cópia);
     ponto a menos → "Ponto desfeito." e o placar. Já com a pronúncia. Vazio com a voz desligada. */
  function secParts(prevG, G, settings, now) {
    try {
      settings = settings || {}; if (settings.voice === false || !prevG || !prevG.state || !G || !G.state) return [];
      var a = prevG.state.pointsPlayed, b = G.state.pointsPlayed, L = (G.meta && G.meta.plog) || [], lx = L[L.length - 1];
      if (b === a + 1 && lx && (lx[0] === 0 || lx[0] === 1)) {
        var cp = JSON.parse(JSON.stringify({ state: prevG.state, past: [], meta: prevG.meta || {} }));
        if (!cp.meta.names) cp.meta.names = (G.meta && G.meta.names) || ['', ''];
        return (applyPoint(cp, lx[0], !!lx[11], now || Date.now(), settings).parts || []).map(say);
      }
      if (b < a) return [T("Ponto desfeito."), E().scoreText(G.state, speakNames(G.meta))].map(say);
    } catch (e) {}
    return [];
  }
  function sessionSecDoc(g) {
    if (!S || !S.sec || !g || g === S.sec.lastG) return JSON.stringify({ ok: false });
    var o; try { o = JSON.parse(g); } catch (e) { return JSON.stringify({ ok: false }); }
    if (!o || !o.state) return JSON.stringify({ ok: false });
    S.sec.lastG = g;
    var m = o.meta || {}, mt = { pids: [[], []], plog: [] }; Object.keys(m).forEach(function (k) { mt[k] = m[k]; });
    if (!mt.names) mt.names = S.G.meta.names || ['', ''];
    var prevG = S.G; S.G = { state: o.state, past: [], meta: mt };
    return JSON.stringify({ ok: true, changed: true, parts: [], wparts: secParts(prevG, S.G, S.settings), over: S.G.state.winner !== null, info: info(S.G) });   // 8.50: wparts = só para o relógio
  }
  /* 8.16: placar em dois celulares com o principal de tela bloqueada. O nativo lê os eventos do outro celular (sync/{sid}/ev) e chama
     sessionDuoEv; e grava o placar em sync/{sid} pelo REST com o corpo de sessionDuo (o mesmo que a página grava: duoGame). */
  var DUO_META = ['id', 'names', 'players', 'startedAt', 'playStart', 'limitStart', 'limit', 'surface', 'place', 'marks', 'rest', 'restRun', 'warm', 'plog', 'endedAt', 'uids'];   // 8.94: uids = contas de cada lado (o secundário acerta o lado do relógio)
  function duoGame(G) {
    var m = (G && G.meta) || {}, keep = {};
    DUO_META.forEach(function (k) { if (m[k] !== undefined) keep[k] = m[k]; });
    return JSON.stringify({ state: G.state, meta: keep });
  }
  function sessionDuoEv(k, s, now) {
    if (!S) return JSON.stringify({ ok: false });
    now = now || Date.now(); s = s === 1 ? 1 : 0;
    if (k === 'p' || k === 'a') { S.lock = 0; return JSON.stringify(run(s, k === 'a' ? 'ace' : 'point', now)); }
    if (k === 'u') return JSON.stringify(run(0, 'undo', now));
    if (k === 'ka' || k === 'kw') {
      var mk = markLast(S.G, s, k === 'ka' ? 'ace' : 'winner', S.settings);
      if (!mk.ok) return JSON.stringify({ ok: false });
      S.changed = true; S.n++;
      return JSON.stringify({ ok: true, changed: true, over: S.G.state.winner !== null, info: info(S.G), parts: S.settings.voice === false ? [] : mk.parts.map(say) });
    }
    return JSON.stringify({ ok: false });
  }
  // devolve { sid, send, body } — send: mudou o placar ou passou 10 s (o outro celular vê que este está vivo)
  function sessionDuo(now) {
    if (!S || !S.duo) return 'null';
    now = now || Date.now();
    var g = duoGame(S.G), ch = g !== S.duo.last;
    if (ch) { S.duo.last = g; S.duo.q++; }
    var send = ch || now - S.duo.hb >= 10000; if (send) S.duo.hb = now;
    var nm = S.G.meta.names || [];
    var body = { fields: { g: { stringValue: g }, q: { integerValue: String(S.duo.q) }, hb: { integerValue: String(now) }, at: { integerValue: String(now) },
      expAt: { integerValue: String(now + 6 * 3600e3) }, on: { booleanValue: true },
      names: { arrayValue: { values: [{ stringValue: String(nm[0] || '').slice(0, 80) }, { stringValue: String(nm[1] || '').slice(0, 80) }] } } } };
    return JSON.stringify({ sid: S.duo.sid, send: send, body: JSON.stringify(body) });
  }
  /* 7.94: placar para o relógio (protocolo v2, /bx/score — docs/relogio-protocolo.md). Mesmos números do ao vivo (liveDoc).
     s = games de cada set (super tie-break: os pontos do desempate) e, se a partida não acabou, o set atual por último. */
  // 8.00 (relógio 0.7): idioma escolhido no app, para o relógio mostrar os textos nele
  var WLANGS = { 'pt-BR': 1, 'pt-PT': 1, en: 1, es: 1, fr: 1, de: 1 };
  function wearLang() { var l = ''; try { l = root.I18N && root.I18N.lang ? root.I18N.lang() : ''; } catch (e) {} return WLANGS[l] ? l : 'pt-BR'; }
  // 8.69: piso do Novo jogo → tema do relógio (o mesmo mapa do Placar: SURF_THEME); sem piso ou "Outro": undefined
  var WSURF = { saibro: 'clay', grama: 'grass', rapida: 'hard', carpete: 'hard' };
  function wearSurf(x) { return WSURF[x] || undefined; }
  function wearHex(x) { return /^#[0-9a-fA-F]{6}$/.test(String(x || '')) ? String(x).toUpperCase() : undefined; }
  function wearScore(G, id, q, look) {
    if (!G || !G.state) return JSON.stringify({ v: 2, on: 0 });
    var s = G.state, m = G.meta || {}, d = E().display(s), over = s.winner !== null, n = function (x) { return +x | 0; }, nm = m.names || [];
    var sets = (s.sets || []).map(function (r) { var g = r.games || [0, 0]; return r.kind === 'super' && r.tb ? [n(r.tb[0]), n(r.tb[1])] : [n(g[0]), n(g[1])]; });
    if (!over) sets.push([n(s.games[0]), n(s.games[1])]);
    // relógio 1.12.1: de quem é o break/set/match point (kp) e o último ponto [quantos já jogados, lado, "ace"|"win"|""] (e)
    var ls = liveStake(s), pl = m.plog || [], lp = pl.length ? pl[pl.length - 1] : null;
    var e = lp && (lp[0] === 0 || lp[0] === 1) ? [pl.length, lp[0], lp[11] ? 'ace' : lp[12] ? 'win' : ''] : undefined;
    return JSON.stringify({ v: 2, id: String(id || '').slice(0, 40), q: q | 0, on: 1, end: over ? 1 : 0,
      n: [String(nm[0] || '').slice(0, 40), String(nm[1] || '').slice(0, 40)], s: sets.slice(-5),
      p: over ? ['', ''] : [String(d.points[0]), String(d.points[1])], sv: over ? -1 : (d.server === 0 || d.server === 1 ? d.server : -1), k: ls.t, kp: ls.t ? ls.p : -1, l: wearLang(),
      e: e, t0: +(m.playStart || m.startedAt) || undefined, t1: over ? (+m.endedAt || undefined) : undefined,   // 8.45 (relógio 1.14.2): tempo de jogo
      ss: !over && (d.server === 0 || d.server === 1) && (d.serveSide === 'right' || d.serveSide === 'left') ? (d.serveSide === 'right' ? 0 : 1) : undefined,   // 8.56: lado do saque (Apple Watch 0.5, Wear OS 1.17)
      w: wearWarm(m.warm),
      lv: m.live && m.live.on ? 1 : undefined,
      sf: wearSurf(m.surface), c1: wearHex(look && look.c1), c2: wearHex(look && look.c2) });   // 8.69 (Wear OS 1.19): piso da quadra (clay|grass|hard) e cores dos lados do Placar, para os temas do relógio   // 8.60 (Wear OS 1.18, Apple Watch 0.5.4): partida transmitida no Ao vivo → selo AO VIVO no relógio
  }
  // 8.56 (Apple Watch 0.5, Wear OS 1.17): aquecimento para o relógio, só enquanto existe; quando acaba, o campo some
  // (o relógio mostra "Fim do aquecimento"). O relógio conta sozinho com pe (fim da fase atual) e d.
  function wearWarm(w) {
    if (!w || w.done || !w.plan || !w.plan.length) return undefined;
    var i = Math.max(0, Math.min(w.plan.length - 1, w.idx | 0)), o = { s: w.paused ? 0 : 1, k: w.plan.map(function (p) { return String(p.k); }), d: w.plan.map(function (p) { return p.sec | 0; }), i: i };
    if (!w.paused && w.phaseStart) o.pe = Math.round(+w.phaseStart + (w.plan[i].sec | 0) * 1000);
    return o;
  }
  // 8.98: fim da partida para o relógio mesmo sem o placar final (o principal encerrou e o documento sumiu ou fechou): mesmo id, end: 1.
  function wearEnd(json) {
    var o; try { o = JSON.parse(json); } catch (e) { return json; }
    if (!o || !o.on) return json;
    o.end = 1; o.p = ['', '']; o.sv = -1; o.k = 0; o.kp = -1; delete o.ss; delete o.w; if (!o.t1) o.t1 = Date.now();
    return JSON.stringify(o);
  }
  function sessionWearEnd() { if (!S) return JSON.stringify({ v: 2, on: 0 }); if (S.wEnd) return ''; S.wEnd = 1; S.wq++; return wearEnd(wearScore(S.G, S.wid, S.wq, S.look)); }
  function sessionWear() { if (!S) return JSON.stringify({ v: 2, on: 0 }); S.wq++; return wearScore(S.G, S.wid, S.wq, S.look); }

  /* 7.87: pronúncia só no texto que vai para a voz (a tela continua "ACE"). Cada voz lê do seu jeito:
     a grafia fonética por idioma faz o "ace" soar como em inglês ("eis", que se lê "êis"). Para ajustar outra palavra, acrescente aqui. */
  var SAY = {
    'pt-BR': [[/\bace\b/gi, 'eis']],   // 7.92: sem acento (a voz Luciana, da Apple, lia o "circunflexo"); "eis" já soa "êis"
    es: [[/\bace\b/gi, 'eis']],
    fr: [[/\bace\b/gi, 'esse']]
  };
  function say(t, lang) {
    var l = lang || (typeof I18N !== 'undefined' && I18N.lang ? I18N.lang() : 'pt-BR'), r = SAY[l], out = String(t == null ? '' : t);
    if (r) r.forEach(function (x) { out = out.replace(x[0], function (m) { return m.charAt(0) === m.charAt(0).toUpperCase() ? x[1].charAt(0).toUpperCase() + x[1].slice(1) : x[1]; }); });   // mantém a maiúscula
    return out;
  }

  return {
    say: say, SAY: SAY, wearScore: wearScore, wearWarm: wearWarm, sessionWear: sessionWear, wearEnd: wearEnd, sessionWearEnd: sessionWearEnd,
    LOCK_MS: LOCK_MS, MODES: MODES, GN: GN,
    spokenDur: spokenDur, restLine: restLine, speakNames: speakNames, alertInfo: alertInfo, alertText: alertText, serveLine: serveLine, setText: setText,
    applyPoint: applyPoint, applyUndo: applyUndo, info: info,
    markLast: markLast, duoGame: duoGame, sessionDuoEv: sessionDuoEv, sessionDuo: sessionDuo, sessionSecOut: sessionSecOut, sessionSecDoc: sessionSecDoc, secParts: secParts, sessionStart: sessionStart, sessionGesture: sessionGesture, sessionAction: sessionAction, sessionTake: sessionTake,
    liveDoc: liveDoc, liveRest: liveRest, sessionLive: sessionLive
  };
});
