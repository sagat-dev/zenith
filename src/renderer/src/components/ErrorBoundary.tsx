import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

/** Pega erros de renderização de uma tela e mostra uma saída, em vez de deixar a janela em branco. */
export class ErrorBoundary extends Component<Props, { erro: Error | null }> {
  state = { erro: null as Error | null }

  static getDerivedStateFromError(erro: Error) {
    return { erro }
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    console.error('Erro na tela:', erro, info.componentStack)
  }

  voltar = () => {
    location.hash = 'biblioteca'
    this.setState({ erro: null })
  }

  render() {
    if (!this.state.erro) return this.props.children
    return (
      <div className="pagina">
        <div className="vazio" role="alert">
          <b>Algo deu errado nesta tela</b>
          <span>O resto do Zenith continua funcionando. Volte à Biblioteca e tente de novo.</span>
          <button className="botao primario" style={{ marginTop: 6 }} onClick={this.voltar}>Voltar à Biblioteca</button>
        </div>
      </div>
    )
  }
}
