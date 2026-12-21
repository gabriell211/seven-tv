# Acesso com usuário e senha do cliente

O acesso em navegador, Android/TV, webOS/Tizen e o fluxo de desenvolvimento Roku usa o DNS próprio configurado em `SEVEN_TV_PROVIDER_ORIGIN`. A pessoa informa somente usuário e senha em `/acesso.html`; a configuração do servidor e dos destinos de mídia fica no backend. Esse fluxo valida a playlist do cliente e abre `/tv.html`. Com a [integração opcional do Sigma](sigma.md), o backend consulta a lista do assinante após o login na origem principal para complementar os filmes e episódios. Essa consulta não cria clientes, não renova assinaturas e não habilita pagamentos.

O contrato de entrada utilizado é o `get.php` com `username`, `password`, `type=m3u_plus` e `output=mpegts`, fornecido pelo proprietário. O cliente HTTP identifica-se como `SevenTV/0.1`. A autenticação só emite sessão depois de receber um cabeçalho M3U válido e uma entrada que corresponda às credenciais informadas. Erros, páginas HTML, catálogo vazio e falhas de acesso não autenticam a pessoa.

## Troca de domínio do mesmo provedor

Use `SEVEN_TV_PROVIDER_ORIGIN` para a nova origem HTTPS da playlist e dos metadados. Confirme antes que as duas origens atendem a mesma conta e mantêm os mesmos endereços de mídia. Para conservar os IDs das contas existentes, fixe `SEVEN_TV_PROVIDER_ACCOUNT_ORIGIN` na primeira origem usada para gerar os IDs, em formato canônico (esquema, domínio e porta opcional, sem barra final). Mantenha esse valor estável nas próximas trocas, inclusive ao mudar de HTTP para HTTPS. Ele participa apenas do cálculo do identificador e não concede acesso de rede ao endereço anterior. Uma nova instalação pode omiti-lo.

Use essa associação somente após confirmar que o serviço é o mesmo. Não reutilize o identificador entre fornecedores independentes. A chave do cofre e a origem do aplicativo permanecem inalteradas. URLs de mídia diferentes geram IDs de itens diferentes. Uma requisição de playlist ou de ficha iniciada por HTTPS rejeita redirecionamentos para HTTP, inclusive se a reprodução de mídia por HTTP estiver habilitada.

## Mais de uma origem de playlist

Para uma lista de outro servidor, defina `SEVEN_TV_PROVIDER_SOURCES` em JSON no servidor. O login web, Android e Roku mostra apenas as fontes configuradas. Configure `SEVEN_TV_PROVIDER_REQUIRE_SOURCE=true` para recusar novas entradas sem uma fonte explícita. Sessões antigas da origem principal continuam válidas enquanto estiverem ativas. O cliente envia apenas o identificador escolhido. Exemplo com domínios fictícios:

```json
[{"id":"extra","label":"Alternativo","origin":"https://second.example.com","playlistHosts":["catalog.example.com"],"mediaHosts":["videos.example.com"],"redirectHosts":["edge.example.com"],"vodRelays":["https://videos.example.com"],"detectTransport":true}]
```

Para mostrar Infinity e Digital sem Principal, configure as duas entradas com IDs estáveis, por exemplo `infinity222` e `digital`; a segunda usa `"type":"ssiptv"`. Mantenha os hosts reais e as permissões de HTTP somente na configuração privada do servidor.

Use até cinco origens com identificadores estáveis. Reserve domínios de mídia exclusivos para cada uma. Login, ficha de título, capas de catálogo e guia usam a origem selecionada. Cada conta adicional guarda a origem junto das credenciais cifradas. Uma remoção ou troca de origem interrompe a consulta das credenciais anteriores. Não há tentativa de senha em outro servidor. Credenciais trafegam em claro entre a VPS e fornecedores que só fornecem a lista por HTTP. Prefira HTTPS de ponta a ponta.

