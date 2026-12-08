import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { useApp } from './store'
import './styles/base.css'
import './styles/components.css'
import './styles/layout.css'
import './styles/instances.css'
import './styles/detail.css'
import './styles/features.css'
import './styles/boot.css'

;(window as unknown as { __TIDE_STORE__: typeof useApp }).__TIDE_STORE__ = useApp

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
