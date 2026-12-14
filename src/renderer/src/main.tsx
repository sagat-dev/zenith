import { createRoot } from 'react-dom/client'
import './theme.css'
import { App } from './App'

// cor de destaque: 'zenite' (turquesa da logo) ou 'azul'; escolhida em Contas e ajustes
document.documentElement.dataset.tema = localStorage.getItem('zenith:tema') ?? 'zenite'

createRoot(document.getElementById('root')!).render(<App />)