A fonte SSIPTV usa `"type":"ssiptv"` na sua definição e constrói `/ssiptv/get/<usuário>/<senha>/download_m3u` apenas no servidor. Ela abre as listas CANAIS, FILMES e SÉRIES, percorre as categorias de filmes e séries e carrega episódios quando uma série é aberta. O catálogo combinado de filmes desse fornecedor pode responder 504; as categorias individuais preservam o catálogo. A primeira importação SSIPTV tem prazo de quinze minutos e limite cumulativo de 150 mil entradas. Canais HLS passam pelo proxy com destinos e segmentos validados antes do remux para todos os aparelhos. Não inclua usuário, senha nem um link M3U completo no JSON de configuração.

Ative `detectTransport` quando houver vídeos declarados como MP4 que respondem com `video/MP2T` ou `application/mp2t`. O serviço reutiliza a resposta MPEG-TS na geração de HLS. Um MP4 de fato mantém o acesso direto por intervalos, com uma consulta adicional à origem nessa configuração.

## Catálogo e isolamento

A playlist é lida como stream, com limite de 128 MiB, 500 mil entradas e 16 KiB por linha. O leitor recupera nomes a partir de `tvg-name` quando o título está em branco. Itens sem nenhum nome são descartados após validar o destino e contar a entrada para o limite. A importação usa lotes de 500 e publica a geração definitiva em uma transação. Na primeira entrada, a mesma instância pode servir uma prévia após o primeiro lote, ao encontrar um novo tipo de conteúdo e a cada 25 mil itens adicionais. A prévia exige uma sessão da conta com a mesma versão de credenciais. Ela deixa de ser visível em caso de falha ou reinício. Se o processo terminar abruptamente, a próxima importação bem-sucedida remove os lotes órfãos. Nas atualizações, o catálogo anterior permanece íntegro até a conclusão. O prazo de importação é de três minutos para a origem principal, seis minutos para origens Xtream adicionais e quinze minutos para SSIPTV. Cada endereço repetido conta uma única vez no catálogo. A tela mostra o progresso e consulta até 40 títulos por vez, com cursor e busca indexada. Séries no padrão Sxx Exx são agrupadas; a seleção da série mostra seus episódios. Categorias vêm do campo `group-title` ou, quando ausente, da tag `#EXTGRP`; sem ambos, o canal fica em Outros. O catálogo de um cliente nunca concede acesso ao catálogo de outro.

Credenciais e URLs de mídia são cifradas com AES-256-GCM e contexto vinculado à conta. A chave fica em um segredo do servidor, fora do Git, com cópia de segurança restrita: perdê-la torna os dados cifrados ilegíveis. Os cookies têm HttpOnly, Secure e SameSite=Strict; o banco armazena apenas o digest do token. Mudar a senha do cliente ao entrar invalida sessões da versão anterior. As credenciais não vão para localStorage, HTML, respostas de catálogo ou URLs do navegador.

O login do fornecedor vale por até 30 dias corridos. O navegador consulta a sessão antes de mostrar o formulário e tenta reconectar se a rede ainda não estiver pronta. Em navegadores com WebCrypto e IndexedDB, o login também guarda localmente uma chave privada não exportável e um comprovante cifrado. Se o cookie sumir, a TV assina um desafio de uso único com validade de um minuto. O servidor confere a assinatura e a sessão original antes de repor o cookie pelo prazo restante. A recuperação não renova a assinatura, não refaz a importação e não ocorre após sair, expirar a sessão ou limpar todos os dados do site. Em aparelho compartilhado, use **Sair** para revogar o acesso.

No Roku, a escolha de fonte vem da mesma resposta de prontidão. O aplicativo salva somente o identificador opaco da sessão junto da origem HTTPS exata no registro do aparelho. A senha não é persistida. A cada inicialização, o servidor revalida o acesso em `/api/provider/me`. Uma falha temporária preserva o registro. Sair remove a sessão local mesmo sem rede e solicita a revogação no servidor. Uma resposta 401 da sessão remove o registro. O prazo máximo é de 30 dias desde a entrada, sujeito à validade da conta.

