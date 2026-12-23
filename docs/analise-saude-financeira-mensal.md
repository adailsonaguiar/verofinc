# Análise e proposta: saúde financeira mensal

## Resumo executivo

O Vero Finc já registra contas, transações, cartões, faturas, agendamentos e orçamentos. O próximo salto não é adicionar mais gráficos: é responder, com transparência, **“consigo pagar minhas contas nas datas certas e quanto posso gastar sem me enrolar?”**

Recomendação: transformar o painel em uma central de decisões com quatro respostas, nesta ordem:

1. **Situação:** há risco de faltar dinheiro ou conta vencida?
2. **Quando e quanto:** qual é o menor saldo projetado e em que data?
3. **O que fazer:** quais são as duas ou três ações mais relevantes?
4. **Por quê:** quais contas, faturas, receitas e premissas sustentam o cálculo?

O diagnóstico deve ser um **sinal de risco mensal**, não uma nota universal de saúde financeira. Uma pessoa pode estar em dia neste mês e, mesmo assim, não ter reserva ou possuir dívidas não cadastradas. Tampouco deve receber um “está tudo bem” quando faltarem dados importantes.

> Escopo desta análise: leitura estática do repositório e de referências públicas; não houve avaliação com usuários, auditoria de dados reais nem validação visual em execução. As sugestões e os limiares abaixo são hipóteses de produto, não parâmetros clínicos ou aconselhamento financeiro individual.

## 1. O que a aplicação já faz

| Capacidade | Evidência no código | Oportunidade |
|---|---|---|
| Resumo mensal | `frontend/src/pages/DashboardPage.tsx` e `frontend/src/utils/monthlySnapshot.ts`: gastos registrados, receitas recebidas, agendamentos e limite | Acrescentar saldo, calendário e visão de caixa; hoje o status é do **orçamento**, não da saúde financeira. |
| Orçamento geral e por categoria | `backend/src/modules/budgets/budgets.service.ts` e `frontend/src/pages/BudgetsPage.tsx` | Tornar o limite um instrumento de ação, inclusive por categoria, sem confundi-lo com dinheiro disponível. |
| Agendamentos | `backend/src/modules/scheduled-payments/scheduled-payments.service.ts`: entradas/saídas, vencimento e recorrência | Usá-los na projeção por data; identificar atrasos de meses anteriores. A próxima ocorrência recorrente é criada no processamento, portanto não presumir que todas as futuras já existem. |
| Cartão e faturas | `backend/src/modules/invoices/invoices.service.ts`, `frontend/src/pages/CreditCardsPage.tsx` e `frontend/src/utils/invoiceSummary.ts` | Antecipar o impacto da fatura por vencimento e separar compra de pagamento, inclusive parcial. Fatura aberta pode variar. |
| Contas e ajuste de saldo | `frontend/src/pages/AccountsPage.tsx`, `frontend/src/components/AccountBalanceAdjustmentForm.tsx` e `backend/src/entities/account.entity.ts` | Exibir disponibilidade por conta e pedir conferência do saldo. O campo `initialBalance` é descrito no tipo do frontend como saldo atual; não assumir que seja um saldo histórico de abertura. |
| Tendências | `frontend/src/utils/categoryTrends.ts` e `DashboardCategoryTrends` | Fazer comparações proporcionais ao ponto do mês e indicar histórico insuficiente, em vez de transformar ausência de registros em certeza de gasto zero. |
| Importação e registro | `frontend/src/components/CsvImportModal.tsx`, transações e categorias | Reduzir trabalho manual e oferecer conciliação e tratamento de duplicidades antes de confiar nos alertas. |

### Pontos específicos de atenção

