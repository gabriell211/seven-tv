# Plataformas
Seven TV possui backend de autenticação, catálogo, perfis, favoritos, reprodução MP4 e HLS local autorizada e integração preliminar Sigma/InfinitePay. A demonstração antiga não representa uma biblioteca comercial.

## Android / Android TV / Google TV / Fire TV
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
