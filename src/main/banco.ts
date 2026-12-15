// Banco do Zenith: SQLite via sql.js (WebAssembly, sem compilação nativa).
// Fica em %APPDATA%\Zenith\zenith.db; o arquivo é regravado (atômico) pouco depois de cada escrita.
import { app } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import initSqlJs, { type Database, type SqlValue } from 'sql.js'
import { registrar } from './log'

let db: Database | null = null
let caminhoDb = ''
let timerSalvar: NodeJS.Timeout | null = null

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS jogos (
  id TEXT PRIMARY KEY,
  loja TEXT NOT NULL,
  id_loja TEXT NOT NULL,
  nome TEXT NOT NULL,
  instalado INTEGER NOT NULL DEFAULT 1,
  pasta TEXT,
  exe TEXT,
  lancar TEXT,
  steam_app_id INTEGER,
  arte_app_id INTEGER,          -- appid da Steam achado por nome (arte para jogos de outras lojas)
  arte_buscada INTEGER NOT NULL DEFAULT 0,
  tamanho INTEGER,
  ultima_vez INTEGER,
  minutos_loja INTEGER,
  status TEXT NOT NULL DEFAULT 'backlog',
  nota INTEGER,
  oculto INTEGER NOT NULL DEFAULT 0,
  manual INTEGER NOT NULL DEFAULT 0,
  visto_em INTEGER,
  criado_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jogo_id TEXT NOT NULL,
  inicio INTEGER NOT NULL,
  fim INTEGER
);
CREATE INDEX IF NOT EXISTS sessoes_jogo ON sessoes(jogo_id);
CREATE TABLE IF NOT EXISTS notas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jogo_id TEXT NOT NULL,
  criada_em INTEGER NOT NULL,
  minuto_sessao INTEGER,
  texto TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ajustes (chave TEXT PRIMARY KEY, valor TEXT);
CREATE TABLE IF NOT EXISTS conquistas (
  jogo_id TEXT NOT NULL,
  plataforma TEXT NOT NULL,       -- loja de onde a conquista veio (steam, xbox, epic, gog, manual)
  api_nome TEXT NOT NULL,         -- id da conquista na loja
  nome TEXT NOT NULL,
  descricao TEXT,
  icone TEXT,                     -- URL do ícone colorido
  icone_cinza TEXT,               -- URL do ícone bloqueado
  oculta INTEGER NOT NULL DEFAULT 0,
  desbloqueada_em INTEGER,        -- epoch ms; NULL = bloqueada
  pct REAL,                       -- % global de jogadores que têm
  PRIMARY KEY (jogo_id, plataforma, api_nome)
);
CREATE INDEX IF NOT EXISTS conquistas_jogo ON conquistas(jogo_id);
CREATE INDEX IF NOT EXISTS notas_jogo ON notas(jogo_id);
CREATE TABLE IF NOT EXISTS checklist_steam (jogo_id TEXT, api_nome TEXT, PRIMARY KEY(jogo_id, api_nome));
`

// Colunas acrescentadas depois da primeira versão (bancos antigos recebem com ALTER TABLE).
const COLUNAS_NOVAS: [string, string, string][] = [
  ['jogos', 'desinstalar', 'TEXT'],             // como desinstalar: JSON ComoLancar (cmd/appx/uri)
  ['jogos', 'instalar', 'TEXT'],                // como instalar pela loja: JSON ComoLancar (ex.: steam://install/<id>)
  ['jogos', 'possuido', 'INTEGER NOT NULL DEFAULT 0'], // veio da biblioteca da conta (pode não estar no PC)
  ['jogos', 'tem_conquistas', 'INTEGER'],
  ['jogos', 'conq_total', 'INTEGER'],
  ['jogos', 'conq_feitas', 'INTEGER'],
  ['jogos', 'conquistas_sinc_em', 'INTEGER'],
  ['jogos', 'capa_url', 'TEXT'],                // capa vertical da própria loja (Epic/GOG), quando não há arte da Steam
  ['jogos', 'heroi_url', 'TEXT'],               // arte larga para o topo da página do jogo
  ['jogos', 'arte_loja_buscada', 'INTEGER NOT NULL DEFAULT 0'],
  ['jogos', 'capa_propria', 'TEXT']             // imagem escolhida por ele (zarte://arquivo/<nome>), vence todas
]

function migrar(d: Database): void {
  for (const [tabela, coluna, tipo] of COLUNAS_NOVAS) {
    const existe = d.exec(`PRAGMA table_info(${tabela})`)[0]?.values.some((v) => v[1] === coluna)
    if (!existe) d.run(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`)
  }
}