O catálogo é atualizado em cada login. Uma interrupção da importação mantém a geração anterior, e o próximo login pode tentar atualizar novamente. O serviço usa uma réplica de backend, duas importações simultâneas e quatro remuxes simultâneos por padrão. SEVEN_TV_PROVIDER_MAX_IMPORTS e SEVEN_TV_PROVIDER_MAX_STREAMS permitem reduzir esses limites conforme a VPS. Filmes remuxados usam um volume em disco separado de `/tmp`: o limite padrão é 6 GiB por sessão, com 1 GiB livre reservado. A admissão considera as sessões simultâneas e interrompe uma sessão que ultrapassa o limite; configure `SEVEN_TV_PROVIDER_HLS_MAX_BYTES` entre 1 e 16 GiB conforme o disco e a taxa das mídias. Pastas órfãs com mais de 24 horas são removidas quando o serviço começa a usá-lo. Uma playlist de centenas de milhares de títulos por cliente exige planejamento de disco, índices e capacidade PostgreSQL. Não carregar o arquivo inteiro no navegador.

## Rede e reprodução

O operador configura a origem da playlist, os hosts iniciais e a política de redirecionamento por fonte. O backend mantém o DNS da origem escolhida; não usa DNS geral como fallback. Redirecionamentos legítimos de mídia podem terminar em IP público. Cada conexão verifica endereços públicos, rejeita respostas DNS mistas e fixa a resolução usada na conexão, impedindo acesso a redes privadas e rebinding. As portas padrão são 80/443; portas adicionais usadas pelo servidor, como 8080, exigem configuração explícita em SEVEN_TV_PROVIDER_PORTS. A porta original dos links é preservada. Cookies e cabeçalhos de autorização do navegador e o token Sigma não são enviados à mídia.

Para canais, filmes e séries com servidores de entrega rotativos, defina `SEVEN_TV_PROVIDER_DYNAMIC_MEDIA_ORIGINS` na fonte principal ou `dynamicMediaOrigins` em uma fonte adicional. O padrão é `[]`. Use apenas origens de mídia de confiança, com protocolo e porta exatos e domínio já incluído em `mediaHosts`. Exemplo de origem adicional

```json
[{"id":"extra","label":"Alternativo","origin":"https://second.example.com","mediaHosts":["videos.example.com"],"dynamicMediaOrigins":["https://videos.example.com"],"detectTransport":true}]
```

Essa opção permite até seis redirecionamentos na reprodução de um item do catálogo com usuário, senha e identificador numérico no caminho. A extensão pode mudar, inclusive de MP4 para TS. Cada novo destino precisa usar uma porta configurada e um endereço público. O cliente rejeita a troca de HTTPS para HTTP, credenciais de assinante em destinos dinâmicos e conteúdo final incompatível com mídia. Se um servidor de entrega responder com 502, 503 ou 504 antes de enviar a mídia e não indicar `Retry-After`, o backend pode pedir uma nova rota à origem uma única vez após 500 ms, dentro do mesmo limite de saltos. A permissão termina com a requisição. A TV continua enviando somente o identificador do item. Essa opção não se aplica à playlist, à autenticação, às capas ou aos metadados.

Para um canal cujo redirecionamento mantém o login no caminho, cadastre as origens finais verificadas em `SEVEN_TV_PROVIDER_LIVE_RELAY_ORIGINS` (array JSON) ou `liveRelayOrigins` na fonte adicional. A lista inicia vazia. A exceção exige origem de mídia dinâmica já configurada, IP público exato, mesmo protocolo e porta, mesmo canal, dados de acesso inalterados e um único parâmetro `token`. O servidor de entrega precisa responder diretamente com a mídia. Essa configuração não libera outros canais fora da conta, origens de catálogo ou novos saltos com credenciais.

