import { useEffect, useState } from 'react'
import { api } from '../estado'
import type { PerfilMini } from '../../../compartilhado/perfilTipos'

/** Nome e avatar do perfil (lateral). Atualiza quando o perfil ou as contas mudam. */
export function usePerfilMini(): PerfilMini | null {
  const [p, setP] = useState<PerfilMini | null>(null)
  useEffect(() => {
    const z = api()
    if (!z) return
    let vivo = true
    const carregar = () =>
      z.perfil.mini().then((r) => vivo && setP(r)).catch(() => undefined)
    carregar()
    const a = z.perfil.aoMudar(carregar)
    const b = z.contas.aoMudar(carregar)
    return () => {
      vivo = false
      a()
      b()
    }
  }, [])
  return p
}

/** Avatar redondo-quadrado; sem imagem (ou com erro) mostra a inicial do nome. */
export function AvatarPerfil({ src, nome, className = '' }: { src?: string | null; nome: string; className?: string }) {
  const [quebrou, setQuebrou] = useState(false)
  useEffect(() => setQuebrou(false), [src])
  if (src && !quebrou) {
    return <img className={`avatar-perfil ${className}`} src={src} alt="" referrerPolicy="no-referrer" draggable={false} onError={() => setQuebrou(true)} onLoad={(e) => e.currentTarget.naturalWidth === 0 && setQuebrou(true)} />
  }
  return <span className={`avatar-perfil inicial ${className}`} aria-hidden="true">{(nome.trim()[0] ?? '?').toUpperCase()}</span>
}
