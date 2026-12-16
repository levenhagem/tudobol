# Cortalizando e Memes

Use esta ramificação como projeto independente. As páginas /cortalizando/ e /memes/ compartilham a interface e têm perfis locais separados. Troque a inicial pelo avatar da página em Template.

## Uso local

Na pasta extraída execute `python -m http.server 8022` e abra http://localhost:8022/ no Chrome ou Edge atualizado. A edição e a exportação funcionam localmente. As rotas /api exigem hospedagem com suporte às funções Node da Vercel.

## Tudio

Extraia Tudio.zip em uma pasta vazia. O manifest.json fica na raiz. Em chrome://extensions ative o modo do desenvolvedor, clique em Carregar sem compactação e selecione a pasta que contém manifest.json. Também pode usar diretamente a pasta tudio do projeto.

Abra uma publicação, selecione o texto desejado e clique na extensão. Confira a legenda, o endereço do site e o destino. Escolha uma mídia visível com URL HTTPS direta ou arquivos locais. Envie e permita acesso ao domínio de destino e, se necessário, ao da mídia. Use somente um editor de confiança. Entre na Vercel antes do primeiro envio. Por padrão, a extensão reutiliza a última aba do destino, substitui a mídia e libera os vídeos em camadas. Desmarque a opção para manter uma edição aberta. Vídeos de streaming ou protegidos podem exigir o arquivo local.

## MP4

O editor usa WebCodecs e Mediabunny para compor cada quadro em velocidade normal sem sobreposição de outro vídeo. A saída segue o formato escolhido no editor. O alvo de vídeo H.264 é 32 Mb/s. Em volume original, pacotes AAC são reaproveitados. Cortes de áudio têm precisão de pacote nesse modo. Outros codecs ou volumes podem exigir recodificação. Se o navegador não suportar a configuração, houver vídeo sobreposto ou mudança de velocidade, a captura ocorre em tempo real, até 60 fps. Mantenha a aba ativa. Vídeos longos podem consumir bastante memória.

## Servidor opcional

Na Vercel configure EDITOR_USER (padrão editor), EDITOR_PASSWORD, BUFFER_API_KEY, BUFFER_ORG e os IDs de canal CORTALIZANDO_TIKTOK, CORTALIZANDO_INSTAGRAM, MEMES_TIKTOK e MEMES_INSTAGRAM. Use HTTPS. Informe a origem publicada no campo de endereço da Tudio.
