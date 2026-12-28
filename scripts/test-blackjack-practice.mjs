// The practice table dealt in the page must play by the same rules as the server's table.
// The same shoes and the same moves are played on both, and every round has to end the same way.
//   node scripts/test-blackjack-practice.mjs
import { spawnSync } from 'node:child_process';
import { PracticeTable } from '../public/games/droid-blackjack/source/js/practice.js';

const PY = `
import sys, json
sys.path.insert(0, 'deploy/bot')
import blackjack21 as bj
out = []
for case in json.load(sys.stdin):
    clock = [1000.0]
    t = bj.Blackjack21('solo', shoe=lambda: [], clock=lambda: clock[0])
    t.sit('me', 'Me', 2)
    t.shoe = list(case['shoe'])
    bets = case['bots']
    bj.random.choice = lambda _l, b=iter(bets): next(b)
    t.bet('me', case['bet'])
    plan = iter(case['plan'])
    log = []
    for _ in range(4000):
        t.tick()
        if t.phase == 'insure' and t.seats[2].ins_asked is None: t.insure('me', case['ins'])
        elif t.phase == 'play' and t.turn and t.turn[0] == 2:
            rules = t.legal(); kind = next((k for k in next(plan) if rules[k]), 'stand')
            log.append([kind, sorted(k for k in rules if rules[k])]); t.act('me', kind)
        elif t.phase == 'done': break
        clock[0] += 0.25
    out.append({'result': t.result, 'log': log, 'dealer': t.dealer, 'stacks': [s.stack if s else None for s in t.seats],
                'cards': [[h.cards for h in s.hands] if s else None for s in t.seats]})
print(json.dumps(out))
`;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const KINDS = ['hit', 'stand', 'double', 'split', 'surrender'];
const shuffled = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const cases = Array.from({ length: 6000 }, (_, n) => {
  let cards = shuffled(Array.from({ length: 312 }, (_, i) => i % 52));
  if (n % 3 === 1) cards = cards.map((c) => (Math.random() < 0.45 ? 32 + (c % 20) : c));      // many tens and aces
  if (n % 3 === 2) { const r = Math.floor(Math.random() * 13); cards = cards.map((c) => (Math.random() < 0.4 ? r * 4 + (c % 4) : c)); }   // many pairs
  return { shoe: cards, bet: pick([10, 30, 50, 250, 500]), ins: Math.random() < 0.5, bots: [pick([20, 50, 100]), pick([20, 50, 100])],
    plan: Array.from({ length: 40 }, () => (Math.random() < 0.5 ? ['split', 'double', 'hit'] : shuffled(KINDS))) };
});
const py = spawnSync('python3', ['-c', PY], { input: JSON.stringify(cases), maxBuffer: 1 << 28, encoding: 'utf8' });
if (py.status !== 0) { console.error(py.stderr); process.exit(1); }
const want = JSON.parse(py.stdout), sort = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
const seen = {}; let bad = 0;
cases.forEach((c, n) => {
  let clock = 1000;
  const t = new PracticeTable(() => clock);
  t.shoe = [...c.shoe]; const bots = [...c.bots];
  t.act('bet', { amount: c.bet });
  const start = t.startRound.bind(t); t.startRound = (now) => { t.rnd = () => [20, 50, 50, 100].indexOf(bots.shift()) / 4; start(now); t.rnd = Math.random; };
  const log = []; let i = 0;
  for (let k = 0; k < 4000; k++) {
    const v = t.act('state');
    if (['deal', 'insure', 'peek', 'play'].includes(v.phase) && !(v.dealer.length === 2 && v.dealer[1] === -1)) { bad++; console.error('the hidden card was shown', n, v.phase); }
    if (v.ask) t.act('insure', { yes: c.ins });
    else if (v.L) { const kind = c.plan[i++].find((x) => v.L[x]) || 'stand'; log.push([kind, Object.keys(v.L).filter((x) => v.L[x]).sort()]); t.act(kind); }
    else if (v.phase === 'done') break;
    clock += 0.25;
  }
  const got = { result: t.result, log, dealer: t.dealer, stacks: t.seats.map((s) => (s ? s.stack : null)), cards: t.seats.map((s) => (s ? s.hands.map((h) => h.cards) : null)) };
  for (const h of got.result.seats.find((r) => r.s === 2).hands) seen[h.r] = (seen[h.r] || 0) + 1;
  for (const [k] of log) seen[k] = (seen[k] || 0) + 1;
  if (sort(got) !== sort(want[n])) { if (bad++ < 3) console.error('different', n, '\n page  ', sort(got).slice(0, 700), '\n server', sort(want[n]).slice(0, 700)); }
});
console.log(bad ? `${bad} rounds differ` : `${cases.length} rounds end exactly as on the server's table`, seen);
process.exit(bad ? 1 : 0);
