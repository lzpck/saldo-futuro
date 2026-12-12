# Design: Cédulas do Real

Mundo visual do Saldo Futuro (modo Operate). Escolhido na rodada de direção; fonte da verdade dos tokens: `src/app/globals.css`.

## Cores
- Papel `#F3F5F0` (fundo), branco `#FFFFFF` (folhas), filete `#CBD3C8`, tinta `#16282B`, tinta secundária `#52636A`.
- Menu: petróleo quase preto `#0E2A2E`; ação principal petróleo `#1F6F78` (texto/links `#17636B`).
- Cédula por tipo de conta: corrente `#2E6BA8`, carteira `#7B5A3C`, cartão `#7E4796`, benefício `#B0620F`, caixinha `#2F7D4F`.
- Vermelho `#B8363D` só para negativo, atraso e ação destrutiva; positivo `#1E7B4B`; aviso âmbar `#B0620F`.

## Tipografia
Hanken Grotesk em tudo, números tabulares. Veredito 28–34px/800; números de saldo 22px/800; corpo 14px/500; rótulos 12px/700 em caixa normal.

## Forma e profundidade
Cantos de 6–10px, filete de 1px em vez de sombra. Sombra só em popover e botão flutuante.

## Assinatura
`.cedula` (globals.css): bloco com a cor do tipo de conta e moldura interna fina, sem textura atrás do texto (o valor tem de ser legível). O guilhochê autoral (`public/guilhoche-claro.svg`) fica no pé do menu e no login; nunca atrás do logo nem dos valores. A linha do gráfico de projeção tem faixa vermelha abaixo de zero.

## Regras
Logo oficial de `logo/` (versão `cor-escuro` sobre petróleo). Sem eyebrow em caixa alta, sem barra lateral em caixas arredondadas, sem cartões aninhados.