/** Lê o arquivo do banco e valida o esquema. Lança se estiver corrompido. */
function abrirArquivo(SQL: { Database: new (dados?: ArrayLike<number>) => Database }, arquivo: string): Database {
  const d = new SQL.Database(readFileSync(arquivo))
  try {
    d.exec(ESQUEMA)
    migrar(d)
    return d
  } catch (e) {
    d.close()
    throw e
  }
}

export async function abrirBanco(caminho?: string): Promise<Database> {
  if (db) return db
  const SQL = await initSqlJs({
    locateFile: (f: string) => join(dirname(require.resolve('sql.js')), f)
  })
  caminhoDb = caminho ?? join(app.getPath('appData'), 'Zenith', 'zenith.db')
  if (caminhoDb !== ':memory:') mkdirSync(dirname(caminhoDb), { recursive: true })
  let restaurado = false
  if (caminhoDb !== ':memory:' && existsSync(caminhoDb)) {
    try {
      db = abrirArquivo(SQL, caminhoDb)
    } catch (e) {
      // Arquivo ilegível: tenta a cópia da última versão boa (zenith.db.bak). Se nem ela abrir, não apaga nada: repassa o erro.
      registrar('banco: zenith.db ilegível', e as Error)
      const bak = caminhoDb + '.bak'
      if (!existsSync(bak)) throw e
      try {
        db = abrirArquivo(SQL, bak)
      } catch (e2) {
        registrar('banco: o .bak também está ilegível', e2 as Error)
        throw e
      }
      try {
        copyFileSync(caminhoDb, caminhoDb + `.corrompido-${Date.now()}`) // guarda o arquivo ruim para análise
      } catch { /* sem espaço/permissão */ }
      registrar('banco: restaurado a partir do zenith.db.bak')
      restaurado = true
      ultimoBackup = Date.now() // o arquivo principal é o ruim: não pode sobrescrever o .bak
    }
    // Abriu bem: esta é a última versão boa conhecida.
    if (!restaurado) copiarBackup(true)
  } else {
    db = new SQL.Database()
    db.exec(ESQUEMA)
    migrar(db)
  }
  salvarJa()
  return db!
}

function banco(): Database {
  if (!db) throw new Error('banco não aberto')
  return db
}

const UM_DIA = 24 * 3600 * 1000
let ultimoBackup = 0
let tentativasSalvar = 0

/** Copia o zenith.db atual (versão boa) para zenith.db.bak: a cada abertura bem-sucedida e no máximo 1x por dia depois. */
function copiarBackup(forcar = false): void {
  if (caminhoDb === ':memory:' || !existsSync(caminhoDb)) return
  const agora = Date.now()
  if (!forcar && agora - ultimoBackup < UM_DIA) return
  try {
    copyFileSync(caminhoDb, caminhoDb + '.bak')
    ultimoBackup = agora
  } catch (e) {
    registrar('banco: não consegui atualizar o .bak', (e as Error).message)
  }
}

function dormirSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** Grava o banco já (síncrono). Nunca lança: com EPERM/EBUSY (antivírus, backup) tenta 3x e, se falhar, agenda outra tentativa. */
export function salvarJa(): boolean {
  if (!db || caminhoDb === ':memory:') return true
  if (timerSalvar) clearTimeout(timerSalvar)
  timerSalvar = null
  const tmp = caminhoDb + '.tmp'
  let erro: unknown = null
  try {
    const dados = Buffer.from(db.export())
    for (let i = 0; i < 3; i++) {
      try {
        writeFileSync(tmp, dados)
        copiarBackup() // o arquivo atual ainda é a versão anterior (boa): guarda antes de trocar
        renameSync(tmp, caminhoDb)
        tentativasSalvar = 0
        return true
      } catch (e) {
        erro = e
        const code = (e as NodeJS.ErrnoException).code
        if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') break
        if (i < 2) dormirSync(80 * (i + 1))
      }
    }
  } catch (e) {
    erro = e
  }
  tentativasSalvar++
  registrar('banco: falha ao salvar', (erro as Error)?.message ?? String(erro), `(tentativa ${tentativasSalvar})`)
  if (tentativasSalvar < 20 && db) {
    timerSalvar = setTimeout(salvarJa, 5000)
    timerSalvar.unref?.()
  }
  return false
}

function agendarSalvar(): void {
  if (timerSalvar) clearTimeout(timerSalvar)
  timerSalvar = setTimeout(salvarJa, 800)
}

export function consultar<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
  const st = banco().prepare(sql)
  try {
    st.bind(params)
    const linhas: T[] = []
    while (st.step()) linhas.push(st.getAsObject() as T)
    return linhas
  } finally {
    st.free()
  }
}

/** Executa e agenda o salvamento. Devolve quantas linhas mudaram (0 = nada mudou de verdade). */
export function executar(sql: string, params: SqlValue[] = []): number {
  const d = banco()
  d.run(sql, params)
  const n = d.getRowsModified()
  if (n > 0 || /^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(sql)) agendarSalvar()
  return n
}

/** Como `executar`, mas NÃO agenda o salvamento (batimentos frequentes: quem chama salva de vez em quando). */
export function executarSemSalvar(sql: string, params: SqlValue[] = []): number {
  const d = banco()
  d.run(sql, params)
  return d.getRowsModified()
}

/** INSERT ... RETURNING id: devolve o id criado (e agenda o salvamento). */
export function inserirRetornandoId(sql: string, params: SqlValue[] = []): number {
  const st = banco().prepare(sql)
  try {
    st.bind(params)
    st.step()
    const id = Number(st.get()[0])
    agendarSalvar()
    return id
  } finally {
    st.free()
  }
}

/** Apaga jogos e tudo que dependia deles (sessões, notas, conquistas, checklist, marcas em ajustes). */
export function apagarJogos(ids: string[]): void {
  for (const id of ids) {
    for (const t of ['sessoes', 'notas', 'conquistas', 'checklist_steam']) executar(`DELETE FROM ${t} WHERE jogo_id = ?`, [id])
    executar('DELETE FROM ajustes WHERE chave IN (?, ?, ?)', [`xbox:titleid:${id}`, `xbox:remoto:${id}`, `nome_editado:${id}`])
    executar('DELETE FROM jogos WHERE id = ?', [id])
  }
}

export function ultimoId(): number {
  return Number(banco().exec('SELECT last_insert_rowid()')[0].values[0][0])
}

export function ajuste(chave: string): string | null {
  return consultar<{ valor: string }>('SELECT valor FROM ajustes WHERE chave = ?', [chave])[0]?.valor ?? null
}

export function definirAjuste(chave: string, valor: string | null): void {
  if (valor === null) executar('DELETE FROM ajustes WHERE chave = ?', [chave])
  else executar('INSERT INTO ajustes(chave, valor) VALUES(?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor', [chave, valor])
}

app?.on?.('before-quit', () => {
  try { salvarJa() } catch { /* nunca impede o app de fechar */ }
})
