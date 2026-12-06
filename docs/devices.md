# Dispositivos conectados
Migração 012: identificador público aleatório por sessão, independente do segredo do cookie. Somente sessões não expiradas aparecem; o tipo do dispositivo é uma estimativa do User-Agent, sem armazenar seu valor bruto, endereço IP ou identificador físico. Não há identificação exata do aparelho nem monitoramento em segundo plano.

A gestão lista sessões da própria conta, com perfil atual, data de entrada e validade. O titular pode revogar uma sessão ou todas as outras mediante confirmação de senha; o acesso atual é preservado. O logout comum encerra a sessão atual. As rotas administrativas de sessões não são acessíveis por perfil infantil. A revogação bloqueia novas requisições autenticadas, mas não interrompe instantaneamente um arquivo já em transferência.

Não há limite comercial de aparelhos ou streams simultâneos definido nesta etapa; o prazo atual de sessão permanece 24 horas. Não confundir sessões com aparelhos físicos: um mesmo aparelho pode ter mais de uma sessão.
