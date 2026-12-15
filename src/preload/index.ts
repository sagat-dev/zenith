import { contextBridge, ipcRenderer } from 'electron'
import type { ItensVitrine, PerfilCompleto, PerfilMini, PerfilParcial } from '../compartilhado/perfilTipos'
import type { AtalhosOverlay, DadosFps, EstadoFps, EstadoObs, Gravacao, ConquistaUI, EstadoAtualizacao, EstadoContas, JogoUI, NotaUI, Pareamento, ProgressoSinc, ResultadoEnvioSteam, ResumoAtualizacao, ResumoConquistas, SessaoAtiva, SessaoUI, Status } from '../compartilhado/tipos'

function ouvir<T>(canal: string, cb: (dados: T) => void): () => void {
  const h = (_: unknown, dados: T) => cb(dados)
  ipcRenderer.on(canal, h)
  return () => ipcRenderer.removeListener(canal, h)
}

const api = {
  atualizacao: {
    estado: (): Promise<EstadoAtualizacao> => ipcRenderer.invoke('atualizacao:estado'),
    verificar: (): Promise<EstadoAtualizacao> => ipcRenderer.invoke('atualizacao:verificar'),
    /** fecha o Zenith, instala em silêncio e abre de novo */
    instalar: (): Promise<void> => ipcRenderer.invoke('atualizacao:instalar'),
    aoMudar: (cb: (e: EstadoAtualizacao) => void) => ouvir('atualizacao:mudou', cb)
  },
  obs: {
    estado: (): Promise<EstadoObs> => ipcRenderer.invoke('obs:estado'),
    /** liga o websocket no config do OBS (só com o OBS fechado; ação do usuário) */
    preparar: (): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('obs:preparar'),
    gravar: (): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('obs:gravar'),
    parar: (): Promise<{ ok: boolean; erro?: string; arquivo?: string }> => ipcRenderer.invoke('obs:parar'),
    salvarReplay: (): Promise<{ ok: boolean; erro?: string; arquivo?: string }> => ipcRenderer.invoke('obs:replay'),
    print: (): Promise<{ ok: boolean; erro?: string; arquivo?: string }> => ipcRenderer.invoke('obs:print'),
    gravacoes: (jogoId: string): Promise<Gravacao[]> => ipcRenderer.invoke('obs:gravacoes', jogoId),
    abrir: (arquivo: string): Promise<void> => ipcRenderer.invoke('obs:abrir', arquivo),
    abrirPasta: (jogoId?: string): Promise<void> => ipcRenderer.invoke('obs:abrirPasta', jogoId),
    aoMudar: (cb: (e: EstadoObs) => void) => ouvir('obs:mudou', cb),
    aoSalvar: (cb: (g: Gravacao & { jogoId?: string }) => void) => ouvir('obs:salvou', cb),
    /** ajustes da gravação: gravacao:motor ('zenith'|'obs'), gravacao:replay_s (15|30|60|120), gravacao:replay_auto ('0'|'1') */
    definirAjuste: (chave: string, valor: string): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('obs:definirAjuste', chave, valor),
    /** baixa o ffmpeg do gravador do Zenith; o progresso chega em estado().baixando via aoMudar */
    baixarGravador: (): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('obs:baixarGravador')
  },
  fps: {
    estado: (): Promise<EstadoFps> => ipcRenderer.invoke('fps:estado'),
    /** chave: 'ligado' ('0'|'1') ou 'canto' ('se'|'sd'|'ie'|'id') */
    definir: (chave: 'ligado' | 'canto', valor: string): Promise<EstadoFps> => ipcRenderer.invoke('fps:definir', chave, valor),
    /** leituras do contador (só a janela do HUD recebe) */
    aoDados: (cb: (d: DadosFps) => void) => ouvir('fps:dados', cb),
    aoMudar: (cb: (e: EstadoFps) => void) => ouvir('fps:mudou', cb)
  },
  overlay: {
    fechar: () => ipcRenderer.send('overlay:fechar'),
    /** ajuste "Usar mouse e teclado no overlay" (hooks do Windows enquanto o overlay está aberto) */
    capturarEntrada: (): Promise<boolean> => ipcRenderer.invoke('overlay:capturarEntrada'),
    definirCapturarEntrada: (ligado: boolean): Promise<boolean> => ipcRenderer.invoke('overlay:definirCapturarEntrada', ligado),
    /** posição do cursor virtual (coordenadas da janela); ativo=false esconde */
    aoCursor: (cb: (c: { ativo: boolean; x: number; y: number }) => void) => ouvir('overlay:cursor', cb),
    atalhos: (): Promise<AtalhosOverlay> => ipcRenderer.invoke('overlay:atalhos'),
    definirAtalho: (qual: keyof AtalhosOverlay, acelerador: string): Promise<{ ok: boolean; erro?: string; atalhos: AtalhosOverlay }> =>
      ipcRenderer.invoke('overlay:definirAtalho', qual, acelerador),
    /** o overlay acabou de aparecer: recarregar dados */
    aoMostrar: (cb: () => void) => ouvir('overlay:mostrou', cb)
  },
  levar: {
    preparar: (id: string): Promise<Pareamento> => ipcRenderer.invoke('levar:preparar', id),
    salvarChecklist: (id: string, nomes: string[]): Promise<void> => ipcRenderer.invoke('levar:checklist', id, nomes),
    enviar: (id: string, nomes: string[]): Promise<ResultadoEnvioSteam> => ipcRenderer.invoke('levar:enviar', id, nomes)
  },
  janela: {
    minimizar: () => ipcRenderer.send('janela:minimizar'),
    maximizar: () => ipcRenderer.send('janela:maximizar'),
    fechar: () => ipcRenderer.send('janela:fechar'),
    preferencias: (): Promise<{ bandeja: boolean; abreComWindows: boolean; minimizarAoJogar: boolean }> => ipcRenderer.invoke('app:preferencias'),
    definirPreferencia: (chave: 'bandeja' | 'abreComWindows' | 'minimizarAoJogar', valor: boolean): Promise<{ bandeja: boolean; abreComWindows: boolean; minimizarAoJogar: boolean }> =>
      ipcRenderer.invoke('app:definirPreferencia', chave, valor),
    abrirPastaDados: (): Promise<boolean> => ipcRenderer.invoke('app:abrirPastaDados'),
    abrirLog: (): Promise<boolean> => ipcRenderer.invoke('app:abrirLog'),
    maximizada: (): Promise<boolean> => ipcRenderer.invoke('janela:maximizada'),
    aoMudar: (cb: (estado: { maximizada: boolean }) => void) => ouvir('janela:estado', cb)
  },
  biblioteca: {
    listar: (): Promise<JogoUI[]> => ipcRenderer.invoke('biblioteca:listar'),
    atualizar: (): Promise<ResumoAtualizacao> => ipcRenderer.invoke('biblioteca:atualizar'),
    aoMudar: (cb: () => void) => ouvir('biblioteca:mudou', cb)
  },
  jogo: {
    lancar: (id: string): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('jogo:lancar', id),
    instalar: (id: string): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('jogo:instalar', id),
    desinstalar: (id: string): Promise<{ ok: boolean; erro?: string; cancelado?: boolean }> => ipcRenderer.invoke('jogo:desinstalar', id),
    abrirPasta: (id: string): Promise<boolean> => ipcRenderer.invoke('jogo:abrirPasta', id),
    trocarCapa: (id: string, remover?: boolean): Promise<boolean> => ipcRenderer.invoke('jogo:trocarCapa', id, remover),
    alterar: (id: string, campos: { status?: Status; nota?: number | null; oculto?: boolean; nome?: string }): Promise<void> =>
      ipcRenderer.invoke('jogo:alterar', id, campos),
    remover: (id: string): Promise<void> => ipcRenderer.invoke('jogo:remover', id),
    adicionar: (): Promise<{ id: string; nome: string } | null> => ipcRenderer.invoke('jogo:adicionar'),
    sessoes: (id: string): Promise<SessaoUI[]> => ipcRenderer.invoke('jogo:sessoes', id)
  },
  sessoes: {
    todas: (): Promise<(SessaoUI & { jogoId: string })[]> => ipcRenderer.invoke('sessoes:todas'),
    ativas: (): Promise<SessaoAtiva[]> => ipcRenderer.invoke('sessoes:ativas'),
    aoMudar: (cb: (s: SessaoAtiva[]) => void) => ouvir('sessoes:mudou', cb)
  },
  conquistas: {
    doJogo: (id: string): Promise<ConquistaUI[]> => ipcRenderer.invoke('conquistas:doJogo', id),
    resumo: (): Promise<ResumoConquistas> => ipcRenderer.invoke('conquistas:resumo'),
    atualizarJogo: (id: string): Promise<unknown> => ipcRenderer.invoke('conquistas:atualizarJogo', id)
  },
  contas: {
    estado: (): Promise<EstadoContas> => ipcRenderer.invoke('contas:estado'),
    conectarSteam: (chave: string, steamId?: string): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('contas:steam:conectar', chave, steamId),
    desconectarSteam: (): Promise<void> => ipcRenderer.invoke('contas:steam:desconectar'),
    conectarLoja: (loja: 'epic' | 'gog'): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('contas:loja:conectar', loja),
    incluirGamePassXbox: (incluir: boolean): Promise<void> => ipcRenderer.invoke('contas:xbox:gamepass', incluir),
    gamePassXbox: (): Promise<{ titleId: string; nome: string; capa?: string; possuido: boolean }[]> => ipcRenderer.invoke('contas:xbox:gamepass-lista'),
    marcarPossuidoXbox: (titleId: string, possuido: boolean): Promise<void> => ipcRenderer.invoke('contas:xbox:possuido', titleId, possuido),
    conectarXbox: (clientId: string): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('contas:xbox:conectar', clientId),
    desconectarLoja: (loja: 'epic' | 'gog' | 'xbox'): Promise<void> => ipcRenderer.invoke('contas:loja:desconectar', loja),
    sincronizar: (): Promise<unknown> => ipcRenderer.invoke('contas:sincronizar'),
    aoMudar: (cb: () => void) => ouvir('contas:mudou', cb),
    aoProgresso: (cb: (p: ProgressoSinc) => void) => ouvir('contas:progresso', cb)
  },
  perfil: {
    ler: (): Promise<PerfilCompleto> => ipcRenderer.invoke('perfil:ler'),
    /** só nome e avatar (lateral) */
    mini: (): Promise<PerfilMini> => ipcRenderer.invoke('perfil:mini'),
    salvar: (parcial: PerfilParcial): Promise<{ ok: boolean; erro?: string }> => ipcRenderer.invoke('perfil:salvar', parcial),
    escolherImagem: (tipo: 'avatar' | 'banner'): Promise<{ ok: boolean; mudou: boolean; erro?: string }> => ipcRenderer.invoke('perfil:escolherImagem', tipo),
    buscarItensVitrine: (): Promise<ItensVitrine> => ipcRenderer.invoke('perfil:buscarItensVitrine'),
    /** gera o cartão (PNG em Imagens\Zenith + área de transferência) */
    cartao: (): Promise<{ ok: boolean; arquivo?: string; erro?: string }> => ipcRenderer.invoke('perfil:cartao'),
    abrirPastaCartoes: (): Promise<void> => ipcRenderer.invoke('perfil:abrirPastaCartoes'),
    aoMudar: (cb: () => void) => ouvir('perfil:mudou', cb)
  },
  notas: {
    listar: (id: string): Promise<NotaUI[]> => ipcRenderer.invoke('notas:listar', id),
    adicionar: (id: string, texto: string): Promise<void> => ipcRenderer.invoke('notas:adicionar', id, texto),
    apagar: (notaId: number, jogoId: string): Promise<void> => ipcRenderer.invoke('notas:apagar', notaId, jogoId),
    aoMudar: (cb: (jogoId: string) => void) => ouvir('notas:mudou', cb)
  }
}

export type ZenithApi = typeof api

contextBridge.exposeInMainWorld('zenith', api)
