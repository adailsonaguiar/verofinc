# Plano: ajuste pontual do saldo de contas

### 1. Contexto e Impacto Arquitetural

Permitir substituir o saldo atual de uma conta corrente no backend e na tela Contas.
Decisão confirmada: correção direta, sem movimentação no extrato e sem saldo negativo.
Preservar contratos existentes e não alterar cartões, faturas ou relatórios de receitas/despesas.

**Bases inspecionadas**
- `backend/src/entities/account.entity.ts`
- `backend/src/repositories/account.repository.ts` e `account.repository.spec.ts`
- `backend/src/modules/accounts/account.service.ts` e `account.service.spec.ts`
- `backend/src/modules/accounts/accounts.controller.ts` e `accounts.controller.spec.ts`
- `backend/src/modules/scheduled-payments/dto/pay-scheduled-payment.dto.ts`
- `backend/src/modules/transactions/transactions.service.ts` (referências de atualização do saldo)
- `backend/src/main.ts`, `backend/src/app.module.ts`, `backend/src/modules/auth/jwt-auth.guard.ts`
- `backend/package.json`, `backend/vitest.config.ts`
- `frontend/src/types/index.ts`, `frontend/src/services/accountService.ts`
- `frontend/src/services/accountService.d.ts`, `frontend/src/services/api.ts`
- `frontend/src/lib/queryKeys.ts`, `frontend/src/pages/AccountsPage.tsx`
- `frontend/src/components/ScheduledPaymentModal.tsx`, `frontend/src/index.css`
- `frontend/package.json`, `PRODUCT.md`

**Impactos e riscos**
- Apesar do nome, `initialBalance` é o saldo corrente mutável, persistido e retornado em centavos. Não renomear nem criar outro saldo.
- O PATCH genérico já aceita `initialBalance` em reais. Preservá-lo por compatibilidade; o novo fluxo usa rota dedicada.
- O ajuste não terá lançamento nem trilha histórica própria. Sparklines reconstruídas retroativamente a partir do saldo atual mudarão de patamar; isso deve ser informado no formulário.
- Evitar sobrescrever movimentações concorrentes: comparar o saldo que o formulário exibiu antes de gravar e tornar atômicos os incrementos internos.
- A proteção concorrente nova não corrige escritas de saldo por clientes antigos no PATCH genérico; sua descontinuação exige escopo separado.
- O produto é efetivamente monousuário: entidade/repositório não têm proprietário. Preservar o guard JWT global, sem alegar isolamento por usuário. Uso multiusuário requer projeto específico de ownership e migração.
- Sem migração, dependência nova ou alteração de índices. Não editar declarações possivelmente geradas, como `accountService.d.ts`, nem regenerar artefatos.
- O CSS atual usa superfícies escuras; reaproveitar classes/tokens existentes, sem redesenho.

### 2. Contratos e Tipos (Fonte da Verdade)

Contratos novos, não implementações:

```ts
// Corpo HTTP e tipo compartilhado no frontend; valores em REAIS.
interface AdjustAccountBalanceDto {
  balance: number;
  expectedBalance: number;
}

// Assinaturas de negócio/persistência.
adjustBalance(id: string, data: AdjustAccountBalanceDto): Promise<Account>;
setBalanceIfUnchanged(
  id: string,
  expectedCents: number,
  balanceCents: number
): Promise<Account | null>;
incrementBalance(id: string, amountCents: number): Promise<Account | null>;

// Componente novo; Account é o tipo já existente no frontend.
interface AccountBalanceAdjustmentFormProps {
  account: Account;
  pending: boolean;
  error: string | null;
  onSubmit: (data: AdjustAccountBalanceDto) => Promise<void>;
  onCancel: () => void;
}
```

**HTTP:** `PATCH /accounts/:id/balance`, autenticado pelo guard global existente.
- Exemplo: `{ "balance": 1234.56, "expectedBalance": 1000 }`.
- `200`: objeto Account atualizado, mantendo `initialBalance` em centavos; exemplo: `123456`.
- `400`: ID que não seja hexadecimal de 24 caracteres; campos ausentes, null, strings, booleanos, negativos, infinitos, mais de duas casas ou campos extras; conta que não seja `checking` ou esteja explicitamente inativa.
- `404`: conta inexistente, inclusive removida durante a operação.
- `409`: saldo/tipo/atividade mudou desde a leitura e a gravação condicional não correspondeu.
- `401`: sessão ausente/inválida, conforme guard existente.
- Ambos os valores devem produzir inteiros seguros em centavos. Usar `IsNumber` com `maxDecimalPlaces: 2`, `Min(0)` e verificação adicional de `Number.isSafeInteger(Math.round(valor * 100))`. Não transformar strings em números implicitamente.
- Converter reais para centavos exatamente uma vez no service, com arredondamento; valores inválidos não são arredondados silenciosamente para serem aceitos.
- Mesmo saldo é aceito, mas ainda passa pela condição atômica; nenhuma movimentação é criada.
- `expectedBalance` representa o saldo exibido quando o usuário abriu o formulário, não o saldo de um refetch silencioso.
- Campo legado ausente de saldo equivale a zero; gravação condicional deve também corresponder a campo ausente quando o esperado for zero.

