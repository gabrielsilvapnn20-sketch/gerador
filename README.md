# Gerador de Stories

App web (um arquivo HTML, sem instalação) para montar sequências de stories do Instagram a partir de modelos com camadas e gerar as imagens em 1080x1920 PNG para cada influencer.

## Como usar

Abra `index.html` por um endereço https (por exemplo, GitHub Pages). No iPhone, abra no Safari e use Compartilhar → "Adicionar à Tela de Início".

- **Modelos:** crie sequências com fundo de foto ou imagem pronta, camadas de texto e imagem, referência semitransparente, áreas seguras e lugar do adesivo de link.
- **Gerar:** escolha o modelo, informe o nome (preenche `{nome}`), o link (`{link}`) e a foto. Ajuste cada story, prepare e compartilhe ou baixe (.zip).
- **Histórico:** registra o que foi gerado, para quem e quando.
- **Banco de dados geral (nuvem):** todo modelo salvo vai sozinho para o Netlify Blobs (função `netlify/functions/equipe.mjs`, rota `/api/equipe`) e aparece para todo mundo que abre o site; excluir exclui para todos. Precisa do site ligado ao GitHub no Netlify (a função não sobe por arrastar a pasta); sem a nuvem, o app salva só no aparelho. Senha opcional: crie a variável de ambiente `TEAM_KEY` no Netlify para exigir senha ao salvar ou excluir.
- **Enviar um modelo para alguém de fora:** o botão **↗ Enviar** gera um arquivo `.json` do modelo; quem recebe abre em **Recebi um modelo**.
- **Backup:** exporte/importe os modelos em `.json`. Os dados ficam no navegador (IndexedDB) de cada aparelho.

## Integração

O app expõe `window.GeradorStories` (`listarModelos`, `abrirGerar`, `gerar`, `listarHistorico`, `onExport`) para ser ligado a outro sistema.

`jszip.min.js` é o JSZip 3.10.1 (licença MIT), usado para gerar o .zip.
