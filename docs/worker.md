# Ativação e atualização de assinaturas

O worker usa o mesmo banco dedicado do backend e um único cliente Sigma. Somente pedidos cujo pagamento foi confirmado pelo `payment_check` entram na fila. Um turno processa até um pedido e uma assinatura; após um turno com trabalho, a fila continua sem a pausa de consulta ociosa de dois segundos. Todas as chamadas respeitam o limitador do cliente e uma pausa final de 550 ms sob lock. Execute uma única réplica e use conexão PostgreSQL direta, sem pooler em modo transação. Outros consumidores do mesmo token também contam na quota do fornecedor.

O lock de turno impede workers simultâneos, e o lock já usado pelo provisionamento protege também ferramentas manuais. A transação que conclui um pedido grava sua assinatura como ACTIVE, com identidade e vencimento verificados. Uma operação interrompida vai para `review` e bloqueia outros provisionamentos da mesma conta. Nunca reenfileire um pedido em revisão sem reconciliar o cliente remoto e os créditos usados. Não há botão de repetição automática nem ferramenta que faça compras para homologação.

O worker consulta planos, servidores e DNS no início e a cada minuto. Uma falha nessa validação impede novas ativações; a atualização das assinaturas existentes continua sendo tentada. Uma falha na sincronização não renova `verified_at`. A seleção registra `sync_attempted_at`, permitindo que as demais contas sejam consultadas mesmo quando um cliente falha. O acesso exige verificação recente, como antes. Monitore o volume da fila e a idade de verificação: a quota Sigma e o tempo das requisições limitam a capacidade; adicionar réplicas não aumenta a quota.

## Implantação

1. Execute os testes e as migrações, incluindo `014_worker.sql`, em ambiente isolado. O entrypoint aplica migrações sob lock; a sonda de saúde não aplica migrações.
2. Confirme o domínio HTTPS canônico, os três pacotes reais e o DNS específico de cada servidor. Configure o arquivo privado `/srv/seven-tv/secrets/sigma.env` conforme `sigma.md`, sem imprimir seu conteúdo. Não use credenciais de produção nos testes automatizados.
3. Antes de iniciar o worker, revise a fila de pedidos pagos e em revisão: iniciar o processo pode consumir créditos de provisionamento de pedidos pendentes já pagos.
4. Após homologar a configuração, use `SEVEN_TV_PROVISIONING_ENABLED=true` e inicie apenas o serviço worker com o profile `sigma`. Preserve o checkout desabilitado durante esta etapa.

```sh
docker compose -p seven-tv -f deploy/compose.yml -f deploy/compose.sigma.yml --profile sigma up -d --build worker
```

O heartbeat é válido por 30 segundos. SIGTERM/SIGINT aguardam a operação em andamento e retiram a prontidão antes de sair. Uma queda brusca deixa o heartbeat expirar e o pedido interrompido em revisão no próximo processamento.

Para configurar pagamentos, o overlay `deploy/compose.payments.yml` monta `/srv/seven-tv/secrets/infinitepay_api_key` somente no backend e exige `INFINITEPAY_HANDLE`. Esses arquivos de segredo devem ter proprietário e permissões adequados e nunca ser versionados. A configuração do provedor e a confirmação de escopos continuam externas ao código.

Somente depois da homologação de pagamento, ativação, mídia e aplicativos, configure `SEVEN_TV_CHECKOUT_ENABLED=true`. A API só anuncia checkout quando o serviço de pagamento está configurado **e** o heartbeat do worker está pronto e recente. Se o banco falhar, o checkout falha fechado. O valor padrão permanece `false`. O heartbeat atesta o worker e suas leituras, não comprova uma compra real, direitos de distribuição, a configuração InfinitePay nem a reprodução em aparelhos.

Use `SEVEN_TV_BILLING_SITE_URL` com a origem do backend para acompanhar automaticamente o retorno. A página pública de planos no Vercel permanece informativa e não compartilha a sessão da origem do backend. Não transfira cookies, tokens ou parâmetros de pagamento entre origens pelo navegador.

## Acompanhamento pelo assinante

`/assinatura.html` e o retorno servido pelo backend consultam `GET /api/subscriptions/orders/latest`. A rota exige sessão adulta e seleciona o último pedido somente da conta autenticada. Os estados públicos são `none`, `awaiting_payment`, `activating`, `review`, `active` e `inactive`. A resposta não inclui transações, credenciais, IDs Sigma ou motivos internos de revisão. `active` exige pagamento confirmado, fila concluída e assinatura válida e verificada recentemente. Parâmetros do retorno não confirmam pagamento nem ativam conta.

## Validação

```sh
npm ci --prefix backend --ignore-scripts
node --test tests/*.test.cjs
python3 tests/tv_package_test.py
SEVEN_TV_TEST_DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/seven_tv_test node --test tests/integration/*.test.cjs
```

O banco de integração deve ser descartável e ter nome `seven_tv_test` (ou sufixo alfanumérico). A suíte aplica todas as migrações duas vezes e usa providers fictícios. Testa webhook duplicado, exclusividade entre conexões PostgreSQL, interrupção, não repetição de ativação, isolamento entre contas, sincronização e expiração do heartbeat. O job `postgres` executa essa suíte no CI com PostgreSQL 17. Nenhuma requisição real de pagamento ou de ativação é feita.
