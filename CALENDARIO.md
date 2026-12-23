# Calendário da dívida

`calendario.html` lê `data/calendar.json`, sem consultar ou modificar os motores financeiros. A navegação comum usa `navigation.css` e a logo transparente `axs-logo-header.png`. A marca antiga `logo.png`, usada pelo assistente, continua preservada.

Para atualizar a agenda a partir dos cálculos já publicados: `python build_calendar.py`. O build normal de `servidor_dashboard.py` também exporta a agenda e espelha os arquivos em `docs/`.

A exportação lê os 17 instrumentos do cadastro de operações ativas. Cada série é lida uma vez; linhas consolidadas não são somadas novamente. Pagamentos e incorporações são distintos, e incorporações não entram no total de caixa. AMEX integra a amortização, com separação no detalhe. Vencimento identifica a última amortização que zera o saldo no fluxo. Valores por instrumento são apresentados em centavos e os totais somam esses centavos. A origem de cada instrumento é registrada com SHA-256.

As datas vêm do cronograma publicado e não são ajustadas por esta camada. Há notas nos detalhes quando uma data está no fim de semana ou quando o instrumento possui pendência documentada. Eventos passados não são classificados como pagos. Eventos posteriores à data-base local são projeções; a agenda não confirma a liquidação de nenhum pagamento.

A primeira abertura seleciona o próximo compromisso disponível. O botão Hoje retorna à data de Brasília. A página permite mudar mês/ano, filtrar empresa e tipo, clicar em dias, navegar com setas do teclado e abrir os detalhes à direita (abaixo no celular). O arquivo `.ics` exporta apenas os eventos do mês e dos filtros selecionados, como eventos de dia inteiro, sem deslocamento por fuso e sem bloquear disponibilidade.

### Recomposições na agenda

Por orientação do Financeiro, os aportes de `data/recomposition.json` são exibidos no dia 12 da competência, como referência de planejamento. Não se trata de agendamento bancário. A junção é feita em leitura pela função `CalendarCore.withRecompositions`, sem alterar `data/calendar.json`, as parcelas do planejamento ou qualquer motor de dívida. As gerações das duas fontes devem coincidir; em falha da recomposição, os PMTs continuam disponíveis com aviso explícito, e o filtro de aportes fica desabilitado.

Recomposições têm identificação amarela, filtro próprio e total monetário separado. O evento carrega o valor de aporte já calculado, a parcela de 1/6, a competência, a PMT alvo, o acumulado programado e a natureza. Seu campo de pagamento da dívida é zero. Tanto no mês como no dia e nos próximos compromissos, aportes não são somados aos PMTs. A AXS 10 continua fora do rateio. O link para a recomposição abre a mesma competência e instrumento. A exportação iCalendar inclui os aportes com identificação e UID próprios, preservando os eventos originais.

### Linha do tempo e Excel

A linha do tempo usa os filtros de empresa e tipo do calendário. O período começa em janeiro de 2026 e vai até o último mês dos cronogramas publicados ou o mês atual, o que for mais tarde. As cores são verde para PMT, amarelo para recomposição, roxo para incorporação, rosa para waiver e azul para vencimento. A emissão e a série ficam fixas durante a rolagem horizontal.

O Excel exporta o período completo com os filtros aplicados e destaca o mês selecionado em verde. A aba Mensal repete os meses no cabeçalho de cada emissão e soma os valores por tipo, situação e competência. A aba Eventos mantém as datas, valores, referências e observações individuais. O vencimento com pagamento tem linha própria na matriz.

Cada bloco da aba Mensal inclui os saldos previstos dos fundos Estático e Dinâmico no último dia do mês, de acordo com as regras da aba Obrigações. A projeção usa o cronograma publicado e a composição acumulada do ciclo da próxima PMT. O cálculo começa na data-base e deixa em branco as competências sem projeção aplicável. A AXS 06 mostra a parcela de cada emissão no fundo compartilhado e a AXS 10 apresenta a parcela de AXS412 no Estático.

Waivers são incluídos quando um item de `checks` de `data/obrigacoes.json` possui `calendarEvent` com data ISO da deliberação, código do instrumento e situação. A descrição e a referência vêm do mesmo item. A dispensa da AXS 02 registrada na AGD de 09/11/2026 aparece na debênture AXSD11 com a condição de anuência dos titulares do CRI. O calendário não infere waivers de cláusulas genéricas ou de lacunas no cronograma.

No retrato inicial de novembro/2026 são 8 eventos: 2 recomposições em 12/11 (R$ 2.745.963,61), 5 PMTs e 1 incorporação em 16/11. Os PMTs permanecem em R$ 5.888.981,02 e as incorporações em R$ 10.292.114,32. Os testes também cobrem PMT e aporte no mesmo dia, junção repetida sem duplicação e fontes com gerações incompatíveis.

Verificação: `python -m unittest test_calendar.py` e `node test_calendar.js`. No retrato de 30/10/2026, a agenda contém 1.151 eventos (1.100 PMTs, 34 incorporações e 17 vencimentos). Em 16/11/2026 são 6 eventos e R$ 5.888.981,02 em caixa, separados de R$ 10.292.114,32 de incorporação. A AMEX da AXS 02 em 15/10/2026 preserva o total confirmado de R$ 5 milhões.

## Registro da logo

Ferramenta: habilidade imagegen, modo embutido, edição com fundo transparente. Origem: logo AXS ENERGIA enviada pelo usuário. Saída selecionada: `axs-logo-header.png` (alpha real). A apresentação no cabeçalho usa filtro CSS para tornar as letras legíveis no fundo escuro, preservando a distinção do verde.

Prompt final utilizado:

> Extract the exact flat AXS ENERGIA logo from this image. This is a precise corporate logo cutout, not a redesign. Remove the white background COMPLETELY to genuine transparent alpha. Keep all original black strokes and lettering BLACK; keep the green mark exactly green. Maintain the exact typography and symbol, including AXS and ENERGIA beneath. Clean sharp smooth edges, flat solid opaque fills. Absolutely no texture, no speckles, no distress, no extra pixels outside the logo shapes, no shadow, no border, no mockup. The outside of the logo and all holes inside letters must be 100% transparent. Only the original logo shapes should have any opacity. Use a tightly framed horizontal transparent PNG.
