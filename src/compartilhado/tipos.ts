// Tipos que o processo principal e a interface compartilham (via IPC).
export type Loja = 'steam' | 'epic' | 'gog' | 'xbox' | 'ea' | 'ubisoft' | 'rockstar' | 'modrinth' | 'port'
export type Status = 'jogando' | 'backlog' | 'zerado' | 'completo'

export interface JogoUI {
  id: string
  loja: Loja
  nome: string
  instalado: boolean
  pasta?: string
  /** appid da Steam para arte (da própria Steam ou achado por nome) */
  arteAppId?: number
  /** capa e arte larga da própria loja (Epic/GOG) */
  capaUrl?: string
  /** imagem escolhida por ele; vence as outras */
  capaPropria?: string
  heroiUrl?: string
  /** minutos: os registrados pelo Zenith + os informados pela loja (o maior dos dois) */
  minutos: number
  /** só os minutos das sessões registradas pelo Zenith */
  minutosZenith?: number
  sessoes: number
  ultimaVez?: number
  status: Status
  nota?: number
  manual: boolean
  oculto: boolean
  /** veio da biblioteca da conta (não depende de estar instalado) */
  possuido: boolean
  /** a loja sabe instalar (há um link de instalação) */
  podeInstalar: boolean
  /** instalado e a loja/desinstalador do jogo sabe desinstalar (botão "Desinstalar") */
  podeDesinstalar: boolean
  conqTotal?: number
  conqFeitas?: number
}

export interface ResumoAtualizacao {
  porLoja: Partial<Record<Loja, number>>
  erros: string[]
  duracaoMs: number
}

export interface SessaoAtiva {
  jogoId: string
  nome: string
  inicio: number
}

export interface NotaUI {
  id: number
  jogoId: string
  criadaEm: number
  minutoSessao?: number
  texto: string
}

export interface SessaoUI {
  inicio: number
  fim: number
}

export interface EstadoContas {
  steam: { conectada: boolean; steamId?: string; nomePerfil?: string; avatar?: string; ultimaSinc?: number }
  epic: EstadoLoja
  gog: EstadoLoja
  xbox: EstadoLoja & { gamerscore?: number; clientId?: string; incluirGamePass?: boolean }
}
export interface EstadoLoja { conectada: boolean; nomePerfil?: string; avatar?: string; ultimaSinc?: number; erro?: string }

export interface ProgressoSinc {
  etapa: 'biblioteca' | 'conquistas' | 'fim'
  /** loja sendo lida agora */
  loja?: 'steam' | 'epic' | 'gog' | 'xbox'
  feitos: number
  total: number
}

export interface ConquistaUI {
  jogoId: string
  plataforma: Loja | 'manual'
  apiNome: string
  nome: string
  descricao?: string
  icone?: string
  iconeCinza?: string
  oculta: boolean
  desbloqueadaEm?: number
  pct?: number
}

export interface ResumoConquistas {
  feitas: number
  total: number
  jogos100: { id: string; nome: string }[]
  maisRara?: ConquistaUI & { jogoNome: string }
  recentes: (ConquistaUI & { jogoNome: string })[]
}

// ---- Levar conquistas para a Steam (main/levar.ts)
export interface ConquistaSteamAlvo {
  apiNome: string
  nome: string
  descricao: string
  icone?: string
  oculta: boolean
  pct?: number
  jaTem: boolean
}
export type OrigemConq = { plataforma: string; apiNome: string; nome: string; descricao: string; desbloqueadaEm?: number }
export interface Par {
  origem: OrigemConq | null
  steam: ConquistaSteamAlvo
  confianca: number
  motivo: 'nome' | 'descricao' | 'manual'
}
export interface Pareamento {
  jogoId: string
  steamAppId: number | null
  nomeSteam?: string
  temNaSteam: boolean
  origem: 'loja' | 'manual'
  pares: Par[]
  semPar: Par['origem'][]
  totalSteam: number
  /** Todas as conquistas da Steam do jogo (para a checklist manual e para parear à mão). */
  todasSteam: ConquistaSteamAlvo[]
}
export interface ResultadoEnvioSteam { ok: boolean; jaTinha: string[]; marcadas: string[]; naoExistem: string[]; erro?: string }

// ---- OBS (main/obs.ts) e overlay (main/overlay.ts)
export interface EstadoObs {
  /** obs64.exe encontrado */
  instalado: boolean
  /** processo do OBS rodando */
  aberto: boolean
  /** websocket do OBS ligado no config.json (só pode ser ligado com o OBS fechado) */
  websocketLigado: boolean
  conectado: boolean
  gravando: boolean
  /** desde quando está gravando (ms epoch) */
  gravandoDesde?: number
  replayAtivo: boolean
  /** o OBS foi aberto pelo Zenith (perfil/cena "Zenith") */
  doZenith: boolean
  pastaGravacoes: string
  erro?: string
  /** motor de gravação em uso: o do Zenith (ffmpeg embutido) ou o OBS instalado */
  motor: 'zenith' | 'obs'
  /** gravador do Zenith disponível (ffmpeg encontrado) */
  ffmpeg: boolean
  replaySegundos: number
  /** o buffer do replay está rodando agora */
  replayLigado: boolean
  /** guardar os últimos segundos enquanto joga (ajuste gravacao:replay_auto) */
  replayAuto?: boolean
  /** aviso não fatal (ex.: gravando sem o som do PC) */
  aviso?: string
  /** 0..1 enquanto baixa o ffmpeg */
  baixando?: number
}
export interface Gravacao {
  /** caminho absoluto */
  arquivo: string
  nome: string
  tipo: 'video' | 'replay' | 'print'
  criadaEm: number
  bytes: number
}
export interface AtalhosOverlay {
  overlay: string
  gravar: string
  replay: string
  print: string
  fps: string
}

// ---- Contador de FPS (ADLX da AMD, lido por um processo auxiliar)
export type CantoFps = 'se' | 'sd' | 'ie' | 'id'
/** Uma leitura do helper. Campo sem suporte (ou sem jogo, no caso do fps) = null. vram em MB, ram em MB. */
export interface DadosFps {
  fps: number | null
  gpuUso: number | null
  gpuTemp: number | null
  gpuHotspot: number | null
  vram: number | null
  cpuUso: number | null
  ram: number | null
}
export interface EstadoFps {
  /** false = sem driver/placa AMD (ver motivo) */
  disponivel: boolean
  motivo?: string
  /** ajuste "Mostrar durante os jogos" */
  ligado: boolean
  canto: CantoFps
  /** o helper está rodando e o HUD aparece agora */
  rodando: boolean
}

/** Atualização automática pelo GitHub (main/atualizador.ts). */
export type FaseAtualizacao = 'desligado' | 'verificando' | 'atual' | 'baixando' | 'pronta' | 'erro'
export interface EstadoAtualizacao {
  fase: FaseAtualizacao
  atual: string
  nova?: string
  progresso?: number
  erro?: string
  /** por que está desligado (dev/portátil/teste) */
  motivo?: string
  verificadoEm?: number
  /** itens das notas da release nova (texto puro, já sem HTML) */
  notas?: string[]
}