- `monthlySnapshot` usa `budget.totalSpent` como “já gastei”. O serviço de orçamento soma despesas registradas independentemente do status, excluindo pagamentos de fatura e estornos. Portanto, o rótulo pode sugerir que tudo foi pago quando parte apenas foi registrada. **Sugestão:** “despesas registradas”, com explicação de competência versus caixa.
- O previsto atual é despesa registrada + agendamentos pendentes. Não inclui faturas por vencimento como saída de caixa e pode contar duas vezes um compromisso lançado também como transação sem vínculo reconhecível. Não tratá-lo como previsão completa.
- O painel busca agendamentos pendentes **do mês selecionado**; pendências vencidas anteriormente não aparecem nesse recorte. Uma visão de risco precisa consultá-las à parte, respeitando escopo e status.
- `categoryTrends` preenche meses sem registros com zero e compara o mês corrente com meses completos. Isso pode distorcer a média ou gerar conclusões prematuras. Zero observado e mês sem cobertura de dados são estados diferentes.
- Existe `DashboardInsights.tsx`, mas ele não é utilizado pela página atual. Ele calcula indicadores com critérios diferentes, incluindo despesas sem filtrar estornos ou status; não reativá-lo como motor de diagnóstico sem revisão e testes.
- `isInvestmentTransaction` identifica investimento pelo nome da categoria “Investimentos”. Isso é frágil a renomeações e não demonstra que o valor é uma reserva líquida. Investimento, transferência e consumo precisam de classificação explícita antes de alimentar conclusões patrimoniais.
- O contexto em `PRODUCT.md` informa que os dados ainda não estão isolados por usuário. As entidades consultadas não exibem proprietário; antes de ampliar uso multiusuário, **auditar e implementar isolamento ponta a ponta**. Não presumir proteção apenas pela autenticação.

## 2. Experiência proposta

### Primeira dobra: responder antes de analisar

```text
SEU MÊS · MAIO
Atenção: pode faltar dinheiro antes do próximo recebimento
Em 18/05, o saldo projetado chega a -R$ 350.
Considere antecipar um recebimento ou reorganizar contas antes dessa data.
[Ver contas que impactam]  [Entenda o cálculo]

Disponível hoje        Menor saldo previsto       Contas a vencer
R$ 2.000              -R$ 350 em 18/05          R$ 3.850
Saldo informado        Inclui receitas previstas  Inclui fatura de R$ 1.200
```

Valores ilustrativos. O detalhe deve mostrar entradas e saídas por data, o saldo inicial, as contas incluídas e as premissas. O menor saldo não é a mesma coisa que o saldo projetado no fim do mês.

Na sequência:

1. **Agora:** vencidos, próximos vencimentos e ação diretamente ligada ao item.
2. **Até o fim do mês:** linha do tempo de saldo diário, com lista acessível como alternativa ao gráfico; separar confirmado de previsto.
3. **Onde ajustar:** até três insights com impacto em reais, comparação justa e acesso às transações.
4. **Planejamento:** limites por categoria, compromissos futuros e reserva, quando conhecidos.

Usar linguagem direta e acolhedora: “Há risco de faltar R$ 350”, nunca “você está ferrado”, “irresponsável” ou uma conclusão baseada apenas em cor. Em telas pequenas, manter primeiro diagnóstico, valor e ação. Usar ícone e texto além da cor, contraste, foco visível e anúncios acessíveis para mudanças relevantes. Não transformar uma estimativa em promessa.

### Estados do diagnóstico

Aplicar precedência, com regras e limites configuráveis após validação:

| Estado | Critério inicial proposto | Mensagem |
|---|---|---|
| **Dados insuficientes** | Saldo de conta relevante não informado/confiável, erro de fonte essencial ou compromissos claramente incompletos | “Ainda não dá para estimar seu mês. Confira o saldo e registre suas contas.” Mostrar fatos confirmados separadamente. |
| **Atenção imediata** | Compromisso vencido e não quitado conhecido **ou** saldo projetado negativo antes de um recebimento/até o horizonte | “Há uma conta vencida” ou “Pode faltar R$ X em DD/MM”. Mostrar os dois motivos se coexistirem. |
| **Atenção** | Saldo mínimo não negativo, mas abaixo de colchão configurado pelo usuário; ou orçamento já excedido/projetado acima do limite | “Seu saldo pode ficar apertado” ou “O orçamento pode ser ultrapassado”. Não presumir que excesso de orçamento é inadimplência. |
| **Sob controle neste período** | Fontes essenciais disponíveis, nenhum vencido conhecido, saldo mínimo não negativo e acima do colchão | “Pelas informações cadastradas, as contas previstas cabem no período.” Não afirmar saúde financeira integral. |

