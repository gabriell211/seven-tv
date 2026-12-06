# Assinaturas
Valores confirmados: mensal R$25, semestral R$130, anual R$240.
O site apps/web/assinar.html apresenta os três planos e cadastro. Por padrão não aceita pagamentos: só habilita após readiness positiva do servidor.

## Persistência
backend/db/001_billing.sql é a migração proposta PostgreSQL (não aplicada). O adapter usa queries parametrizadas e transição atômica, com unicidade da transação e da fila de provisionamento. Não há worker Sigma ativo.

## Contrato interno Seven TV (não confundir com API Sigma)
GET /api/subscriptions/readiness -> {checkoutEnabled:false} até que todas as dependências estejam prontas.
POST /api/subscriptions/checkout -> valida plano, conta, origem, limites e cria pedido persistido; responde {url}. Ainda precisa de implementação HTTP e proteção contra abuso.
POST /api/infinitepay-webhook -> confirmação independente com payment_check; nunca confiar apenas no webhook.
O retorno é informativo; não ativa conta ou assinatura diretamente.
Credenciais devem ser provisionadas no servidor, nunca no GitHub.

## Pendências de produção
Framework definitivo, domínio HTTPS, QR Code com domínio real, sessões/revogação, limitação de tentativas, recuperação de conta, política de privacidade, mapeamento de pacotes Sigma, autorização de mídia, integração HTTP, homologação real e CI.
