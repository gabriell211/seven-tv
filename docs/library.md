# Temporadas, episódios e favoritos
Migração 008: temporadas pertencem ao título principal; episódios são itens individuais do catálogo, cada qual com janela de direitos, disponibilidade e mídia próprias. O progresso permanece individual por episódio, sem misturar posições. A consulta de temporadas verifica a assinatura e os direitos do título principal e de cada episódio. A ingestão de catálogo e as relações são administradas por operador autorizado; não há importação automática do Sigma.

Favoritos são persistidos por conta e item, com restrição única e operações idempotentes. A remoção pertence exclusivamente à conta autenticada. A listagem só apresenta conteúdo publicado, licenciado e com assinatura válida. Os dados ficam disponíveis entre dispositivos que utilizem a mesma conta e backend.

Limites iniciais: 100 temporadas, 250 episódios por temporada na resposta, 25 favoritos por página. Não há ainda painel de edição de temporadas ou teste físico.