Se houver um risco confirmado, apresentá-lo mesmo com dados incompletos, acompanhado de “análise parcial”; a falta de dados impede o estado tranquilizador, não esconde alertas. Para meses passados, apresentar resultado histórico com dados disponíveis, não projeção a partir do saldo de hoje; para meses futuros sem saldo inicial reconstruível, não inventá-lo.

## 3. Modelo financeiro: duas lentes, não uma soma

### 3.1 Consumo e orçamento

- **Despesas de consumo do mês:** despesas na data da compra/competência adotada pelo produto, inclusive compras no cartão; excluir pagamento de fatura para não repetir a compra.
- **Orçado restante:** limite do mês menos consumo elegível e, se explicitamente configurados, compromissos futuros ainda não contabilizados. Mostrar “sem limite” em vez de zero quando não definido.
- **Estornos:** definir vínculo com transação original e política de competência antes de compensá-los. O comportamento atual os exclui; ignorá-los sistematicamente pode superestimar consumo. Estorno sem vínculo confiável deve ser sinalizado, não compensado por suposição.
- **Aportes e transferências:** não são consumo por definição. Enquanto não houver tipo confiável, apresentar ressalva e não inferir apenas pelo nome da categoria.

### 3.2 Caixa e compromissos

Para o período corrente e cada conta de pagamento:

```text
saldo projetado(dia) = saldo disponível no início da projeção
  + entradas previstas ainda não recebidas até o dia
  - saídas previstas ainda não pagas até o dia
```

O saldo inicial já incorpora movimentos efetivados até seu instante de referência: **não somá-los novamente**. Contas vencidas não pagas entram como pendências imediatas, separadas por data original; pagamentos da fatura entram pelo valor restante e vencimento, e não pela soma novamente das compras. Quando a origem da fatura não estiver definida, mostrar necessidade de alocação por conta; o agregado geral não garante que cada conta tenha saldo suficiente. Caso o pagamento esteja em processamento, evitar incluí-lo como pago e pendente simultaneamente.

Definir claramente a ordem de eventos no mesmo dia. Na ausência de horário confiável, usar cenário conservador, saídas antes de entradas, e explicar a hipótese; permitir ao usuário verificar o detalhe. Não usar limite do cartão como saldo próprio.

**Exemplo verificável:** saldo atual R$ 2.000; conta de R$ 1.150 no dia 10; fatura restante de R$ 1.200 no dia 18; salário previsto de R$ 3.000 no dia 20; aluguel de R$ 1.500 no dia 25. Saldos: R$ 850, **-R$ 350**, R$ 2.650 e R$ 1.150, respectivamente. O mês termina positivo, mas há risco no dia 18. Se a fatura já teve pagamento parcial, considerar somente o valor restante e não repetir o pagamento já incorporado ao saldo atual.

### 3.3 Regras para não produzir segurança falsa

- Nunca somar transação paga e agendamento correspondente: priorizar vínculo `ScheduledPayment.transaction` e status; duplicatas sem vínculo são suspeitas para revisão, não exclusões automáticas.
- Uma transação `unpaid` e um agendamento podem representar a mesma obrigação; sem vínculo, não fazer correspondência silenciosa por descrição e valor. Solicitar conciliação ou apresentar cenário incompleto.
- As faturas abertas são estimativas sujeitas a novas compras; fechadas ou parcialmente pagas exigem respeitar snapshots e `paidAmount`. Validar a fonte canônica do total em cada estado antes de calcular.
- Recorrências: projetar ocorrências faltantes a partir de âncora, intervalo e término, sem persistir duplicatas; tratar cancelamento e processamento. Até existir essa expansão confiável, indicar que períodos posteriores podem estar incompletos.
- Trabalhar em centavos inteiros e converter apenas nas fronteiras existentes. Definir calendário civil e fuso do usuário; testar virada do mês, anos bissextos e vencimento em dia inexistente.
- Receitas futuras são previsões, não dinheiro disponível hoje. Mostrar cenário com e sem recebimentos não confirmados; não deduzir automaticamente que um salário histórico será recebido.
- Dados ausentes, offline ou desatualizados devem trazer horário de atualização, origem e botão de revisão; não convertê-los em zero.

