import { DreItem, ATRIUM_DRE_LINES, ATRIUM_DRE_SUMMARY } from './atrium-dre-data';
import { DeParaRule, findDeParaRule } from './atrium-real-data';
import { ATRIUM_PCO_STAGES } from './atrium-pco-data';
import { ATRIUM_BASE_ORCAMENTO_ITEMS } from './atrium-base-orcamento';
import { calculateWeightedProgress } from './utils';
import { BudgetAccount, IncurredCost, Revenue, Stage } from '../types';

/**
 * Normaliza o nome da conta para comparação insensível a acentos, maiúsculas e caracteres especiais
 */
export function normalizeAccount(name: string): string {
  return (name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Dicionário de Aliases entre Contas da DRE e Etapas da EAP
 * Mapeia as 47 contas do orçamento da obra para os nomes correspondentes na EAP (23 macroetapas)
 */
const ACCOUNT_STAGE_ALIASES: Record<string, string> = {
  [normalizeAccount('ESTRUTURA DE CONCRETO')]: normalizeAccount('ESTRUTURA'),
  [normalizeAccount('ALVENARIA E PAINÉIS')]: normalizeAccount('ALVENARIA'),
  [normalizeAccount('ESQUADRIAS DE ALUMÍNIO')]: normalizeAccount('ESQUADRIAS METÁLICAS'),
  [normalizeAccount('ESQUADRIAS DE FERRO(PORTÕES,GRADES ETC.)')]: normalizeAccount('ESQUADRIAS METÁLICAS'),
  [normalizeAccount('PISOS(MAT+M.O.)')]: normalizeAccount('PAVIMENTAÇÃO'),
  [normalizeAccount('IMPERMEABILIZAÇÃO(MAT+M.O.)')]: normalizeAccount('IMPERMEABILIZAÇÃO'),
  [normalizeAccount('COBERTA')]: normalizeAccount('IMPERMEABILIZAÇÃO'),
  [normalizeAccount('INSTALAÇÕES ELÉTRICAS(MAT+M.O.)')]: normalizeAccount('INSTALAÇÕES'),
  [normalizeAccount('INSTALAÇÕES HIDROSSANITÁRIAS(MAT+M.O.)')]: normalizeAccount('INSTALAÇÕES'),
  [normalizeAccount('INSTALAÇÕES INCÊNDIO(MAT+M.O.)')]: normalizeAccount('INSTALAÇÕES'),
  [normalizeAccount('INSTALAÇÕES DE GÁS(MAT+M.O.)')]: normalizeAccount('INSTALAÇÕES'),
  [normalizeAccount('INSTALAÇÕES TELEFÔNICAS(MAT+M.O.)')]: normalizeAccount('INSTALAÇÕES'),
  [normalizeAccount('INSTALAÇÕES MECÂNICAS(MAT+M.O.)')]: normalizeAccount('INSTALAÇÕES'),
  [normalizeAccount('INSTALAÇÃO DE AR CONDICIONADO(MAT+M.O.)')]: normalizeAccount('INSTALAÇÕES'),
  [normalizeAccount('INSTALAÇÃO DO CANTEIRO')]: normalizeAccount('INSTALAÇÕES DE OBRA'),
  [normalizeAccount('TERRAPLANAGEM')]: normalizeAccount('MOVIMENTO DE TERRA'),
  [normalizeAccount('DESMATAMENTO/DEMOLIÇÃO')]: normalizeAccount('MOVIMENTO DE TERRA'),
  [normalizeAccount('SONDAGEM E TOPOGRAFIA')]: normalizeAccount('DESPESAS PRELIMINARES'),
  [normalizeAccount('PROJETOS(ARQ./INST./ESTRUTURAL ETC)')]: normalizeAccount('DESPESAS PRELIMINARES'),
  [normalizeAccount('ALVARAS E LICENÇAS - OBRA')]: normalizeAccount('DESPESAS PRELIMINARES'),
  [normalizeAccount('LICENÇAS E LEGALIZAÇÕES')]: normalizeAccount('DESPESAS PRELIMINARES'),
  [normalizeAccount('CONTROLE TECNOLÓGICO')]: normalizeAccount('DESPESAS GERAIS'),
  [normalizeAccount('SERVIÇO DE SEGURANÇA DE CANTEIRO')]: normalizeAccount('ADMINISTRAÇÃO DE OBRA'),
  [normalizeAccount('LIMPEZA DE OBRA')]: normalizeAccount('DESPESAS PRELIMINARES'),
  [normalizeAccount('PINTURA (MAT+M.O.)')]: normalizeAccount('PINTURA'),
  [normalizeAccount('FORROS')]: normalizeAccount('REVESTIMENTO INTERNO'),
  [normalizeAccount('PEITORIS, SOLEIRAS E CHAPIM')]: normalizeAccount('PEITORIS, SOLEIRAS E CHAPIM'),
};

export interface MeasuredSummary {
  globalProgressPercent: number;
  receita: {
    orcadoMedido: number;
    realizadoBruto: number;
    variacaoMedido: number;
    percentDesempenho: number;
  };
  custoObra: {
    orcadoMedido: number;
    realizado: number;
    variacaoMedido: number;
    percentDesempenho: number;
  };
  despesas: {
    orcadoMedido: number;
    realizado: number;
    variacaoMedido: number;
    percentDesempenho: number;
  };
  resultadoFinanceiro: {
    resultadoOperacionalMedido: number;
    resultadoOperacionalRealizado: number;
    desvioOperacionalFase: number;
    statusFase: 'economia' | 'estouro';
  };
}

/**
 * Motor de Cálculo Dinâmico da DRE com Suporte a Dupla Visão:
 * 1. Visão Orçamento Total (100% da vida da obra) vs Realizado
 * 2. Visão Orçado até a Medição Atual (Avanço Físico EAP) vs Realizado
 */
export function computeDynamicDre(
  baseLines: DreItem[],
  baseSummary: typeof ATRIUM_DRE_SUMMARY,
  incurredCosts: IncurredCost[],
  revenues: Revenue[],
  customRules: DeParaRule[] = [],
  workId: string = 'work-1',
  stages: Stage[] = [],
  workBudgetAccounts: BudgetAccount[] = [],
  workContext?: { vgvTotal?: number; contractValue?: number }
): {
  lines: DreItem[];
  summary: typeof ATRIUM_DRE_SUMMARY;
  measuredSummary: MeasuredSummary;
  hasDynamicData: boolean;
  totalCosts: number;
  totalRevenues: number;
  globalProgressPercent: number;
} {
  // Filtra estritamente para a obra ativa (work-1 aceita registros legados sem work_id)
  const isAtrium = !workId || workId === 'work-1';
  const workCosts = incurredCosts.filter((c) =>
    isAtrium ? !c.work_id || c.work_id === 'work-1' : c.work_id === workId
  );
  const workRevenues = revenues.filter((r) =>
    isAtrium ? !r.work_id || r.work_id === 'work-1' : r.work_id === workId
  );

  // Determina as etapas ativas e calcula o avanço físico ponderado da obra
  const effectiveStages =
    stages && stages.length > 0
      ? stages.filter((s) => (isAtrium ? !s.work_id || s.work_id === 'work-1' : s.work_id === workId))
      : isAtrium
      ? ATRIUM_PCO_STAGES
      : [];

  const globalProgress = calculateWeightedProgress(effectiveStages) || (isAtrium ? 46.22 : 0);

  // Mapa de avanço medido das etapas
  const stageProgressMap = new Map<string, number>();
  effectiveStages.forEach((s) => {
    stageProgressMap.set(normalizeAccount(s.name), s.progress_percent || 0);
    if (s.code) {
      stageProgressMap.set(s.code, s.progress_percent || 0);
      stageProgressMap.set(s.code.trim().toUpperCase(), s.progress_percent || 0);
    }
  });

  // 1º DE-PARA OFICIAL: BASE ORÇAMENTO -> CONTAS FINANCEIRAS / ERP
  // Para o Atrium (work-1), usa ATRIUM_BASE_ORCAMENTO_ITEMS; para as demais obras (Unique, Bela Vitta, etc.),
  // usa exclusivamente o orçamento importado da própria obra (workBudgetAccounts), nunca o do Atrium!
  const baseOrcamentoByAccount = new Map<
    string,
    { label: string; totalBudget: number; measuredBudget: number; isSalary: boolean }
  >();

  if (isAtrium) {
    ATRIUM_BASE_ORCAMENTO_ITEMS.forEach((it) => {
      const normSub = normalizeAccount(it.substageName);
      const normGroup = normalizeAccount(it.stageGroup);
      const macroCode = it.code ? it.code.split('.')[0] + '.0' : '';

      let progress: number;
      let itemMeasured: number;

      if (it.measuredPercent !== undefined) {
        progress = it.measuredPercent;
        itemMeasured =
          it.measuredAmount !== undefined
            ? it.measuredAmount
            : (it.budgetAmount || 0) * (progress / 100);
      } else {
        progress =
          (it.code ? stageProgressMap.get(it.code) : undefined) ??
          stageProgressMap.get(normSub) ??
          (macroCode ? stageProgressMap.get(macroCode) : undefined) ??
          stageProgressMap.get(normGroup) ??
          globalProgress;
        itemMeasured = (it.budgetAmount || 0) * (progress / 100);
      }

      const normAcc = normalizeAccount(it.erpAccount);
      const prev = baseOrcamentoByAccount.get(normAcc) || {
        label: it.erpAccount,
        totalBudget: 0,
        measuredBudget: 0,
        isSalary: normAcc.includes('salario'),
      };
      prev.totalBudget += it.budgetAmount || 0;
      prev.measuredBudget += itemMeasured;
      baseOrcamentoByAccount.set(normAcc, prev);
    });
  } else {
    const ownAccounts = (workBudgetAccounts || []).filter((a) => !a.work_id || a.work_id === workId);
    ownAccounts.forEach((acc) => {
      const rawErp = (acc.erp_account || '').trim();
      const rule = rawErp ? findDeParaRule(rawErp, customRules) : undefined;
      const targetLabel = rule ? rule.adjustedAccount : rawErp || 'OUTROS CUSTOS DE OBRA (SEM VÍNCULO ERP)';
      const normAcc = normalizeAccount(targetLabel);
      const normDesc = normalizeAccount(acc.description);
      const normGroup = normalizeAccount(acc.group_etapa || '');
      const cleanCode = (acc.code || '').trim().toUpperCase();
      const macroCode = cleanCode.includes('.') ? cleanCode.split('.')[0] + '.0' : '';

      const progress =
        (cleanCode ? stageProgressMap.get(cleanCode) : undefined) ??
        stageProgressMap.get(normDesc) ??
        (macroCode ? stageProgressMap.get(macroCode) : undefined) ??
        stageProgressMap.get(normGroup) ??
        (acc.progress_actual !== undefined ? Number(acc.progress_actual) : globalProgress);

      const budgetAmt = Number(acc.total_amount || 0);
      const itemMeasured = budgetAmt * (progress / 100);
      const isSalary =
        normAcc.includes('salario') ||
        normAcc.includes('maodeobra') ||
        String(acc.expense_type || '').toUpperCase().includes('MÃO DE OBRA');

      const prev = baseOrcamentoByAccount.get(normAcc) || {
        label: targetLabel,
        totalBudget: 0,
        measuredBudget: 0,
        isSalary,
      };
      prev.totalBudget += budgetAmt;
      prev.measuredBudget += itemMeasured;
      baseOrcamentoByAccount.set(normAcc, prev);
    });
  }

  const getLineMeasuredData = (lineName: string, category: string, orcadoTotal: number): { percent: number; medido: number } => {
    const norm = normalizeAccount(lineName);

    // 1º De-Para Oficial: Se a conta financeira está vinculada às subetapas/etapas da BASE ORÇAMENTO
    if (baseOrcamentoByAccount.has(norm)) {
      const baseInfo = baseOrcamentoByAccount.get(norm)!;
      if (baseInfo.totalBudget > 0) {
        const pct = (baseInfo.measuredBudget / baseInfo.totalBudget) * 100;
        return {
          percent: pct,
          medido: baseInfo.measuredBudget,
        };
      }
      return { percent: 0, medido: 0 };
    }

    // Se houver alias direto para etapa da EAP
    const mappedKey = ACCOUNT_STAGE_ALIASES[norm] || norm;
    if (stageProgressMap.has(mappedKey)) {
      const pct = stageProgressMap.get(mappedKey)!;
      return {
        percent: pct,
        medido: orcadoTotal * (pct / 100),
      };
    }

    // Para itens Extra-Obra (Receitas, Deduções, Despesas Gerais e Comerciais)
    return {
      percent: globalProgress,
      medido: orcadoTotal * (globalProgress / 100),
    };
  };

  const hasDynamicData = workCosts.length > 0 || workRevenues.length > 0;

  // 1. Mapeia e acumula valores reais por conta ajustada (De-Para)
  const amountMap = new Map<string, number>();
  let totalCostsSum = 0;
  let totalRevenuesSum = 0;

  if (hasDynamicData) {
    // Acumula Custos e Despesas
    workCosts.forEach((cost) => {
      const rawAccount = cost.erp_account_code || cost.description || '';
      const rule = findDeParaRule(rawAccount, customRules);
      const targetAccount = rule ? rule.adjustedAccount : rawAccount;
      const key = normalizeAccount(targetAccount);
      const val = Number(cost.net_value || cost.gross_value || 0);

      totalCostsSum += val;
      amountMap.set(key, (amountMap.get(key) || 0) + val);
    });

    // Acumula Receitas
    workRevenues.forEach((rev) => {
      const val = Number(rev.recognized_value || rev.contracted_value || 0);
      const desc = (rev.description || '').toLowerCase();
      totalRevenuesSum += val;

      let targetAccount = 'RECEITA DE VENDAS DE IMÓVEIS';
      if (desc.includes('juros') || desc.includes('multa') || desc.includes('rendimento')) {
        targetAccount = 'OUTRAS RECEITAS NÃO OPERACIONAIS';
      }
      const key = normalizeAccount(targetAccount);
      amountMap.set(key, (amountMap.get(key) || 0) + val);
    });
  }

  // 2. Clona e atualiza todas as contas analíticas (folhas) com ambas as visões
  // REGRA CRÍTICA: Para obras diferentes do Atrium (ex.: Bela Vitta, Unique), o realizado financeiro vem
  // EXCLUSIVAMENTE de lançamentos reais do ERP (workCosts/workRevenues). Se não houver ERP importado, realizado = 0!
  const allowStaticAtriumFallback = isAtrium && !hasDynamicData;
  const matchedNonAtriumBudgetKeys = new Set<string>();

  const updatedLines: DreItem[] = baseLines.map((line) => {
    const cloned = { ...line };
    const lineKey = normalizeAccount(cloned.name);

    // Para obras não-Atrium, substitui o orçamento estático do Atrium pelo orçamento próprio da obra
    if (!isAtrium) {
      if (!cloned.isGroup && !cloned.isTotal) {
        if (lineKey === normalizeAccount('RECEITA DE VENDAS DE IMÓVEIS')) {
          cloned.orcado = workContext?.vgvTotal || 0;
        } else if (
          (cloned.category === 'custo_obra' || cloned.category === 'CUSTOS') &&
          baseOrcamentoByAccount.has(lineKey)
        ) {
          cloned.orcado = baseOrcamentoByAccount.get(lineKey)!.totalBudget;
          matchedNonAtriumBudgetKeys.add(lineKey);
        } else {
          cloned.orcado = 0;
        }
      } else {
        cloned.orcado = 0;
      }
    }

    const measuredData = getLineMeasuredData(cloned.name, cloned.category, cloned.orcado);
    const measuredPercent = measuredData.percent;
    const orcadoMedido = measuredData.medido;

    if (!cloned.isGroup && !cloned.isTotal) {
      const realVal = hasDynamicData
        ? amountMap.get(lineKey) || 0
        : allowStaticAtriumFallback
        ? cloned.realizado
        : 0;

      cloned.realizado = realVal;
      cloned.variacao = realVal - cloned.orcado;
      cloned.percentRealizado =
        cloned.orcado > 0 ? (realVal / cloned.orcado) * 100 : realVal > 0 ? 100 : 0;

      // Métricas da Visão de Medição EAP
      cloned.measuredPercent = measuredPercent;
      cloned.orcadoMedido = orcadoMedido;
      cloned.variacaoMedido = realVal - orcadoMedido;
      cloned.percentDesempenhoMedido =
        orcadoMedido > 0 ? (realVal / orcadoMedido) * 100 : realVal > 0 ? 100 : 0;
    } else {
      if (!isAtrium) {
        cloned.realizado = 0;
      }
      cloned.measuredPercent = measuredPercent;
      cloned.orcadoMedido = orcadoMedido;
    }
    return cloned;
  });

  // Para obras não-Atrium, caso existam contas ERP no orçamento importado que não constavam nas linhas-modelo do Atrium,
  // insere-as dinamicamente no subgrupo de Materiais/Serviços (ou Mão de Obra) para fechar 100% do orçamento da obra.
  if (!isAtrium && baseOrcamentoByAccount.size > 0) {
    const extraLeaves: Array<{ targetSubgroup: string; item: DreItem }> = [];
    let extraSeq = 1;
    baseOrcamentoByAccount.forEach((info, normAcc) => {
      if (matchedNonAtriumBudgetKeys.has(normAcc) || info.totalBudget <= 0) return;
      const realVal = hasDynamicData ? amountMap.get(normAcc) || 0 : 0;
      const pctMed = info.totalBudget > 0 ? (info.measuredBudget / info.totalBudget) * 100 : 0;
      const targetSubgroup = info.isSalary
        ? 'CUSTO COM MÃO DE OBRA'
        : 'MATERIAIS E SERVIÇOS DE EXECUÇÃO DE OBRA';
      extraLeaves.push({
        targetSubgroup,
        item: {
          id: `dre-extra-${workId}-${extraSeq++}`,
          rowNumber: 900 + extraSeq,
          name: info.label,
          orcado: Number(info.totalBudget.toFixed(2)),
          realizado: realVal,
          variacao: realVal - info.totalBudget,
          percentRealizado: info.totalBudget > 0 ? (realVal / info.totalBudget) * 100 : 0,
          level: 3,
          isGroup: false,
          isTotal: false,
          category: 'custo_obra',
          subgroup: targetSubgroup,
          measuredPercent: pctMed,
          orcadoMedido: info.measuredBudget,
          variacaoMedido: realVal - info.measuredBudget,
          percentDesempenhoMedido: info.measuredBudget > 0 ? (realVal / info.measuredBudget) * 100 : 0,
        },
      });
    });

    extraLeaves.forEach(({ targetSubgroup, item }) => {
      const subIdx = updatedLines.findIndex(
        (l) => l.isGroup && l.level === 2 && normalizeAccount(l.name) === normalizeAccount(targetSubgroup)
      );
      if (subIdx >= 0) {
        updatedLines.splice(subIdx + 1, 0, item);
      }
    });
  }

  // 3. Recalcula Subgrupos (Nível 2) somando as contas analíticas filhas
  updatedLines
    .filter((l) => l.isGroup && l.level === 2)
    .forEach((group) => {
      const gNorm = normalizeAccount(group.name);
      const children = updatedLines.filter(
        (l) => !l.isGroup && normalizeAccount(l.subgroup) === gNorm
      );
      const sumRealizado = children.reduce((s, c) => s + (c.realizado || 0), 0);
      const sumOrcadoMedido = children.reduce((s, c) => s + (c.orcadoMedido || 0), 0);
      const sumOrcado = children.reduce((s, c) => s + (c.orcado || 0), 0);

      if (!isAtrium) {
        group.orcado = sumOrcado;
      }
      group.realizado = sumRealizado;
      group.variacao = sumRealizado - group.orcado;
      group.percentRealizado =
        group.orcado > 0 ? (sumRealizado / group.orcado) * 100 : sumRealizado > 0 ? 100 : 0;

      group.orcadoMedido = sumOrcadoMedido;
      group.variacaoMedido = sumRealizado - sumOrcadoMedido;
      group.percentDesempenhoMedido =
        sumOrcadoMedido > 0 ? (sumRealizado / sumOrcadoMedido) * 100 : sumRealizado > 0 ? 100 : 0;
      group.measuredPercent =
        group.orcado > 0 ? (sumOrcadoMedido / group.orcado) * 100 : globalProgress;
    });

  // 4. Recalcula Grupos Mestres (Nível 1) somando todas as contas filhas analíticas
  const l1Indices: number[] = [];
  updatedLines.forEach((l, idx) => {
    if (l.level === 1) {
      l1Indices.push(idx);
    }
  });

  l1Indices.forEach((startIdx, i) => {
    const master = updatedLines[startIdx];
    if (!master.isGroup) return; // Totais são calculados no passo 5

    const nextIdx = l1Indices[i + 1] ?? updatedLines.length;
    const slice = updatedLines.slice(startIdx + 1, nextIdx);
    const leafItems = slice.filter((l) => !l.isGroup && !l.isTotal);

    if (leafItems.length > 0) {
      const sumRealizado = leafItems.reduce((s, c) => s + (c.realizado || 0), 0);
      const sumOrcadoMedido = leafItems.reduce((s, c) => s + (c.orcadoMedido || 0), 0);
      const sumOrcado = leafItems.reduce((s, c) => s + (c.orcado || 0), 0);

      master.realizado = sumRealizado;
      if (!isAtrium || (master.orcado === 0 && sumOrcado > 0)) {
        master.orcado = sumOrcado;
      }
      master.variacao = sumRealizado - master.orcado;
      master.percentRealizado =
        master.orcado > 0 ? (sumRealizado / master.orcado) * 100 : sumRealizado > 0 ? 100 : 0;

      master.orcadoMedido = sumOrcadoMedido;
      master.variacaoMedido = sumRealizado - sumOrcadoMedido;
      master.percentDesempenhoMedido =
        sumOrcadoMedido > 0 ? (sumRealizado / sumOrcadoMedido) * 100 : sumRealizado > 0 ? 100 : 0;
      master.measuredPercent =
        master.orcado > 0 ? (sumOrcadoMedido / master.orcado) * 100 : globalProgress;
    }
  });

  // 5. Linhas de Totais e Indicadores Chave
  const recLine = updatedLines.find((l) => l.name === 'RECEITAS');
  const dedLine = updatedLines.find((l) => l.name === 'DEDUÇÕES DA RECEITA');
  const custoObraLine = updatedLines.find((l) => l.name.includes('CUSTOS (ORÇAMENTO'));
  const despLine = updatedLines.find((l) => l.name === 'DESPESAS');
  const recFinLine = updatedLines.find((l) => l.name === 'RECEITAS FINANCEIRAS');
  const despNaoOpLine = updatedLines.find((l) => l.name.includes('DESPESAS NÃO OPERACIONAIS'));
  const investLine = updatedLines.find((l) => l.name.includes('INVESTIMENTOS - IMOBILIZADO'));
  const empLine = updatedLines.find((l) => l.name === 'EMPRESTIMOS');
  const movCapLine = updatedLines.find((l) => l.name === 'MOVIMENTAÇÃO DE CAPITAL');

  // 1. Receita Líquida
  const recVal = recLine ? recLine.realizado : (hasDynamicData ? totalRevenuesSum : (allowStaticAtriumFallback ? baseSummary.receita.realizadoBruto : 0));
  const dedVal = dedLine ? dedLine.realizado : (allowStaticAtriumFallback ? baseSummary.receita.deducoesRealizado : 0);
  const custoObraVal = custoObraLine ? custoObraLine.realizado : (allowStaticAtriumFallback ? baseSummary.custoObra.realizado : 0);
  const despVal = despLine ? despLine.realizado : (allowStaticAtriumFallback ? baseSummary.despesas.realizado : 0);
  const recLiquida = recVal - dedVal;

  const recLiquidaReal = (recLine?.realizado || 0) - (dedLine?.realizado || 0);
  const recLiquidaOrc = (recLine?.orcado || 0) - (dedLine?.orcado || 0);
  const recLiquidaMed = (recLine?.orcadoMedido || 0) - (dedLine?.orcadoMedido || 0);

  // 2. Resultado Operacional = Receita Líquida - Custo Obra - Despesas
  const resOpReal = recLiquidaReal - (custoObraLine?.realizado || 0) - (despLine?.realizado || 0);
  const resOpOrc = recLiquidaOrc - (custoObraLine?.orcado || 0) - (despLine?.orcado || 0);
  const resOpMed = recLiquidaMed - (custoObraLine?.orcadoMedido || 0) - (despLine?.orcadoMedido || 0);

  // 3. Resultado Não Operacional = Receitas Financeiras - Despesas Não Operacionais
  const resNaoOpReal = (recFinLine?.realizado || 0) - (despNaoOpLine?.realizado || 0);
  const resNaoOpOrc = (recFinLine?.orcado || 0) - (despNaoOpLine?.orcado || 0);
  const resNaoOpMed = (recFinLine?.orcadoMedido || 0) - (despNaoOpLine?.orcadoMedido || 0);

  // 4. Resultado de Investimento = - Investimentos
  const resInvestReal = -(investLine?.realizado || 0);
  const resInvestOrc = -(investLine?.orcado || 0);
  const resInvestMed = -(investLine?.orcadoMedido || 0);

  // 5. Resultado Financiamentos = Empréstimos + Movimentação de Capital
  const resFinReal = (empLine?.realizado || 0) + (movCapLine?.realizado || 0);
  const resFinOrc = (empLine?.orcado || 0) + (movCapLine?.orcado || 0);
  const resFinMed = (empLine?.orcadoMedido || 0) + (movCapLine?.orcadoMedido || 0);

  // 6. Resultado Mensal / Líquido = Resultado Operacional + Resultado Não Operacional + Investimentos + Financiamentos
  const resMensalReal = resOpReal + resNaoOpReal + resInvestReal + resFinReal;
  const resMensalOrc = resOpOrc + resNaoOpOrc + resInvestOrc + resFinOrc;
  const resMensalMed = resOpMed + resNaoOpMed + resInvestMed + resFinMed;

  const setTotalLineValues = (matcher: (name: string) => boolean, real: number, orc: number, med: number) => {
    const line = updatedLines.find((l) => matcher(l.name));
    if (line) {
      line.realizado = real;
      if (orc !== 0 || line.orcado === 0) {
        line.orcado = orc;
      }
      line.variacao = real - line.orcado;
      line.percentRealizado = line.orcado !== 0 ? (real / line.orcado) * 100 : 0;
      line.orcadoMedido = med;
      line.variacaoMedido = real - med;
      line.percentDesempenhoMedido = med !== 0 ? (real / med) * 100 : 0;
      line.measuredPercent = line.orcado !== 0 ? (med / line.orcado) * 100 : globalProgress;
    }
  };

  setTotalLineValues((n) => n === '(=) RECEITA LÍQUIDA' || n.includes('RECEITA LÍQUIDA'), recLiquidaReal, recLiquidaOrc, recLiquidaMed);
  setTotalLineValues((n) => n === '(=)RESULTADO OPERACIONAL' || n === 'RESULTADO OPERACIONAL', resOpReal, resOpOrc, resOpMed);
  setTotalLineValues((n) => n.includes('RESULTADO NÃO OPERACIONAL'), resNaoOpReal, resNaoOpOrc, resNaoOpMed);
  setTotalLineValues((n) => n.includes('RESULTADO DE INVESTIMENTO'), resInvestReal, resInvestOrc, resInvestMed);
  setTotalLineValues((n) => n.includes('RESULTADO FINANCIAMENTOS'), resFinReal, resFinOrc, resFinMed);
  setTotalLineValues((n) => n.includes('RESULTADO MENSAL') || n.includes('RESULTADO LÍQUIDO'), resMensalReal, resMensalOrc, resMensalMed);

  // 6. Recalcula o Summary dos Cards do Topo
  const matServLine = updatedLines.find(
    (l) => l.name === 'MATERIAIS E SERVIÇOS DE EXECUÇÃO DE OBRA'
  );
  const maoDeObraLine = updatedLines.find((l) => l.name === 'CUSTO COM MÃO DE OBRA');
  const admObraLine = updatedLines.find((l) => l.name === 'CUSTOS ADMINISTRATIVO DE OBRA');
  const terrenosLine = updatedLines.find(
    (l) => l.name === 'CUSTOS COM TERRENOS E LEGALIZAÇÕES'
  );

  const comissoesLine = updatedLines.find(
    (l) => l.name === 'DESPESAS VARIÁVEIS COM VENDAS'
  );
  const mktLine = updatedLines.find((l) => l.name === 'DESPESAS COMERCIAIS E MARKETING');
  const admSedeLine = updatedLines.find((l) => l.name === 'DESPESAS ADMINISTRATIVAS');

  const safePct = (num: number, den: number) => (den > 0 ? (num / den) * 100 : 0);

  const recOrcBruto = isAtrium ? baseSummary.receita.orcadoBruto : (recLine?.orcado || workContext?.vgvTotal || 0);
  const dedOrc = isAtrium ? baseSummary.receita.deducoesOrcado : (dedLine?.orcado || 0);
  const recLiquidaOrcSummary = recOrcBruto - dedOrc;
  const custoObraOrcSummary = isAtrium
    ? baseSummary.custoObra.orcado
    : (custoObraLine?.orcado || workContext?.contractValue || 0);
  const despOrcSummary = isAtrium ? baseSummary.despesas.orcado : (despLine?.orcado || 0);

  const matServOrc = isAtrium ? baseSummary.custoObra.materiaisServicos.orcado : (matServLine?.orcado || 0);
  const maoDeObraOrc = isAtrium ? baseSummary.custoObra.maoDeObra.orcado : (maoDeObraLine?.orcado || 0);
  const admObraOrc = isAtrium ? baseSummary.custoObra.admObra.orcado : (admObraLine?.orcado || 0);
  const terrenosOrc = isAtrium ? baseSummary.custoObra.terrenosLegalizacoes.orcado : (terrenosLine?.orcado || 0);

  const comissoesOrc = isAtrium ? baseSummary.despesas.comissoesVendas.orcado : (comissoesLine?.orcado || 0);
  const mktOrc = isAtrium ? baseSummary.despesas.comerciaisMkt.orcado : (mktLine?.orcado || 0);
  const admSedeOrc = isAtrium ? baseSummary.despesas.administrativasSede.orcado : (admSedeLine?.orcado || 0);

  const matServReal = matServLine ? matServLine.realizado : (allowStaticAtriumFallback ? baseSummary.custoObra.materiaisServicos.realizado : 0);
  const maoDeObraReal = maoDeObraLine ? maoDeObraLine.realizado : (allowStaticAtriumFallback ? baseSummary.custoObra.maoDeObra.realizado : 0);
  const admObraReal = admObraLine ? admObraLine.realizado : (allowStaticAtriumFallback ? baseSummary.custoObra.admObra.realizado : 0);
  const terrenosReal = terrenosLine ? terrenosLine.realizado : (allowStaticAtriumFallback ? baseSummary.custoObra.terrenosLegalizacoes.realizado : 0);
  const comissoesReal = comissoesLine ? comissoesLine.realizado : (allowStaticAtriumFallback ? baseSummary.despesas.comissoesVendas.realizado : 0);
  const mktReal = mktLine ? mktLine.realizado : (allowStaticAtriumFallback ? baseSummary.despesas.comerciaisMkt.realizado : 0);
  const admSedeReal = admSedeLine ? admSedeLine.realizado : (allowStaticAtriumFallback ? baseSummary.despesas.administrativasSede.realizado : 0);

  const resOpOrcSummary = isAtrium
    ? baseSummary.resultadoFinanceiro.resultadoOperacionalOrcado
    : recLiquidaOrcSummary - custoObraOrcSummary - despOrcSummary;

  const updatedSummary = {
    ...baseSummary,
    receita: {
      ...baseSummary.receita,
      orcadoBruto: recOrcBruto,
      realizadoBruto: recVal,
      variacaoBruta: recVal - recOrcBruto,
      percentBruto: safePct(recVal, recOrcBruto),
      deducoesOrcado: dedOrc,
      deducoesRealizado: dedVal,
      liquidaOrcado: recLiquidaOrcSummary,
      liquidaRealizado: recLiquida,
      liquidaPercent: safePct(recLiquida, recLiquidaOrcSummary),
    },
    custoObra: {
      ...baseSummary.custoObra,
      orcado: custoObraOrcSummary,
      realizado: custoObraVal,
      variacao: custoObraVal - custoObraOrcSummary,
      percent: safePct(custoObraVal, custoObraOrcSummary),
      materiaisServicos: {
        ...baseSummary.custoObra.materiaisServicos,
        orcado: matServOrc,
        realizado: matServReal,
        percent: safePct(matServReal, matServOrc),
      },
      maoDeObra: {
        ...baseSummary.custoObra.maoDeObra,
        orcado: maoDeObraOrc,
        realizado: maoDeObraReal,
        percent: safePct(maoDeObraReal, maoDeObraOrc),
      },
      admObra: {
        ...baseSummary.custoObra.admObra,
        orcado: admObraOrc,
        realizado: admObraReal,
        percent: safePct(admObraReal, admObraOrc),
      },
      terrenosLegalizacoes: {
        ...baseSummary.custoObra.terrenosLegalizacoes,
        orcado: terrenosOrc,
        realizado: terrenosReal,
        percent: safePct(terrenosReal, terrenosOrc),
      },
    },
    despesas: {
      ...baseSummary.despesas,
      orcado: despOrcSummary,
      realizado: despVal,
      variacao: despVal - despOrcSummary,
      percent: safePct(despVal, despOrcSummary),
      impostosReceita: {
        ...baseSummary.despesas.impostosReceita,
        orcado: dedOrc,
        realizado: dedVal,
        percent: safePct(dedVal, dedOrc),
      },
      comissoesVendas: {
        ...baseSummary.despesas.comissoesVendas,
        orcado: comissoesOrc,
        realizado: comissoesReal,
        percent: safePct(comissoesReal, comissoesOrc),
      },
      comerciaisMkt: {
        ...baseSummary.despesas.comerciaisMkt,
        orcado: mktOrc,
        realizado: mktReal,
        percent: safePct(mktReal, mktOrc),
      },
      administrativasSede: {
        ...baseSummary.despesas.administrativasSede,
        orcado: admSedeOrc,
        realizado: admSedeReal,
        percent: safePct(admSedeReal, admSedeOrc),
      },
    },
    resultadoFinanceiro: {
      ...baseSummary.resultadoFinanceiro,
      resultadoOperacionalOrcado: resOpOrcSummary,
      resultadoOperacionalRealizado: resOpReal,
      margemOperacionalOrcada: safePct(resOpOrcSummary, recLiquidaOrcSummary),
      margemOperacionalRealizada: recLiquida > 0 ? (resOpReal / recLiquida) * 100 : 0,
      resultadoNaoOperacionalRealizado: resNaoOpReal,
      resultadoInvestimentoRealizado: resInvestReal,
      resultadoCaixaOrcado: resMensalOrc,
      resultadoCaixaRealizado: resMensalReal,
    },
  };

  const recMedida = recLine ? recLine.orcadoMedido || 0 : (recOrcBruto * (globalProgress / 100));
  const custoObraMedido = custoObraLine ? custoObraLine.orcadoMedido || 0 : (custoObraOrcSummary * (globalProgress / 100));
  const despMedido = despLine ? despLine.orcadoMedido || 0 : (despOrcSummary * (globalProgress / 100));

  const measuredSummary: MeasuredSummary = {
    globalProgressPercent: globalProgress,
    receita: {
      orcadoMedido: recMedida,
      realizadoBruto: recVal,
      variacaoMedido: recVal - recMedida,
      percentDesempenho: recMedida > 0 ? (recVal / recMedida) * 100 : 0,
    },
    custoObra: {
      orcadoMedido: custoObraMedido,
      realizado: custoObraVal,
      variacaoMedido: custoObraVal - custoObraMedido,
      percentDesempenho: custoObraMedido > 0 ? (custoObraVal / custoObraMedido) * 100 : 0,
    },
    despesas: {
      orcadoMedido: despMedido,
      realizado: despVal,
      variacaoMedido: despVal - despMedido,
      percentDesempenho: despMedido > 0 ? (despVal / despMedido) * 100 : 0,
    },
    resultadoFinanceiro: {
      resultadoOperacionalMedido: resOpMed,
      resultadoOperacionalRealizado: resOpReal,
      desvioOperacionalFase: resOpReal - resOpMed,
      statusFase: (resOpReal - resOpMed) >= 0 ? 'economia' : 'estouro',
    },
  };

  return {
    lines: updatedLines,
    summary: updatedSummary,
    measuredSummary,
    hasDynamicData,
    totalCosts: totalCostsSum,
    totalRevenues: totalRevenuesSum,
    globalProgressPercent: globalProgress,
  };
}