Na fonte Principal, `SEVEN_TV_PROVIDER_LIVE_DISCOVERY_ORIGINS` permite reconhecer novos IPs de entrega de canais MPEG-TS. Use um array de origens HTTP exatas que já estejam em `SEVEN_TV_PROVIDER_DYNAMIC_MEDIA_ORIGINS`. A opção começa desativada. A origem deve confirmar o destino com uma resposta de redirecionamento a um pedido `HEAD` em HTTPS na porta 443 do mesmo domínio. O pedido usa o mesmo caminho do canal e o IP de origem já validado, com verificação do certificado. A conexão com a origem e a entrega originais continuam usando o protocolo da lista.

A confirmação precisa indicar o mesmo IP público, porta, conta e canal do primeiro redirecionamento. O valor do token pode mudar. Se o balanceamento indicar outro IP, o servidor pode consultar a origem mais uma vez, com prazo total de 4,5 segundos. O IP confirmado vale só para aquela reprodução. A lista de endereços fixos segue válida e dispensa a consulta adicional. A descoberta não vale para catálogo, login, filmes ou séries.

Se uma qualidade de canal retornar 404 ou apontar para um destino recusado, o servidor procura uma segunda opção no catálogo da mesma conta, categoria e origem. Ele troca somente o sufixo de qualidade do título e faz no máximo uma tentativa adicional. Respostas 401 e 403 encerram o pedido. No webOS, uma falha do HLS nativo pode ser recuperada com Hls.js na mesma sessão. A interrupção ou expiração de uma transmissão permite uma reconexão automática.

Para permitir apenas um salto final de filme ou episódio em origens sem a opção anterior, `SEVEN_TV_PROVIDER_VOD_RELAYS` aceita uma lista JSON de origens exatas já autorizadas, incluindo esquema e porta quando não for a padrão. O valor padrão é `[]`. Apenas uma resposta de redirecionamento dessas origens em uma requisição de filme ou episódio pode indicar um novo domínio de destino final. A permissão expira com a requisição. O destino deve usar a porta padrão, conservar a extensão de mídia, resolver apenas para IPs públicos e entregar o vídeo sem um novo redirecionamento. Não há repasse de cookies nem de cabeçalhos de autenticação. Use HTTPS sempre que o fornecedor oferecer.

Nos registros do servidor, `seven_tv_provider_media_destination_rejected` identifica uma recusa local. `seven_tv_provider_media_upstream_denied` registra HTTP 403 na origem e, se disponível, a referência de atendimento da CDN. Registros repetidos são limitados por destino. Para suporte, informe o horário, o título e a referência. Nunca envie o link completo da transmissão.

O navegador recebe caminhos privados da mesma origem, nunca os links com usuário e senha. MP4 suporta GET, HEAD e Range. Canais MPEG-TS passam pelo FFmpeg com entrada por pipe, vídeo copiado e áudio AAC, gerando HLS com segmentos limitados. Hls.js é servido pelo próprio backend. O arquivo original não é exposto. Cada transmissão HLS exige sessão, fica isolada por conta, tem limite de simultaneidade e é encerrada após inatividade. URLs privadas não são colocadas nos argumentos do FFmpeg.

MKV/AVI usam remux HLS, sem garantia para todos os codecs; a compatibilidade do vídeo depende do aparelho. Filmes e séries remuxados usam uma playlist de evento que conserva os segmentos gerados durante a sessão e permite buscar dentro da parte já processada. A leitura antecipada tenta acompanhar até duas vezes o tempo real; a origem, o disco e a rede podem limitar essa velocidade. Canais ao vivo mantêm uma janela móvel de oito segmentos. MP4 mantém busca por Range. Favoritos, progresso, controle parental e perfis do fluxo local não são anunciados na nova tela de acesso por playlist. A API de revenda e o checkout existentes seguem separados desse acesso.

