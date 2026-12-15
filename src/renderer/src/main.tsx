import { createRoot } from 'react-dom/client'
import './theme.css'
import { App } from './App'
import { CartaoPerfil } from './telas/CartaoPerfil'

// cor de destaque: 'zenite' (turquesa da logo) ou 'azul'; escolhida em Contas e ajustes
document.documentElement.dataset.tema = localStorage.getItem('zenith:tema') ?? 'zenite'

// #cartao-perfil: janela escondida que o main captura para gerar o cartão do perfil (sem lateral nem barra de título)
createRoot(document.getElementById('root')!).render(location.hash === '#cartao-perfil' ? <CartaoPerfil /> : <App />)
