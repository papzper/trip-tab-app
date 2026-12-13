import { useState } from 'react'
import { T } from '../i18n'
import { CARDS_MAX, CARD_NAME_MAX, cardKey, hasCard, tidyCard } from '../lib/cards'

function CardForm({ initial = '', others, submitLabel, onSave, onCancel }) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const taken = hasCard(others, name)
  async function submit(e) {
    e.preventDefault()
    const n = tidyCard(name)
    if (!n || taken || busy) return
    if (n === initial) return onCancel()
    setBusy(true)
    const ok = await onSave(n)
    setBusy(false)
    if (ok) onCancel()
  }
  return (
    <form className="card-form" onSubmit={submit}>
      <input
        className="in"
        value={name}
        maxLength={CARD_NAME_MAX}
        aria-label={T.lblCardName}
        placeholder={T.phCardName}
        onChange={(e) => setName(e.target.value)}
        autoFocus
        required
      />
      {taken && <div className="remainder off">{T.cardTaken}</div>}
      <div className="po-acts">
        <button type="submit" className="btn sm primary" disabled={busy || taken}>
          {submitLabel}
        </button>
        <button type="button" className="btn sm" onClick={onCancel}>
          {T.cancel}
        </button>
      </div>
    </form>
  )
}

// The viewer's own credit cards, offered when they record an expense.
// onAdd / onRename / onRemove resolve to true when saved.
export default function MyCards({ cards, onAdd, onRename, onRemove }) {
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null) // the card's name
  return (
    <div className="my-cards">
      <div className="people-head">
        <h3>{T.cardsTitle}</h3>
        {!adding && cards.length < CARDS_MAX && (
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setEditing(null)
              setAdding(true)
            }}
          >
            + {T.cardAdd}
          </button>
        )}
      </div>
      <p className="po-hint">{T.cardsHint}</p>
      {adding && <CardForm others={cards} submitLabel={T.add} onSave={onAdd} onCancel={() => setAdding(false)} />}
      {cards.length === 0 && !adding && <div className="empty">{T.cardsEmpty}</div>}
      {cards.length > 0 && (
        <ul className="people">
          {cards.map((c) => (
            <li className="my-card" key={c}>
              {editing === c ? (
                <CardForm
                  initial={c}
                  others={cards.filter((x) => cardKey(x) !== cardKey(c))}
                  submitLabel={T.saveChanges}
                  onSave={(n) => onRename(c, n)}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <>
                  <span className="my-card-name">{c}</span>
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => {
                      setAdding(false)
                      setEditing(c)
                    }}
                  >
                    {T.edit}
                  </button>
                  <button
                    type="button"
                    className="btn sm ghost"
                    onClick={() => {
                      if (window.confirm(T.cardConfirmDel(c))) onRemove(c)
                    }}
                  >
                    {T.del}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
