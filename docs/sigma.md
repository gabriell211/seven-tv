# Sigma — integração com a API de Revenda
Contratos conferidos em 12/12/2026 no [llms.txt](https://painelinfinitytv.com.br/api/reseller-api/v1/llms.txt) e no [OpenAPI 3.1.0](https://painelinfinitytv.com.br/api/reseller-api/v1/openapi.json), versão 1.0.0. O JSON dos dois arquivos é equivalente.

Cliente Node.js server-only: SIGMA_API_TOKEN no ambiente. Não expor responses Customer (podem conter senha, playlist e URLs privadas), token ou headers de autenticação aos clientes. O cliente preserva status e headers de quota; erros não contêm payload privado.

Escopos mínimos para os métodos implementados:
- me.read (GET /me)
- packages.read (GET /packages)
- servers.read (GET /servers)
- me.dns.read (GET /me/dns; leitura apenas)
- customers.read (GET /customers/{customer} e GET /customers/by-username/{username})
- customers.create (POST /customers)
- customers.renew (POST /customers/{customer}/renew)

Conceder somente os escopos efetivamente usados. As permissões correspondentes e use reseller api devem permanecer ativas. Webhooks Sigma: configuração manual no painel, sem login automatizado. Não confundir com webhook InfinitePay.

## Filmes e séries pela playlist do cliente

O aplicativo pode complementar o catálogo do assinante com a lista M3U indicada pela revenda. O Sigma fornece dados do cliente. Os vídeos e as fichas ainda vêm do serviço de mídia autorizado.

Para ativar, combine o arquivo de implantação do provedor com `deploy/compose.sigma-playlist.yml` no serviço `app`. Esse arquivo ativa `SEVEN_TV_SIGMA_PLAYLIST_ENABLED=true` e injeta a variável de ambiente `SIGMA_API_TOKEN` a partir do arquivo privado do servidor. Use Docker Compose 2.30 ou superior. Não habilite o worker ou o checkout para consultar o catálogo. Para desativar, retire apenas esse arquivo da composição e recrie o serviço `app`.

- O único pedido administrativo desse fluxo é `GET /customers/by-username/{username}`, com o nome exato codificado, sem paginação. A autenticação usa `Authorization: Bearer <SIGMA_API_TOKEN>` somente no servidor. Conceda apenas `customers.read` e as permissões da conta correspondentes, incluindo `use reseller api`. Restrinja a origem ao IP de saída do servidor quando possível.
- A fonte original valida o login antes de qualquer consulta administrativa. Em sessões restauradas, a tela inicial e a verificação da biblioteca em cache podem iniciar a atualização em segundo plano. Ambas compartilham o limite de uma atualização por conta a cada seis horas na mesma instância após sucesso. Em caso de falha temporária, a próxima verificação pode tentar novamente depois de um minuto, respeitando a janela de cota. Uma nova autenticação explícita atualiza o catálogo.
- A conta do Sigma precisa corresponder ao usuário autenticado e estar ativa. São conferidos senha e vencimento quando informados. O servidor avalia `data.m3u_url`, `data.playlist` e `data.m3u_url_short` nessa ordem, ignorando campos ausentes ou inseguros. Uma lista idêntica à original dispensa nova transferência.
- Para uma revenda com múltiplos servidores, fixe `SEVEN_TV_SIGMA_SERVER_ID` no ID exato do servidor da origem configurada. O complemento Sigma vale apenas para a origem principal. Um login por um dos servidores adicionais de `SEVEN_TV_PROVIDER_SOURCES` nunca consulta a revenda, inclusive ao restaurar uma sessão. Configure só os destinos de lista que pertencem ao fornecedor em `SEVEN_TV_PROVIDER_PLAYLIST_HOSTS`. Cada salto passa pelas verificações de DNS, porta, protocolo e credenciais. As regras de CDN de vídeo não ampliam a permissão de leitura de listas. O token nunca acompanha a M3U.
- O importador lê filmes e episódios nos formatos de caminho do provedor, sempre vinculados às credenciais da sessão. Preserva os canais e os IDs da lista principal e agrupa episódios com a convenção Sxx Exx. Uma transação parcial do complemento é desfeita antes de tentar o próximo endereço permitido. A lista base continua utilizável mesmo sem o complemento.
- Falhas de autenticação, autorização, limite, consulta ambígua (409), cliente ausente (404) e HTML de intermediários não liberam conteúdo extra. O serviço não escolhe um cliente por similaridade. Examine `seven_tv_sigma_lookup_failed` e o status HTTP nos logs do servidor. As marcas `seven_tv_sigma_playlist_added`, `seven_tv_sigma_playlist_unchanged` e `seven_tv_sigma_playlist_rejected` indicam o resultado da lista secundária. Nunca imprima as URLs, o corpo do cliente ou o ambiente resolvido do serviço.
- A gestão dos webhooks continua manual no painel. A consulta do catálogo não precisa de webhook, token de sessão do painel ou autorização para criar e renovar acessos.

## Configuração dos planos
Para cada prefixo SIGMA_MONTHLY, SIGMA_SEMIANNUAL, SIGMA_ANNUAL, configurar _SERVER_ID, _PACKAGE_ID, _DURATION, _DURATION_IN conforme catálogo real. O contrato define duration e duration_in, sem enumerar unidades; não inferir. Confirmar manualmente que correspondem a 1, 6 e 12 meses. A validação exige pacote não-trial, não-adulto, status ACTIVE (critério conservador), servidor ACTIVE e correspondência exata dos IDs, duração e unidade. Não inventar IDs.
  
O limite compartilhado é 120 req/min por usuário/tenant. O cliente serializa com intervalo mínimo 550ms e respeita Retry-After e reset. Para mais de um processo, usar um único worker coordenado ou limitador compartilhado. Falha 401 impõe espera de 6,5s. Não repetir mutações automaticamente. Em timeout ou falha ambígua, colocar pedido em revisão e reconciliar remotamente antes de repetir, evitando consumo duplicado de créditos.

## Worker e pendências
O worker conecta a fila de pedidos pagos ao provisionamento e à sincronização de assinaturas. Consulte docs/worker.md para ativação explícita e verificação de saúde. Operações ambíguas continuam em revisão manual, sem repetição automática. Credenciais de mídia isoladas, conferência de permissões e direitos de distribuição e homologação em ambiente autorizado continuam necessárias. O catálogo comercial/EPG não possui endpoint documentado nesta API. O checkout de produção continua desabilitado por padrão.

## DNS específico por servidor
`GET /me/dns` retorna `data` sem paginação, com `server_id`, `server_name`, `dns` e `inherited_dns`. O provisionamento exige uma origem HTTPS para o ID exato do servidor antes de criar ou renovar um cliente. O DNS herdado não é escolhido automaticamente: pode ser o endereço geral que o suporte desaconselha. Uma origem HTTPS específica ou override que normalize para a mesma origem HTTPS herdada é rejeitada antes de consumir créditos; isso não substitui a verificação dos destinos e aliases pelo operador. Se o fornecedor confirmar um DNS específico que não aparece em `dns`, o operador pode configurar `SIGMA_SERVER_DNS_JSON` no backend como objeto JSON de ID de servidor para origem HTTPS confirmada. Exemplo fictício: `{"server-hashid":"https://stream.example.com"}`. Não usar DNS geral, credenciais, caminhos ou query strings. O override requer uma linha do mesmo servidor em `/me/dns`. Nenhuma alteração remota de DNS é feita. Falhas bloqueiam a mutação e entram em revisão. A resolução de DNS do provisionamento não concede acesso adicional ao importador de mídia.

## Ambiente privado na VPS
O overlay `deploy/compose.sigma.yml` injeta `/srv/seven-tv/secrets/sigma.env` somente no serviço backend `app`. Requer Docker Compose 2.30+ (formato raw, sem interpolação dos valores). O arquivo deve ser criado pelo operador ou gerenciador de segredos com proprietário root e modo 0600; não versionar nem mostrar seu conteúdo. A configuração mínima contém `SIGMA_API_TOKEN` e pode conter `SIGMA_SERVER_DNS_JSON` após confirmação dos endereços. O cliente mantém a URL oficial fixa. Aplique o overlay junto com o compose base quando a revisão e a homologação forem concluídas, preservando as variáveis de implantação existentes. Nunca imprima o compose resolvido ou o ambiente do container. Sem o profile sigma, o overlay configura somente o backend. O serviço worker exige o profile sigma e SEVEN_TV_PROVISIONING_ENABLED=true; consulte docs/worker.md. O checkout exige sua própria habilitação explícita e a saúde do worker. O overlay não configura reprodução. Não exponha o acesso administrativo ao Docker, pois administradores podem inspecionar as variáveis do container.
