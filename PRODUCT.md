# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Uma única pessoa (o próprio dono do app), que lança tudo à mão e abre o app pelo navegador, no desktop e no celular (só acesso web, sem app nativo). Usa para lançar gastos, conferir faturas e contas em aberto, simular compras e olhar o saldo dos próximos dias. App local (127.0.0.1) protegido por senha criada no primeiro acesso.

## Product Purpose
Entender para onde o dinheiro vai e projetar o saldo ao longo dos dias. Sucesso: abrir o app e saber, em segundos, se o saldo aguenta os próximos dias e o que precisa de ação (fatura vencendo, lançamento em atraso), e decidir uma compra com a Simulação sem gravar nada.

## Positioning
Projeção dia a dia do saldo (Previsto + Recorrências + Parcelas + Faturas de cartão) e o Simulador de compras, que compara jeitos de pagar a mesma coisa nos próximos 6 meses. Os dados são locais (SQLite), sem integração bancária.

## Operating Context
Lançamentos totalmente manuais. Banco em `data/saldo.db`. Vocabulário do domínio em CONTEXT.md (Conta, Lançamento, Previsto/Efetivado, Fatura, Caixinha, Benefício, Projeção de saldo...), decisões em docs/adr/. Interface toda em português do Brasil, valores em R$.

## Capabilities and Constraints
Telas: Resumo (home), Lançamentos, Contas (corrente, carteira, benefício, caixinha, cartão), Cartões/Faturas, Agenda (recorrências, parcelamentos, ocorrências), Simular compras, Categorias, Revisão de gastos, Relatórios (com exportação) e login. Formulários abrem como modal por rota interceptada (`@modal`). Next.js 16 (App Router, versão com mudanças incompatíveis: ler `node_modules/next/dist/docs/`), React 19, Tailwind CSS 4, SQLite. Redesign não muda comportamento, funções nem o vocabulário de CONTEXT.md; os testes e2e (Playwright) e unitários devem continuar passando.

## Brand Commitments
Manter o kit de logo em `logo/` (símbolo S como linha de saldo com ponto final, nome em Plus Jakarta Sans 700/300 convertido em curvas) e suas regras de uso (`logo/diretrizes-de-uso.md`). O resto da identidade (paleta, tipografia do app, forma, layout) está livre para ser redefinido. O menu lateral ainda usa um "S" provisório que deve ser trocado pelo logo oficial.

## Evidence on Hand
Dados reais do próprio usuário em `data/saldo.db` (não versionado). Não há depoimentos, clientes nem métricas, e nada disso deve ser inventado.

## Product Principles
1. Responder primeiro "o saldo aguenta?": o veredito vem antes dos números de apoio.
2. Dinheiro é dado, não decoração: valores legíveis, comparáveis e com sinal e estado (Previsto/Efetivado) sempre claros.
3. Lançar rápido e sem fricção; analisar com calma.
4. Nunca esconder a incerteza: o que é projetado se distingue visivelmente do que já aconteceu.
5. Vocabulário do domínio consistente em todas as telas.

## Accessibility & Inclusion
Sem requisito formal; seguir o piso do skill (contraste, foco visível, alvos de toque, movimento reduzido). Português do Brasil.
