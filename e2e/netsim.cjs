// A small TCP link simulator in front of the test server: delay, jitter, bandwidth, packet loss (as retransmission stalls), outages, lost answers.
const net = require('net');
const PROFILES = { // rtt ms, jitter ms, down/up kbit/s, loss 0..1
  fast: { name: 'سريع (واي فاي)', rtt: 20, jitter: 5, down: 50000, up: 20000, loss: 0 },
  medium: { name: 'متوسط (4G مزدحم)', rtt: 120, jitter: 40, down: 4000, up: 1500, loss: 0.005 },
  g3: { name: '3G', rtt: 300, jitter: 100, down: 1000, up: 384, loss: 0.01 },
  g2: { name: '2G (EDGE)', rtt: 700, jitter: 200, down: 120, up: 60, loss: 0.01 },
  weak: { name: 'ضعيف جداً ومتقطع', rtt: 900, jitter: 600, down: 200, up: 80, loss: 0.06 },
  loss: { name: 'فقد حزم مرتفع 15%', rtt: 200, jitter: 80, down: 2000, up: 800, loss: 0.15 },
};
function link(port, target, prof) {
  const st = { ...PROFILES[prof], down_: false, eatAnswers: false, bytesDown: 0, bytesUp: 0, stalls: 0 }; const socks = new Set(); const free = { d: 0, u: 0 };
  const pipe = (from, to, dir) => { let last = 0; const q = []; let timer = null;
    const pump = () => { timer = null; if (st.down_) { timer = setTimeout(pump, 50); return; } const n = Date.now(); while (q.length && q[0].at <= n) { const x = q.shift(); if (x.end) to.end(); else if (!to.destroyed) to.write(x.b); } if (q.length) timer = setTimeout(pump, Math.max(1, q[0].at - Date.now())); };
    const push = (b, end) => { const n = Date.now(); const kbps = dir === 'd' ? st.down : st.up; let at = Math.max(n, free[dir]) + (b ? (b.length * 8) / kbps : 0); free[dir] = at; at += st.rtt / 2 + Math.random() * st.jitter; if (b) for (let i = 0; i < b.length; i += 1400) if (Math.random() < st.loss) { at += Math.max(200, st.rtt * 1.5); st.stalls++; } at = Math.max(at, last); last = at; q.push({ at, b, end }); if (!timer) timer = setTimeout(pump, Math.max(1, at - n)); };
    from.on('data', (b) => { if (dir === 'd') { st.bytesDown += b.length; if (st.eatAnswers) return; } else st.bytesUp += b.length; push(b); }); from.on('end', () => push(null, true)); from.on('close', () => setTimeout(() => clearTimeout(timer), 20000)); };
  const srv = net.createServer((c) => { const u = net.connect(target, '127.0.0.1'); socks.add(c); socks.add(u); for (const [a, b] of [[c, u], [u, c]]) { a.setNoDelay(true); a.on('error', () => b.destroy()); a.on('close', () => { socks.delete(a); if (a === c) setTimeout(() => u.destroy(), 1500); }); } pipe(c, u, 'u'); pipe(u, c, 'd'); });
  srv.listen(port, '127.0.0.1');
  return { st, cut() { st.down_ = true; }, restore(reset) { if (reset) for (const s of socks) s.destroy(); st.down_ = false; free.d = free.u = 0; }, reset() { for (const s of socks) s.destroy(); }, close() { srv.close(); for (const s of socks) s.destroy(); } };
}
module.exports = { link, PROFILES };
