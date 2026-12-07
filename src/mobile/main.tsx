import React from 'react'
import ReactDOM from 'react-dom/client'
import MobileApp from '@/mobile/MobileApp'
import '@/shared/styles/fonts.css'
import '@/mobile/styles/mobile.css'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <MobileApp />
  </React.StrictMode>
)
