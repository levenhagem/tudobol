# Cortalizando e Memes

Use esta ramificação como projeto independente. As páginas /cortalizando/ e /memes/ compartilham a interface e têm perfis locais separados. Troque a inicial pelo avatar da página em Template.

## Uso local

Na pasta extraída execute `python -m http.server 8022` e abra http://localhost:8022/ no Chrome ou Edge atualizado. A edição e a exportação funcionam localmente. As rotas /api exigem hospedagem com suporte às funções Node da Vercel.

## Tudio

Extraia Tudio.zip em uma pasta vazia. O manifest.json fica na raiz. Em chrome://extensions ative o modo do desenvolvedor, clique em Carregar sem compactação e selecione a pasta que contém manifest.json. Também pode usar diretamente a pasta tudio do projeto.

Abra uma publicação, selecione o texto desejado e clique na extensão. Confira a legenda, o endereço do site e o destino. Escolha uma mídia visível com URL HTTPS direta ou arquivos locais. Envie e permita acesso ao domínio de destino. Use somente um editor de confiança. O endereço padrão é https://cortalizando-memes.vercel.app. Por padrão, a extensão reutiliza a última aba do destino, substitui a mídia e libera os vídeos em camadas. Desmarque a opção para manter uma edição aberta. Vídeos de streaming ou protegidos podem exigir o arquivo local.

## MP4

O editor usa WebCodecs e Mediabunny para compor cada quadro em velocidade normal sem sobreposição de outro vídeo. A saída segue o formato escolhido no editor. O alvo de vídeo H.264 é 32 Mb/s. Em volume original, pacotes AAC são reaproveitados. Cortes de áudio têm precisão de pacote nesse modo. Outros codecs ou volumes podem exigir recodificação. Se o navegador não suportar a configuração, houver vídeo sobreposto ou mudança de velocidade, a captura ocorre em tempo real, até 60 fps. Mantenha a aba ativa. Vídeos longos podem consumir bastante memória.

## Formatos e Buffer

Os formatos disponíveis são 1080 × 1080, 1080 × 1920 e 1920 × 1080. Os controles Cabeçalho e Modo escuro valem para a prévia e a exportação e ficam salvos por editor.

O servidor usa SESSION_SECRET (32 bytes aleatórios em hexadecimal), BUFFER_ORG, MEMES_INSTAGRAM e CORTALIZANDO_TIKTOK. Abra Buffer no editor e conecte uma chave criada nas configurações de API do Buffer com acesso a canais, mídias e publicações. A sessão em cookie HttpOnly criptografado expira em 24 horas. Use Sair do Buffer para encerrá-la antecipadamente.
