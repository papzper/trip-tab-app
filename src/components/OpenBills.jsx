import { useEffect, useMemo, useState } from "react";
import { T } from "../i18n";
import { money } from "../lib/format";
import {
  CATEGORY_ICON,
  MAX_PIECES,
  countOf,
  draftFromBill,
  evaluateDraft,
} from "../lib/receipt";
import Modal from "./Modal.jsx";

function billMoney(amount, currency) {
  try {
    return new Intl.NumberFormat("th-TH", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      maximumFractionDigits: 2,
    }).format(amount || 0);
  } catch {
    return `${amount} ${currency}`;
  }
}

// how far along a bill is: pieces somebody has ticked, out of all pieces
function progressOf(b) {
  let all = 0;
  let done = 0;
  for (const it of b.items || []) {
    if (it.discount) continue;
    for (let i = 0; i < it.pieces; i++) {
      all += 1;
      if ((it.claims || []).some((c) => c.piece === i)) done += 1;
    }
  }
  return { all, done };
}

const tripCents = (b) =>
  Math.round(Number(b.total) * (b.rate ? Number(b.rate) : 1) * 100);

// Bills waiting for friends to pick their items, at the top of the expense list.
export function OpenBillList({
  bills,
  viewerId,
  memberById,
  nameOf,
  currency,
  onOpen,
}) {
  if (!bills.length) return null;
  return (
    <div className="obills">
      <div className="obills-head">
        <h3>{T.billListTitle(bills.length)}</h3>
        <p>{T.billListHint}</p>
      </div>
      <ul className="obill-list">
        {bills.map((b) => {
          const { all, done } = progressOf(b);
          const mine = (b.items || []).some((it) =>
            (it.claims || []).some((c) => c.member_id === viewerId),
          );
          return (
            <li key={b.id}>
              <button
                type="button"
                className="obill"
                onClick={() => onOpen(b.id)}
              >
                <span className="obill-icon" aria-hidden="true">
                  {b.icon || CATEGORY_ICON.other}
                </span>
                <span className="obill-main">
                  <strong>{b.store || T.scanDefaultName}</strong>
                  <span>
                    {T.billBy(nameOf(memberById[b.paid_by_member_id]))},{" "}
                    {T.billPicked(done, all)}
                    {mine && (
                      <span className="obill-mine"> {T.billYouPicked}</span>
                    )}
                  </span>
                </span>
                <span className="obill-amt num">
                  {money(tripCents(b), currency)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// One open bill: everyone ticks what they had. Whoever scanned it can also tick
// for anyone, split lines, and close or delete the bill.
export function OpenBillModal({
  bill,
  members,
  viewerId,
  canManage,
  nameOf,
  colorOf,
  currency,
  getUrl,
  onClaim,
  onPieces,
  onCloseBill,
  onDelete,
  onExit,
}) {
  const [photo, setPhoto] = useState(null);
  const [showPhoto, setShowPhoto] = useState(false);
  const [busy, setBusy] = useState(false);
  const { scan, draft } = useMemo(
    () => draftFromBill(bill, currency),
    [bill, currency],
  );
  const ev = useMemo(() => evaluateDraft(draft, scan.fx), [draft, scan.fx]);
  const fx = scan.fx;

  useEffect(() => {
    if (!bill.receipt_path) return;
    let live = true;
    getUrl(bill.receipt_path).then((u) => live && setPhoto(u));
    return () => {
      live = false;
    };
  }, [bill.receipt_path, getUrl]);

  // the viewer first: their own button is the one they look for
  const people = [...members].sort((a, b) =>
    a.id === viewerId ? -1 : b.id === viewerId ? 1 : 0,
  );
  const itemById = Object.fromEntries(
    (bill.items || []).map((it) => [it.id, it]),
  );
  const goods = draft.items.filter((it) => !it.discount);
  const discounts = draft.items.filter((it) => it.discount);

  // what the viewer would pay if the bill closed with the picks as they are now
  const goodsTotal = ev.result.goods || 0;
  const mineGoods = ev.result.goodsBy?.[viewerId] || 0;
  const mineCents =
    goodsTotal > 0
      ? Math.round((mineGoods / goodsTotal) * ev.total * ev.rate * 100)
      : 0;

  async function close() {
    setBusy(true);
    await onCloseBill(bill, photo);
    setBusy(false);
  }
  function remove() {
    if (window.confirm(T.confirmDelBill)) onDelete(bill);
  }

  return (
    <Modal onClose={onExit}>
      <div className="add-card scan-flow obill-card">
        <h3>{bill.store || T.scanDefaultName}</h3>
        <div className="paid-by">
          {T.billPaidLine(
            nameOf(members.find((m) => m.id === bill.paid_by_member_id)),
            billMoney(Number(bill.total), fx.from),
          )}
          {!ev.same && ev.rate > 0 && (
            <> ≈ {money(tripCents(bill), currency)}</>
          )}
        </div>
        {photo && (
          <button
            type="button"
            className="scan-thumb"
            onClick={() => setShowPhoto((v) => !v)}
            aria-expanded={showPhoto}
          >
            <img src={photo} alt="" />
            <span>{showPhoto ? T.scanHidePhoto : T.scanShowPhoto}</span>
          </button>
        )}
        {showPhoto && photo && (
          <img className="scan-photo big" src={photo} alt={T.scanPhotoAlt} />
        )}

        <p className="scan-lede">
          {canManage ? T.billPickLedeManage : T.billPickLede}
        </p>

        <ul className="scan-items">
          {goods.map((it) => {
            const row = itemById[it.id];
            const amt = Number(it.amount);
            const count = it.pieces.length;
            const split = count > 1;
            const chips = (i) => (
              <div className="scan-item-who">
                {people.map((m) => {
                  const on = it.pieces[i].has(m.id);
                  const mineBtn = m.id === viewerId;
                  const allowed = canManage || mineBtn;
                  return (
                    <button
                      type="button"
                      key={m.id}
                      className={
                        "scan-who" +
                        (on ? " on" : "") +
                        (mineBtn ? " is-me" : "")
                      }
                      style={colorOf ? { "--c": colorOf(m) } : undefined}
                      aria-pressed={on}
                      disabled={!allowed}
                      onClick={() => onClaim(row, i, m.id, !on)}
                    >
                      {nameOf(m)}
                    </button>
                  );
                })}
              </div>
            );
            return (
              <li
                className={
                  "scan-item" +
                  (!split && it.pieces[0].size === 0 ? " unassigned" : "")
                }
                key={it.id}
              >
                <div className="scan-item-top">
                  <div className="scan-item-name">
                    <strong>{it.name_th || it.name}</strong>
                    {it.name_th && it.name !== it.name_th && (
                      <span className="scan-orig">{it.name}</span>
                    )}
                    {it.quantity > 1 && (
                      <span className="scan-qty">{T.scanQty(it.quantity)}</span>
                    )}
                  </div>
                  <div className="scan-item-amt obill-amt-ro">
                    <span className="num">{billMoney(amt, fx.from)}</span>
                    {!ev.same && ev.rate > 0 && (
                      <span className="scan-conv">
                        ≈ {money(Math.round(amt * ev.rate * 100), currency)}
                      </span>
                    )}
                  </div>
                </div>
                {split ? (
                  <>
                    <div className="scan-pieces-head">
                      {canManage ? (
                        <div className="scan-stepper">
                          <button
                            type="button"
                            aria-label={T.scanPieceLess}
                            onClick={() => onPieces(row, count - 1)}
                          >
                            −
                          </button>
                          <span aria-live="polite">
                            {T.scanPieceCount(count)}
                          </span>
                          <button
                            type="button"
                            aria-label={T.scanPieceMore}
                            disabled={count >= MAX_PIECES}
                            onClick={() => onPieces(row, count + 1)}
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <span className="scan-piece-count">
                          {T.scanPieceCount(count)}
                        </span>
                      )}
                      <span className="scan-piece-each">
                        {T.scanPieceEach(billMoney(amt / count, fx.from))}
                      </span>
                    </div>
                    <ul className="scan-pieces">
                      {it.pieces.map((who, i) => (
                        <li
                          key={i}
                          className={who.size === 0 ? "unassigned" : undefined}
                        >
                          <span className="scan-piece-n">
                            {T.scanPieceN(i + 1)}
                          </span>
                          {chips(i)}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  chips(0)
                )}
                {canManage && (
                  <div className="scan-item-tools">
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => onPieces(row, split ? 1 : countOf(it))}
                    >
                      {split ? T.scanMerge : T.scanSplit(countOf(it))}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {discounts.length > 0 && (
          <div className="who">
            <div className="who-label">{T.scanDiscounts}</div>
            <div className="pp-hint">{T.scanDiscountHint}</div>
            <ul className="obill-discounts">
              {discounts.map((it) => (
                <li key={it.id}>
                  <span>{it.name_th || it.name}</span>
                  <span className="num">
                    −{billMoney(Number(it.amount), fx.from)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="scan-bar">
          <span className="scan-bar-note">
            {T.billMine(money(mineCents, currency))}
            {ev.unassigned > 0 && <> · {T.scanLeft(ev.unassigned)}</>}
          </span>
          <div className="add-actions">
            {canManage ? (
              <>
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  onClick={close}
                >
                  {T.billClose}
                </button>
                <button type="button" className="btn ghost" onClick={remove}>
                  {T.billDelete}
                </button>
              </>
            ) : (
              <button type="button" className="btn primary" onClick={onExit}>
                {T.billDone}
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
