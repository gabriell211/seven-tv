# Plataformas
A versão 0.1.0 é uma interface de demonstração, não um produto de streaming.
- WebOS: preparar dist/webos e empacotar com SDK oficial. Testar player, memória e navegação.
- Tizen: preparar dist/tizen, importar no SDK, ajustar ID definitivo e assinar com certificado Samsung. Validar AVPlay/DRM conforme conteúdo autorizado.
- Android e Fire TV: cliente Android deve ser empacotado, assinado e homologado. Android móvel sem iOS.
- Roku: implementação SceneGraph independente, sem reutilizar WebView. Validar no dispositivo.
- Backend: contas, autorização de reprodução, sessões, catálogo real, EPG e integração Sigma ainda pendentes. Não confundir API de revenda com API de mídia. Não presumir endpoints ou direitos de distribuição.
- Arte: logo vetorial simplificado e cartazes provisórios; imagens enviadas são referência visual, não catálogo disponível.
