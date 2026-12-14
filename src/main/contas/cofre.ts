// Cofre de segredos (chaves de API, tokens de login): criptografados com a DPAPI do Windows
// (safeStorage do Electron) e guardados na tabela ajustes. Só este usuário do Windows consegue abrir.
import { safeStorage } from 'electron'
import { ajuste, definirAjuste } from '../banco'

export function guardarSegredo(nome: string, valor: string | null): void {
  if (valor === null) return definirAjuste(`segredo:${nome}`, null)
  if (!safeStorage.isEncryptionAvailable()) throw new Error('A criptografia do Windows não está disponível.')
  definirAjuste(`segredo:${nome}`, safeStorage.encryptString(valor).toString('base64'))
}

export function lerSegredo(nome: string): string | null {
  const v = ajuste(`segredo:${nome}`)
  if (!v) return null
  try {
    return safeStorage.decryptString(Buffer.from(v, 'base64'))
  } catch {
    return null
  }
}
