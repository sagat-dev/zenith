// Ícones desenhados para o Zenith (traço 1.7, cantos arredondados). Nenhum ícone do Windows.
import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement>
const base = (p: P) => ({
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  ...p
})

// Controles da janela: geometria própria, traço fino e preciso.
export const Minimizar = (p: P) => (
  <svg viewBox="0 0 12 12" {...p}><path d="M1.5 6.5h9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
)
export const Maximizar = (p: P) => (
  <svg viewBox="0 0 12 12" {...p}><rect x="1.75" y="1.75" width="8.5" height="8.5" rx="2.2" stroke="currentColor" strokeWidth="1.3" fill="none" /></svg>
)
export const Restaurar = (p: P) => (
  <svg viewBox="0 0 12 12" {...p} fill="none" stroke="currentColor" strokeWidth="1.3">
    <rect x="1.5" y="3.5" width="7" height="7" rx="1.8" />
    <path d="M4 1.5h4.7a1.8 1.8 0 0 1 1.8 1.8V8" strokeLinecap="round" />
  </svg>
)
export const Fechar = (p: P) => (
  <svg viewBox="0 0 12 12" {...p}><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
)

export const Biblioteca = (p: P) => (
  <svg {...base(p)}><rect x="3" y="3" width="7" height="9" rx="2" /><rect x="14" y="3" width="7" height="5" rx="2" /><rect x="14" y="12" width="7" height="9" rx="2" /><rect x="3" y="16" width="7" height="5" rx="2" /></svg>
)
export const Trofeu = (p: P) => (
  <svg {...base(p)}><path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" /><path d="M16 5h3v1.5A3.5 3.5 0 0 1 15.6 10M8 5H5v1.5A3.5 3.5 0 0 0 8.4 10M12 13v4M8.5 20h7M10 17h4" /></svg>
)
export const Grafico = (p: P) => (
  <svg {...base(p)}><path d="M4 20V10M10 20V4M16 20v-7M21 20H3" /></svg>
)
export const Engrenagem = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></svg>
)
export const Lupa = (p: P) => (
  <svg {...base(p)}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
)
export const Play = (p: P) => (
  <svg viewBox="0 0 24 24" {...p}><path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l11.8-7.2a1 1 0 0 0 0-1.72L8.5 3.94A1 1 0 0 0 7 4.8Z" fill="currentColor" /></svg>
)
export const Relogio = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
)
export const Nota = (p: P) => (
  <svg {...base(p)}><path d="M5 4h10l4 4v12H5z" /><path d="M14 4v5h5M8.5 13h7M8.5 16.5h5" /></svg>
)
export const Camera = (p: P) => (
  <svg {...base(p)}><path d="M4 8h3l1.6-2.4h6.8L17 8h3v11H4z" /><circle cx="12" cy="13.2" r="3.4" /></svg>
)
export const Gravar = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.8" fill="currentColor" stroke="none" /></svg>
)
export const Rebobinar = (p: P) => (
  <svg {...base(p)}><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" /><path d="M3.5 4v4.5H8" /><path d="M12 8v4l2.6 1.6" /></svg>
)
export const Pasta = (p: P) => (
  <svg {...base(p)}><path d="M3.5 6.5a2 2 0 0 1 2-2H10l2 2.2h6.5a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /></svg>
)
export const Lixeira = (p: P) => (
  <svg {...base(p)}><path d="M4 7h16M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7M10 11.5v5M14 11.5v5" /></svg>
)
export const Sincronizar = (p: P) => (
  <svg {...base(p)}><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 13a8 8 0 0 0 14.5 4.5L20 16" /><path d="M4 3.5V8h4.5M20 20.5V16h-4.5" /></svg>
)
export const Seta = (p: P) => (
  <svg {...base(p)}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
)
export const Check = (p: P) => (
  <svg {...base({ strokeWidth: 2.4, ...p })}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
)
export const Info = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 7.6v.1" /></svg>
)
export const Mais = (p: P) => (
  <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>
)
export const Filtro = (p: P) => (
  <svg {...base(p)}><path d="M4 6h16M7 12h10M10 18h4" /></svg>
)
export const Estrela = (p: P) => (
  <svg viewBox="0 0 24 24" {...p}><path d="M12 2.5 14.2 9.8 21.5 12l-7.3 2.2L12 21.5l-2.2-7.3L2.5 12l7.3-2.2z" fill="currentColor" /></svg>
)
export const Gatilho = (p: P) => (
  <svg {...base(p)}><rect x="3" y="7" width="18" height="11" rx="5.5" /><path d="M7.5 12.5h3M9 11v3M15.5 11.5h.1M17.5 13.5h.1" /></svg>
)
export const Espada = (p: P) => (
  <svg {...base(p)}><path d="M14.5 3.5H20.5V9.5L9.5 20.5 3.5 14.5Z" /><path d="m7 12 5 5M5 19l-1.5 1.5" /></svg>
)
export const Escudo = (p: P) => (
  <svg {...base(p)}><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8 7.5 9.5 4.3-1.5 7.5-4.9 7.5-9.5V6z" /></svg>
)
export const Coroa = (p: P) => (
  <svg {...base(p)}><path d="m3.5 8 4 3.5L12 5l4.5 6.5 4-3.5-1.8 10.5H5.3z" /></svg>
)
export const Chama = (p: P) => (
  <svg {...base(p)}><path d="M12 21c-3.9 0-6.5-2.6-6.5-6.1 0-3.7 3-5.3 3.6-9.4 2.6 1.7 4 4 4 6.3 1-.6 1.7-1.7 1.9-3 2 1.6 3.5 3.8 3.5 6.3 0 3.4-2.6 5.9-6.5 5.9Z" /></svg>
)
export const Bandeira = (p: P) => (
  <svg {...base(p)}><path d="M5 21V4M5 4.5h12l-2.2 4L17 12.5H5" /></svg>
)
export const Raio = (p: P) => (
  <svg {...base(p)}><path d="M13 2.5 4.5 13.5H11L10 21.5 19.5 10H13z" /></svg>
)
export const Olho = (p: P) => (
  <svg {...base(p)}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></svg>
)
export const Usuario = (p: P) => (
  <svg {...base(p)}><circle cx="12" cy="8.5" r="4" /><path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" /></svg>
)
export const Overlay = (p: P) => (
  <svg {...base(p)}><rect x="3" y="4.5" width="18" height="13" rx="2.5" /><path d="M8 21h8M7 9h5M7 12.5h8" /></svg>
)
export const Baixar = (p: P) => (
  <svg {...base(p)}><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" /></svg>
)
export const Chave = (p: P) => (
  <svg {...base(p)}><circle cx="8" cy="15" r="4" /><path d="m11 12 8.5-8.5M16 7l2.5 2.5M14 9l2 2" /></svg>
)
export const Cadeado = (p: P) => (
  <svg {...base(p)}><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></svg>
)

