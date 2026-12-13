# Seven TV

Sistema multiplataforma de assinaturas e biblioteca de mídia autorizada. Android celular/tablet, Android TV/Google TV, Fire TV, LG webOS, Samsung Tizen e Roku são os alvos. Não há iOS.

## Desenvolvimento

Node.js 22 e PostgreSQL. Execute as migrações SQL numeradas uma única vez em ordem, configure DATABASE_URL e SEVEN_TV_SITE_URL como origem HTTPS canônica e instale as dependências em backend. Execute npm start dentro de backend, atrás de proxy HTTPS. Não use as credenciais de produção em testes.
- node --test tests/*.test.cjs
- SEVEN_TV_TEST_DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/seven_tv_test node --test tests/integration/*.test.cjs (banco descartável; providers fictícios)
- python3 tests/tv_package_test.py
- SEVEN_TV_SITE_URL=https://tv.example.test python3 scripts/prepare_tv.py
- gradle -p platforms/android :app:assembleDebug -PsevenTvOrigin=https://tv.example.test
- gradle -p platforms/android :mobile:assemblePreview (celular Android, veja docs/platforms.md)

O endereço de exemplo é apenas para compilação e testes. Não representa serviço publicado. A interface demonstrativa antiga não é um catálogo comercial.

## Acesso do cliente

O modo opcional de playlist permite entrar com usuário e senha do fornecedor e abrir canais, filmes e séries. Consulte [docs/provider-login.md](docs/provider-login.md) para DNS próprio, configuração, limites e testes. A API de revenda e as vendas continuam independentes desse modo.

## Status
Backend de contas, perfis, favoritos, catálogo, reprodução autorizada local, pagamento, worker opcional de provisionamento e acompanhamento de pedidos. Checkout real permanece desabilitado. A integração Sigma é server-only; consulte docs/sigma.md, docs/provisioning.md e docs/worker.md. Aplicativos Android e lançadores LG/Samsung são configuráveis; Roku 0.4.0 inclui escolha de fonte, sessão persistente, catálogo por temporada e reprodução MP4/HLS, com validação física pendente. Consulte docs/platforms.md. A publicação, domínio definitivo, mídias licenciadas e homologação física estão pendentes.

## Hospedagem
Site público de planos: https://seven-tv-two.vercel.app/assinar.html. Backend e PostgreSQL isolados na web-01, porta local 3187; publicação externa da API depende de HTTPS válido para o IP público. Nenhum pagamento está habilitado.
