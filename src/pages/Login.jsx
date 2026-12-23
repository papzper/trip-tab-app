import { useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../auth.jsx'
import { T } from '../i18n'
import Spike from '../components/Spike.jsx'

// chat apps' built-in browsers (Google refuses to sign in there)
const IN_APP = /\bLine\/|FBAN|FBAV|Instagram|MicroMessenger|KAKAOTALK/i.test(navigator.userAgent || '')

// Supabase's own mailer only sends a few sign-in emails an hour
const authMessage = (err) => (err.status === 429 || /rate limit/i.test(err.message || '') ? T.errEmailRate : err.message)

export default function Login() {
  const { user, loading } = useAuth()
  const [params] = useSearchParams()
  const next = params.get('next') || '/'
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (loading) return <div className="boot">{T.loading}</div>
  if (user) return <Navigate to={next} replace />

  // send the user back to the invite page if that is where they were headed
  const redirectTo = window.location.origin + (next.startsWith('/join/') ? next : '/')

  async function withGoogle() {
    setError('')
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo }
    })
    if (err) setError(authMessage(err))
  }

  async function withEmail(e) {
    e.preventDefault()
    if (!email.trim()) return
    setBusy(true)
    setError('')
    const { error: err } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo }
    })
    setBusy(false)
    if (err) setError(authMessage(err))
    else setSent(true)
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="brand brand-lg">
          <Spike size={22} />
          <h1>{T.brand}</h1>
        </div>
        <p className="auth-sub">{T.signInSub}</p>
        {IN_APP && <p className="auth-warn">{T.inAppBrowser}</p>}

        <button className="btn primary block" onClick={withGoogle}>
          {T.google}
        </button>

        <div className="auth-divider">
          <span>{T.or}</span>
        </div>

        {sent ? (
          <p className="auth-note">{T.linkSent}</p>
        ) : (
          <form onSubmit={withEmail} className="auth-form">
            <input
              className="in"
              type="email"
              required
              autoComplete="email"
              placeholder={T.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button className="btn block" type="submit" disabled={busy}>
              {T.sendLink}
            </button>
          </form>
        )}

        {error && (
          <p className="auth-error">
            {T.authError}: {error}
          </p>
        )}
      </div>
    </div>
  )
}