### 3. Checklist de Execução Granular

- [ ] **Passo 1: Criar DTO explícito do ajuste de saldo**
  - **Arquivo:** `backend/src/modules/accounts/dto/adjust-account-balance.dto.ts` (Criar)
  - **Referência de padrão:** `backend/src/modules/scheduled-payments/dto/pay-scheduled-payment.dto.ts`
  - **Especificação:** Exportar classe `AdjustAccountBalanceDto` com `balance` e `expectedBalance`, ambos obrigatórios, numéricos, finitos, não negativos e com até duas casas. Usar class-validator já instalado, sem coerção de strings. O ValidationPipe global rejeita propriedades extras.
  - **Critério de aceite:** `cd backend && npm run build`; validar zero e rejeitar entradas inválidas no passo 10.

- [ ] **Passo 2: Adicionar operações atômicas de saldo ao repositório**
  - **Arquivo:** `backend/src/repositories/account.repository.ts` (Modificar)
  - **Referência de padrão:** `backend/src/repositories/account.repository.ts`
  - **Especificação:** Adicionar `setBalanceIfUnchanged` e `incrementBalance` com as assinaturas acima e `findOneAndUpdate`, retornando documento atualizado ou null. No primeiro, filtrar ID, saldo esperado, `type: checking` e `active` diferente de false; usar somente `$set` de initialBalance. Para esperado zero, aceitar zero ou campo ausente. No segundo, usar `$inc`, condicionando saldo resultante ao intervalo de inteiro seguro não negativo; suportar campo ausente como zero. Não filtrar tipo/atividade no incremento, preservando os consumidores internos atuais. Ativar `new: true` e `runValidators: true`; não fazer upsert. Não modificar `update`.
  - **Critério de aceite:** Build do backend passa; nenhuma leitura seguida de escrita incondicional nesses métodos.

- [ ] **Passo 3: Implementar ajuste e eliminar escrita obsoleta no incremento interno**
  - **Arquivo:** `backend/src/modules/accounts/account.service.ts` (Modificar)
  - **Referência de padrão:** `backend/src/modules/accounts/account.service.ts`
  - **Especificação:** Adicionar `adjustBalance`; validar ID antes do banco e valores defensivamente, converter para centavos, buscar conta, rejeitar cartão/inativa e chamar `setBalanceIfUnchanged`. Em null, consultar existência novamente: 404 se removida, senão 409 com mensagem segura. Não chamar transações, categorias ou faturas. Alterar `updateAccountBalance` para chamar `incrementBalance`, sem persistir saldo calculado a partir de leitura anterior. Preservar retorno void, 404 e erro de fundos insuficientes já esperado pelos testes; distinguir overflow/entrada não inteira como 400. Preservar `create`, `update` e pagamento de faturas.
  - **Critério de aceite:** Build passa; uma movimentação após um ajuste incrementa o novo saldo em vez de sobrescrevê-lo com um valor antigo. Testes de saldo existentes podem exigir adaptação dos mocks no passo 11, sem mudança das regras observáveis.

- [ ] **Passo 4: Expor PATCH específico do saldo**
  - **Arquivo:** `backend/src/modules/accounts/accounts.controller.ts` (Modificar)
  - **Referência de padrão:** `backend/src/modules/accounts/accounts.controller.ts`
  - **Especificação:** Adicionar `@Patch(':id/balance')`, método `adjustBalance(id, body: AdjustAccountBalanceDto)` e delegação direta ao service. Receber corpo como classe concreta para validação global. Não adicionar decorator público, não alterar rotas existentes nem colocar regras financeiras no controller.
  - **Critério de aceite:** Build passa; rota responde 200 com Account atualizado e permanece protegida pelo guard global.

