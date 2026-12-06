# Controle parental
Migração 010: classificação editorial 0 (livre), 10, 12, 14, 16, 18, ou desconhecida. A restrição é por conta, não por perfil. Quando habilitada, títulos sem classificação também são bloqueados. Canais ao vivo precisam de classificação compatível com toda a programação; não se presume que programas individuais tenham classificação menor.

Para configurar, o titular informa a senha da conta e PIN de seis dígitos; alterações posteriores exigem o PIN existente. O PIN é armazenado com scrypt, nunca enviado em respostas. Desativar mantém o PIN para reativação. Não há recuperação automática de PIN. A API tem limitação de tentativas em memória, por conta e IP; antes de produção, aplicar limite distribuído e política de recuperação segura.

A restrição deve ser aplicada em SQL ao catálogo, episódios, favoritos, histórico, reprodução, legendas, HLS e EPG. Não substitui DRM nem interrompe uma transferência já iniciada. Classificações são fornecidas pelo operador, não inferidas. Ainda não há perfis separados.
