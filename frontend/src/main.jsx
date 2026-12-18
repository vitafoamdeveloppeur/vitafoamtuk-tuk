import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/ibm-plex-sans/300.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-sans/700.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
import 'bootstrap-icons/font/bootstrap-icons.min.css'
import './styles/app.css'
import App from './App.jsx'
import { appliquerTheme, Loading } from './components/ui.jsx'

const EspaceConducteur = lazy(() => import('./pages/EspaceConducteur.jsx'))
// Deux applications distinctes : celle du personnel et l'espace des conducteurs
const conducteur = /^\/espace-conducteur(\/|$)/.test(window.location.pathname)

try { appliquerTheme(localStorage.getItem('tuktuk:theme') || 'system') } catch { appliquerTheme('system') }

createRoot(document.getElementById('root')).render(<StrictMode>{conducteur ? <Suspense fallback={<Loading />}><EspaceConducteur /></Suspense> : <App />}</StrictMode>)
