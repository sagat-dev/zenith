// Estado da interface: biblioteca real vinda do processo principal (IPC).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ZenithApi } from '../../preload/index'
import type { JogoUI, ProgressoSinc, SessaoAtiva } from '../../compartilhado/tipos'

declare global {
  interface Window {
    zenith?: ZenithApi
  }
}

export const api = (): ZenithApi | undefined => window.zenith

/** Texto limpo de um erro vindo do IPC (tira o "Error invoking remote method '...': Error:" do Electron). */
export function msgErro(e: unknown, padrao = 'Não deu certo.'): string {
  const m = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').trim() || padrao
}

/** Chama uma função de IPC ao montar e quando `deps` mudam; ignora respostas de chamadas antigas (flag de cancelamento). */
export function useIpc<T>(fn: () => Promise<T> | undefined, deps: unknown[]): { dados: T | null; erro: string; carregando: boolean } {
  const [estado, setEstado] = useState<{ dados: T | null; erro: string; carregando: boolean }>({ dados: null, erro: '', carregando: true })
  useEffect(() => {
    let cancelado = false
    setEstado((e) => ({ ...e, erro: '', carregando: true }))
    Promise.resolve()
      .then(fn)
      .then((d) => !cancelado && setEstado({ dados: d ?? null, erro: '', carregando: false }))
      .catch((e) => !cancelado && setEstado((a) => ({ dados: a.dados, erro: msgErro(e), carregando: false })))
    return () => {
      cancelado = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return estado
}

export function useBiblioteca() {
  const [jogos, setJogos] = useState<JogoUI[] | null>(null)
  const seq = useRef(0)
  const recarregar = useCallback(async () => {
    const z = api()
    const minha = ++seq.current
    if (!z) return setJogos([])
    try {
      const l = await z.biblioteca.listar()
      if (minha === seq.current) setJogos(l)
    } catch {
      if (minha === seq.current) setJogos((atual) => atual ?? [])
    }
  }, [])
  useEffect(() => {
    recarregar()
    return api()?.biblioteca.aoMudar(recarregar)
  }, [recarregar])
  return { jogos, recarregar }
}

export function useSessoesAtivas() {
  const [ativas, setAtivas] = useState<SessaoAtiva[]>([])
  useEffect(() => {
    let seq = 0
    const z = api()
    z?.sessoes.ativas().then((l) => {
      if (seq === 0) setAtivas(l) // um evento mais novo já chegou: ignora a resposta velha
    }).catch(() => undefined)
    const off = z?.sessoes.aoMudar((l) => {
      seq++
      setAtivas(l)
    })
    return off
  }, [])
  return ativas
}

/** Relógio que bate a cada segundo (para tempos de sessão ao vivo). */
export function useAgora(intervalo = 1000) {
  const [agora, setAgora] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), intervalo)
    return () => clearInterval(t)
  }, [intervalo])
  return agora
}

export function useAviso(): [string, (t: string) => void] {
  const [aviso, setAviso] = useState('')
  const [rev, setRev] = useState(0)
  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(''), 3200)
    return () => clearTimeout(t)
  }, [aviso, rev])
  // repetir o mesmo texto renova o timer (rev muda a cada chamada)
  const definir = useCallback((t: string) => {
    setAviso(t)
    setRev((n) => n + 1)
  }, [])
  return [aviso, definir]
}

export function formatarMinutos(min: number): string {
  if (min <= 0) return 'Nunca jogado'
  if (Math.round(min) < 60) return `${Math.max(1, Math.round(min))} min`
  const h = min / 60
  return `${h.toLocaleString('pt-BR', { maximumFractionDigits: h >= 100 ? 0 : 1 })} h`
}

/** Data curta (dd/mm); inclui o ano quando não é o atual. */
export function dataCurta(ts: number | string | Date): string {
  const d = new Date(ts)
  return d.toLocaleDateString('pt-BR', d.getFullYear() === new Date().getFullYear() ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' })
}

/** Plural simples: plural(1,'jogo','jogos') -> "1 jogo". */
export function plural(n: number, um: string, varios: string): string {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`
}

export function formatarDuracao(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`
}

export function quandoFoi(ts?: number): string {
  if (!ts) return 'nunca'
  const d = Date.now() - ts
  const min = d / 60000
  if (min < 2) return 'agora'
  if (min < 60) return `há ${Math.round(min)} min`
  const h = min / 60
  if (h < 24) return `há ${Math.round(h)} h`
  const dias = h / 24
  if (dias < 2) return 'ontem'
  if (dias < 30) return `há ${Math.round(dias)} dias`
  if (dias < 365) {
    const m = Math.round(dias / 30)
    return m === 1 ? 'há 1 mês' : `há ${m} meses`
  }
  return new Date(ts).toLocaleDateString('pt-BR')
}

export function useProgressoSinc() {
  const [p, setP] = useState<ProgressoSinc | null>(null)
  useEffect(() => api()?.contas.aoProgresso((x) => setP(x.etapa === 'fim' ? null : x)), [])
  return p
}