// Status do jogo (abas da biblioteca e marca no cartão)
export const Controle = (p: P) => (
  <svg {...base(p)}><path d="M7.5 8h9a4 4 0 0 1 3.9 4.9l-.8 3.5a2 2 0 0 1-3.4.9L14.5 15h-5l-1.7 2.3a2 2 0 0 1-3.4-.9l-.8-3.5A4 4 0 0 1 7.5 8Z" /><path d="M8 11v2.5M6.75 12.25h2.5M15.5 12h.01M17.5 13h.01" /></svg>
)
export const Pilha = (p: P) => (
  <svg {...base(p)}><path d="m12 4 8 4-8 4-8-4 8-4Z" /><path d="m4 12 8 4 8-4M4 16l8 4 8-4" /></svg>
)
export const Estrela4 = (p: P) => (
  <svg {...base(p)}><path d="M12 2.5c.6 5 2.5 8.9 9.5 9.5-7 .6-8.9 4.5-9.5 9.5-.6-5-2.5-8.9-9.5-9.5 7-.6 8.9-4.5 9.5-9.5Z" /></svg>
)
export const Grade4 = (p: P) => (
  <svg {...base(p)}><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></svg>
)
export const Ordenar = (p: P) => (
  <svg {...base(p)}><path d="M7 4v16M3.5 16.5 7 20l3.5-3.5M14 6h7M14 11h5M14 16h3" /></svg>
)
export const Imagem = (p: P) => (
  <svg {...base(p)}><rect x="4" y="3.5" width="16" height="17" rx="2.5" /><circle cx="9.5" cy="9" r="1.8" /><path d="m4.5 17 4.5-4.5 3.5 3.5 2.5-2.5 4.5 4.5" /></svg>
)
