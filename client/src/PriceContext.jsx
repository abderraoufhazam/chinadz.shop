import { createContext, useContext, useState } from 'react'

const PriceContext = createContext({ showPrices: true, togglePrices: () => {} })

export function PricesProvider({ children }) {
  const [showPrices, setShowPrices] = useState(() => {
    try { return localStorage.getItem('chinadz_show_prices') !== '0' } catch { return true }
  })
  const togglePrices = () => setShowPrices((v) => {
    const n = !v
    try { localStorage.setItem('chinadz_show_prices', n ? '1' : '0') } catch {}
    return n
  })
  return <PriceContext.Provider value={{ showPrices, togglePrices }}>{children}</PriceContext.Provider>
}

export const usePrices = () => useContext(PriceContext)
