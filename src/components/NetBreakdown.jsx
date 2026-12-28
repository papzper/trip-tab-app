import { T } from '../i18n'
import { fmtDateTime, money } from '../lib/format'

// "Where this amount comes from", as a sum people can check:
//   Gale ค้าง คุณ          ฿3,958.62
// − คุณ ค้าง Gale          ฿480.00
// − พี่แอน ค้าง Gale        ฿480.00
// = ต้องจ่ายสุทธิ           ฿2,998.62
// With withCash, the money already moved follows, down to what's left;
// dated adds when each transfer happened.
export default function NetBreakdown({ id, story, label, currency, withCash = false, dated = false }) {
  const { start, cash, left } = story
  const pays = start.net >= 0
  const me = label(id)
  const lines = []
  const plus = pays ? start.owe.map((t) => ({ text: T.termOwes(me, label(t.other)), amount: t.amount })) : start.owed.map((t) => ({ text: T.termOwes(label(t.other), me), amount: t.amount }))
  const minus = pays ? start.owed.map((t) => ({ text: T.termOwes(label(t.other), me), amount: t.amount })) : start.owe.map((t) => ({ text: T.termOwes(me, label(t.other)), amount: t.amount }))
  plus.forEach((x, i) => lines.push({ ...x, sign: i === 0 ? '' : '+' }))
  minus.forEach((x) => lines.push({ ...x, sign: '−' }))

  const moved = []
  if (withCash) {
    // money moved toward settling counts down; any the other way counts up
    const down = pays ? cash.sent : cash.got
    const up = pays ? cash.got : cash.sent
    const who = (c) => (c.other ? label(c.other) : null)
    const when = (c) => (dated && c.ev.when ? fmtDateTime(c.ev.when) : null)
    down.forEach((c) => moved.push({ sign: '−', text: pays ? T.termSent(who(c)) : T.termGot(who(c)), when: when(c), amount: c.amount }))
    up.forEach((c) => moved.push({ sign: '+', text: pays ? T.termGot(who(c)) : T.termSent(who(c)), when: when(c), amount: c.amount }))
  }

  return (
    <table className="nb">
      <tbody>
        {lines.map((l, i) => (
          <tr key={'s' + i}>
            <td className="nb-sign">{l.sign}</td>
            <td>{l.text}</td>
            <td className="num">{money(l.amount, currency)}</td>
          </tr>
        ))}
        {lines.length > 1 && (
          <tr className="nb-total">
            <td className="nb-sign">=</td>
            <td>{pays ? T.termNetPay : T.termNetGet}</td>
            <td className="num">{money(Math.abs(start.net), currency)}</td>
          </tr>
        )}
        {moved.map((l, i) => (
          <tr key={'m' + i} className="nb-moved">
            <td className="nb-sign">{l.sign}</td>
            <td>
              {l.text}
              {l.when && <span className="nb-when">{l.when}</span>}
            </td>
            <td className="num">{money(l.amount, currency)}</td>
          </tr>
        ))}
        {withCash && moved.length > 0 && (
          <tr className="nb-total">
            <td className="nb-sign">=</td>
            <td>{left > 0 ? T.termLeftPay : left < 0 ? T.termLeftGet : T.termClear}</td>
            <td className="num">{left ? money(Math.abs(left), currency) : '✓'}</td>
          </tr>
        )}
      </tbody>
    </table>
  )
}

// The same kind of sum between the viewer (a) and one other person (b):
//   Gale ค้าง คุณ                    ฿3,958.62
// − คุณ ค้าง Gale                    ฿480.00
// − หักผ่านการโอนของ พี่แอน · 28 ธ.ค.   ฿480.00
// = เหลือ Gale ค้าง คุณ              ฿2,998.62
export function PairBreakdown({ a, b, pair, label, currency }) {
  // read from whoever owed at the start, so the sum counts down
  const bOwes = pair.start >= 0
  const debtor = bOwes ? b : a
  const creditor = bOwes ? a : b
  const sign = bOwes ? 1 : -1
  const rows = []
  const big = bOwes ? pair.theyOwe : pair.youOwe
  const small = bOwes ? pair.youOwe : pair.theyOwe
  if (big) rows.push({ sign: '', text: T.termOwes(label(debtor), label(creditor)), amount: big })
  if (small) rows.push({ sign: '−', text: T.termOwes(label(creditor), label(debtor)), amount: small })
  const startRow = big && small ? [{ total: true, sign: '=', text: T.pairStartNet, amount: Math.abs(pair.start) }] : []
  const steps = pair.steps.map((st) => {
    const v = st.effect * sign
    const text =
      st.kind === 'cash'
        ? Math.abs(st.effect) === st.ev.amount
          ? T.pairCash(label(st.ev.from), label(st.ev.to))
          : T.pairCashPart(label(st.ev.from), label(st.ev.to), money(st.ev.amount, currency))
        : st.kind === 'offset'
          ? T.pairOffset
          : st.ev.kind === 'transfer'
            ? T.pairVia(label(st.ev.from))
            : T.pairViaMany
    return { sign: v > 0 ? '−' : '+', text, when: st.ev.when, amount: Math.abs(v) }
  })
  const now = pair.now * sign
  const end =
    now > 0
      ? T.pairLeft(label(debtor), label(creditor))
      : now < 0
        ? T.pairLeft(label(creditor), label(debtor))
        : T.termClear
  return (
    <table className="nb">
      <tbody>
        {[...rows, ...startRow, ...steps].map((l, i) => (
          <tr key={i} className={l.total ? 'nb-total' : l.when ? 'nb-moved' : undefined}>
            <td className="nb-sign">{l.sign}</td>
            <td>
              {l.text}
              {l.when && <span className="nb-when">{fmtDateTime(l.when)}</span>}
            </td>
            <td className="num">{money(l.amount, currency)}</td>
          </tr>
        ))}
        {steps.length > 0 && (
          <tr className="nb-total">
            <td className="nb-sign">=</td>
            <td>{end}</td>
            <td className="num">{now ? money(Math.abs(now), currency) : '✓'}</td>
          </tr>
        )}
      </tbody>
    </table>
  )
}
