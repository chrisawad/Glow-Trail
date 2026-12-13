import { createRoot } from 'react-dom/client'
import App from './App'
import { normalizeLaunchUrl } from './launchContext'
import './game.css'

normalizeLaunchUrl()
createRoot(document.getElementById('root')!).render(<App/>)
