# Sigma — integração preliminar
Fonte: llms.txt fornecido pelo proprietário, OpenAPI 3.1.0, versão 1.0.0. As duas URLs públicas não estavam acessíveis durante a revisão; não foi feita chamada autenticada.

Cliente Node.js server-only: SIGMA_API_TOKEN no ambiente. Não expor responses Customer (podem conter senha, playlist e URLs privadas), token ou headers de autenticação aos clientes. O cliente preserva status e headers de quota; erros não contêm payload privado.

Escopos mínimos para os métodos implementados:
- me.read (GET /me)
- packages.read (GET /packages)
- servers.read (GET /servers)
- customers.read (GET /customers/{customer} e GET /customers/by-username/{username})
- customers.create (POST /customers)
- customers.renew (POST /customers/{customer}/renew)

Conceder somente os escopos efetivamente usados. As permissões correspondentes e use reseller api devem permanecer ativas. Webhooks Sigma: configuração manual no painel, sem login automatizado. Não confundir com webhook InfinitePay.

## Configuração dos planos
Para cada prefixo SIGMA_MONTHLY, SIGMA_SEMIANNUAL, SIGMA_ANNUAL, configurar _SERVER_ID, _PACKAGE_ID, _DURATION, _DURATION_IN conforme catálogo real. O contrato define duration e duration_in, sem enumerar unidades; não inferir. Confirmar manualmente que correspondem a 1, 6 e 12 meses. A validação exige pacote não-trial, não-adulto, status ACTIVE (critério conservador), servidor ACTIVE e correspondência exata dos IDs, duração e unidade. Não inventar IDs.
  
O limite compartilhado é 120 req/min por usuário/tenant. O cliente serializa com intervalo mínimo 550ms e respeita Retry-After e reset. Para mais de um processo, usar um único worker coordenado ou limitador compartilhado. Falha 401 impõe espera de 6,5s. Não repetir mutações automaticamente. Em timeout ou falha ambígua, colocar pedido em revisão e reconciliar remotamente antes de repetir, evitando consumo duplicado de créditos.

## Ainda não pronto
Não há worker conectado à fila de provisionamento. Necessários vínculo durável conta↔customer Sigma, processamento exclusivo e reconciliação de operações ambíguas, credenciais de mídia isoladas, conferência de permissões e direitos de distribuição, homologação em ambiente autorizado. O catálogo comercial/EPG não possui endpoint documentado nesta API. O checkout de produção continua desabilitado.
