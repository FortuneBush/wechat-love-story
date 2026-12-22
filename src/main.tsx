import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import LockScreen from './components/LockScreen'
import { isLocked } from './lib/snapshot'
import './styles.css'
import './workbench.css'
import './motion.css'
import './story.css'
import './mobile.css'

/** An encrypted snapshot shows the password screen first; everything else goes straight to the app. */
function Root() {
  const [locked, setLocked] = useState(isLocked)
  return locked ? <LockScreen onUnlocked={() => setLocked(false)} /> : <App />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
