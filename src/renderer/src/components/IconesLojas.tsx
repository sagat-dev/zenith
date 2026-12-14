// Ícones das lojas monocromáticos (cor = currentColor): lembram a marca sem ser o logo colorido.
// Traço 1.6 num quadro 24x24; a cor vem de currentColor.
import type { ReactElement, SVGProps } from 'react'
import type { Loja } from '../dados'

type P = SVGProps<SVGSVGElement>
const base = (p: P): P => ({
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6,
  strokeLinecap: 'round', strokeLinejoin: 'round', ...p
})

const Steam = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9.2" />
    <circle cx="15.2" cy="9.4" r="2.6" />
    <circle cx="9.3" cy="15.4" r="1.7" />
    <path d="M3.2 13.6 7.8 15.6M10.8 14.5l2.6-3.1" />
  </svg>
)
const Xbox = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9.2" />
    <path d="M6 5.6c2.6 1.6 4.7 3.6 6 5.6 1.3-2 3.4-4 6-5.6" />
    <path d="M5.2 18c1.6-3 4-5.6 6.8-7.4 2.8 1.8 5.2 4.4 6.8 7.4" />
  </svg>
)
// Epic: o escudo cheio com o "E" e a seta vazados, como o logo de verdade (em contorno não lembrava a Epic).
const Epic = (p: P) => (
  <svg viewBox="0 0 24 24" {...p}>
    <defs>
      <mask id="zn-mask-epic">
        <rect width="24" height="24" fill="#fff" />
        <path d="M9 6.2h5.6M9 6.2v7.4h5.6M9 9.9h4.4" stroke="#000" strokeWidth="1.9" fill="none" strokeLinecap="square" />
        <path d="M8.2 17.2 12 19l3.8-1.8" stroke="#000" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      </mask>
    </defs>
    <path d="M5.6 2.5h12.8a1.6 1.6 0 0 1 1.6 1.6v13.5L12 21.8l-8-4.2V4.1a1.6 1.6 0 0 1 1.6-1.6Z" fill="currentColor" mask="url(#zn-mask-epic)" />
  </svg>
)
// GOG: só o círculo, como no logo (texto não cabe no tamanho do ícone).
const Gog = (p: P) => (
  <svg viewBox="0 0 24 24" {...p}>
    <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="2.2" />
  </svg>
)
const Ea = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9.2" />
    <path d="M6.2 9.6h4.6M6.2 12h3.4M6.2 14.4h4.6M12.3 14.4l2.6-4.8 2.8 4.8M13.4 12.6h3.2" />
  </svg>
)
const Ubisoft = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="9.2" />
    <path d="M17.6 12a5.6 5.6 0 1 1-3.2-5.1" />
    <circle cx="12.6" cy="12" r="1.8" />
  </svg>
)
// Rockstar: o logo oficial (R* do Simple Icons, CC0) vazado num quadrado arredondado, como o selo da Rockstar.
const Rockstar = (p: P) => (
  <svg viewBox="0 0 24 24" {...p}>
    <defs>
      <mask id="zn-mask-rockstar">
        <rect width="24" height="24" fill="#fff" />
        <path transform="translate(4.4 4.4) scale(0.63)" fill="#000" d="M5.971 6.816h3.241c1.469 0 2.741-.448 2.741-2.084 0-1.3-1.117-1.576-2.19-1.576H6.748l-.777 3.66Zm12.834 8.753h5.168l-4.664 3.228.755 5.087-4.041-3.07L10.599 24l2.536-5.392s-2.95-3.075-2.947-3.075c-.198-.262-.265-.936-.265-1.226 0-.367.024-.739.049-1.134.028-.451.058-.933.058-1.476 0-1.338-.59-2.038-2.036-2.038H5.283l-1.18 5.525H.026L3.269 0h7.672c2.852 0 5.027.702 5.027 3.936 0 2.276-1.12 3.894-3.592 4.233v.045c1.162.276 1.598 1.062 1.598 2.527 0 .585-.018 1.098-.034 1.581-.015.428-.03.834-.03 1.243 0 .525.137 1.382.48 1.968h.567l3.028-5.06.82 5.096Zm-1.233-2.948-2.187 3.654h-3.457l2.103 2.189-1.73 3.672 3.777-2.218 2.976 2.263-.553-3.731 3.093-2.139h-3.43l-.592-3.69Z" />
      </mask>
    </defs>
    <rect x="2" y="2" width="20" height="20" rx="4.5" fill="currentColor" mask="url(#zn-mask-rockstar)" />
  </svg>
)
const Modrinth = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4z" />
    <path d="M8.6 14.6 12 12l3.4 2.6M12 12V7.6" />
  </svg>
)
const Port = (p: P) => (
  <svg {...base(p)}>
    <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
    <path d="M9 20.5v-3.2h6v3.2M8.5 7h7M8.5 10h7" />
  </svg>
)

export const ICONE_LOJA: Record<Loja, (p: P) => ReactElement> = {
  steam: Steam, xbox: Xbox, epic: Epic, gog: Gog, ea: Ea, ubisoft: Ubisoft, rockstar: Rockstar, modrinth: Modrinth, port: Port
}
