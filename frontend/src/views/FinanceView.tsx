import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, CalendarClock, CreditCard, Download, Landmark, LineChart, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface Props {
  getApi: (path: string) => string;
}

const CARD = 'bg-white border border-[#E7E3DA] rounded-2xl';
const INPUT = 'rounded-xl border border-[#E7E3DA] bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 w-full';
const BTN = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer';
const BTN_DARK = `${BTN} bg-zinc-900 text-white hover:bg-zinc-700 disabled:opacity-50`;
const BTN_SOFT = `${BTN} bg-[#F3F1EA] text-zinc-700 hover:bg-[#E7E3DA] disabled:opacity-50`;

const FINANCE_CATEGORY_EN: Record<string, string> = {
  'Alimentari': 'Groceries',
  'Spesa / Alimentari': 'Groceries',
  'Ristoranti': 'Dining',
  'Ristorazione': 'Dining',
  'Casa': 'Home',
  'Affitto': 'Rent',
  'Bollette': 'Utilities',
  'Utenze': 'Utilities',
  'Trasporti': 'Transport',
  'Auto': 'Car',
  'Salute': 'Health',
  'Farmacia': 'Pharmacy',
  'Svago': 'Entertainment',
  'Tempo libero': 'Leisure',
  'Abbonamenti': 'Subscriptions',
  'Shopping': 'Shopping',
  'Abbigliamento': 'Clothing',
  'Viaggi': 'Travel',
  'Sport': 'Sports',
  'Istruzione': 'Education',
  'Formazione': 'Education',
  'Lavoro': 'Work',
  'Tecnologia': 'Tech',
  'Regali': 'Gifts',
  'Tasse': 'Taxes',
  'Commissioni': 'Fees',
  'Trasferimenti': 'Transfers',
  'Investimenti': 'Investments',
  'Risparmi': 'Savings',
  'Stipendio': 'Salary',
  'Freelance': 'Freelance',
  'Rimborsi': 'Refunds',
  'Altre entrate': 'Other income',
  'Entrate': 'Income',
  'Altro': 'Other',
  'Non categorizzato': 'Uncategorized',
  'Tutte le categorie': 'All categories',
};

function eur(n: number, locale = 'it-IT') {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);
}
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function currentPeriod() {
  return todayIso().slice(0, 7);
}
function num(v: string) {
  return Number((v || '').replace(',', '.')) || 0;
}

