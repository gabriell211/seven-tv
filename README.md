# Seven TV

Primeira versão demonstrativa da interface. Android celular/tablet, Android TV/Google TV, Fire TV, LG webOS, Samsung Tizen e Roku são os alvos. Não há iOS.

## Executar
`node --test tests/*.test.cjs`
`python3 -m http.server 8080 --directory apps/web`

Abra http://localhost:8080. Use as setas e Enter para navegar; Escape para voltar. A interface usa HTML, CSS e JavaScript sem dependências para facilitar a portabilidade para TVs.

O catálogo é fictício; somente o vídeo de demonstração CC0 da MDN possui reprodução. Não há canais comerciais ativos. Favoritos são locais, sem conta ou sincronização.

## Distribuição
`python3 scripts/prepare_tv.py` prepara diretórios LG e Samsung em dist/. Os SDKs, certificados, validação física e publicação ainda são necessários. Android e Roku têm implementação inicial pendente de homologação; consulte docs/platforms.md.

## Sigma
Nenhuma chamada à API de revenda foi implementada. É necessária documentação oficial e confirmação do framework e fluxos. O token será exclusivamente servidor, por variável SIGMA_API_TOKEN.
