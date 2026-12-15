// Contrato comum de todos os detectores de loja (Fase 1).
// Um detector SÓ LÊ o sistema (arquivos, registro, PowerShell de leitura). Nunca escreve nada fora de %APPDATA%\Zenith.

export type Loja = 'steam' | 'epic' | 'gog' | 'xbox' | 'ea' | 'ubisoft' | 'rockstar' | 'modrinth' | 'port'

export type ComoLancar =
  | { tipo: 'uri'; uri: string } // abre com shell.openExternal (steam://, com.epicgames.launcher://, uplay://, goggalaxy://...)
  | { tipo: 'exe'; caminho: string; args?: string[]; pasta?: string } // executa direto (desanexado)
  | { tipo: 'aumid'; aumid: string } // app da Microsoft Store/Xbox: explorer.exe shell:AppsFolder\<AUMID>
  | { tipo: 'cmd'; linha: string } // linha de UninstallString do registro (exe entre aspas + argumentos); só para desinstalar
  | { tipo: 'appx'; pfn: string } // pacote MSIX/Appx a remover (PackageFamilyName); só para desinstalar

export interface JogoDetectado {
  /** chave única e estável: `${loja}:${idNaLoja}` */
  id: string
  loja: Loja
  /** id na loja (appid da Steam, AppName da Epic, productId da GOG, PackageFamilyName do Xbox...) */
  idNaLoja: string
  nome: string
  instalado: boolean
  /** pasta de instalação (usada pelo vigia de processos para saber que o jogo está aberto) */
  pasta?: string
  /** executável principal, se a loja informar */
  exe?: string
  lancar?: ComoLancar
  /** como desinstalar pela loja/desinstalador do jogo (só quando instalado e a loja sabe) */
  desinstalar?: ComoLancar
  /** appid da Steam quando conhecido (arte da CDN). Para jogos fora da Steam, o resolvedor de arte tenta achar. */
  steamAppId?: number
  /** bytes no disco, se a loja informar */
  tamanho?: number
  /** epoch ms da última vez jogado, se a loja informar */
  ultimaVez?: number
  /** minutos jogados segundo a loja, se informar */
  minutosLoja?: number
}

export interface Detector {
  loja: Loja
  /** Lista os jogos instalados neste PC. Nunca lança exceção: se a loja não existe, devolve []. */
  detectar(): Promise<JogoDetectado[]>
}

export function idJogo(loja: Loja, idNaLoja: string): string {
  return `${loja}:${idNaLoja}`
}
