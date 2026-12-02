# Estúdio de Stories

App web (um arquivo HTML, sem instalação) para montar sequências de stories do Instagram a partir de modelos com camadas e gerar as imagens em 1080x1920 PNG para cada influencer.

## Como usar

Abra `index.html` por um endereço https (por exemplo, Netlify). No iPhone, abra no Safari e use Compartilhar → "Adicionar à Tela de Início".

- **Criar:** sequência (vários stories em ordem) ou story único, com prints, textos, enquetes, quadros de foto e lugar do link.
- **Biblioteca:** sequências, stories e imagens soltas, organizados em pastas. Cada item pode ser movido, renomeado, duplicado, baixado ou excluído. Uma imagem vira story novo com um toque, e o botão Imagem do editor usa as imagens da biblioteca.
- **Gerar:** escolha o projeto, o nome da influencer (preenche `{nome}`), o link (`{link}`) e a foto de cada story. Gera PNG em 1080×1920.
- **Prontos:** o que foi gerado ou baixado fica guardado no aparelho para baixar de novo.
- **Banco de dados geral (nuvem):** projetos, pastas e imagens da biblioteca vão sozinhos para o Netlify Blobs (função `netlify/functions/equipe.mjs`, rota `/api/equipe`) e aparecem para todo mundo que abre o site; excluir exclui para todos. Precisa do site ligado ao GitHub no Netlify (a função não sobe por arrastar a pasta); sem a nuvem, o app salva só no aparelho. Senha opcional: crie a variável de ambiente `TEAM_KEY` no Netlify para exigir senha ao salvar ou excluir.
- **Arquivos:** em Biblioteca → Backup e arquivos dá para exportar/importar tudo em `.json` e abrir um projeto recebido como arquivo.

## Integração

O app expõe `window.GeradorStories` (`listarModelos`, `abrirGerar`, `gerar`, `listarHistorico`, `onExport`) para ser ligado a outro sistema.

`jszip.min.js` é o JSZip 3.10.1 (licença MIT), usado para gerar o .zip.
