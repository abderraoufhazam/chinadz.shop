import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './AuthContext'
import { PricesProvider } from './PriceContext'
import App from './App'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <PricesProvider>
          <App />
        </PricesProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)