## Configuração

Além do compose base, use `deploy/compose.provider.yml`. Configure:

```text
SEVEN_TV_PROVIDER_ORIGIN=https://dns-proprio.example.com
SEVEN_TV_PROVIDER_PLAYLIST_HOSTS=["playlist.example.com"]
SEVEN_TV_PROVIDER_MEDIA_HOSTS=["stream.example.com"]
SEVEN_TV_PROVIDER_REDIRECT_HOSTS=["cdn.example.com","*.cdn.example.com"]
SEVEN_TV_PROVIDER_VOD_RELAYS=["https://cdn.example.com"]
SEVEN_TV_PROVIDER_DYNAMIC_MEDIA_ORIGINS=["https://stream.example.com"]
SEVEN_TV_PROVIDER_PORTS=[80,443,8080]
SEVEN_TV_PROVIDER_HLS_MAX_BYTES=6442450944
```

Quando o fornecedor usa HTTP, o operador deve habilitar explicitamente `SEVEN_TV_PROVIDER_ALLOW_HTTP=true`. O frontend continua exigindo HTTPS válido; isso não libera conteúdo misto nem ignora certificados. Gere uma chave hexadecimal aleatória de 32 bytes em `/srv/seven-tv/secrets/provider_key`, com acesso restrito e leitura para o UID do backend, e monte-a como segredo em `/run/secrets/provider_key`. Nunca use credenciais de cliente nos arquivos de configuração versionados.

A migração `015_provider.sql` cria tabelas separadas e o índice de busca pg_trgm. Valide em PostgreSQL antes da implantação. A imagem inclui FFmpeg e a dependência Hls.js é fixada no package-lock. O backend detecta a configuração e habilita o formulário automaticamente.

## Verificação

Os testes cobrem parser incremental, formato inválido, limites, cifragem e contexto, sessões, troca de senha, isolamento por conta, importação atômica, paginação, séries, SSRF, DNS fixado, redirecionamentos e Range. O teste FFmpeg usa mídia sintética e verifica manifesto e segmentos protegidos. A homologação real deve conferir login, carregamento do catálogo, canal ao vivo, filme, série, saída e navegação por controle remoto no aparelho escolhido.

## Títulos recusados pelo fornecedor

Uma recusa de mídia pelo fornecedor mantém o título no catálogo. O MP4 abre diretamente pelo vídeo do navegador e o servidor encaminha o intervalo solicitado. Uma resposta 416 mantém o intervalo informado pela origem e descarta o corpo de erro. Falhas no canal oferecem a opção de tentar novamente sem reconstruir a lista.

Cada transmissão HLS pertence à sessão que a iniciou. O limite atual é de uma transmissão HLS por conta. Se outra sessão tentar reutilizá-la, trocá-la ou abrir um MP4 pelo player durante a transmissão, o servidor sinaliza que está ocupado e preserva a reprodução em curso.

## Buffer de filmes e séries no player web e Android

Em navegadores de TV, filmes e séries MP4 usam o elemento de vídeo nativo. Para HLS, o player verifica os dois tipos MIME e prioriza a reprodução nativa em aparelhos compatíveis. No primeiro início o navegador recebe o comando de reprodução sem depender de uma reserva prévia. Se o navegador exigir uma ação, o foco vai para Reproduzir. Se o HLS nativo falhar por formato ou não iniciar em 20 segundos, o modo de compatibilidade tenta a mesma transmissão uma única vez quando disponível. A pausa manual e o fechamento cancelam a troca. A tela Configurações indica o modo HLS inicial.

