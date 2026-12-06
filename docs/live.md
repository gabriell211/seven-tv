# TV ao vivo e guia EPG
A migração 007 adiciona canais e programação editorial. A consulta exige assinatura válida, publicação e janela de direitos vigente. EPG: programas atuais e das próximas 24h, cadastrados no banco por operador autorizado; não há importação automática.

O servidor HLS inicial aceita playlist única MPEG-TS local, sem chaves, URIs externas, caminhos, master playlists, DRM, fMP4 ou variantes. Defina SEVEN_TV_HLS_ROOT como pasta dedicada fora da raiz web, apenas após confirmação dos direitos. Os arquivos são planos: <uuid>-index.m3u8 e <uuid>-seg-123.ts; dentro da playlist, referências relativas seg-123.ts. O empacotador autorizado deve publicar playlists por rename atômico, manter segmentos disponíveis pelo período necessário e não permitir escrita por clientes. Cada manifesto/segmento exige sessão e autorização corrente. Não há proxy de URL fornecida pelo usuário.

O player web inicial usa HLS nativo do dispositivo. Outros navegadores precisam de integração MSE/HLS e homologação. Não há ingestão, transcodificação, distribuição comercial, EPG externo, DRM ou teste físico nesta etapa. Não se presume catálogo de canais a partir da API Sigma.