## 4. Insights realmente úteis e acionáveis

Padrão de cada insight: **fato + comparação ou consequência + ação + acesso à evidência**. Ordenar por urgência, valor e proximidade; limitar a três no resumo, agrupar semelhantes e permitir dispensar sem apagar dados.

| Prioridade | Sinal e exemplo | Condições e ação |
|---|---|---|
| P0 | **Conta vencida:** “Internet venceu há 3 dias: R$ 180.” | Status pendente e data anterior a hoje; incluir meses anteriores. Abrir compromisso, confirmar pagamento ou corrigir vencimento. |
| P0 | **Falta antes de receber:** “Pode faltar R$ 350 em 18/05, antes da entrada prevista em 20/05.” | Projeção por data com saldo e fontes suficientes. Mostrar eventos e cenários; sugerir reorganizar vencimento ou reduzir gasto adiável, sem prometer renegociação. |
| P0 | **Fatura compromete caixa:** “Fatura restante de R$ 1.200 vence dia 18; saldo estimado antes dela: R$ 850.” | Valor restante e vencimento conhecidos; mostrar fatura e origem. Não chamar toda fatura aberta de dívida atrasada. |
| P1 | **Limite em risco:** “Com compromissos ainda não lançados, o limite de alimentação pode ser excedido em R$ 120.” | Orçamento definido e compromissos reconciliados; distinguir realizado de previsto. Abrir categoria e editar limite ou despesas. |
| P1 | **Ritmo de gasto:** “Você gastou R$ 300 a mais em alimentação que no mesmo ponto do mês anterior.” | Comparar dias equivalentes, pelo menos um período comparável e valores absolutos; evitar comparar mês parcial com fechado. Abrir lançamentos. |
| P1 | **Margem disponível:** “Após compromissos conhecidos, restam R$ 600 até o fim do mês.” | Informar que é estimativa e explicitar entradas previstas; não rotular como “livre para gastar” se despesas variáveis não estão planejadas. |
| P2 | **Compromissos recorrentes:** “Três pagamentos recorrentes somam R$ 420/mês.” | Séries confirmadas e sem duplicação; mostrar lista. Oferecer revisão, sem presumir que sejam desnecessários. |
| P2 | **Despesas sazonais:** “IPVA de R$ 1.200 em janeiro: reservar R$ 100 por mês durante 12 meses.” | Valor e data fornecidos; dividir pelo número de meses de aporte restantes, sem incluir parcela já reservada. Não inventar datas nem valores. |
| P2 | **Reserva:** “Reserva informada cobre 2 meses de despesas essenciais estimadas.” | Reserva explicitamente declarada como líquida e gastos essenciais classificados; mostrar base e cobertura. Sem dados, pedir cadastro, não afirmar ausência de reserva. |
| P2 | **Dívidas caras:** “Revise as condições desta dívida; compare o CET antes de renegociar.” | Requer dívida e custo informados. Não inferir taxa, rotativo ou prioridade exata apenas do pagamento parcial da fatura. |

Para uma sugestão de economia, trabalhar com cenários: “Se reduzir lazer em R$ 100, a projeção melhora R$ 100”, apenas se o gasto ainda for evitável no horizonte. Não sugerir cortar moradia, alimentação essencial ou saúde automaticamente. Variações percentuais sem base anterior válida devem aparecer como “novo gasto”, nunca infinito. Limiares como R$ 100 e 30% já existem em `categoryTrends`; são filtros técnicos, não evidência de problema financeiro.

### Quanto posso gastar por dia?

Pode ser uma ferramenta complementar, não o indicador principal:

```text
verba variável ainda planejada = limite variável definido
  - gasto variável já registrado
  - compromissos variáveis futuros não duplicados
referência diária = max(0, verba variável ainda planejada) / dias restantes
```

Apresentar somente com limite e classificação confiáveis; informar se hoje está incluído no denominador. O valor **não garante liquidez**: a projeção por data continua soberana. Não dividir o saldo atual por dias restantes, pois isso ignora vencimentos e receitas incertas.

