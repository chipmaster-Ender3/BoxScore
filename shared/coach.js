/* BoxScore — shared/coach.js (8.76)
   Coach do jogo: escolhe UMA dica curta para as pausas (descanso, fim de game, fim de set), a partir do registro
   ponto a ponto (meta.plog). Só números e regras; os textos ficam no Placar (traduzidos). Sem DOM, sem rede.
   Entrada: tip(plog, { me: 0|1, kind: 'rest'|'game'|'set', last: id da dica anterior })
   Saída:   { id, n: [números para o texto] }  (nunca vazio: sempre há uma dica de base)
   plog[i] = [vencedor, sacador, games0, games1, pontos0, pontos1, tb, breakPoint, set, segundos, fim, ace, winner] */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.BXCoach = factory;
})(typeof self !== 'undefined' ? self : this, (function () {
  'use strict';
  function pct(a, b) { return b ? Math.round(100 * a / b) : 0; }
  function stats(L, me) {
    var o = 1 - me, s = { sv: 0, svw: 0, rt: 0, rtw: 0, ace: 0, bp: 0, bpc: 0, pr: 0, prw: 0, run: 0, runW: 0, n: 0 };
    L.forEach(function (x) {
      var w = x[0], sv = x[1]; if ((w !== 0 && w !== 1) || (sv !== 0 && sv !== 1)) return;
      s.n++;
      if (sv === me) { s.sv++; if (w === me) { s.svw++; if (x[11]) s.ace++; } }
      else { s.rt++; if (w === me) s.rtw++; }
      if (x[7] && sv === o) { s.bp++; if (w === me) s.bpc++; }          // break points a meu favor
      if (x[4] >= 2 && x[5] >= 2 && x[6] === 0) { s.pr++; if (w === me) s.prw++; }   // pontos "apertados" (30-30 ou mais)
    });
    for (var i = L.length - 1; i >= 0; i--) {   // sequência no fim
      var w2 = L[i][0]; if (i === L.length - 1) { s.runW = w2 === me; s.run = 1; } else if ((w2 === me) === !!s.runW) s.run++; else break;
    }
    return s;
  }
  function tip(plog, o) {
    o = o || {}; var me = o.me === 1 ? 1 : 0, kind = o.kind || 'game', last = o.last || '';
    var L = Array.isArray(plog) ? plog : [], c = [];
    // 8.81: batimento ao vivo do relógio ({bpm, lim}); só entra se o relógio mandou há pouco. lim = limite de aviso do relógio (170 se não veio).
    var hr = o.hr && o.hr.bpm >= 30 && o.hr.bpm <= 240 ? o.hr : null;
    if (hr) {
      var lim = hr.lim >= 100 && hr.lim <= 220 ? hr.lim : 170;
      if (kind === 'rest') {
        if (hr.bpm >= lim - 20) c.push({ id: 'hrrest', n: [hr.bpm, lim - 20] });
        else if (hr.bpm < lim - 45) c.push({ id: 'hrok', n: [hr.bpm] });
      } else if (hr.bpm >= lim) c.push({ id: 'hrhigh', n: [hr.bpm] });
    }
    if (L.length) {
      var si = L[L.length - 1][8], cur = L.filter(function (x) { return x[8] === si; }), a = stats(cur, me), all = stats(L, me);
      var secs = L[L.length - 1][9] | 0, mins = Math.round(secs / 60);
      if (a.bp >= 2 && a.bpc === 0) c.push({ id: 'bp0', n: [a.bp] });
      if (a.bp >= 2 && a.bpc >= 1 && pct(a.bpc, a.bp) >= 50) c.push({ id: 'bpok', n: [a.bpc, a.bp] });
      if (a.run >= 3 && !a.runW) c.push({ id: 'lose', n: [a.run] });
      if (a.sv >= 8 && pct(a.svw, a.sv) < 50) c.push({ id: 'serve', n: [pct(a.svw, a.sv)] });
      if (a.rt >= 8 && pct(a.rtw, a.rt) < 30) c.push({ id: 'ret', n: [pct(a.rtw, a.rt)] });
      if (a.pr >= 4 && pct(a.prw, a.pr) < 40) c.push({ id: 'press', n: [a.pr - a.prw, a.pr] });
      if (a.run >= 3 && a.runW) c.push({ id: 'win', n: [a.run] });
      if (a.sv >= 8 && pct(a.svw, a.sv) >= 70) c.push({ id: 'serveok', n: [pct(a.svw, a.sv)] });
      if (a.rt >= 8 && pct(a.rtw, a.rt) >= 45) c.push({ id: 'retok', n: [pct(a.rtw, a.rt)] });
      if (mins >= 90) c.push({ id: 'long', n: [mins] });
      if (all.ace >= 3) c.push({ id: 'ace', n: [all.ace] });
    }
    c.push({ id: kind === 'set' ? 'base_set' : kind === 'rest' ? 'base_rest' : 'base_game', n: [] });
    for (var i = 0; i < c.length; i++) if (c[i].id !== last) return c[i];
    return c[c.length - 1];
  }
  // 8.78: Leitura do jogo (resumo pós-jogo) — só regras locais sobre o plog, sem IA, sem rede, sem custo.
  // Saída: lista de { id, w: 0|1|-1 (a quem se refere), n: [números] } em ordem de leitura; vazia se < 12 pontos.
  function read(plog) {
    var L = (Array.isArray(plog) ? plog : []).filter(function (x) { return (x[0] === 0 || x[0] === 1) && (x[1] === 0 || x[1] === 1); });
    var out = []; if (L.length < 12) return out;
    var S = [stats(L, 0), stats(L, 1)], N = L.length, pts = [0, 0];
    L.forEach(function (x) { pts[x[0]]++; });
    var lead = pts[0] >= pts[1] ? 0 : 1, lo = 1 - lead, share = pct(pts[lead], N);
    if (share >= 60) out.push({ id: 'dom', w: lead, n: [share] });
    else if (share <= 53) out.push({ id: 'even', w: -1, n: [pts[0], pts[1]] });
    else out.push({ id: 'edge', w: lead, n: [share] });
    // saque e devolução: quem se destacou (diferença de 12 pontos percentuais ou mais, amostra mínima)
    var sp = [pct(S[0].svw, S[0].sv), pct(S[1].svw, S[1].sv)], rp = [pct(S[0].rtw, S[0].rt), pct(S[1].rtw, S[1].rt)];
    if (S[0].sv >= 8 && S[1].sv >= 8 && Math.abs(sp[0] - sp[1]) >= 12) { var b = sp[0] > sp[1] ? 0 : 1; out.push({ id: 'serve', w: b, n: [sp[b], sp[1 - b]] }); }
    if (S[0].rt >= 8 && S[1].rt >= 8 && Math.abs(rp[0] - rp[1]) >= 12) { var c = rp[0] > rp[1] ? 0 : 1; out.push({ id: 'ret', w: c, n: [rp[c], rp[1 - c]] }); }
    // break points
    [0, 1].forEach(function (t) { if (S[t].bp >= 3) out.push({ id: S[t].bpc * 2 >= S[t].bp ? 'bpok' : 'bpbad', w: t, n: [S[t].bpc, S[t].bp] }); });
    // pressão (30-30 ou mais)
    if (S[0].pr >= 6) { var pw = S[0].prw === S[1].prw ? -1 : (S[0].prw > S[1].prw ? 0 : 1); if (pw >= 0 && Math.abs(S[0].prw - S[1].prw) >= 2) out.push({ id: 'press', w: pw, n: [S[pw].prw, S[0].pr] }); }
    // maior sequência
    var best = { w: -1, k: 0 }, run = 0, rw = -1, end = 0;
    L.forEach(function (x, i) { if (x[0] === rw) run++; else { rw = x[0]; run = 1; } if (run > best.k) { best = { w: rw, k: run }; end = i; } });
    if (best.k >= 5) out.push({ id: 'run', w: best.w, n: [best.k, Math.round(100 * (end + 1) / N)] });
    // início x fim: quem cresceu na 2ª metade
    var h = Math.floor(N / 2), A1 = [0, 0], A2 = [0, 0];
    L.forEach(function (x, i) { (i < h ? A1 : A2)[x[0]]++; });
    var p1 = pct(A1[lead], h), p2 = pct(A2[lead], N - h);
    if (p2 - p1 >= 15) out.push({ id: 'grow', w: lead, n: [p1, p2] });
    else if (p1 - p2 >= 15) out.push({ id: 'fade', w: lead, n: [p1, p2] });
    // jogo longo
    var mins = Math.round((L[N - 1][9] | 0) / 60); if (mins >= 90) out.push({ id: 'long', w: -1, n: [mins] });
    // próximo jogo: um ponto fraco de cada lado (o pior entre saque, devolução e pressão)
    [0, 1].forEach(function (t) {
      var w = [];
      if (S[t].sv >= 8 && sp[t] < 55) w.push({ id: 'nserve', k: sp[t], n: [sp[t]] });
      if (S[t].rt >= 8 && rp[t] < 35) w.push({ id: 'nret', k: rp[t] + 10, n: [rp[t]] });
      if (S[t].bp >= 3 && S[t].bpc * 3 < S[t].bp) w.push({ id: 'nbp', k: 20, n: [S[t].bpc, S[t].bp] });
      if (S[t].pr >= 6 && pct(S[t].prw, S[t].pr) < 40) w.push({ id: 'npress', k: 25, n: [S[t].prw, S[t].pr] });
      w.sort(function (a, b) { return a.k - b.k; });
      out.push({ id: w.length ? w[0].id : 'nok', w: t, n: w.length ? w[0].n : [], next: 1 });
    });
    return out;
  }
  return { tip: tip, stats: stats, read: read };
})());
