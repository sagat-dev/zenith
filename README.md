<div align="center">

<img src="assets/logo/icone_1024.png" width="128" alt="Ícone do Zenith">

# Zenith

**Todos os seus jogos de PC num lugar só.**<br>
Steam, Epic, GOG, Xbox, EA, Ubisoft, Rockstar e Minecraft numa biblioteca única, com conquistas, horas, anotações, overlay e gravação.

[![Release](https://img.shields.io/github/v/release/felipealbino-vibecoder/zenith?style=flat-square&color=1fb8c9&label=vers%C3%A3o)](https://github.com/felipealbino-vibecoder/zenith/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-3B82F6?style=flat-square)
![Electron](https://img.shields.io/badge/Electron-33-47848F?style=flat-square)
[![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-8a91a0?style=flat-square)](LICENSE)

[**Baixar o instalador**](https://github.com/felipealbino-vibecoder/zenith/releases/latest) · [Novidades](CHANGELOG.md) · [Recursos](#recursos) · [Como usar](#como-usar) · [Desenvolvimento](#desenvolvimento)

<img src="docs/img/biblioteca.png" alt="Biblioteca do Zenith com capas de jogos de várias lojas" width="100%">

</div>

## Recursos

### Biblioteca única
- Encontra sozinho os jogos instalados de **Steam, Epic (inclusive o launcher novo), GOG, Xbox/Game Pass, EA app, Ubisoft Connect, Rockstar e Modrinth**.
- Ao conectar as contas, também mostra os jogos que você tem e ainda não instalou. O botão **Instalar** abre a loja certa.
- Capas e banners vêm das próprias lojas. Dá para trocar qualquer capa por uma imagem sua.
- Filtros por status (jogando, backlog, zerado, 100%), instalados ou não, e ordem por recentes, A–Z, horas ou conquistas.
- Ports e emuladores entram à mão: basta escolher o `.exe`.
- **Desinstalar** pela página do jogo: o Zenith chama o desinstalador da própria loja (Steam, Epic, GOG, Xbox, EA, Ubisoft, Rockstar), sempre com confirmação.

### Conquistas e horas
- Conquistas da Steam, Xbox e GOG numa tela só, com o selo da loja de origem e a raridade global.
- Horas jogadas lidas das lojas (Steam, Epic, Xbox) somadas às sessões que o próprio Zenith registra, de qualquer jogo.
- **Levar conquistas para a Steam**: pareia as conquistas de outra loja (ou de uma checklist manual) com as da Steam e envia só as que você confirmar, uma a uma.

<img src="docs/img/jogo.png" alt="Página de um jogo com conquistas, resumo e análise" width="100%">

### Meu perfil
- Nome, frase, avatar e banner, jogo favorito e uma vitrine com até 6 conquistas ou jogos.
- Números da conta inteira: horas, jogos, jogos a 100%, conquistas, conquista mais rara e sequência de dias jogados.
- **Gerar cartão**: cria uma imagem do perfil (sem gamertag nem IDs), copia para a área de transferência e salva em `Imagens\Zenith`.

### Anotações e análise
- Status, nota de 0 a 10, resenha e anotações marcadas com a hora da sessão.
- Estatísticas: horas por loja e por mês, mais jogados, porcentagem de conquistas.

<img src="docs/img/estatisticas.png" alt="Tela de estatísticas" width="100%">

### Overlay dentro do jogo
- **Shift+F1** abre um overlay por cima do jogo, sem injetar nada no processo (seguro com anticheat).
- Mostra as conquistas, o tempo da sessão e uma nota rápida. Os painéis podem ser arrastados.
- O overlay não tira o foco do jogo: o mouse e o teclado passam para ele só enquanto está aberto.
- **Shift+F2** liga um contador de FPS (placas AMD, via ADLX) que só aparece quando o jogo está na frente.

<img src="docs/img/overlay.png" alt="Overlay com conquistas, captura e nota rápida" width="100%">

### Gravação
- Gravador próprio com ffmpeg e codificação por hardware (AMD AMF, NVIDIA NVENC ou Intel QSV), ou pelo OBS se você preferir.
- **Alt+F9** grava, **Alt+F10** salva os últimos segundos, **Alt+F12** tira print.
- Os arquivos vão para `Vídeos\Zenith\<jogo>` e aparecem na página do jogo.

### Sistema
- Janela sem moldura, com botões próprios e tema escuro.
- Fica na bandeja quando fechado e pode abrir com o Windows.
- Se atualiza sozinho pelas releases deste repositório (versão instalada).
- Contas guardadas criptografadas pelo próprio Windows (DPAPI). Nenhum dado sai do seu PC além das chamadas às lojas.

## Como usar

1. Baixe o **`Zenith-Setup-<versão>.exe`** na [página de releases](https://github.com/felipealbino-vibecoder/zenith/releases/latest). É o recomendado, porque ele **se atualiza sozinho**. Se não quiser instalar, existe o `Zenith-portable-<versão>.exe`, que precisa ser baixado de novo a cada versão.
2. O executável não é assinado, então o Windows SmartScreen pode avisar na primeira vez: clique em **Mais informações → Executar assim mesmo**.
3. Os jogos instalados aparecem sozinhos. Para trazer a biblioteca inteira, conquistas e horas, abra **Contas e ajustes** e conecte as lojas:

| Loja | Como conectar | O que traz |
|---|---|---|
| Steam | Chave grátis da Steam Web API | Jogos, horas, conquistas e raridade |
| Epic | Login na página oficial | Jogos, horas e capas |
| GOG | Login na página oficial | Jogos, capas e conquistas |
| Xbox | App próprio no Azure (passo a passo dentro do Zenith) | Jogos, horas, conquistas e gamerscore |
| EA, Ubisoft, Rockstar, Modrinth | Nada | Jogos instalados |

4. Para gravar, o Zenith usa o ffmpeg do sistema ou baixa um na primeira gravação.. **Atualizações:** o Zenith instalado confere o GitHub ao abrir e a cada 6 horas e baixa a versão nova em segundo plano. Quando ela fica pronta, aparece um aviso no rodapé da lateral: um clique reinicia já atualizado. Se você não clicar, ela entra sozinha da próxima vez que sair do Zenith. O que mudou em cada versão está no [CHANGELOG](CHANGELOG.md).

## Atalhos

| Atalho | Ação |
|---|---|
| `Shift+F1` | Abrir/fechar o overlay |
| `Shift+F2` | Mostrar/esconder o FPS |
| `Alt+F9` | Gravar / parar |
| `Alt+F10` | Salvar os últimos segundos |
| `Alt+F12` | Print |
| `Ctrl+K` | Buscar na biblioteca |

Todos podem ser trocados em **Contas e ajustes → Overlay e atalhos**.

## Limitações conhecidas

- Só Windows.
- Em **tela cheia exclusiva** o overlay não aparece. Use o jogo em janela sem bordas.
- O contador de FPS depende do driver da AMD (ADLX).
- Epic, Rockstar, EA e Ubisoft não oferecem conquistas por API. Para jogos como o RDR2 existe a checklist manual.
- As APIs da Epic, GOG e Xbox usadas aqui não são oficiais para apps de terceiros e podem mudar. Quando uma falha, o Zenith avisa e continua com o resto.
- Levar conquistas para a Steam usa a mesma API do Steam Achievement Manager. Não mexe na memória de nenhum jogo, mas a Valve não aprova esse uso oficialmente. Use por sua conta.

## Desenvolvimento

Requer Node 20+ e Windows.

```bash
npm install
npm run dev          # abre em modo de desenvolvimento
npm test             # testes (vitest)
npm run typecheck    # TypeScript
npm run dist         # gera o instalador e o portátil em dist/
```

`npx electron . --autoteste` abre o app em janelas ocultas, fotografa cada tela em `autoteste/` e confere a detecção num banco separado.

### Estrutura

```
src/
├── main/              processo principal (Electron)
│   ├── lojas/         detectores de jogos instalados, um por loja
│   ├── contas/        login, biblioteca e conquistas das contas
│   ├── gravador/      gravação com ffmpeg
│   ├── fps/           contador de FPS (AMD ADLX)
│   ├── steamworks/    envio de conquistas para a Steam
│   ├── overlay.ts     janela do overlay e atalhos
│   └── vigia.ts       registro das sessões de jogo
├── preload/           ponte segura entre as janelas e o processo principal
├── renderer/          interface em React (telas, componentes, tema)
└── compartilhado/     tipos usados pelos dois lados
```

**Stack:** Electron 33, electron-vite, React 19, TypeScript, sql.js (SQLite em WebAssembly) e koffi (chamadas nativas do Windows).

## Licença

[MIT](LICENSE). Zenith não é afiliado a Valve, Epic Games, GOG, Microsoft, Electronic Arts, Ubisoft, Rockstar Games nem Modrinth. Nomes, logos e capas de jogos pertencem aos seus donos.
