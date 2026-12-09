import { useQuery } from '@tanstack/react-query';
import { format, endOfMonth } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { AlertCircle, ArrowDownRight, ArrowRight, ArrowUpRight, CalendarClock, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { accountService } from '../services/accountService';
import { invoiceService } from '../services/invoiceService';
import { scheduledPaymentService } from '../services/scheduledPaymentService';
import { transactionService } from '../services/transactionService';
import { ScheduledPaymentStatus } from '../types';
import { financialHealth } from '../utils/financialHealth';
import { formatCurrency } from '../utils/transactions';

const displayDate = (date: string) => {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  return format(new Date(year, month - 1, day), 'dd \'de\' MMM', { locale: ptBR });
};

export function FinancialHealthPage() {
  const now = new Date();
  const today = format(now, 'yyyy-MM-dd');
  const endDate = format(endOfMonth(now), 'yyyy-MM-dd');
  const query = useQuery({
    queryKey: ['financial-health', today],
    queryFn: async () => {
      const [accounts, payments, unpaid] = await Promise.all([
        accountService.getAll(),
        scheduledPaymentService.getAll({ status: ScheduledPaymentStatus.PENDING }),
        transactionService.getFiltered({ status: 'unpaid' }),
      ]);
      const cards = accounts.filter((account) => account.type === 'credit_card');
      const lists = await Promise.all(cards.map(async (card) => {
        const invoices = await invoiceService.listByAccount(card._id);
        return Promise.all(invoices
          .filter((invoice) => invoice.status !== 'paid' && invoice.dueDate.slice(0, 10) <= endDate)
          .map(async (invoice) => ({
            invoice,
            transactions: (await invoiceService.getById(invoice._id)).transactions ?? [],
            cardName: card.name,
          })));
      }));
      return { accounts, payments, unpaid, invoices: lists.flat() };
    },
  });

  const result = query.data
    ? financialHealth(query.data.accounts, query.data.payments, query.data.invoices, today, endDate)
    : null;
  const unlinked = query.data?.unpaid.filter((transaction) => !transaction.isPayment && !transaction.invoice) ?? [];
  const risk = result && (result.overdue.length > 0 || (result.minimum !== null && result.minimum < 0));

  return (
    <div className="mx-auto max-w-[1280px] space-y-6 px-4 pb-10 pt-8 md:px-[50px] md:pt-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-navy-900 md:text-3xl">Diagnóstico financeiro</h1>
          <p className="mt-2 text-sm text-navy-500">Uma nova forma de acompanhar seu mês, sem alterar sua visão geral.</p>
        </div>
        <Link to="/" className="btn btn-outline">Voltar à visão geral <ArrowRight className="h-4 w-4" /></Link>
      </header>

      {query.isPending ? (
        <div className="card p-8 text-sm text-navy-700" role="status">Preparando seu diagnóstico…</div>
      ) : query.isError || !result ? (
        <div className="card p-6" role="alert">
          <h2 className="font-display text-lg">Não foi possível carregar o diagnóstico</h2>
          <p className="mt-2 text-sm text-navy-500">Confira sua conexão e tente novamente. Seus dados não foram alterados.</p>
          <button className="btn btn-outline mt-4" onClick={() => query.refetch()}>Tentar novamente</button>
        </div>
      ) : (
        <>
          <section className="card overflow-hidden" aria-labelledby="diagnosis-heading">
            <div className="grid lg:grid-cols-[1.35fr_1fr]">
              <div className="p-6 md:p-8">
                <div className={`mb-5 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${risk ? 'bg-rose-700/20 text-rose-300' : 'bg-gold-400/10 text-gold-400'}`}>
                  {risk ? <AlertCircle className="h-4 w-4" /> : <Info className="h-4 w-4" />}
                  {risk ? 'Atenção ao seu mês' : 'Análise parcial'}
                </div>
                <h2 id="diagnosis-heading" className="font-display max-w-xl text-2xl leading-tight text-navy-900 md:text-3xl">
                  {result.overdue.length > 0
                    ? `${result.overdue.length} ${result.overdue.length === 1 ? 'compromisso vencido precisa' : 'compromissos vencidos precisam'} de atenção`
                    : result.minimum !== null && result.minimum < 0
                      ? `Pode faltar ${formatCurrency(-result.minimum)} em ${displayDate(result.minimumDate)}`
                      : result.balance === null
                        ? 'Cadastre uma conta para começar'
                        : 'Veja o que já está previsto para seu mês'}
                </h2>
                <p className="mt-4 max-w-xl text-sm leading-6 text-navy-700">
                  {result.overdue.length > 0
                    ? 'Confira os vencimentos abaixo e marque os pagamentos realizados.'
                    : 'Esta projeção considera apenas saldos, agendamentos pendentes e faturas cadastradas. Ela não garante que todas as contas do mês estejam incluídas.'}
                </p>
                <Link to="/scheduled-payments" className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-gold-400 hover:underline">Revisar vencimentos <ArrowRight className="h-4 w-4" /></Link>
              </div>
              <div className="grid grid-cols-2 gap-px border-t border-bone-border bg-bone-divider lg:border-l lg:border-t-0">
                <div className="bg-[#171719] p-5 md:p-6">
                  <p className="text-sm text-navy-500">Saldo das contas</p>
                  <p className="num mt-3 text-xl font-semibold text-navy-900">{result.balance === null ? 'Não disponível' : formatCurrency(result.balance)}</p>
                  <p className="mt-2 text-xs leading-5 text-navy-500">Saldo cadastrado nas contas ativas</p>
                </div>
                <div className="bg-[#171719] p-5 md:p-6">
                  <p className="text-sm text-navy-500">Menor saldo estimado</p>
                  <p className={`num mt-3 text-xl font-semibold ${result.minimum !== null && result.minimum < 0 ? 'text-rose-300' : 'text-navy-900'}`}>{result.minimum === null ? 'Não disponível' : formatCurrency(result.minimum)}</p>
                  <p className="mt-2 text-xs leading-5 text-navy-500">{result.minimum === null ? 'Cadastre uma conta' : `Em ${displayDate(result.minimumDate)}`}</p>
                </div>
                <div className="bg-[#171719] p-5 md:p-6">
                  <p className="text-sm text-navy-500">Saídas previstas</p>
                  <p className="num mt-3 text-xl font-semibold text-navy-900">{formatCurrency(result.expenses)}</p>
                  <p className="mt-2 text-xs leading-5 text-navy-500">Inclui vencidos e faturas</p>
                </div>
                <div className="bg-[#171719] p-5 md:p-6">
                  <p className="text-sm text-navy-500">Entradas previstas</p>
                  <p className="num mt-3 text-xl font-semibold text-navy-900">{formatCurrency(result.income)}</p>
                  <p className="mt-2 text-xs leading-5 text-navy-500">Ainda não recebidas</p>
                </div>
              </div>
            </div>
          </section>

          <section className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
            <div className="card p-5 md:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl">O caminho até o fim do mês</h2>
                  <p className="mt-2 text-sm text-navy-500">Vencidos e compromissos previstos até {displayDate(endDate)}.</p>
                </div>
                <CalendarClock className="h-5 w-5 text-gold-400" aria-hidden="true" />
              </div>
              {result.events.length === 0 ? (
                <p className="mt-7 text-sm leading-6 text-navy-700">Nenhum agendamento ou fatura pendente encontrado neste período. Isso não significa que todas as suas despesas estejam cadastradas.</p>
              ) : (
                <ul className="mt-5 divide-y divide-bone-divider">
                  {result.events.map((event) => (
                    <li key={`${event.source}-${event.id}`} className="flex items-start gap-3 py-4">
                      <span className={`mt-1 rounded-full p-2 ${event.type === 'income' ? 'bg-emerald-400/10 text-emerald-400' : 'bg-navy-100 text-navy-700'}`} aria-hidden="true">
                        {event.type === 'income' ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-medium text-navy-900">{event.description}</p>
                        <p className="mt-1 text-xs text-navy-500">{event.overdue ? `Vencido em ${displayDate(event.date)}` : displayDate(event.date)} · {event.source === 'invoice' ? 'Fatura' : event.type === 'income' ? 'Entrada prevista' : 'Agendamento'}</p>
                      </div>
                      <div className="text-right">
                        <p className="num whitespace-nowrap text-sm text-navy-900">{event.type === 'income' ? '+' : '−'} {formatCurrency(event.amount)}</p>
                        {result.balance !== null && <p className="num mt-1 whitespace-nowrap text-xs text-navy-500">Saldo {formatCurrency(event.balance)}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {result.projectedBalance !== null && <p className="mt-4 border-t border-bone-divider pt-4 text-sm text-navy-700">Saldo estimado após os compromissos: <strong className="num text-navy-900">{formatCurrency(result.projectedBalance)}</strong></p>}
            </div>

            <div className="space-y-6">
              <section className="card p-5 md:p-7" aria-labelledby="actions-heading">
                <h2 id="actions-heading" className="font-display text-xl">O que merece atenção</h2>
                <ul className="mt-5 space-y-5 text-sm leading-6 text-navy-700">
                  {result.minimum !== null && result.minimum < 0 && <li>O saldo estimado chega a <strong className="num text-rose-300">{formatCurrency(result.minimum)}</strong> em {displayDate(result.minimumDate)}. Revise os compromissos e entradas antes dessa data.</li>}
                  {result.overdue.length > 0 && <li>Há {result.overdue.length} {result.overdue.length === 1 ? 'compromisso vencido' : 'compromissos vencidos'} entre os registros. <Link to="/scheduled-payments" className="text-gold-400 hover:underline">Revisar vencimentos</Link> ou <Link to="/credit-cards" className="text-gold-400 hover:underline">ver faturas</Link>.</li>}
                  {unlinked.length > 0 && <li>Existem {unlinked.length} {unlinked.length === 1 ? 'transação pendente fora' : 'transações pendentes fora'} desta projeção. Confira se também foram agendadas antes de somá-las. <Link to="/transactions" className="text-gold-400 hover:underline">Ver transações</Link>.</li>}
                  <li>Confira se os saldos cadastrados refletem suas contas hoje. <Link to="/accounts" className="text-gold-400 hover:underline">Revisar saldos</Link>.</li>
                </ul>
              </section>
              <section className="card p-5 md:p-7" aria-labelledby="method-heading">
                <h2 id="method-heading" className="font-display text-xl">Como ler esta projeção</h2>
                <p className="mt-4 text-sm leading-6 text-navy-700">Partimos do saldo das contas ativas, somamos entradas agendadas e subtraímos saídas e valores restantes das faturas. No mesmo dia, as saídas vêm antes das entradas.</p>
                <p className="mt-3 text-sm leading-6 text-navy-700">A análise é parcial: saldos podem estar desatualizados, faturas abertas podem mudar e despesas não cadastradas, transações pendentes e recorrências futuras ainda não geradas ficam de fora. Entradas previstas não são dinheiro recebido.</p>
                <p className="mt-3 text-sm leading-6 text-navy-700">O saldo é somado entre contas; isso não garante que haja dinheiro na conta escolhida para cada pagamento. Compras no cartão não são somadas novamente às faturas.</p>
              </section>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
