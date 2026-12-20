# Seven TV para a Roku Streaming Store no Brasil

A distribuição pública por assinatura está em preparação. A versão 0.5.6 é um pacote de teste para instalação local. Não a envie à certificação. O canal de desenvolvimento 0.4.7 conserva a opção de pareamento e o material de contato anterior.

A interface é implementada diretamente em BrightScript/SceneGraph: o ZIP inclui as páginas, componentes XML, navegação, logomarca e animação de carregamento. Não exibe HTML do site em um navegador; a API HTTPS é usada para dados, sessão e mídia. O layout segue a organização do sistema principal, adaptado ao controle remoto e à resolução da TV.

A tela Início mostra um destaque com ações horizontais e até quatro fileiras. O usuário pode usar Avançar e Retroceder no destaque, ou selecionar a seta ao lado de Mais informações. Ao descer para o catálogo, a faixa superior acompanha o cartão em foco. O app aguarda 140 ms antes de solicitar a capa grande durante a rolagem. Cartões sem imagem conservam o título. OK abre os detalhes na tela inicial e Play inicia o conteúdo. Voltar recupera a seleção. A tela conserva o catálogo da mesma sessão em falhas temporárias.

A fileira Continuar assistindo recebe até 12 marcadores da conta. A série usa o episódio mais recente pelo nome da série, enquanto filmes e episódios individuais usam o ID exato. O atalho Do início aparece para títulos individuais com progresso. A retomada depende de um marcador MP4 direto. A gravação é periódica e pode ser repetida uma vez em falhas transitórias. A posição só entra na lista em memória após confirmação da API.

O backend pode servir AVIF, formato não listado nas especificações de imagens Roku; isso exige homologação no aparelho antes de concluir a causa de uma falha. Não relaxar HTTPS, autorização nem origens de imagem permitidas.

O menu lateral contém Início, Canais, Filmes, Séries, Infantil, Esportes, Favoritos, Minha Lista e Configurações, como no site principal. Busca fica no cabeçalho (ou no botão * do controle); Anterior e Próxima aparecem no rodapé quando há páginas. Infantil inicia em filmes, Esportes em canais, e Favoritos/Minha Lista começam por todos os tipos. Configurações permitem escolher lista ou grade para canais e para filmes/séries e sair da conta. Em Canais no modo lista, há player nativo embutido ao lado da lista, informações do programa atual e seguinte (EPG), pausa/retomada, tela cheia, reconexão e controles de favorito, lista e parada. A visualização em grade e os conteúdos sob demanda mantêm a reprodução em tela cheia. Essas funcionalidades estão implementadas no código, mas exigem homologação em Roku físico para confirmar foco, imagem, EPG, transições de tela cheia e reprodução real; não comprovam paridade total com o site.

A autenticação de imagens e vídeo usa um único jar de cookies com origem HTTPS, certificado e escopo de host validados; a aplicação registra apenas sucesso/falha da confirmação do cookie, categoria e código numérico de erro, sem valor do token ou URL do conteúdo. Se o Roku rejeitar o cookie, as capas ficam com fallback e aparece uma indicação de sessão de mídia não confirmada. Não há fallback de cabeçalho Cookie genérico porque redirecionamentos externos não foram homologados no aparelho. A rota HLS do backend só disponibiliza referências relativas a segmentos locais. Se o problema persistir, testar a origem DNS e o cookie host-scoped ou estudar fetch autenticado/cache local das capas. O teste simulado não comprova envio do cookie no Roku, decodificação de vídeo, compatibilidade de imagens ou capacidade do servidor HLS.

Em Configurações, a reprodução automática do próximo episódio começa ativada e pode ser desligada no aparelho. Quando há um sucessor, a contagem aparece nos últimos 15 segundos em vídeos com duração conhecida de pelo menos 45 segundos. A seta para baixo abre o próximo episódio mesmo com o avanço automático desligado. A indicação aparece no início da reprodução, durante a pausa e no carregamento quando há outro episódio disponível. Para testar o histórico, pule do episódio 2 para o 3, assista cinco minutos e volte ao início. Em “Continuar assistindo”, confira se a série aparece uma vez, no episódio 3, perto de 05:00. O ponto salvo por tempo requer reprodução MP4.

## Cadastro e suporte

O novo cadastro público em preparação tem ID 906192. O ID 903218 é o cadastro anterior, inacessível nesta conta. Nenhum desses dados confirma publicação ou certificação. O cadastro é brasileiro, em português, na categoria Filmes e TV, com supervisão adulta recomendada por haver conteúdo sem classificação. A ficha prevê assinaturas. O canal ainda não está publicado.

Os arquivos públicos de suporte ficam em `apps/roku-support`. Use `node --test tests/roku-support.test.cjs` para conferir os links. O site tem origem independente de pagamentos e webhooks.

