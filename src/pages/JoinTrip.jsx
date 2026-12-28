import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../auth.jsx'
import { T } from '../i18n'

export default function JoinTrip() {
  const { token } = useParams()
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false) // asked to join; the owner hasn't let them in yet
  const ran = useRef(false)

  useEffect(() => {
    if (loading) return
    if (!user) {
      navigate('/login?next=' + encodeURIComponent('/join/' + token), { replace: true })
      return
    }
    if (ran.current) return
    ran.current = true
    supabase.rpc('redeem_invite', { p_token: token }).then(async ({ data, error: err }) => {
      if (err) {
        setError(err.message)
        return
      }
      // the trip-wide link only asks to join: the trip opens once the owner links them to a name
      const { data: me } = await supabase.from('trip_members').select('id').eq('trip_id', data).eq('user_id', user.id).limit(1)
      if (me && me.length) navigate('/?trip=' + data, { replace: true })
      else setWaiting(true)
    })
  }, [loading, user, token, navigate])

  return (
    <div className="boot">
      {waiting ? (
        <div className="auth-card">
          <div className="brand brand-lg">
            <h1>{T.joinWaitTitle}</h1>
          </div>
          <p className="auth-sub">{T.joinWaitHint}</p>
          <button className="btn primary block" onClick={() => navigate('/', { replace: true })}>
            {T.backHome}
          </button>
        </div>
      ) : error ? (
        <div className="auth-card">
          <p className="auth-error">
            {T.joinError}: {error}
          </p>
          <button className="btn block" onClick={() => navigate('/', { replace: true })}>
            {T.backHome}
          </button>
        </div>
      ) : (
        <span>{T.joining}</span>
      )}
    </div>
  )
}
