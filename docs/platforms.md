# Plataformas
Seven TV possui backend de autenticação, catálogo, perfis, favoritos, reprodução MP4 e HLS local autorizada e integração preliminar Sigma/InfinitePay. A demonstração antiga não representa uma biblioteca comercial.

## Android / Android TV / Google TV / Fire TV
A compilação aceita o endereço canônico HTTPS por SEVEN_TV_SITE_URL ou -PsevenTvOrigin. Sem endereço configurado, o APK exibe mensagem de configuração. O WebView navega no mesmo domínio e inicia em /acesso.html; cookies de sessão são aceitos apenas na origem, conteúdo misto é bloqueado e erros TLS não são ignorados. No celular, o checkout InfinitePay de domínio conhecido abre no navegador; TV usa o QR Code. Não é um player nativo Media3; requer homologação da WebView, codecs, foco, controle remoto e sessões em aparelhos reais.

## LG webOS e Samsung Tizen
SEVEN_TV_SITE_URL=https://tv.example.test python3 scripts/prepare_tv.py gera lançadores hosted em dist/webos e dist/tizen. O domínio de exemplo é apenas um valor de teste, não um serviço publicado. Sem configuração, não há redirecionamento. LG usa o modelo hosted documentado em https://webostv.developer.lge.com/develop/getting-started/web-app-types. O CI empacota `dist/webos` com `@webos-tools/cli` em um `.ipk` de desenvolvimento; para instalar em TV real, gere o pacote com a origem HTTPS efetiva e use o Developer Mode/`ares-install`. O controle LG fecha o player e a ficha com Voltar, retorna ao Início e sai do aplicativo a partir da tela inicial. Samsung requer permissão de rede e origem externa; aplicações hosted dependem de aprovação do Seller Office conforme https://developer.samsung.com/smarttv/develop/faq/hosted-applications.html?device=htv. A homologação física e a submissão à LG Content Store continuam pendentes. Não há garantia de compatibilidade com todos os modelos.

## Roku
SceneGraph independente com ativação por código ou entrada com usuário e senha quando o fornecedor está configurado. O catálogo do fornecedor oferece canais, filmes, séries, paginação, busca e seleção das categorias originais da playlist; o player usa os caminhos autenticados MP4/HLS do backend. SEVEN_TV_SITE_URL=https://tv.example.test python3 scripts/prepare_roku.py gera o ZIP de desenvolvimento; o domínio é apenas exemplo. A sessão fica em memória. O fluxo ainda requer homologação física, histórico de reprodução e certificação. O ZIP não valida a execução BrightScript.

## Produção
O domínio oficial, fontes licenciadas, configuração Sigma e pagamentos reais ainda estão pendentes. Android móvel apenas; não há iOS.