Para HLS com Hls.js, o player pré-carrega o vídeo e aguarda uma reserva inicial de 4 segundos. Após uma falta de dados, recompõe até 8 segundos antes de retomar. Vídeos curtos e navegadores que limitam o preload têm saída adaptativa: depois de 8 segundos de espera, uma reserva de pelo menos 1 segundo pode iniciar a reprodução. A pausa manual e a busca enquanto pausado são respeitadas.

MP4 usa o buffer nativo com preload automático e Range. Uma falha de rede pode tentar duas reconexões, com intervalos de 1 e 2 segundos, restaurando a posição após os metadados carregarem. O servidor revalida o acesso a cada solicitação de mídia. Se a TV recusar o formato no início ou reproduzir apenas o áudio, o player tenta uma vez a conversão para HLS, com vídeo H.264 de até 720p e AAC estéreo. O servidor aceita uma conversão simultânea, além dos limites por sessão e por espaço em disco. A entrada MP4 usa um endereço efêmero de loopback restrito a um único arquivo para permitir leituras por intervalo, inclusive do índice no fim do arquivo. Somente o cliente do fornecedor acessa a origem e valida redirecionamentos. Uma recusa da fonte no GET da tentativa impede que a conversão abra outra conexão. A reprodução convertida permite buscar no trecho já gerado e começa no início. O salvamento de progresso continua restrito ao MP4 direto.

Para HLS de VOD, Hls.js busca uma reserva de 30 segundos, limita a frente a 45 segundos e mantém 15 segundos anteriores, com alvo de memória de 32 MiB. A janela disponível depende do remux e da origem; esses valores não garantem que o fornecedor entregue dados nessa velocidade. O remux de MKV/AVI guarda segmentos no volume `provider_hls` até a sessão terminar, sujeito ao limite e ao espaço livre descritos acima. HLS recupera rede e mídia no motor, com duas tentativas por reprodução. Fechar ou trocar o título elimina temporizadores e callbacks anteriores. O Roku continua utilizando o buffer nativo do aparelho.

Referência da API utilizada: https://raw.githubusercontent.com/video-dev/hls.js/v1.7.5/docs/API.md

## Capas, logos e navegação

O parser lê tvg-logo sem invalidar a mídia quando a imagem está ausente ou fora dos hosts autorizados. As URLs das imagens ficam cifradas por conta e título. O catálogo entrega somente caminhos autenticados de imagem da própria aplicação. Episódios sem imagem usam uma capa disponível da mesma série; uma série agrupada recebe a capa de um episódio visível.

Configure SEVEN_TV_PROVIDER_ARTWORK_HOSTS com os hosts de imagens usados pelo fornecedor. A política é separada da política de mídia: portas 80/443, DNS público fixado e redirecionamentos apenas entre hosts de imagem autorizados. O proxy valida assinatura raster, rejeita SVG/HTML e limita cada imagem a 5 MiB. Reúne buscas simultâneas da mesma URL, mantém cache em memória de até 32 MiB/512 entradas e seis buscas concorrentes. Imagens indisponíveis exibem a identidade visual do aplicativo. Um erro da capa não exclui o vídeo.

Com SEVEN_TV_PROVIDER_ARTWORK_DIR configurado, cada imagem válida é baixada uma vez e salva em volume persistente. O Compose do fornecedor monta provider_artwork nesse caminho; a imagem Docker prepara a pasta para o usuário node. As cópias sobrevivem às atualizações do aplicativo e ficam disponíveis mesmo se a origem cair. Os arquivos usam apenas SHA-256 da URL, sem URLs ou credenciais em nomes/metadados, e continuam acessíveis somente pela rota autenticada. O limite padrão em disco é 512 MiB/10 mil imagens, com descarte das menos usadas. Depois de 30 dias o serviço tenta atualizar a cópia e mantém a anterior se a origem falhar. Falhas sem cópia têm intervalo de 5 minutos entre tentativas. As imagens são baixadas conforme a navegação, sem importar centenas de milhares de episódios repetidos. Uma origem sem imagem válida continua sem cópia até ser corrigida.

