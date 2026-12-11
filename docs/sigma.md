# Sigma — integração preliminar
Fonte: llms.txt fornecido pelo proprietário, OpenAPI 3.1.0, versão 1.0.0. As duas URLs públicas não estavam acessíveis durante a revisão; não foi feita chamada autenticada.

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

## Configuração dos planos
Para cada prefixo SIGMA_MONTHLY, SIGMA_SEMIANNUAL, SIGMA_ANNUAL, configurar _SERVER_ID, _PACKAGE_ID, _DURATION, _DURATION_IN conforme catálogo real. O contrato define duration e duration_in, sem enumerar unidades; não inferir. Confirmar manualmente que correspondem a 1, 6 e 12 meses. A validação exige pacote não-trial, não-adulto, status ACTIVE (critério conservador), servidor ACTIVE e correspondência exata dos IDs, duração e unidade. Não inventar IDs.
  
O limite compartilhado é 120 req/min por usuário/tenant. O cliente serializa com intervalo mínimo 550ms e respeita Retry-After e reset. Para mais de um processo, usar um único worker coordenado ou limitador compartilhado. Falha 401 impõe espera de 6,5s. Não repetir mutações automaticamente. Em timeout ou falha ambígua, colocar pedido em revisão e reconciliar remotamente antes de repetir, evitando consumo duplicado de créditos.

## Worker e pendências
O worker conecta a fila de pedidos pagos ao provisionamento e à sincronização de assinaturas. Consulte docs/worker.md para ativação explícita e verificação de saúde. Operações ambíguas continuam em revisão manual, sem repetição automática. Credenciais de mídia isoladas, conferência de permissões e direitos de distribuição e homologação em ambiente autorizado continuam necessárias. O catálogo comercial/EPG não possui endpoint documentado nesta API. O checkout de produção continua desabilitado por padrão.

## DNS específico por servidor
`GET /me/dns` retorna `data` sem paginação, com `server_id`, `server_name`, `dns` e `inherited_dns`. O provisionamento exige uma origem HTTPS para o ID exato do servidor antes de criar ou renovar um cliente. O DNS herdado não é escolhido automaticamente: pode ser o endereço geral que o suporte desaconselha. Uma origem HTTPS específica ou override que normalize para a mesma origem HTTPS herdada é rejeitada antes de consumir créditos; isso não substitui a verificação dos destinos e aliases pelo operador. Se o fornecedor confirmar um DNS específico que não aparece em `dns`, o operador pode configurar `SIGMA_SERVER_DNS_JSON` no backend como objeto JSON de ID de servidor para origem HTTPS confirmada. Exemplo fictício: `{"server-hashid":"https://stream.example.com"}`. Não usar DNS geral, credenciais, caminhos ou query strings. O override requer uma linha do mesmo servidor em `/me/dns`. Nenhuma alteração remota de DNS é feita. Falhas bloqueiam a mutação e entram em revisão. A resolução não faz requisições à origem de mídia; a integração de reprodução e a homologação real continuam pendentes. Antes de conectar a origem a um cliente HTTP, implementar allowlist de destinos e proteção contra SSRF e redirecionamentos, inclusive resolução DNS. Não enviar o token Sigma à origem de mídia.

## Ambiente privado na VPS
O overlay `deploy/compose.sigma.yml` injeta `/srv/seven-tv/secrets/sigma.env` somente no serviço backend `app`. Requer Docker Compose 2.30+ (formato raw, sem interpolação dos valores). O arquivo deve ser criado pelo operador ou gerenciador de segredos com proprietário root e modo 0600; não versionar nem mostrar seu conteúdo. A configuração mínima contém `SIGMA_API_TOKEN` e pode conter `SIGMA_SERVER_DNS_JSON` após confirmação dos endereços. O cliente mantém a URL oficial fixa. Aplique o overlay junto com o compose base quando a revisão e a homologação forem concluídas, preservando as variáveis de implantação existentes. Nunca imprima o compose resolvido ou o ambiente do container. Sem o profile sigma, o overlay configura somente o backend. O serviço worker exige o profile sigma e SEVEN_TV_PROVISIONING_ENABLED=true; consulte docs/worker.md. O checkout exige sua própria habilitação explícita e a saúde do worker. O overlay não configura reprodução. Não exponha o acesso administrativo ao Docker, pois administradores podem inspecionar as variáveis do container.
