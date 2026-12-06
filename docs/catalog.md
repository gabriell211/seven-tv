# Catálogo e controle de acesso
O contrato de revenda Sigma documenta o recurso Customer com status e vencimento e URLs privadas de playlist, mas não fornece uma operação de catálogo de mídia ou EPG. Não usar endpoints presumidos nem expor URLs/credenciais de clientes.

A migração 005 adiciona metadados de verificação de assinatura e um catálogo editorial de conteúdo autorizado. Cada título tem referência de direitos e intervalo de autorização; não é possível publicá-lo sem esses campos. A consulta exige assinatura ACTIVE, não vencida, verificada há menos de cinco minutos, e direitos vigentes. Não existem títulos comerciais inseridos por padrão. A referência de direitos é registro operacional, não comprovação automática.

O sincronizador usa GET /customers/{customer} exclusivamente, confere vínculo, servidor, pacote, status e vencimento. Respostas incompatíveis e 404 invalidam o acesso. Falha de rede não renova a validade da verificação. O sincronizador não é iniciado automaticamente. Em produção, coordenar o sincronizador e o provisionador em um único worker compartilhando o cliente Sigma, respeitar a quota total e planejar a frequência conforme volume. Se a capacidade de sincronização for insuficiente, o acesso é bloqueado por segurança.

A rota /api/catalog entrega somente metadados. Nenhum player comercial, entrega de mídia ou DRM está conectado. Configurar fontes licenciadas e respectivos mecanismos de autorização antes de habilitar streaming. A página demonstrativa permanece separada da biblioteca autenticada.