A interface web/Android usa categorias laterais e grade de capas para filmes e séries. TV ao vivo usa lista com logos e prévia no mesmo painel; em telas pequenas, categorias ficam no seletor e a prévia aparece acima da lista. O foco remoto fica livre na lista de canais e restrito ao modal de VOD. As imagens carregam conforme entram na tela.

## Tela inicial, listas e retomada

A entrada abre Início, com menu roxo, destaque de um título real, atalhos e fileiras da biblioteca. Os rótulos de destaque da interface seguem a referência visual; a seleção é feita do catálogo, sem uma medição de audiência. O banner abre o filme ou os episódios da série. Os atalhos Infantil e Esportes filtram as categorias fornecidas pelo servidor; a categoria infantil não substitui classificação ou controle parental.

Favoritos e Minha Lista são salvos por conta. Canais, filmes e episódios podem ser adicionados no player. As listas ignoram títulos excluídos e preservam os registros entre importações de mesma identidade. A preferência de lista ou grade fica apenas no aparelho e pode ser restaurada em Configurações.

Para MP4 com duração conhecida, a reprodução salva posição a cada 10 segundos, na pausa, na busca e ao fechar. As gravações são serializadas e o cliente aguarda o último envio antes de sair da conta. Continuar assistindo aparece antes dos canais em destaque, com filme ou episódio, capa e barra de progresso. O play restaura a posição após os metadados carregarem. Um título concluído, ou que chegou ao último segundo, deixa de aparecer; títulos excluídos também somem. O histórico é vinculado à conta. O remux HLS de janela móvel não oferece retomada arbitrária de MKV/AVI nesta versão.

O resumo pesado da página inicial tem cache por conta e geração por 60 segundos, com no máximo 50 entradas. Alterações de listas e exclusões invalidam o resumo. O histórico é lido novamente em cada abertura do início.

## Informações de filmes e séries

Mais informações consulta player_api.php do próprio servidor configurado, usando as credenciais cifradas da conta. Filmes usam get_vod_info com o identificador da mídia. Séries usam get_series e correspondência exata do nome normalizado para obter o series_id e consultar get_series_info. A interface apresenta sinopse, ano, gênero, duração, avaliação, elenco, direção, país e classificação quando fornecidos. Os campos ausentes ficam omitidos. Títulos sem ficha têm aviso de indisponibilidade, sem sinopses inventadas.

As fichas ficam no PostgreSQL por conta, atualizam após 24 horas e mantêm a cópia anterior em caso de falha da origem. O diretório de séries tem cache de uma hora para até cinco contas. Até quatro fichas são consultadas simultaneamente, com limite de 32 MiB por resposta e prazo de 25 segundos. A API entrega somente campos descritivos validados; URLs privadas, credenciais e dados brutos do fornecedor permanecem no servidor. A rota de informações exige sessão e título visível. O catálogo também abre essa ficha antes da reprodução de filmes e episódios.


## Navegação e busca

A lupa abre a pesquisa em toda a biblioteca. O filtro Tudo agrupa episódios de uma mesma série e mantém filmes e canais distintos, mesmo quando têm nomes iguais. Os filtros Canais, Filmes e Séries restringem a pesquisa. A busca de cada seção continua local à seção. O botão Voltar fecha primeiro o painel em uso, limpa uma busca ativa e permite voltar à página anterior.

O módulo tv-library.js controla consultas, filtros, paginação e preferências de tela. A troca de seção cancela requisições e atualizações pendentes. Uma falha de conexão permite repetir a consulta. O controle remoto usa tv-navigation.js e o player fica em tv.js.

O teste de navegador usa Node 22+, playwright-core, Chrome e FFmpeg com um vídeo sintético. Defina TV_CHROMIUM com o caminho do executável e execute `node --test tests/browser/*.cjs`. Nenhum serviço de mídia ou login real é necessário.
