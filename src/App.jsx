import { Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth.jsx'
import { ToastProvider } from './components/Toasts.jsx'
import { supabaseConfigured } from './supabaseClient'
import { T } from './i18n'
import Login from './pages/Login.jsx'
import Home from './pages/Home.jsx'
import JoinTrip from './pages/JoinTrip.jsx'

function RequireAuth({ children }) {
  const { loading, user } = useAuth()
  if (loading) return <div className="boot">{T.loading}</div>
  if (!user) return <Navigate to="/login" replace />
  return children
}

export default function App() {
  if (!supabaseConfigured) {
    return (
      <div className="boot">
        <div className="env-warning">{T.envMissing}</div>
      </div>
    )
  }
  return (
    <AuthProvider>
      <ToastProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/join/:token" element={<JoinTrip />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <Home />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ToastProvider>
    </AuthProvider>
  )
}