## 5. Indicadores e práticas consolidadas

| Prática | Aplicação recomendada | Cuidado |
|---|---|---|
| Calendário de contas e orçamento de fluxo de caixa | Saldo por dia, vencimentos e receitas por data | Um resultado mensal positivo pode esconder falta de caixa no meio do mês. |
| Orçamento por categoria e revisão periódica | Limites ajustáveis, realizado versus planejado e revisão semanal | O limite não é saldo bancário e deve respeitar gastos registrados sem duplicidade. |
| Classificação de gastos fixos, variáveis e sazonais | Prever compromissos e identificar alternativas de ajuste | Fixo não significa essencial; pedir classificação explícita e permitir correção. |
| Reserva para emergências | Meta e cobertura com base em gastos essenciais e reserva líquida informada | Não inferir liquidez de todas as contas ou investimentos. Meta em meses é personalizada, não garantia. |
| Priorização de dívidas pelo custo | Listar obrigações, atrasos, CET e oferecer revisão | Exige dados próprios da dívida. Não diagnosticar endividamento total apenas com cartão e transações disponíveis. |
| Regra 50/30/20 | Modelo opcional de conversa sobre necessidades, desejos e poupança | É heurística, não lei ou pontuação universal; renda instável e custo de vida tornam percentuais inadequados para muitas pessoas. Exige categorias revisadas. |

## 6. Dados, arquitetura e privacidade

**Reaproveitar:** contas `checking`, saldo atual e ajuste; transações com data, status, categoria, conta, flags e fatura; agendamentos com vencimento, recorrência e vínculo de pagamento; faturas com período, vencimento, total, valor pago e estado; limites mensais existentes.

**Precisam ser definidos ou adicionados gradualmente:**

- instante e confirmação de conciliação de saldo, cobertura das contas e atualização dos dados;
- classificação explícita de consumo, transferência, aporte e estorno vinculado; vínculo entre obrigação e transação quando forem a mesma operação;
- data e confiabilidade de receitas previstas, conta de origem para pagamento de fatura e tratamento de recorrências futuras;
- classificação opcional de essencial, fixo e variável; reserva líquida declarada e objetivo;
- em fase posterior, cadastro de dívida, saldo devedor, parcela e CET, quando fornecidos; não estimar valores faltantes.

Preferir serviço de domínio no backend para cálculo canônico, com funções puras para projeção e regras de insight; contratos tipados devem retornar período, valores em centavos, estado de completude, eventos que sustentam cada resultado e premissas. O frontend compõe apresentação e navegação sem duplicar regra financeira. Evitar carregar histórico integral ou efetuar consultas por item: buscar por usuário, período e tipos relevantes; definir estratégia de paginação/agregação conforme volume medido.

Antes de qualquer endpoint agregado, verificar e garantir isolamento por usuário em contas, transações, faturas, agendamentos e orçamentos, inclusive nos vínculos e mutações. Manter autenticação, validação, limitação de requisições e mensagens sem dados sensíveis. Não enviar extratos a serviços externos ou modelos de IA para gerar insights; regras determinísticas são suficientes para o MVP. Se um recurso externo for considerado futuramente, exigir decisão específica sobre consentimento, minimização, retenção e LGPD.

## 7. Plano incremental

| Fase | Entrega | Dependências e aceite |
|---|---|---|
| **0 — Confiança** | Auditar isolamento; definir semântica de saldo, estorno, cartão, duplicidade, fuso e cobertura; corrigir rótulo de gasto registrado | Casos de teste reproduzíveis e contratos revisados. Sem dados suficientes, não mostrar diagnóstico positivo. |
| **1 — Risco de caixa** | Saldos conferidos, vencidos, próximos vencimentos, faturas restantes e linha do tempo; estado e justificativa | Exemplo da seção 3 detecta -R$ 350 em 18/05; a fatura é contada uma vez; erros parciais ficam explícitos. |
| **2 — Orientação mensal** | Insight de limite, comparação por categoria em períodos equivalentes, revisão semanal e navegação para evidências | Sem alertas de variação quando histórico não permite comparação; ações direcionam ao item correto. |
| **3 — Planejamento** | Recorrências projetadas, sazonais, reserva declarada e cenários com/sem receitas | Ocorrências não são duplicadas; cobertura e hipóteses visíveis. |
| **4 — Dívidas e evolução** | Cadastro opcional de dívidas/CET, objetivos e indicadores longitudinais | Nenhum custo ou saldo devedor é inventado; revisão com usuários antes de automatizar recomendações. |

