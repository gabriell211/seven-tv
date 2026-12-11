# Assinaturas

Valores: mensal R$25, semestral R$130, anual R$240. O servidor determina o valor e confirma o pagamento na InfinitePay antes de registrar um pedido como pago. O webhook é apenas uma notificação. A transação e a fila têm unicidade no banco para impedir ativação duplicada por callback repetido.

O formulário em `/assinar.html` valida os dados, verifica a prontidão e bloqueia novo envio durante a solicitação ou depois de uma resposta ambígua. Não interpreta falha de rede como cancelamento de pagamento. O checkout permanece desabilitado por padrão.

## Fluxo

`POST /api/subscriptions/checkout` valida origem, plano, conta e limite de tentativas, persiste o pedido antes da chamada ao provedor e emite sessão segura. `POST /api/infinitepay-webhook` confirma o pagamento com `payment_check`, valida o valor e enfileira uma única ativação. O worker opcional processa a fila e atualiza a assinatura. Consulte [worker.md](worker.md).

`GET /api/subscriptions/readiness` responde `{checkoutEnabled:false}` até haver habilitação explícita, pagamentos configurados e worker com heartbeat válido. `/assinatura.html` acompanha o último pedido da conta autenticada. O retorno do navegador não confirma pagamento e não executa provisionamento.

## Produção

Ainda é necessário homologar as credenciais reais, os pacotes Sigma, o HTTPS, o pagamento, a ativação e a fonte autorizada de mídia. O site público no Vercel é informativo; o formulário e o status precisam estar na origem HTTPS do backend. Mantenha credenciais no servidor e use providers fictícios na suíte de testes. A reconciliação de operações ambíguas é manual e deve preceder qualquer repetição.
