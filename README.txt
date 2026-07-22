REGULA CRAN — DEMONSTRAÇÃO OFFLINE
Versão: 1.0.0-demo

OBJETIVO
Esta é uma demonstração funcional, feita em HTML, CSS e JavaScript, do futuro Sistema de Regulação de Serviços do CRAN.
Os dados são fictícios e ficam armazenados somente no navegador por meio do IndexedDB.

IMPORTANTE
- Não use dados reais de pacientes.
- Esta versão não possui autenticação real, Firebase, servidor, criptografia própria, regras LGPD de produção ou backup em nuvem.
- Ao limpar os dados do navegador, os dados locais poderão ser apagados.
- Cada navegador e cada computador terá sua própria base independente.

COMO ABRIR
Opção recomendada:
1. Extraia todos os arquivos na mesma pasta.
2. Abra um terminal nessa pasta.
3. Execute: python -m http.server 8080
4. Acesse no navegador: http://localhost:8080

Também é possível publicar os arquivos no GitHub Pages ou Firebase Hosting para demonstração.

PERFIS DA DEMONSTRAÇÃO
- Médico solicitante: cria e acompanha solicitações.
- Regulador: analisa, classifica, aprova, devolve para complementação ou nega.
- Recepção: consulta filas e cria grades em pacotes de sessões.
- Profissional do CRAN: registra presença, falta, bloqueio e desfecho.
- Administrador / Auditor: visualiza todos os módulos, relatórios, auditoria, exportação e restauração.

REGRAS IMPLEMENTADAS
- Urgência clínica: 100, 60 ou 20 pontos.
- Janela terapêutica: 100, 50 ou 20 pontos.
- Modificador legal: até 50 ou 30 pontos.
- Tempo de espera: +1 ponto por dia, calculado dinamicamente.
- Classificação sugerida P0, P1, P2 ou P3.
- Confirmação da classificação pelo regulador.
- Documentos obrigatórios no pedido.
- Fila automática por prioridade, score e antiguidade.
- Grade em pacote de sessões.
- Desfecho obrigatório: alta, renovação ou desligamento.
- Bloqueio provisório após duas faltas consecutivas sem justificativa.
- Auditoria das ações.
- Exportação e importação dos dados em JSON.

ARQUIVOS
- index.html: estrutura da interface.
- styles.css: visual responsivo para celular e computador.
- app.js: regras, banco IndexedDB e funções do sistema.
- iniciar-demo.bat: inicia um servidor local no Windows e abre o sistema.
- manifest.webmanifest: instalação como PWA.
- sw.js: funcionamento offline e cache.
- icon-192.png e icon-512.png: ícones do aplicativo.

BANCO LOCAL
O sistema usa IndexedDB. Para restaurar os dados iniciais, entre como Administrador / Auditor e abra "Dados da demonstração".

PRÓXIMA FASE DE PRODUÇÃO
A versão real deverá substituir o banco local por Firebase Authentication, Firestore e Storage, com regras por perfil, trilha de auditoria protegida, anexos privados, validação clínica, backup e protocolo institucional aprovado.
