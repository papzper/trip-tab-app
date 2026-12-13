import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

export const CARD_NAME_MAX = 40
export const CARDS_MAX = 20

// one card that was written down under two names: lower-case spelling -> the name to use
const SAME_CARD = { central: 'Central Card' }

export const tidyCard = (s) => {
  const name = (s || '').trim().replace(/\s+/g, ' ')
  return SAME_CARD[name.toLowerCase()] || name
}
// names that differ only in case or spacing are the same card
export const cardKey = (s) => tidyCard(s).toLowerCase()
export const hasCard = (list, name) => list.some((c) => cardKey(c) === cardKey(name))

const uniq = (names) => names.map(tidyCard).filter((n, i, all) => n && all.findIndex((x) => cardKey(x) === cardKey(n)) === i)

// every card expense this account paid for, in any trip
async function myCardExpenses(userId) {
  const mine = await supabase.from('trip_members').select('id').eq('user_id', userId)
  if (mine.error) throw mine.error
  const ids = mine.data.map((m) => m.id)
  if (!ids.length) return []
  const res = await supabase
    .from('expenses')
    .select('id, card_name')
    .in('paid_by_member_id', ids)
    .eq('pay_method', 'card')
    .not('card_name', 'is', null)
  if (res.error) throw res.error
  return res.data
}

// The signed-in person's own credit cards (just the names), the same in every trip.
// Kept in their account's user_metadata: private to them, and no table is needed.
// Until the list is first changed it is the cards already named on their expenses.
export function useMyCards(userId) {
  const [cards, setCards] = useState([])

  // always start from what the server has, so a second device's change isn't undone
  const read = useCallback(async () => {
    const { data, error } = await supabase.auth.getUser()
    if (error) throw error
    const saved = data.user?.user_metadata?.cards
    return uniq(Array.isArray(saved) ? saved : (await myCardExpenses(userId)).map((e) => e.card_name))
  }, [userId])

  useEffect(() => {
    let live = true
    const load = () =>
      read().then(
        (list) => live && setCards(list),
        () => {} // offline: keep what is shown
      )
    load()
    window.addEventListener('focus', load)
    return () => {
      live = false
      window.removeEventListener('focus', load)
    }
  }, [read])

  async function change(fn) {
    const next = fn(await read())
    const { error } = await supabase.auth.updateUser({ data: { cards: next } })
    if (error) throw error
    setCards(next)
  }

  const add = (name) => change((list) => (hasCard(list, name) ? list : [...list, tidyCard(name)].slice(0, CARDS_MAX)))
  const remove = (name) => change((list) => list.filter((c) => cardKey(c) !== cardKey(name)))

  // expenses carry the card's name, so a rename follows through to them
  async function rename(from, to) {
    const name = tidyCard(to)
    const ids = (await myCardExpenses(userId)).filter((e) => cardKey(e.card_name) === cardKey(from)).map((e) => e.id)
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase.from('expenses').update({ card_name: name }).in('id', ids.slice(i, i + 100))
      if (error) throw error
    }
    // read() may have been derived from the expenses just renamed
    await change((list) => uniq(list.map((c) => (cardKey(c) === cardKey(from) ? name : c))))
  }

  return { cards, add, rename, remove }
}
