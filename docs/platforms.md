# Plataformas
Seven TV possui backend de autenticação, catálogo, perfis, favoritos, reprodução MP4 e HLS local autorizada e integração preliminar Sigma/InfinitePay. A demonstração antiga não representa uma biblioteca comercial.

## Android para celular

O módulo `:mobile` gera o aplicativo Seven TV para celular, com o identificador `com.seven.tv.mobile`. Ele pode ser instalado junto do aplicativo de TV. Requer Android 8 ou superior e Android System WebView atualizado. O catálogo por toque é empacotado no APK. O login e o catálogo usam a API de assinante por fonte. A origem de produção corresponde à configuração de distribuição das TVs.

Com JDK 17, Gradle 8.9 e Android SDK 35, execute na raiz do projeto

```sh
gradle -p platforms/android :mobile:testPreviewUnitTest :mobile:lintPreview :mobile:assemblePreview
```

O arquivo fica em `platforms/android/mobile/build/outputs/apk/preview/mobile-preview.apk`. O CI verifica a assinatura e o conteúdo de `assets` e publica o artefato `Seven-TV-Android-Mobile`. A variante preview usa certificado de teste e desativa a depuração. Instalações com certificados diferentes exigem desinstalar a anterior. Para publicar na loja, use uma chave de lançamento permanente sob controle do responsável pelo aplicativo. Não versionar a chave. Para um servidor de desenvolvimento, use `-PsevenMobileOrigin=https://tv.example.test` com a origem HTTPS canônica do ambiente.

O Media3 reproduz MP4 e HLS em tela cheia. Cada requisição de mídia aceita somente a rota autenticada recebida ou os segmentos do mesmo manifesto. O histórico do servidor suporta MP4 direto. Conversões HLS começam do início. A troca automática de episódio depende do campo `nextEpisode` do servidor.

Para testar a interface com dados simulados, execute `TV_CHROMIUM=/caminho/do/chrome node --test tests/browser/mobile.cjs` com playwright-core disponível. Na homologação física, confira a entrada, a pausa ao trocar de aplicativo, o áudio, o retorno após girar a tela, a retomada no último episódio assistido, o encerramento dos canais e a saída da conta.

## Android TV / Google TV / Fire TV
A compilação aceita o endereço canônico HTTPS por SEVEN_TV_SITE_URL ou -PsevenTvOrigin. Sem endereço configurado, o APK exibe mensagem de configuração. O WebView navega no mesmo domínio e inicia em /acesso.html; cookies de sessão são aceitos apenas na origem, conteúdo misto é bloqueado e erros TLS não são ignorados. No celular, o checkout InfinitePay de domínio conhecido abre no navegador; TV usa o QR Code. Não é um player nativo Media3; requer homologação da WebView, codecs, foco, controle remoto e sessões em aparelhos reais.

## LG webOS e Samsung Tizen
SEVEN_TV_SITE_URL=https://tv.example.test python3 scripts/prepare_tv.py gera lançadores hosted em dist/webos e dist/tizen. O domínio de exemplo é apenas um valor de teste, não um serviço publicado. Sem configuração, não há redirecionamento. LG usa o modelo hosted documentado em https://webostv.developer.lge.com/develop/getting-started/web-app-types. O CI empacota `dist/webos` com `@webos-tools/cli` em um `.ipk` de desenvolvimento; para instalar em TV real, gere o pacote com a origem HTTPS efetiva e use o Developer Mode/`ares-install`. O controle LG fecha o player e a ficha com Voltar, retorna ao Início e sai do aplicativo a partir da tela inicial. Samsung requer permissão de rede e origem externa; aplicações hosted dependem de aprovação do Seller Office conforme https://developer.samsung.com/smarttv/develop/faq/hosted-applications.html?device=htv. A homologação física e a submissão à LG Content Store continuam pendentes. Não há garantia de compatibilidade com todos os modelos.

## Roku
O aplicativo Roku 0.4.0 usa SceneGraph. Quando o servidor oferece login de fornecedor, escolha Principal ou outra fonte anunciada, como Infinity 222. Uma instalação que só oferece ativação por código mantém o fluxo de pareamento.

- A tela Início agrupa os destaques por tipo e inclui Continuar assistindo quando há progresso salvo em MP4.
- Em Séries, use Reproduzir para começar pelo primeiro episódio da primeira temporada. Se a temporada 1 não existir, o aplicativo usa o primeiro episódio disponível. Em Episódios, as setas permitem trocar a temporada. Voltar restaura a página e a seleção da série.
- A busca reúne filmes, canais e séries agrupadas. Favoritos, Minha lista, Infantil e Esportes têm um seletor de tipo de conteúdo.
- O servidor entrega MP4 e HLS autenticados. Se o MP4 falhar antes de iniciar ou passar de 25 segundos, o aplicativo pede uma única tentativa de compatibilidade HLS. A tentativa mantém o identificador original para que o servidor respeite recusas de acesso. O histórico e a retomada pelo tempo salvo funcionam no MP4 direto. A conversão inicia no começo.

### Pacote e testes

Use Node.js 22 ou superior, Python 3 e uma origem HTTPS válida. O domínio abaixo serve somente para testes. O ZIP de desenvolvimento é gerado em `dist/seven-tv-roku.zip`.

```sh
npx --yes brighterscript@0.73.8 --root-dir platforms/roku --create-package false --copy-to-staging false
SEVEN_TV_SITE_URL=https://tv.example.test python3 scripts/prepare_roku.py
unzip -t dist/seven-tv-roku.zip
npm exec --yes --package=brs-node@2.7.3 -- python3 tests/roku/run.py
```

A simulação usa um registro temporário e uma cópia do ZIP com respostas de teste. O pacote de instalação contém o cliente de rede real. Em um Roku com modo de desenvolvedor, instale o ZIP pelo instalador do aparelho. Confirme login, reinício, troca de fonte após sair, controle remoto, reprodução real, avanço do MP4 e encerramento do canal. A validação física e a certificação da loja continuam pendentes.

## Produção
O domínio oficial, fontes licenciadas, configuração Sigma e pagamentos reais ainda estão pendentes. Android móvel apenas; não há iOS.
