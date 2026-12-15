# Novidades do Zenith

## 0.3.2: endereço novo

### Melhorias
- **O projeto mudou de endereço** para github.com/sagat-dev/zenith. As atualizações automáticas passam a vir direto de lá (o endereço antigo continua redirecionando).

## 0.3.1: Configurações nova

### Novidades
- **Tela de Configurações reorganizada:** o antigo "Contas e ajustes" virou **Configurações**, com seções à esquerda (Lojas, Overlay e atalhos, Gravação, Contador de FPS, Aparência e sistema, Sobre e atualizações).
- **Cada loja num cartão próprio**, com o estado (conectada ou não) e as ações ao lado. O passo a passo do Xbox fica recolhido até você precisar.
- **Sobre e atualizações:** versão, novidades, links para o GitHub e o histórico de mudanças, e botões para abrir a pasta de dados e o log.

### Correções
- **Vitrine do perfil:** as conquistas do Minecraft (e de outros jogos do Xbox) não apareciam para escolher. Agora todas as conquistas desbloqueadas entram na lista.

## 0.3.0: atualização automática

### Novidades
- **O Zenith se atualiza sozinho pelo GitHub.** Ele confere se há versão nova ao abrir e a cada 6 horas, baixa em segundo plano e avisa quando está pronto, com uma notificação do Windows e um botão no rodapé da lateral.
- Um clique em **Reiniciar e atualizar** fecha, instala e abre o Zenith de novo, sem telas de instalador. Se você não clicar, a versão nova entra sozinha na próxima vez que sair do Zenith pela bandeja.
- Em **Contas e ajustes → Aparência e sistema**: a versão instalada, o botão **Procurar atualização** e a lista do que muda na versão nova.

### Observações
- Só a versão **instalada** se atualiza sozinha. A portátil continua sendo baixada à mão.
- Quem está na 0.2.x precisa instalar a 0.3.0 uma vez pelo `Zenith-Setup-0.3.0.exe`. Daí em diante, as atualizações chegam sozinhas.

## 0.2.1: correções

### Correções
- **Jogo favorito e vitrine:** a janela de escolha piscava e sumia, deixando só o fundo cinza. Agora abre no centro, com os jogos mais jogados no topo.
- **Perfil:** ocupa a janela inteira quando maximizado.
- **Lateral:** ao abrir um jogo pelo Perfil ou pelas Conquistas, ela não marca mais a loja escolhida antes.
- **Lojas na lateral:** clicar de novo na loja que já está aberta volta ao topo da lista, em vez de ir para a Biblioteca.

### Melhorias
- **Conquistas mais enxuta:** "Mais perto de 100%" e "Recentes" mostram 6 itens cada, com **Mostrar mais** para ver o resto.

## 0.2.0: desinstalar jogos e Meu perfil

### Novidades
- **Desinstalar pela página do jogo** (botão de lixeira), sempre com confirmação. O Zenith chama o desinstalador da própria loja: Steam, Epic, GOG, Xbox, EA, Ubisoft e Rockstar. Com o jogo aberto, ele não deixa.
- **Meu perfil** (no rodapé da lateral):
  - nome, frase, avatar e banner;
  - jogo favorito e uma vitrine com até 6 conquistas ou jogos;
  - horas, jogos, jogos a 100%, conquistas, conquista mais rara e sequência de dias jogados.
- **Gerar cartão:** uma imagem do seu perfil para compartilhar, sem gamertag nem IDs. Ela vai para a área de transferência e para `Imagens\Zenith`.

### Melhorias
- **Abrir com o Windows:** o interruptor mostra o estado certo e acompanha a pasta onde o Zenith está instalado.
- **Mensagens de erro:** quando algo dá errado, aparece um aviso em vez de uma tela vazia. Filtros sem resultado ganham o botão **Limpar filtros**.
- **Segurança:** links externos só abrem por uma lista de endereços permitidos, as páginas têm política de conteúdo e o ffmpeg baixado é conferido pelo hash.

## 0.1.0: primeira versão
- **Biblioteca única** de Steam, Epic (inclusive o launcher novo), GOG, Xbox/Game Pass, EA app, Ubisoft Connect, Rockstar e Modrinth, com capas das lojas.
- **Contas** da Steam, Epic, GOG e Xbox: jogos não instalados, horas e conquistas com a loja de origem.
- **Anotações:** status, nota, resenha, anotações por sessão e estatísticas.
- **Levar conquistas para a Steam**, com confirmação par a par ou checklist manual.
- **Overlay** (Shift+F1), que não tira o foco do jogo.
- **Contador de FPS** (Shift+F2, placas AMD).
- **Gravação:** Alt+F9 grava, Alt+F10 salva os últimos segundos e Alt+F12 tira print.
- Bandeja e início junto com o Windows.
