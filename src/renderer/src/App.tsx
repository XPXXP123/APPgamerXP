import { useEffect, useState } from 'react'
import AlertModal from './routes/AlertModal'
import Dashboard from './routes/Dashboard'
import HudOutput from './routes/HudOutput'

type HashRoute = 'dashboard' | 'alert' | 'hud'

function parseRoute(hash: string): HashRoute {
  const path = hash.replace(/^#/, '').split('?')[0].replace(/\/+$/, '')
  if (path === '/alert') return 'alert'
  if (path === '/hud') return 'hud'
  return 'dashboard'
}

function useHashRoute(): HashRoute {
  const [route, setRoute] = useState<HashRoute>(() => parseRoute(window.location.hash))

  useEffect(() => {
    const handleHashChange = () => setRoute(parseRoute(window.location.hash))
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  return route
}

export default function App() {
  const route = useHashRoute()

  if (route === 'alert') return <AlertModal />
  if (route === 'hud') return <HudOutput />
  return <Dashboard />
}