- [ ] **Passo 5: Centralizar payload do ajuste no frontend**
  - **Arquivo:** `frontend/src/types/index.ts` (Modificar)
  - **Referência de padrão:** `frontend/src/types/index.ts`
  - **Especificação:** Exportar `AdjustAccountBalanceDto` conforme contrato e documentar unidade em reais; documentar unidade em centavos de Account.initialBalance. Não alterar opcionalidade ou tipo dos contratos existentes.
  - **Critério de aceite:** `cd frontend && npm run build`.

- [ ] **Passo 6: Integrar rota dedicada e limpar cache offline obsoleto**
  - **Arquivo:** `frontend/src/services/accountService.ts` (Modificar)
  - **Referência de padrão:** `frontend/src/services/api.ts`
  - **Especificação:** Adicionar `adjustBalance(id: string, data: AdjustAccountBalanceDto): Promise<Account>` com PATCH tipado para `/accounts/${id}/balance`. Após sucesso, chamar `clearOfflineCache` já exportado e retornar res.data. Limpar o cache completo é a opção simples disponível; não limpar em falha. Não tratar erro como sucesso, não implementar fila offline nem duplicar conversão monetária no service.
  - **Critério de aceite:** Build passa; erro de rede/PATCH é propagado e cache anterior não reaparece após sucesso.

- [ ] **Passo 7: Criar formulário acessível de ajuste pontual**
  - **Arquivo:** `frontend/src/components/AccountBalanceAdjustmentForm.tsx` (Criar)
  - **Referência de padrão:** `frontend/src/components/ScheduledPaymentModal.tsx`
  - **Especificação:** Criar formulário inline, evitando necessidade de novo sistema de modal. Usar props da seção 2, classes card/input/label/btn e foco visível existentes. Exibir nome, saldo atual em BRL, campo “Novo saldo” e aviso “Substitui o saldo atual sem criar movimentação no extrato. O histórico estimado dos gráficos também será recalculado.” Inicializar valor e expectedBalance a partir do snapshot recebido. Aceitar vírgula ou ponto como separador decimal, até duas casas e sem agrupamento de milhares; rejeitar vazio, negativo, expoente, NaN, excesso de precisão e centavos inseguros, mas aceitar zero. Exibir diferença sem converter isso em transação. Associar label/id, instrução e erro via aria-describedby; usar role alert no erro. Durante envio, bloquear campo, submit e cancelamento e mostrar “Salvando...”. Focar campo ao abrir e preservar entrada após falha.
  - **Critério de aceite:** Build passa; teclado, zero, `0,01`, `1.234` inválido por três casas, erro e loading funcionam sem alert nativo.

- [ ] **Passo 8: Conectar ação de ajuste aos cards e caches de contas**
  - **Arquivo:** `frontend/src/pages/AccountsPage.tsx` (Modificar)
  - **Referência de padrão:** `frontend/src/pages/AccountsPage.tsx`
  - **Especificação:** Adicionar botão textual “Ajustar saldo” em cada conta corrente não explicitamente inativa. Manter snapshot da conta em ajuste separado de `editing` e `selectedAccount`; renderizar formulário com key do ID e focá-lo/rolá-lo à vista. Não permitir duas instâncias nem troca de alvo durante envio. Fazer chamada por `useMutation` com retry false; não atualizar saldo otimisticamente. Em sucesso, fechar, anunciar sucesso com toast existente e invalidar `queryKeys.accounts.all`, atualizando total e tendências. Derivar selectedAccount do ID e dados atualizados para não manter snapshot obsoleto no extrato. Em 409, mostrar “O saldo mudou. Reabra o ajuste para conferir o valor atualizado.”, refetch de contas e exigir reabertura, sem sobrescrever expectedBalance. Em 400/404/rede usar mensagens locais seguras, preservar entrada e não expor resposta interna. Devolver foco ao botão ao fechar; caso conta removida, ao título da página. Não invalidar transações/faturas, pois não mudaram.
  - **Critério de aceite:** Saldo do card e consolidado persistem após reload; falha não fecha formulário nem anuncia sucesso; outras contas e edição de nome permanecem funcionais.

- [ ] **Passo 9: Testar filtros e operações atômicas do repositório**
  - **Arquivo:** `backend/src/repositories/account.repository.spec.ts` (Modificar)
  - **Referência de padrão:** `backend/src/repositories/account.repository.spec.ts`
  - **Especificação:** Acrescentar mock findOneAndUpdate encadeado com exec. Usar IDs fixos nos cenários novos. Cobrir retorno/null de ambos os métodos, filtros por saldo/tipo/atividade no ajuste, zero com saldo ausente, operadores exclusivos `$set`/`$inc`, limites seguros e opções new/runValidators/sem upsert. Não exigir MongoDB real nem alterar asserções dos métodos existentes.
  - **Critério de aceite:** `cd backend && npm test -- src/repositories/account.repository.spec.ts`.

