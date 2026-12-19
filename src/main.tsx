import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.tsx'
import { AppProvider } from './store/AppProvider'
import { AuthProvider } from './store/AuthProvider'
import './index.css'
import './styles/layout.css'
import { initTheme } from './lib/theme'
import './lib/install' // catches the browser's one-time install offer early
import { migrateStorage } from './lib/storageMigration'

migrateStorage()
initTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </AppProvider>
    </BrowserRouter>
  </StrictMode>,
)
