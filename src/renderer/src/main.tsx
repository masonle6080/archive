import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { SettingsApp } from './SettingsApp'
import './index.css'

// The Settings window loads this page with #settings (see openSettings in
// the main process); the main window loads it plain.
const isSettings = window.location.hash === '#settings'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>{isSettings ? <SettingsApp /> : <App />}</React.StrictMode>
)