- [ ] **Passo 10: Testar contrato de validação do payload**
  - **Arquivo:** `backend/src/modules/accounts/dto/adjust-account-balance.dto.spec.ts` (Criar)
  - **Referência de padrão:** `backend/src/modules/accounts/accounts.controller.spec.ts`
  - **Especificação:** Exercitar classe pelo ValidationPipe com as mesmas opções de main.ts, incluindo metatype. Cobrir zero, decimal válido, campos ausentes/null, strings, booleano, negativo, Infinity/NaN em teste direto, três casas e propriedade extra. Cobrir que strings não são coercidas. Limite seguro em centavos será testado também no service.
  - **Critério de aceite:** `cd backend && npm test -- src/modules/accounts/dto/adjust-account-balance.dto.spec.ts`.

- [ ] **Passo 11: Cobrir ajuste e regressões de movimentação no service**
  - **Arquivo:** `backend/src/modules/accounts/account.service.spec.ts` (Modificar)
  - **Referência de padrão:** `backend/src/modules/accounts/account.service.spec.ts`
  - **Especificação:** Acrescentar novos mocks e adaptar somente os testes de persistência de updateAccountBalance à operação atômica, mantendo cenários e asserções de comportamento. Testar ajuste para cima/baixo/zero/mesmo valor, `0.29` convertido a 29 centavos, ID inválido sem consulta, inexistência, cartão, inativa, saldo ausente, precisão inválida, centavos inseguros, conflito, remoção durante ajuste e erro de banco. Assegurar ausência de criação de transação e reconciliação de fatura. Simular movimentação entre leitura e gravação retornando null: 409 sem escrita incondicional. Cobrir incremento interno após ajuste, redução até zero, saldo insuficiente e overflow. Usar fixtures estáticas e restaurar mocks/timers.
  - **Critério de aceite:** `cd backend && npm test -- src/modules/accounts/account.service.spec.ts src/modules/transactions/transactions.service.spec.ts`; cobertura mínima de 80% no código alterado.

- [ ] **Passo 12: Testar delegação e proteção da rota específica**
  - **Arquivo:** `backend/src/modules/accounts/accounts.controller.spec.ts` (Modificar)
  - **Referência de padrão:** `backend/src/modules/accounts/accounts.controller.spec.ts`
  - **Especificação:** Incluir mock adjustBalance e testar delegação com ID/payload intactos, resposta em centavos e propagação de 400/404/409. Verificar metadados PATCH e caminho `:id/balance`, ausência de PUBLIC_KEY no handler/controller e guard global existente. Não confundir invocação direta do controller com teste de autenticação HTTP: validar 401 também no smoke autenticado descrito abaixo, sem banco/rede em unitários.
  - **Critério de aceite:** `cd backend && npm test -- src/modules/accounts/accounts.controller.spec.ts`.

### 4. Arquivo de plano

Plano salvo em `docs/plano-ajuste-saldo-contas.md`, na raiz do repositório. Os caminhos marcados Criar são novos arquivos deliberados dentro das convenções verificadas; não há implementação de produção nesta entrega.

### 5. Verificação Final

Executar a partir da raiz:

```bash
cd backend
npm test -- src/repositories/account.repository.spec.ts src/modules/accounts/accounts.controller.spec.ts src/modules/accounts/account.service.spec.ts src/modules/accounts/dto/adjust-account-balance.dto.spec.ts src/modules/transactions/transactions.service.spec.ts
npm test
npm run test:coverage
npm run build
npm run lint
cd ../frontend
npm run lint
npm run build
```

O script backend lint contém `--fix`: revisar diff e não manter reformatações fora do escopo. Vitest não aceita `--runInBand`; não copiar essa flag das diretrizes antigas. Não há script separado de typecheck: os builds verificam TypeScript. Backend possui cobertura configurada, mas sem threshold; conferir explicitamente mínimo de 80% no código alterado no relatório.

Smoke em ambiente local descartável: ajustar saldo para cima, para baixo e para zero; reabrir/recarregar e conferir card/consolidado; conferir ausência de nova transação; efetuar movimentação posterior; testar duas abas com saldo divergente e 409; simular rede indisponível e verificar ausência de falso sucesso; confirmar 401 sem sessão; testar teclado, retorno de foco e largura mobile. Não usar contas nem valores reais de produção.

Estado desta entrega: somente investigação e criação do plano. Builds, lint, testes e smoke não foram executados; as ferramentas desta sessão não disponibilizam execução de shell.
