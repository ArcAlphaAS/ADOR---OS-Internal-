import { useEffect, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import SplashScreen from './components/SplashScreen'
import LoginScreen from './components/LoginScreen'
import WelcomeScreen from './components/WelcomeScreen'
import AppShell from './components/shell/AppShell'
import { useAuth } from './hooks/useAuth'
import { useWelcomeScreen } from './hooks/useWelcomeScreen'
import { useIdleLock } from './hooks/useIdleLock'
import { firstName } from './lib/user'
import { saveUserProfile, getUserProfile, getAllowedEmail } from './lib/firestore'
import LoadingMark from './components/common/LoadingMark'

const PREVIEW_MOCK_USER = import.meta.env.DEV && new URLSearchParams(window.location.search).has('preview')
  ? {
      uid: 'preview',
      displayName: 'Ángel Samillán García',
      email: 'angel@ador.com',
      photoURL: null,
      metadata: { lastSignInTime: new Date(Date.now() - 3 * 3600 * 1000).toString() },
    }
  : null

function App() {
  const [splashDone, setSplashDone] = useState(Boolean(PREVIEW_MOCK_USER))
  const [loginError, setLoginError] = useState('')
  const [loginNotice, setLoginNotice] = useState('')
  const [welcomeDismissed, setWelcomeDismissed] = useState(false)

  const { user, loading, signInWithEmail, resetPassword, signOut, updateDisplayName } = useAuth()
  const welcome = useWelcomeScreen(user ? user.uid : null)

  useEffect(() => {
    setWelcomeDismissed(false)
    setLoginError('')
    setLoginNotice('')
  }, [user?.uid])

  // Self-registers a lightweight users/{uid} directory entry on login — the
  // only way to populate "Asociado responsable" pickers without a Firebase
  // Admin SDK backend to list every Auth user. See lib/firestore.js.
  useEffect(() => {
    if (!user || user.uid === 'preview') return
    saveUserProfile(user.uid, { displayName: user.displayName || null, email: user.email, pendingFirstLogin: false })
    // Someone invited from Administración whose profile doesn't carry a
    // role yet gets the one they were invited with (allowedEmails.role).
    // Profiles that already have isAdmin are never touched here.
    Promise.all([getUserProfile(user.uid), getAllowedEmail(user.email)])
      .then(([profile, allowed]) => {
        if (profile && profile.isAdmin === undefined && allowed?.role) saveUserProfile(user.uid, { isAdmin: allowed.role === 'admin' })
      })
      .catch(() => {})
  }, [user?.uid, user?.displayName])

  // Splash and Login aren't separate routes, just state — without a history
  // entry the browser's Back button leaves the app entirely instead of
  // returning to Splash. Give Login its own entry so Back behaves as expected.
  useEffect(() => {
    if (!window.history.state) {
      window.history.replaceState({ screen: 'splash' }, '')
    }
    const handlePopState = (event) => {
      const screen = event.state?.screen
      if (screen === 'splash') setSplashDone(false)
      else if (screen === 'login') setSplashDone(true)
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const handleSplashFinish = () => {
    window.history.pushState({ screen: 'login' }, '')
    setSplashDone(true)
  }

  // The login form's own back arrow goes through the browser history, so the
  // device's Back gesture and the arrow behave the same.
  const handleLoginBack = () => window.history.back()

  const handleSubmit = async ({ email, password }) => {
    setLoginError('')
    try {
      await signInWithEmail(email, password)
    } catch {
      setLoginError('No pudimos verificar tus credenciales.')
    }
  }

  const handleForgotPassword = async (email) => {
    setLoginError('')
    setLoginNotice('')
    if (!email) {
      setLoginError('Ingresa tu correo para restablecer la contraseña.')
      return
    }
    try {
      await resetPassword(email)
      setLoginNotice('Te enviamos un correo para restablecer tu contraseña.')
    } catch {
      setLoginError('No pudimos enviar el correo de recuperación.')
    }
  }

  let content = null
  const inApp = !!user && welcome.checked && !(welcome.show && !welcomeDismissed)
  const idle = useIdleLock(inApp && !PREVIEW_MOCK_USER)

  // The welcome screen is only for people who arrive without a session;
  // anyone already signed in goes straight in.
  if (loading) {
    content = <div key="boot" className="fixed inset-0 bg-black"><LoadingMark full label="" /></div>
  } else if (!user && !splashDone) {
    content = <SplashScreen key="splash" onFinish={handleSplashFinish} />
  } else if (!user) {
    content = (
      <LoginScreen
        key="login"
        onSubmit={handleSubmit}
        onForgotPassword={handleForgotPassword}
        onBack={handleLoginBack}
        error={loginError}
        notice={loginNotice}
      />
    )
  } else if (!welcome.checked) {
    content = null
  } else if (welcome.show && !welcomeDismissed) {
    content = (
      <WelcomeScreen
        key="welcome"
        uid={user.uid}
        name={firstName(user)}
        isReturning={welcome.isReturning}
        onDismiss={() => setWelcomeDismissed(true)}
      />
    )
  } else {
    content = (
      <AppShell
        key="home"
        user={user}
        onSignOut={signOut}
        onUpdateDisplayName={updateDisplayName}
        onResetPassword={resetPassword}
      />
    )
  }

  if (PREVIEW_MOCK_USER) {
    content = (
      <AppShell
        key="home"
        user={PREVIEW_MOCK_USER}
        onSignOut={() => {}}
        onUpdateDisplayName={() => Promise.resolve()}
        onResetPassword={() => Promise.resolve()}
      />
    )
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#000000]">
      <AnimatePresence mode="wait">{content}</AnimatePresence>
      <AnimatePresence>
        {idle.locked && (
          <WelcomeScreen key="idle" overlay leftAt={idle.leftAt} uid={user.uid} name={firstName(user)} isReturning onDismiss={idle.unlock} onSignOut={signOut} />
        )}
      </AnimatePresence>
    </div>
  )
}

export default App
