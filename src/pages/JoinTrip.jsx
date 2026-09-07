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
  const ran = useRef(false)

  useEffect(() => {
    if (loading) return
    if (!user) {
      navigate('/login?next=' + encodeURIComponent('/join/' + token), { replace: true })
      return
    }
    if (ran.current) return
    ran.current = true
    supabase.rpc('redeem_invite', { p_token: token }).then(({ data, error: err }) => {
      if (err) {
        setError(err.message)
        return
      }
      navigate('/?trip=' + data, { replace: true })
    })
  }, [loading, user, token, navigate])

  return (
    <div className="boot">
      {error ? (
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