### Testes e critérios transversais

- Unitários de domínio com relógio controlado: saldo negativo intermediário com final positivo; salário posterior ao vencimento; empate no mesmo dia; conta vencida no mês anterior; múltiplas contas e origem de fatura não definida.
- Cartões: compra em mês diferente do vencimento, fatura aberta/fechada, pagamento parcial ou total, estorno vinculado e transação duplicada; saldo já atualizado não pode receber o pagamento de novo.
- Agendamentos: vínculo com transação, cancelado/processando, recorrência mensal no dia 31, expansão sem duplicação e ausência de próxima ocorrência persistida.
- Dados insuficientes, conta sem saldo confiável, saldo negativo, renda zero ou variável, mês sem registros versus zero real, valores em centavos, arredondamento, fuso e viradas.
- Segurança: dois usuários com dados semelhantes não acessam nem influenciam agregados um do outro; erros e logs não revelam dados pessoais.
- Interface: carregamento, vazio, erro por fonte, offline/desatualizado; navegação por teclado, leitor de tela, texto além da cor e responsividade. Testar evidência e ações observáveis.
- Validação de produto: sessões com pessoas de perfis e rendas variados, tarefas “identifique quando falta dinheiro” e “explique o cálculo”; medir compreensão e falsos alertas antes de ajustar limiares.

## 8. Como medir se resolveu

- **Compreensão:** proporção de participantes que identifica corretamente risco, data e motivo em cenário controlado; registrar também interpretações erradas.
- **Confiabilidade:** taxa de projeções conciliadas com saldo e eventos registrados; investigar discrepâncias e alertas falsos por causa, sem presumir que todo dado ausente seja erro do usuário.
- **Ação:** proporção de insights abertos que levam à revisão de um compromisso, categoria ou saldo; não confundir clique com melhora financeira.
- **Adoção saudável:** usuários que revisam o mês e confirmam saldos regularmente; acompanhamento apenas com consentimento e coleta mínima.
- **Efeito no tempo:** mudança em vencidos conhecidos e diferença entre previsão e realizado, com ressalva de dados incompletos e sem atribuir causalidade automaticamente.

Não definir metas numéricas de sucesso antes de estabelecer uma linha de base.

## 9. Referências

- Banco Central, [Orçamento pessoal ou familiar — Caderno de Educação Financeira](https://www.bcb.gov.br/content/cidadaniafinanceira/documentos_cidadania/Cuidando_do_seu_dinheiro_Gestao_de_Financas_Pessoais/v4_modulo_2_caderno_educacao_financeira_430206_2026.pdf): planejamento, registro, agrupamento, avaliação e despesas sazonais.
- Banco Central, [Uso do crédito e administração das dívidas](https://www.bcb.gov.br/content/cidadaniafinanceira/documentos_cidadania/Cuidando_do_seu_dinheiro_Gestao_de_Financas_Pessoais/v4_modulo_3_caderno_educacao_financeira_430206_2026.pdf): compromissos futuros, endividamento e reserva.
- Banco Central, [Saindo do sufoco](https://www.bcb.gov.br/cidadaniafinanceira/saindo-sufoco): organização de despesas, priorização de dívidas e atenção ao CET.
- CFPB, [Creating a cash flow budget](https://files.consumerfinance.gov/f/documents/cfpb_your-money-your-goals_cash_flow_budget_tool_2018-11_ADA.pdf): importância das datas de entradas e saídas para o planejamento semanal.
- CFPB, [An essential guide to building an emergency fund](https://www.consumerfinance.gov/an-essential-guide-to-building-an-emergency-fund): reserva dedicada para imprevistos e definição de valor conforme contexto.

As fontes fundamentam as práticas gerais; não validam os textos, algoritmos, limiares ou prioridades propostos para este produto.