export function FinanceView({ getApi }: Props) {
  const { lang, L } = useI18n();
  const locale = lang === 'en' ? 'en-US' : 'it-IT';
  const fmtEur = (n: number) => eur(n, locale);
  const catLabel = (name?: string) => (name ? (lang === 'en' ? FINANCE_CATEGORY_EN[name] || name : name) : '');

  const [period, setPeriod] = useState(currentPeriod());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [accountForm, setAccountForm] = useState({ name: '', initial_balance: '' });
  const [txForm, setTxForm] = useState({ account_id: '', category_id: '', kind: 'expense', amount: '', description: '', date: todayIso() });
  const [budgetForm, setBudgetForm] = useState({ category_id: '', amount_limit: '' });
  const [holdingForm, setHoldingForm] = useState({ name: '', ticker: '', quantity: '', avg_price: '', current_price: '' });
  const [recForm, setRecForm] = useState({ name: '', account_id: '', category_id: '', amount: '', day_of_month: '1' });

  const [csvAccount, setCsvAccount] = useState('');
  const [csvText, setCsvText] = useState('');
  const [csvAnalysis, setCsvAnalysis] = useState<any>(null);
  const [csvMapping, setCsvMapping] = useState<Record<string, string>>({});
  const [csvAssignments, setCsvAssignments] = useState<Record<string, string>>({});
  const [invertAmounts, setInvertAmounts] = useState(false);
  const [ruleDrafts, setRuleDrafts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch(getApi(`/api/finance/overview?period=${encodeURIComponent(period)}`));
      if (!res.ok) throw new Error(lang === 'en' ? `Error ${res.status}` : `Errore ${res.status}`);
      const json = await res.json();
      setData(json);
      setRuleDrafts(Object.fromEntries((json.categories || []).map((c: any) => [c.id, c.keywords || ''])));
      setError('');
    } catch (e: any) {
      setError(e?.message || (lang === 'en' ? 'Unable to load finances' : 'Impossibile caricare le finanze'));
    } finally {
      setLoading(false);
    }
  }, [getApi, period, lang]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!data) return;
    const accounts = data.accounts || [];
    if (accounts.length && !accounts.some((a: any) => a.id === txForm.account_id)) setTxForm(f => ({ ...f, account_id: accounts[0].id }));
    if (accounts.length && !accounts.some((a: any) => a.id === csvAccount)) setCsvAccount(accounts[0].id);
    if (accounts.length && !accounts.some((a: any) => a.id === recForm.account_id)) setRecForm(f => ({ ...f, account_id: accounts[0].id }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const call = async (path: string, method: string, body?: any, okMessage = '') => {
    setBusy(true);
    try {
      const res = await fetch(getApi(`/api/finance${path}`), {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.detail || (lang === 'en' ? `Error ${res.status}` : `Errore ${res.status}`));
      if (okMessage) setNotice(okMessage);
      await load();
      return json;
    } catch (e: any) {
      setError(e?.message || L('Operazione non riuscita', 'Operation failed'));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const addAccount = async () => {
    if (!accountForm.name.trim()) return;
    const ok = await call('/accounts', 'POST', { name: accountForm.name.trim(), initial_balance: num(accountForm.initial_balance) });
    if (ok) setAccountForm({ name: '', initial_balance: '' });
  };

  const addTx = async () => {
    if (!txForm.account_id || num(txForm.amount) <= 0) { setError(L('Scegli un conto e inserisci un importo positivo.', 'Select an account and enter a positive amount.')); return; }
    const amount = txForm.kind === 'income' ? num(txForm.amount) : -num(txForm.amount);
    const ok = await call('/transactions', 'POST', {
      account_id: txForm.account_id, category_id: txForm.category_id, amount,
      description: txForm.description.trim(), date: txForm.date || todayIso(),
    }, L('Movimento registrato', 'Transaction recorded'));
    if (ok) setTxForm(f => ({ ...f, amount: '', description: '' }));
  };

  const addBudget = async () => {
    if (num(budgetForm.amount_limit) <= 0) { setError(L('Inserisci un limite di budget positivo.', 'Enter a positive budget limit.')); return; }
    const ok = await call('/budgets', 'POST', { category_id: budgetForm.category_id, period, amount_limit: num(budgetForm.amount_limit) }, L('Budget salvato', 'Budget saved'));
    if (ok) setBudgetForm({ category_id: '', amount_limit: '' });
  };

  const addHolding = async () => {
    if (!holdingForm.name.trim()) return;
    const ok = await call('/holdings', 'POST', {
      name: holdingForm.name.trim(), ticker: holdingForm.ticker.trim().toUpperCase(),
      quantity: num(holdingForm.quantity), avg_price: num(holdingForm.avg_price),
      current_price: num(holdingForm.current_price) || num(holdingForm.avg_price),
    }, L('Posizione aggiunta', 'Position added'));
    if (ok) setHoldingForm({ name: '', ticker: '', quantity: '', avg_price: '', current_price: '' });
  };

  const addRecurring = async () => {
    if (!recForm.name.trim() || !recForm.account_id || num(recForm.amount) <= 0) { setError(L('Compila nome, conto e importo della ricorrente.', 'Fill in name, account, and amount for the recurring expense.')); return; }
    const ok = await call('/recurring', 'POST', {
      name: recForm.name.trim(), account_id: recForm.account_id, category_id: recForm.category_id,
      amount: num(recForm.amount), frequency: 'monthly', day_of_month: Math.max(1, Math.min(31, Number(recForm.day_of_month) || 1)),
    }, L('Ricorrente creata', 'Recurring expense created'));
    if (ok) setRecForm(f => ({ ...f, name: '', amount: '' }));
  };

  const analyzeCsv = async (mapping?: Record<string, string>) => {
    if (!csvText.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(getApi('/api/finance/import/analyze'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv_text: csvText, mapping: mapping || {}, invert_amounts: invertAmounts, use_ai: true }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.detail || (lang === 'en' ? `Error ${res.status}` : `Errore ${res.status}`));
      setCsvAnalysis(json);
      setCsvMapping(json.mapping || json.suggested_mapping || {});
      const next: Record<string, string> = {};
      for (const row of json.rows || []) {
        if (!row.error) next[String(row.index)] = row.category_id || '';
      }
      setCsvAssignments(next);
      setError('');
    } catch (e: any) {
      setError(e?.message || L('Analisi estratto conto non riuscita', 'Statement analysis failed'));
    } finally {
      setBusy(false);
    }
  };

  const importCsv = async () => {
    if (!csvAccount || !csvText.trim()) { setError(L('Scegli il conto e carica un CSV.', 'Select an account and load a CSV.')); return; }
    const assignments = Object.fromEntries(Object.entries(csvAssignments).filter(([, v]) => v));
    const json = await call('/import', 'POST', {
      account_id: csvAccount, csv_text: csvText, mapping: csvMapping,
      invert_amounts: invertAmounts, assignments,
    });
    if (json) {
      setNotice(L(
        `Importate ${json.imported} transazioni, saltate ${json.skipped}${json.uncategorized ? `, ${json.uncategorized} da categorizzare` : ''}.`,
        `Imported ${json.imported} transactions, skipped ${json.skipped}${json.uncategorized ? `, ${json.uncategorized} uncategorized` : ''}.`,
      ));
      setCsvAnalysis(null);
      setCsvAssignments({});
      setCsvMapping({});
      setCsvText('');
    }
  };

  const saveRules = async (categoryId: string) => {
    const ok = await call(`/categories/${categoryId}`, 'PATCH', { keywords: ruleDrafts[categoryId] || '' }, L('Parole chiave salvate', 'Keywords saved'));
    if (ok) await load();
  };

  const MAPPING_FIELDS: Array<[string, string]> = [
    ['date', L('Data', 'Date')], ['description', L('Descrizione', 'Description')], ['merchant', L('Esercente', 'Merchant')],
    ['amount', L('Importo', 'Amount')], ['debit', L('Dare/Uscita', 'Debit/Outflow')], ['credit', L('Avere/Entrata', 'Credit/Inflow')],
    ['status', L('Stato', 'Status')], ['category', L('Categoria', 'Category')],
  ];
  const csvHeaders: string[] = csvAnalysis?.headers || [];
  const csvRows: any[] = csvAnalysis?.rows || [];
  const fmtLabel = csvAnalysis?.format === 'revolut' ? 'Revolut' : L('Generico', 'Generic');

  const accounts: any[] = data?.accounts || [];
  const categories: any[] = data?.categories || [];
  const transactions: any[] = data?.transactions || [];
  const budgets: any[] = data?.budgets || [];
  const recurring: any[] = data?.recurring || [];
  const holdings: any[] = data?.holdings || [];
  const summary = data?.summary || { income: 0, expenses: 0, net: 0, balance_total: 0, count: 0 };
  const byCategory: any[] = data?.by_category || [];
  const trend: any[] = data?.trend || [];
  const portfolio = data?.portfolio || { invested: 0, value: 0, pnl: 0, pnl_pct: 0 };
  const categoryById = useMemo(() => Object.fromEntries(categories.map(c => [c.id, c])), [categories]);
  const accountById = useMemo(() => Object.fromEntries(accounts.map(a => [a.id, a])), [accounts]);
  const maxCat = Math.max(1, ...byCategory.map(b => b.amount));
  const maxTrend = Math.max(1, ...trend.flatMap(t => [t.income, t.expenses]));

  return (
    <div className="flex-1 overflow-y-auto min-h-0 px-4 md:px-8 py-6 pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-900">{L('Finanze', 'Finances')}</h2>
            <p className="text-sm text-zinc-500">{L('Conti, movimenti, budget, ricorrenti e portafoglio. I dati restano sul tuo server.', 'Accounts, transactions, budgets, recurring expenses, and portfolio. Data stays on your server.')}</p>
          </div>
          <div className="flex items-center gap-2">
            <input type="month" className={`${INPUT} w-40`} value={period} onChange={e => setPeriod(e.target.value || currentPeriod())} />
            <button type="button" className={BTN_SOFT} onClick={() => void load()} disabled={busy}><RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> {L('Aggiorna', 'Refresh')}</button>
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}
        {notice && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center justify-between gap-3">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
        )}

        {loading && !data ? (
          <div className={`${CARD} p-8 text-sm text-zinc-500`}>{L('Caricamento finanze…', 'Loading finances…')}</div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: L('Saldo totale', 'Total balance'), value: fmtEur(summary.balance_total), tone: 'text-zinc-900' },
                { label: L('Entrate del mese', 'Monthly income'), value: fmtEur(summary.income), tone: 'text-emerald-700' },
                { label: L('Uscite del mese', 'Monthly expenses'), value: fmtEur(summary.expenses), tone: 'text-red-600' },
                { label: L('Netto del mese', 'Monthly net'), value: fmtEur(summary.net), tone: summary.net >= 0 ? 'text-emerald-700' : 'text-red-600' },
              ].map(c => (
                <div key={c.label} className={`${CARD} p-4`}>
                  <div className="text-xs text-zinc-500">{c.label}</div>
                  <div className={`mt-1 text-xl md:text-2xl font-semibold tabular-nums ${c.tone}`}>{c.value}</div>
                </div>
              ))}
            </div>

            <div className="grid lg:grid-cols-3 gap-5">
              <div className={`${CARD} p-4 space-y-3`}>
                <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5"><Landmark className="h-4 w-4" /> {L('Conti', 'Accounts')}</h3>
                {accounts.length === 0 ? (
                  <div className="text-sm text-zinc-500">{L('Nessun conto. Creane uno qui sotto.', 'No accounts yet. Create one below.')}</div>
                ) : (
                  <div className="space-y-2">
                    {accounts.map(a => (
                      <div key={a.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2">
                        <span className="text-sm font-medium text-zinc-800 truncate">{a.name}</span>
                        <span className="text-sm font-semibold tabular-nums text-zinc-900">{fmtEur(a.balance)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <input className={INPUT} placeholder={L('Nome conto', 'Account name')} value={accountForm.name} onChange={e => setAccountForm({ ...accountForm, name: e.target.value })} />
                  <input className={`${INPUT} w-28`} placeholder={L('Saldo iniz.', 'Opening bal.')} inputMode="decimal" value={accountForm.initial_balance} onChange={e => setAccountForm({ ...accountForm, initial_balance: e.target.value })} />
                  <button type="button" className={BTN_DARK} onClick={() => void addAccount()} disabled={busy || !accountForm.name.trim()} title={L('Aggiungi conto', 'Add account')}><Plus className="h-3.5 w-3.5" /></button>
                </div>
              </div>

              <div className={`${CARD} p-4 space-y-3 lg:col-span-2`}>
                <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5"><Plus className="h-4 w-4" /> {L('Nuovo movimento', 'New transaction')}</h3>
                <div className="grid md:grid-cols-12 gap-2">
                  <select className={`${INPUT} md:col-span-3`} value={txForm.account_id} onChange={e => setTxForm({ ...txForm, account_id: e.target.value })}>
                    <option value="">{L('Conto…', 'Account…')}</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <select className={`${INPUT} md:col-span-2`} value={txForm.kind} onChange={e => setTxForm({ ...txForm, kind: e.target.value })}>
                    <option value="expense">{L('Uscita', 'Expense')}</option>
                    <option value="income">{L('Entrata', 'Income')}</option>
                  </select>
                  <input className={`${INPUT} md:col-span-2`} placeholder={L('Importo', 'Amount')} inputMode="decimal" value={txForm.amount} onChange={e => setTxForm({ ...txForm, amount: e.target.value })} />
                  <input className={`${INPUT} md:col-span-2`} type="date" value={txForm.date} onChange={e => setTxForm({ ...txForm, date: e.target.value })} />
                  <select className={`${INPUT} md:col-span-3`} value={txForm.category_id} onChange={e => setTxForm({ ...txForm, category_id: e.target.value })}>
                    <option value="">{L('Senza categoria', 'Uncategorized')}</option>
                    {categories.filter(c => txForm.kind === 'income' ? c.kind === 'income' : c.kind !== 'income').map(c => <option key={c.id} value={c.id}>{catLabel(c.name)}</option>)}
                  </select>
                  <input className={`${INPUT} md:col-span-9`} placeholder={L('Descrizione', 'Description')} value={txForm.description} onChange={e => setTxForm({ ...txForm, description: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') void addTx(); }} />
                  <button type="button" className={`${BTN_DARK} md:col-span-3 justify-center`} onClick={() => void addTx()} disabled={busy}><Plus className="h-3.5 w-3.5" /> {L('Registra', 'Record')}</button>
                </div>
                {accounts.length === 0 && <div className="text-xs text-amber-700">{L('Crea prima un conto per registrare movimenti.', 'Create an account first to record transactions.')}</div>}
              </div>
            </div>

            <div className="grid lg:grid-cols-3 gap-5">
              <div className={`${CARD} p-4 lg:col-span-2 space-y-3`}>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5"><CreditCard className="h-4 w-4" /> {L(`Movimenti di ${period}`, `Transactions for ${period}`)}</h3>
                  <span className="text-xs text-zinc-500">{L(summary.count === 1 ? '1 movimento' : `${summary.count} movimenti`, summary.count === 1 ? '1 transaction' : `${summary.count} transactions`)}</span>
                </div>
                {transactions.length === 0 ? (
                  <div className="text-sm text-zinc-500 py-4 text-center">{L('Nessun movimento in questo mese.', 'No transactions this month.')}</div>
                ) : (
                  <div className="divide-y divide-[#ECE9E2] max-h-96 overflow-y-auto pr-1">
                    {transactions.map((t: any) => {
                      const cat = categoryById[t.category_id];
                      return (
                        <div key={t.id} className="py-2 flex items-center gap-3">
                          <div className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: cat?.color || '#a1a1aa' }} />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-zinc-900 truncate">{t.description || t.merchant || (cat ? catLabel(cat.name) : L('Movimento', 'Transaction'))}</div>
                            <div className="text-[11px] text-zinc-500 truncate">
                              {t.date} · {accountById[t.account_id]?.name || L('Conto', 'Account')}{cat ? ` · ${catLabel(cat.name)}` : ''}
                            </div>
                          </div>
                          <div className={`text-sm font-semibold tabular-nums ${Number(t.amount) >= 0 ? 'text-emerald-700' : 'text-zinc-900'}`}>
                            {Number(t.amount) >= 0 ? '+' : ''}{fmtEur(t.amount)}
                          </div>
                          <button type="button" className="text-zinc-400 hover:text-red-600 cursor-pointer" title={L('Elimina movimento', 'Delete transaction')} disabled={busy}
                            onClick={() => { if (window.confirm(L(`Eliminare il movimento "${t.description || 'senza descrizione'}"?`, `Delete transaction "${t.description || 'without description'}"?`))) void call(`/transactions/${t.id}`, 'DELETE'); }}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className={`${CARD} p-4 space-y-3`}>
                <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5"><BarChart3 className="h-4 w-4" /> {L('Spese per categoria', 'Expenses by category')}</h3>
                {byCategory.length === 0 ? (
                  <div className="text-sm text-zinc-500">{L('Nessuna spesa nel mese.', 'No expenses this month.')}</div>
                ) : (
                  <div className="space-y-2.5">
                    {byCategory.map(b => (
                      <div key={b.category_id || 'none'}>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-zinc-700 flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: b.color }} />{catLabel(b.name)}</span>
                          <span className="text-zinc-500 tabular-nums">{fmtEur(b.amount)}</span>
                        </div>
                        <div className="h-2 rounded-full bg-[#F3F1EA] overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${Math.max(3, (b.amount / maxCat) * 100)}%`, background: b.color || '#10b981' }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="pt-3 border-t border-[#ECE9E2]">
                  <div className="text-xs text-zinc-500 mb-2">{L('Andamento ultimi 6 mesi', 'Last 6 months trend')}</div>
                  <div className="flex items-end gap-2 h-24">
                    {trend.map(t => (
                      <div key={t.period} className="flex-1 flex flex-col items-center justify-end h-full gap-0.5" title={L(`${t.period}: entrate ${fmtEur(t.income)}, uscite ${fmtEur(t.expenses)}`, `${t.period}: income ${fmtEur(t.income)}, expenses ${fmtEur(t.expenses)}`)}>
                        <div className="flex items-end gap-[2px] w-full h-full justify-center">
                          <div className="w-1/2 bg-emerald-500 rounded-t-sm" style={{ height: `${Math.max(2, (t.income / maxTrend) * 100)}%` }} />
                          <div className="w-1/2 bg-zinc-800 rounded-t-sm" style={{ height: `${Math.max(2, (t.expenses / maxTrend) * 100)}%` }} />
                        </div>
                        <span className="text-[9px] text-zinc-400">{t.period.slice(5)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-3 text-[10px] text-zinc-500 mt-1"><span><span className="inline-block h-2 w-2 rounded-sm bg-emerald-500 mr-1" />{L('Entrate', 'Income')}</span><span><span className="inline-block h-2 w-2 rounded-sm bg-zinc-800 mr-1" />{L('Uscite', 'Expenses')}</span></div>
                </div>
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-5">
              <div className={`${CARD} p-4 space-y-3`}>
                <h3 className="font-semibold text-zinc-900">{L('Budget del mese', 'Monthly budgets')}</h3>
                {budgets.length === 0 ? (
                  <div className="text-sm text-zinc-500">{L('Nessun budget impostato.', 'No budgets set.')}</div>
                ) : (
                  <div className="space-y-3">
                    {budgets.map(b => (
                      <div key={b.id}>
                        <div className="flex items-center justify-between text-xs mb-1 gap-2">
                          <span className="text-zinc-700">{catLabel(b.category_name)}</span>
                          <span className={`tabular-nums ${b.pct >= 100 ? 'text-red-600 font-semibold' : 'text-zinc-500'}`}>{fmtEur(b.spent)} / {fmtEur(b.amount_limit)}</span>
                        </div>
                        <div className="h-2 rounded-full bg-[#F3F1EA] overflow-hidden">
                          <div className={`h-full rounded-full ${b.pct >= 100 ? 'bg-red-500' : b.pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, b.pct)}%` }} />
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-zinc-500 mt-0.5">
                          <span>{L(`${b.pct}% usato · restano ${fmtEur(b.remaining)}`, `${b.pct}% used · ${fmtEur(b.remaining)} left`)}</span>
                          <button type="button" className="text-zinc-400 hover:text-red-600 cursor-pointer" disabled={busy}
                            onClick={() => void call(`/budgets/${b.id}`, 'DELETE')}><Trash2 className="h-3 w-3" /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <select className={INPUT} value={budgetForm.category_id} onChange={e => setBudgetForm({ ...budgetForm, category_id: e.target.value })}>
                    <option value="">{L('Tutte le categorie', 'All categories')}</option>
                    {categories.filter(c => c.kind !== 'income').map(c => <option key={c.id} value={c.id}>{catLabel(c.name)}</option>)}
                  </select>
                  <input className={`${INPUT} w-32`} placeholder={L('Limite €', 'Limit €')} inputMode="decimal" value={budgetForm.amount_limit} onChange={e => setBudgetForm({ ...budgetForm, amount_limit: e.target.value })} />
                  <button type="button" className={BTN_DARK} onClick={() => void addBudget()} disabled={busy}><Plus className="h-3.5 w-3.5" /></button>
                </div>
              </div>

              <div className={`${CARD} p-4 space-y-3`}>
                <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5"><CalendarClock className="h-4 w-4" /> {L('Spese ricorrenti', 'Recurring expenses')}</h3>
                {recurring.length === 0 ? (
                  <div className="text-sm text-zinc-500">{L('Nessuna ricorrente.', 'No recurring expenses.')}</div>
                ) : (
                  <div className="space-y-1.5">
                    {recurring.map(r => (
                      <div key={r.id} className="flex items-center gap-2 text-xs py-1.5 border-b border-[#ECE9E2] last:border-0">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-zinc-800 truncate">{r.name}</div>
                          <div className="text-[11px] text-zinc-500">{accountById[r.account_id]?.name || L('Conto', 'Account')} · {L(`prossima ${r.next_date}`, `next ${r.next_date}`)}</div>
                        </div>
                        <span className="tabular-nums font-medium text-zinc-800">{fmtEur(Math.abs(Number(r.amount)))}</span>
                        <button type="button" className={BTN_SOFT} disabled={busy} title={L('Registra ora il movimento', 'Record transaction now')}
                          onClick={() => { if (window.confirm(L(`Registrare ora "${r.name}" (${fmtEur(Math.abs(Number(r.amount)))}), spostando la data di un mese?`, `Record "${r.name}" (${fmtEur(Math.abs(Number(r.amount)))}) now and move its next date forward by one month?`))) void call(`/recurring/${r.id}/post`, 'POST', undefined, L(`Registrata "${r.name}"`, `Recorded "${r.name}"`)); }}>
                          <Download className="h-3 w-3" /> {L('Registra', 'Record')}
                        </button>
                        <button type="button" className="text-zinc-400 hover:text-red-600 cursor-pointer" disabled={busy}
                          onClick={() => { if (window.confirm(L(`Eliminare la ricorrente "${r.name}"?`, `Delete recurring expense "${r.name}"?`))) void call(`/recurring/${r.id}`, 'DELETE'); }}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid md:grid-cols-12 gap-2 pt-1">
                  <input className={`${INPUT} md:col-span-4`} placeholder={L('Nome (es. Affitto)', 'Name (e.g. Rent)')} value={recForm.name} onChange={e => setRecForm({ ...recForm, name: e.target.value })} />
                  <select className={`${INPUT} md:col-span-3`} value={recForm.account_id} onChange={e => setRecForm({ ...recForm, account_id: e.target.value })}>
                    <option value="">{L('Conto…', 'Account…')}</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <input className={`${INPUT} md:col-span-2`} placeholder={L('Importo €', 'Amount €')} inputMode="decimal" value={recForm.amount} onChange={e => setRecForm({ ...recForm, amount: e.target.value })} />
                  <input className={`${INPUT} md:col-span-1`} placeholder={L('Giorno', 'Day')} inputMode="numeric" value={recForm.day_of_month} onChange={e => setRecForm({ ...recForm, day_of_month: e.target.value })} />
                  <button type="button" className={`${BTN_DARK} md:col-span-2 justify-center`} onClick={() => void addRecurring()} disabled={busy}><Plus className="h-3.5 w-3.5" /> {L('Aggiungi', 'Add')}</button>
                </div>
                <div className="text-[11px] text-zinc-400">{L("Le ricorrenti registrano un'uscita; per le entrate usa un movimento normale.", 'Recurring entries record an expense; for income use a regular transaction.')}</div>
              </div>
            </div>

            <div className={`${CARD} p-4 space-y-3`}>
              <div>
                <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5"><BarChart3 className="h-4 w-4" /> {L('Regole di categorizzazione', 'Categorization rules')}</h3>
                <p className="text-xs text-zinc-500 mt-1">{L("Parole chiave separate da virgola: se compaiono nella descrizione del movimento, la categoria viene assegnata automaticamente. Le regole hanno priorità sull'AI; l'AI interviene solo sui movimenti che restano senza categoria.", 'Comma-separated keywords: if found in a transaction description, the category is assigned automatically. Rules take priority over AI; AI only runs on transactions that remain uncategorized.')}</p>
              </div>
              <div className="grid md:grid-cols-2 gap-x-4 gap-y-2">
                {categories.map(c => (
                  <div key={c.id} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: c.color || '#71717a' }} />
                    <span className="text-xs font-medium text-zinc-800 w-28 shrink-0 truncate">{catLabel(c.name)}</span>
                    <input className={`${INPUT} py-1.5 text-xs flex-1`} placeholder={L('es. esselunga, conad, lidl', 'e.g. aldi, lidl, supermarket')}
                      value={ruleDrafts[c.id] ?? c.keywords ?? ''}
                      onChange={e => setRuleDrafts(d => ({ ...d, [c.id]: e.target.value }))} />
                    <button type="button" className={`${BTN_SOFT} shrink-0`} disabled={busy || (ruleDrafts[c.id] ?? c.keywords ?? '') === (c.keywords ?? '')}
                      onClick={() => void saveRules(c.id)}>{L('Salva', 'Save')}</button>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-5">
              <div className={`${CARD} p-4 space-y-3`}>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5"><LineChart className="h-4 w-4" /> {L('Portafoglio', 'Portfolio')}</h3>
                  <div className="text-xs text-zinc-500">
                    {L('Valore', 'Value')} <span className="font-semibold text-zinc-900">{fmtEur(portfolio.value)}</span> · P&L{' '}
                    <span className={portfolio.pnl >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'}>
                      {portfolio.pnl >= 0 ? '+' : ''}{fmtEur(portfolio.pnl)} ({portfolio.pnl_pct}%)
                    </span>
                  </div>
                </div>
                {holdings.length === 0 ? (
                  <div className="text-sm text-zinc-500">{L('Nessuna posizione.', 'No positions yet.')}</div>
                ) : (
                  <div className="divide-y divide-[#ECE9E2]">
                    {holdings.map(h => (
                      <div key={h.id} className="py-2 flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-zinc-900 truncate">{h.name} {h.ticker && <span className="text-[10px] text-zinc-400 font-mono">{h.ticker}</span>}</div>
                          <div className="text-[11px] text-zinc-500">{Number(h.quantity)} × {fmtEur(h.current_price)} · {L('medio', 'avg')} {fmtEur(h.avg_price)}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-semibold tabular-nums text-zinc-900">{fmtEur(h.value)}</div>
                          <div className={`text-[11px] tabular-nums ${h.pnl >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{h.pnl >= 0 ? '+' : ''}{fmtEur(h.pnl)} ({h.pnl_pct}%)</div>
                        </div>
                        <button type="button" className="text-zinc-400 hover:text-red-600 cursor-pointer" disabled={busy}
                          onClick={() => { if (window.confirm(L(`Eliminare la posizione "${h.name}"?`, `Delete position "${h.name}"?`))) void call(`/holdings/${h.id}`, 'DELETE'); }}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid md:grid-cols-12 gap-2 pt-1">
                  <input className={`${INPUT} md:col-span-3`} placeholder={L('Nome', 'Name')} value={holdingForm.name} onChange={e => setHoldingForm({ ...holdingForm, name: e.target.value })} />
                  <input className={`${INPUT} md:col-span-2`} placeholder={L('Ticker', 'Ticker')} value={holdingForm.ticker} onChange={e => setHoldingForm({ ...holdingForm, ticker: e.target.value })} />
                  <input className={`${INPUT} md:col-span-2`} placeholder={L('Qtà', 'Qty')} inputMode="decimal" value={holdingForm.quantity} onChange={e => setHoldingForm({ ...holdingForm, quantity: e.target.value })} />
                  <input className={`${INPUT} md:col-span-2`} placeholder={L('Prezzo medio', 'Avg price')} inputMode="decimal" value={holdingForm.avg_price} onChange={e => setHoldingForm({ ...holdingForm, avg_price: e.target.value })} />
                  <input className={`${INPUT} md:col-span-2`} placeholder={L('Prezzo attuale', 'Current price')} inputMode="decimal" value={holdingForm.current_price} onChange={e => setHoldingForm({ ...holdingForm, current_price: e.target.value })} />
                  <button type="button" className={`${BTN_DARK} md:col-span-1 justify-center`} onClick={() => void addHolding()} disabled={busy}><Plus className="h-3.5 w-3.5" /></button>
                </div>
              </div>

              <div className={`${CARD} p-4 space-y-3`}>
                <h3 className="font-semibold text-zinc-900 flex items-center gap-1.5"><Upload className="h-4 w-4" /> {L('Importa estratto conto', 'Import bank statement')}</h3>
                <p className="text-xs text-zinc-500">{L("Carica il CSV della banca (Revolut o formato generico con colonne separate Dare/Avere). L'AI locale legge ogni movimento, applica le tue regole e propone una categoria; tu controlli e confermi prima dell'import. I duplicati vengono saltati.", 'Upload your bank CSV (Revolut or generic format with separate Debit/Credit columns). Local AI reads each transaction, applies your rules, and suggests a category; you review and confirm before importing. Duplicates are skipped.')}</p>
                <div className="flex flex-wrap gap-2 items-center">
                  <select className={`${INPUT} flex-1 min-w-40`} value={csvAccount} onChange={e => setCsvAccount(e.target.value)}>
                    <option value="">{L('Conto di destinazione…', 'Destination account…')}</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <label className={`${BTN_SOFT}`}>
                    <Upload className="h-3.5 w-3.5" /> {L('Scegli file', 'Choose file')}
                    <input type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={async e => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setCsvText(await file.text());
                      setCsvAnalysis(null);
                      setCsvMapping({});
                      setCsvAssignments({});
                      e.target.value = '';
                    }} />
                  </label>
                </div>
                <textarea className={`${INPUT} h-28 font-mono text-xs`} placeholder={L('Oppure incolla qui il contenuto CSV…', 'Or paste the CSV content here…')}
                  value={csvText} onChange={e => { setCsvText(e.target.value); setCsvAnalysis(null); setCsvMapping({}); setCsvAssignments({}); }} />
                <label className="flex items-center gap-2 text-xs text-zinc-600">
                  <input type="checkbox" checked={invertAmounts} onChange={e => { setInvertAmounts(e.target.checked); setCsvAnalysis(null); }} />
                  {L('Inverti i segni (estratti conto con uscite positive)', 'Invert signs (statements with positive expenses)')}
                </label>

                {!csvAnalysis && (
                  <button type="button" className={BTN_DARK} onClick={() => void analyzeCsv()} disabled={busy || !csvText.trim()}>
                    <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> {L('Analizza estratto conto', 'Analyze statement')}
                  </button>
                )}

                {csvAnalysis && (
                  <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] p-3 text-xs space-y-3">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-700">
                      <span className="rounded-full bg-white border border-[#E7E3DA] px-2 py-0.5 font-medium">{fmtLabel}</span>
                      <span>{L(`${csvAnalysis.summary?.analyzed ?? 0} movimenti analizzati su ${csvAnalysis.total_rows ?? 0}`, `${csvAnalysis.summary?.analyzed ?? 0} of ${csvAnalysis.total_rows ?? 0} transactions analyzed`)}</span>
                      <span className="text-emerald-700">{L(`${csvAnalysis.summary?.categorized ?? 0} categorizzati`, `${csvAnalysis.summary?.categorized ?? 0} categorized`)}</span>
                      <span className={csvAnalysis.summary?.uncategorized ? 'text-amber-700' : 'text-zinc-500'}>
                        {L(`${csvAnalysis.summary?.uncategorized ?? 0} da categorizzare`, `${csvAnalysis.summary?.uncategorized ?? 0} uncategorized`)}
                      </span>
                      {csvAnalysis.ai_used
                        ? <span className="text-zinc-600">{L(`AI usata per ${csvAnalysis.summary?.by_ai ?? 0}`, `AI used for ${csvAnalysis.summary?.by_ai ?? 0}`)}</span>
                        : <span className="text-zinc-400">{L('Solo regole', 'Rules only')}</span>}
                      {csvAnalysis.truncated && <span className="text-amber-700">{L(`prime ${csvRows.length} righe`, `first ${csvRows.length} rows`)}</span>}
                    </div>
                    {csvAnalysis.ai_error && (
                      <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">{csvAnalysis.ai_error}</div>
                    )}

                    <details className="group">
                      <summary className="cursor-pointer text-zinc-600 select-none">{L('Mappatura colonne (rilevata automaticamente)', 'Column mapping (auto-detected)')}</summary>
                      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 mt-2">
                        {MAPPING_FIELDS.map(([key, label]) => (
                          <label key={key} className="flex flex-col gap-0.5 text-[11px] text-zinc-500">
                            {label}
                            <select className={`${INPUT} py-1.5 text-xs`} value={csvMapping[key] || ''}
                              onChange={e => setCsvMapping(m => ({ ...m, [key]: e.target.value }))}>
                              <option value="">{L('— nessuna —', '— none —')}</option>
                              {csvHeaders.map(h => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </label>
                        ))}
                      </div>
                      <button type="button" className={`${BTN_SOFT} mt-2`} onClick={() => void analyzeCsv(csvMapping)} disabled={busy}>
                        <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> {L('Applica mappatura e rianalizza', 'Apply mapping & re-analyze')}
                      </button>
                    </details>

                    <div className="overflow-x-auto max-h-80 overflow-y-auto rounded-lg border border-[#ECE9E2] bg-white">
                      <table className="w-full text-left text-[11px]">
                        <thead className="text-zinc-500 sticky top-0 bg-[#FBFAF7]">
                          <tr>
                            <th className="px-2 py-1.5">{L('Data', 'Date')}</th>
                            <th className="px-2 py-1.5">{L('Descrizione', 'Description')}</th>
                            <th className="px-2 py-1.5 text-right">{L('Importo', 'Amount')}</th>
                            <th className="px-2 py-1.5">{L('Categoria', 'Category')}</th>
                            <th className="px-2 py-1.5">{L('Fonte', 'Source')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {csvRows.map((r: any) => {
                            if (r.error) {
                              return (
                                <tr key={r.index} className="text-zinc-400 border-t border-[#F3F1EA]">
                                  <td className="px-2 py-1.5 whitespace-nowrap">{r.date || '—'}</td>
                                  <td className="px-2 py-1.5 max-w-56 truncate">{r.description || '—'}</td>
                                  <td className="px-2 py-1.5 text-right tabular-nums">{r.amount !== null && r.amount !== undefined ? fmtEur(r.amount) : '—'}</td>
                                  <td className="px-2 py-1.5" colSpan={2}>{L('Saltata', 'Skipped')}: {r.error}</td>
                                </tr>
                              );
                            }
                            const current = csvAssignments[String(r.index)] ?? '';
                            const changed = current !== (r.category_id || '');
                            return (
                              <tr key={r.index} className="border-t border-[#F3F1EA] text-zinc-700">
                                <td className="px-2 py-1.5 whitespace-nowrap">{r.date || '—'}</td>
                                <td className="px-2 py-1.5 max-w-56 truncate" title={r.description || r.merchant}>{r.description || r.merchant || '—'}</td>
                                <td className={`px-2 py-1.5 text-right tabular-nums whitespace-nowrap ${Number(r.amount) > 0 ? 'text-emerald-700' : ''}`}>{fmtEur(r.amount)}</td>
                                <td className="px-2 py-1.5">
                                  <select className={`${INPUT} py-1 text-[11px] min-w-36`} value={current}
                                    onChange={e => setCsvAssignments(a => ({ ...a, [String(r.index)]: e.target.value }))}>
                                    <option value="">{L('Da categorizzare', 'Uncategorized')}</option>
                                    {categories.map(c => <option key={c.id} value={c.id}>{catLabel(c.name)}</option>)}
                                  </select>
                                </td>
                                <td className="px-2 py-1.5 whitespace-nowrap">
                                  {changed || !current
                                    ? (current ? <span className="text-zinc-700">{L('Manuale', 'Manual')}</span> : <span className="text-amber-700">—</span>)
                                    : r.source === 'ai' ? <span className="text-violet-700">AI</span>
                                      : r.source === 'rule' ? <span className="text-emerald-700">{L('Regola', 'Rule')}</span>
                                        : r.source === 'import' ? <span className="text-zinc-600">{L('Estratto', 'Statement')}</span> : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" className={BTN_SOFT} onClick={() => void analyzeCsv()} disabled={busy}>
                        <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> {L('Rianalizza', 'Re-analyze')}
                      </button>
                      <button type="button" className={BTN_SOFT} onClick={() => { setCsvAnalysis(null); setCsvAssignments({}); setCsvMapping({}); }} disabled={busy}>
                        <X className="h-3.5 w-3.5" /> {L('Annulla', 'Cancel')}
                      </button>
                      <button type="button" className={BTN_DARK} onClick={() => void importCsv()} disabled={busy || !csvAccount}>
                        <Upload className="h-3.5 w-3.5" /> {L(`Importa ${csvRows.filter((r: any) => !r.error).length} movimenti`, `Import ${csvRows.filter((r: any) => !r.error).length} transactions`)}
                      </button>
                      {!csvAccount && <span className="text-[11px] text-amber-700">{L('Scegli il conto di destinazione in alto.', 'Select the destination account above.')}</span>}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
