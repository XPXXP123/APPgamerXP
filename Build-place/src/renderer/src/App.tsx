import { useEffect, useState } from 'react'
import AlertModal from './routes/AlertModal'
import Dashboard from './routes/Dashboard'
import HudOutput from './routes/HudOutput'

type HashRoute = 'dashboard' | 'alert' | 'hud'

function parseRoute(hash: string, pathname: string): HashRoute {
  const hashPath = hash.replace(/^#/, '').split('?')[0].replace(/\/+$/, '')
  if (hashPath === '/alert') return 'alert'
  if (hashPath === '/hud') return 'hud'
  const cleanPathname = pathname.split('?')[0].replace(/\/+$/, '')
  if (cleanPathname === '/hud') return 'hud'
  return 'dashboard'
}

function useHashRoute(): HashRoute {
  const [route, setRoute] = useState<HashRoute>(() =>
    parseRoute(window.location.hash, window.location.pathname)
  )

  useEffect(() => {
    const handleHashChange = () =>
      setRoute(parseRoute(window.location.hash, window.location.pathname))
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