- https://seven-tv-suporte.vercel.app/
- https://seven-tv-suporte.vercel.app/privacidade.html
- https://seven-tv-suporte.vercel.app/termos.html

## Compilação e teste

No Linux, use Node 22, Python 3.10 ou superior, Inkscape com suporte à exportação RGB e a família DejaVu Sans. Configure SEVEN_TV_SITE_URL com a origem HTTPS canônica do backend de teste. O valor de exemplo do CI não atende usuários reais.

```sh
npx --yes brighterscript@0.73.8 --root-dir platforms/roku --create-package false --copy-to-staging false
python3 scripts/prepare_roku.py --store
python3 tests/roku/store.py
npm exec --yes --package=brs-node@2.7.3 -- python3 tests/roku/run.py
npm exec --yes --package=brs-node@2.7.3 -- python3 tests/roku/run.py --store
```

O comando de preparação gera o ZIP de desenvolvimento, o arquivo `dist/seven-tv-roku-store-test.zip` e o pôster `dist/Seven-TV-540x405.png`. O pacote da loja só permite login no aparelho e não inclui a imagem do QR de venda. A versão de teste ainda não oferece compras. A simulação substitui o transporte de rede e usa dados sintéticos. O componente oficial de análise exige um Roku para validar o recebimento dos eventos.

## Cenários para o aparelho

1. Instale o ZIP pelo Development Application Installer na rede local, sem abrir portas na internet. A instalação pode substituir outro aplicativo em desenvolvimento. Preserve o pacote e a chave anteriores.
2. Entre com uma conta de teste. Desligue, ligue, confirme a restauração da sessão, saia da conta e confirme que o login reaparece.
3. Verifique os sinais AppDialogInitiate, AppDialogComplete e AppLaunchComplete, a autenticação via RED e o tempo de início. Confirme que Voltar na página inicial fecha o app.
4. Faça testes com e sem sessão e com o app aberto e fechado. Envie contentId de uma conta de teste e mediaType movie, livefeed, episode e series. Confira a primeira temporada, uma série sem temporada 1, um ID inexistente e a troca durante HLS. URLs externas não são IDs de conteúdo.
5. Reproduza filmes, episódios e canais reais licenciados. Teste retomada de MP4, conversão de vídeo, queda de rede e interrupção manual. Confirme que o 7 branco se enche de roxo durante a espera e desaparece ao iniciar a reprodução. Teste a sequência de episódios na mesma temporada e entre temporadas. Confirme que Voltar interrompe a sequência e que o último episódio não reinicia. Verifique áudio, legendas, foco e tempo para começar a tocar.
6. Em Canais no modo lista, inicie o player embutido, confira programação atual/próxima, pause e retome, alterne tela cheia e volte à lista. Troque de canal, use Ir ao vivo e Parar, troque de seção e confirme a liberação do stream. Teste navegação e estados de erro/expiração em Roku físico, inclusive se faltarem dados de EPG. A simulação não decodifica streams reais.

7. Use uma série com progresso na segunda temporada. Entre pelos detalhes e por Play. Confira a identificação do episódio, a opção Do início no episódio individual e a recuperação do foco após Voltar. Repita com capa inacessível e com a internet desconectada durante a atualização.
8. No fim do episódio, retroceda antes da troca para conferir se a contagem desaparece. Desative o avanço automático, reinicie o app e conclua um episódio. O player deve fechar no catálogo. Repita um canal ao vivo para abrir a tela cheia, volte à lista e cancele uma troca de canal durante a espera.

## Pendências de publicação

- Confirmar a inscrição no Partner Payouts e configurar os produtos, preços e usuários de teste.
- Implementar e homologar Roku Pay, inclusive criação de conta na TV, associação segura com uma conta de catálogo, validação de compra no servidor, restauração, cancelamento e renovação. Não incluir chaves de cobrança no aplicativo.
- Revisar os termos e a política para o fluxo de vendas, incluindo as condições dos planos, o tratamento de dados de pagamento e a identificação legal do fornecedor. O suporte estático de apps/roku-support é independente do site de pagamentos e dos webhooks.
- Validar o catálogo autorizado no Brasil e bloquear conteúdo proibido em todas as rotas, inclusive por ID. Para o Roku Search, mapear IDs públicos estáveis para os títulos de cada conta. Hoje o ID de teste é específico do catálogo da conta. Completar a continuidade de séries, miniaturas de busca no vídeo e retomada em HLS para conteúdos longos.
- Concluir testes de login e saída, análises da Roku e validação de desempenho. Coletar capturas reais do Roku, testar com usuário de revisão e assinar a versão final pelo Packager no aparelho. Não compartilhar senhas ou chaves.

## Referências

- https://developer.roku.com/dev/docs/channel-publishing-guide
- https://developer.roku.com/dev/docs/certification
- https://developer.roku.com/dev/docs/packaging-channels
- https://developer.roku.com/dev/docs/partner-payouts
