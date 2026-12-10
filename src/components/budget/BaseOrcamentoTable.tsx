import React, { useState, useMemo, useEffect } from 'react';
import {
  ATRIUM_BASE_ORCAMENTO_GROUPS,
  ATRIUM_BASE_ORCAMENTO_ITEMS,
  BaseBudgetItem,
  BaseBudgetGroup,
} from '../../lib/atrium-base-orcamento';
import { ATRIUM_DEPARA_RULES } from '../../lib/atrium-real-data';
import { useData } from '../../contexts/DataContext';
import { formatBRL } from '../../lib/utils';
import {
  Search,
  Filter,
  Layers,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  TrendingUp,
  UploadCloud,
} from 'lucide-react';

interface BaseOrcamentoTableProps {
  workId?: string;
  workName?: string;
  onOpenNewVersion?: () => void;
  onOpenImport?: () => void;
  readOnly?: boolean;
}

export const BaseOrcamentoTable: React.FC<BaseOrcamentoTableProps> = ({
  workId = 'work-1',
  workName = 'Atrium Select',
  onOpenNewVersion,
  onOpenImport,
  readOnly = false,
}) => {
  const { budgetAccounts, budgetItems, stages, erpCostAccounts, linkBudgetAccountToErp } = useData();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('todos');
  const [selectedType, setSelectedType] = useState<string>('todos');
  const [erpLinkFilter, setErpLinkFilter] = useState<'todos' | 'sem_vinculo' | 'vinculados'>('todos');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Lista consolidada das Contas ERP oficiais para o seletor de vínculo De-Para
  const officialErpAccounts = useMemo(() => {
    const set = new Set<string>();
    ATRIUM_BASE_ORCAMENTO_ITEMS.forEach((it) => {
      if (it.erpAccount && it.erpAccount.trim()) set.add(it.erpAccount.trim());
    });
    ATRIUM_DEPARA_RULES.forEach((r) => {
      if (r.isObra && r.adjustedAccount && r.adjustedAccount.trim()) set.add(r.adjustedAccount.trim());
    });
    (erpCostAccounts || []).forEach((e) => {
      const label = (e.description || e.name || '').trim();
      if (label) set.add(label);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [erpCostAccounts]);

  const isWorkUsingBudgetAccounts = useMemo(
    () => budgetAccounts.some((a) => a.work_id === workId),
    [budgetAccounts, workId]
  );

  // Mapa de progresso vivo das subetapas da EAP (para sincronizar Material + Salários - Obra em tempo real!)
  const liveStageProgressLookup = useMemo(() => {
    const norm = (txt?: string) =>
      String(txt || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/^\d{1,2}\.\d{1,2}\s+/, '')
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .trim();

    const workStages = stages.filter((s) => s.work_id === workId);
    const parentNameById = new Map<string, string>();
    workStages.filter((s) => !s.parent_id).forEach((m) => parentNameById.set(m.id, norm(m.name)));

    const byCode = new Map<string, number>();
    const byGroupAndName = new Map<string, number>();

    workStages.forEach((st) => {
      if (!st.parent_id) return;
      const pct = Number(st.progress_percent ?? 0);
      const codeKey = String(st.code || '').trim().toUpperCase();
      if (codeKey) byCode.set(codeKey, pct);
      const pName = parentNameById.get(st.parent_id) || '';
      const sName = norm(st.name);
      if (pName && sName) byGroupAndName.set(`${pName}||${sName}`, pct);
    });

    const resolve = (code: string, groupName: string, substageName: string, fallbackPct?: number): number => {
      const cKey = String(code || '').trim().toUpperCase();
      if (cKey && byCode.has(cKey)) return byCode.get(cKey)!;
      const gKey = `${norm(groupName)}||${norm(substageName)}`;
      if (byGroupAndName.has(gKey)) return byGroupAndName.get(gKey)!;
      return fallbackPct ?? 0;
    };

    return { resolve, hasLiveStages: byCode.size > 0 || byGroupAndName.size > 0 };
  }, [stages, workId]);

  // Constrói os grupos de orçamento dinamicamente para a obra selecionada
  const activeGroups: BaseBudgetGroup[] = useMemo(() => {
    const isAtrium = workId === 'work-1';
    const workAccounts = budgetAccounts.filter((a) => a.work_id === workId);

    const enrichAtriumGroupsWithLiveProgress = (groups: BaseBudgetGroup[]): BaseBudgetGroup[] => {
      if (!liveStageProgressLookup.hasLiveStages) return groups;
      return groups.map((g) => {
        const items = g.items.map((it) => {
          const pct = liveStageProgressLookup.resolve(it.code, g.name, it.substageName, it.measuredPercent);
          return {
            ...it,
            measuredPercent: pct,
            measuredAmount: (it.budgetAmount * pct) / 100,
          };
        });
        const totalMeasured = items.reduce((s, i) => s + (i.measuredAmount || 0), 0);
        return { ...g, items, totalMeasured };
      });
    };

    // Para o Atrium (work-1), se não houver importação customizada substituindo as 298 contas, usa os grupos oficiais
    if (isAtrium && workAccounts.length === 0) {
      return enrichAtriumGroupsWithLiveProgress(ATRIUM_BASE_ORCAMENTO_GROUPS);
    }

    // Se a obra tiver contas em budgetAccounts (vindas do Supabase ou de importação PCO)
    if (workAccounts.length > 0 && (!isAtrium || workAccounts.some((a) => a.id.startsWith('ba-work-1-')))) {
      const groupMap = new Map<string, BaseBudgetItem[]>();
      workAccounts.forEach((acc, idx) => {
        const gName = acc.group_etapa || 'ORÇAMENTO GERAL';
        if (!groupMap.has(gName)) groupMap.set(gName, []);
        const val = Number(acc.total_amount || 0);
        const expType = (acc.expense_type || 'MATERIAL').toUpperCase();
        const itemCode = acc.code || acc.account_code || `${String(idx + 1).padStart(2, '0')}.01`;
        const livePct = liveStageProgressLookup.resolve(itemCode, gName, acc.description, acc.progress_actual);
        groupMap.get(gName)!.push({
          id: acc.id || `item-${workId}-${idx}`,
          code: itemCode,
          substageName: acc.description,
          erpAccount: (acc.erp_account || '').trim(),
          unit: acc.unit || 'VB',
          quantity: Number(acc.quantity || 1),
          maoAmount: expType.includes('MÃO') || expType.includes('MAO') ? val : 0,
          matAmount: expType.includes('MÃO') || expType.includes('MAO') ? 0 : val,
          totalAmount: val,
          budgetAmount: val,
          stageGroup: gName,
          expenseType: expType,
          measuredPercent: livePct,
          measuredAmount: (val * livePct) / 100,
        });
      });

      return Array.from(groupMap.entries()).map(([name, items], gIdx) => {
        const totalMat = items.reduce((s, i) => s + i.matAmount, 0);
        const totalMao = items.reduce((s, i) => s + i.maoAmount, 0);
        const totalBudget = items.reduce((s, i) => s + i.budgetAmount, 0);
        const totalMeasured = items.reduce((s, i) => s + (i.measuredAmount || 0), 0);
        return {
          name,
          code: `${String(gIdx + 1).padStart(2, '0')}.00`,
          itemsCount: items.length,
          totalMat,
          totalMao,
          totalBudget,
          totalMeasured,
          items,
        };
      });
    }

    if (isAtrium) {
      return enrichAtriumGroupsWithLiveProgress(ATRIUM_BASE_ORCAMENTO_GROUPS);
    }

    // Fallback para obras que ainda não importaram planilha PCO completa mas possuem budgetItems ou stages
    const workBudgetItems = budgetItems.filter((b) => b.work_id === workId);
    const workStages = stages.filter((s) => s.work_id === workId);

    if (workBudgetItems.length > 0) {
      const groupMap = new Map<string, BaseBudgetItem[]>();
      workBudgetItems.forEach((bi, idx) => {
        const st = workStages.find((s) => s.id === bi.stage_id);
        const gName = st?.name || (bi.cost_group || 'ETAPA GERAL').toUpperCase();
        if (!groupMap.has(gName)) groupMap.set(gName, []);
        const val = Number(bi.total_planned || 0);
        const isMao = bi.cost_group === 'mao_de_obra' || bi.cost_group === 'empreiteiro';
        groupMap.get(gName)!.push({
          id: bi.id || `bi-${workId}-${idx}`,
          code: st?.code ? `${st.code}.${idx + 1}` : `${String(idx + 1).padStart(2, '0')}.01`,
          substageName: bi.description,
          erpAccount: bi.cost_center || 'Custo de Obra',
          unit: bi.unit || 'VB',
          quantity: Number(bi.quantity_planned || 1),
          maoAmount: isMao ? val : 0,
          matAmount: isMao ? 0 : val,
          totalAmount: val,
          budgetAmount: val,
          stageGroup: gName,
          expenseType: isMao ? 'MÃO DE OBRA' : 'MATERIAL',
        });
      });

      return Array.from(groupMap.entries()).map(([name, items], gIdx) => ({
        name,
        code: `${String(gIdx + 1).padStart(2, '0')}.00`,
        itemsCount: items.length,
        totalMat: items.reduce((s, i) => s + i.matAmount, 0),
        totalMao: items.reduce((s, i) => s + i.maoAmount, 0),
        totalBudget: items.reduce((s, i) => s + i.budgetAmount, 0),
        items,
      }));
    }

    if (workStages.length > 0) {
      return workStages.map((st, idx) => {
        const val = Number(st.budget_planned || 0);
        const item: BaseBudgetItem = {
          id: st.id,
          code: st.code || `${String(idx + 1).padStart(2, '0')}.01`,
          substageName: st.name,
          erpAccount: 'Custo de Obra',
          unit: 'VB',
          quantity: 1,
          maoAmount: 0,
          matAmount: val,
          totalAmount: val,
          budgetAmount: val,
          stageGroup: st.name,
          expenseType: 'MATERIAL',
        };
        return {
          name: st.name,
          code: st.code || `${String(idx + 1).padStart(2, '0')}.00`,
          itemsCount: 1,
          totalMat: val,
          totalMao: 0,
          totalBudget: val,
          items: [item],
        };
      });
    }

    return [];
  }, [workId, budgetAccounts, budgetItems, stages, liveStageProgressLookup]);

  useEffect(() => {
    setSelectedGroup('todos');
    setErpLinkFilter('todos');
    const init: Record<string, boolean> = {};
    activeGroups.forEach((g) => {
      init[g.name] = true;
    });
    setExpandedGroups(init);
  }, [workId, activeGroups.length]);

  const toggleGroup = (groupName: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupName]: !prev[groupName],
    }));
  };

  const expandAll = () => {
    const all: Record<string, boolean> = {};
    activeGroups.forEach((g) => {
      all[g.name] = true;
    });
    setExpandedGroups(all);
  };

  const collapseAll = () => {
    setExpandedGroups({});
  };

  const isItemLinkedToErp = (erpAccount?: string) => {
    const clean = (erpAccount || '').trim();
    return Boolean(clean && clean !== '—' && clean.toLowerCase() !== 'sem vínculo erp');
  };

  // Filtered items
  const filteredGroups = useMemo(() => {
    return activeGroups
      .map((group) => {
        if (selectedGroup !== 'todos' && group.name !== selectedGroup) {
          return null;
        }

        const matchingItems = group.items.filter((item) => {
          const linked = isItemLinkedToErp(item.erpAccount);
          const matchesLink =
            erpLinkFilter === 'todos' ||
            (erpLinkFilter === 'vinculados' && linked) ||
            (erpLinkFilter === 'sem_vinculo' && !linked);

          const matchesSearch =
            item.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
            item.substageName.toLowerCase().includes(searchTerm.toLowerCase()) ||
            item.erpAccount.toLowerCase().includes(searchTerm.toLowerCase()) ||
            item.stageGroup.toLowerCase().includes(searchTerm.toLowerCase());

          const matchesType =
            selectedType === 'todos' ||
            item.expenseType.toUpperCase() === selectedType.toUpperCase();

          return matchesLink && matchesSearch && matchesType;
        });

        if (matchingItems.length === 0 && (searchTerm || selectedType !== 'todos' || erpLinkFilter !== 'todos')) {
          return null;
        }

        const totalBudgetFiltered = matchingItems.reduce((acc, it) => acc + it.budgetAmount, 0);
        const totalMeasuredFiltered = matchingItems.reduce((acc, it) => acc + (it.measuredAmount || 0), 0);
        const measuredPctFiltered = totalBudgetFiltered > 0 ? (totalMeasuredFiltered / totalBudgetFiltered) * 100 : 0;
        return {
          ...group,
          items: matchingItems,
          unlinkedInGroup: matchingItems.filter((it) => !isItemLinkedToErp(it.erpAccount)).length,
          totalBudgetFiltered,
          totalMeasuredFiltered,
          measuredPctFiltered,
          totalMatFiltered: matchingItems.reduce((acc, it) => acc + it.matAmount, 0),
          totalMaoFiltered: matchingItems.reduce((acc, it) => acc + it.maoAmount, 0),
        };
      })
      .filter(Boolean) as (BaseBudgetGroup & {
      unlinkedInGroup: number;
      totalBudgetFiltered: number;
      totalMeasuredFiltered: number;
      measuredPctFiltered: number;
      totalMatFiltered: number;
      totalMaoFiltered: number;
    })[];
  }, [activeGroups, searchTerm, selectedGroup, selectedType, erpLinkFilter]);

  const currentTotalBudget = filteredGroups.reduce((acc, g) => acc + g.totalBudgetFiltered, 0);
  const currentTotalMeasured = filteredGroups.reduce((acc, g) => acc + g.totalMeasuredFiltered, 0);
  const currentMeasuredPct = currentTotalBudget > 0 ? (currentTotalMeasured / currentTotalBudget) * 100 : 0;
  const totalItemsCount = activeGroups.reduce((acc, g) => acc + g.items.length, 0);
  const { linkedItemsCount, unlinkedItemsCount, unlinkedBudgetTotal, distinctErpAccountsCount } = useMemo(() => {
    const set = new Set<string>();
    let linked = 0;
    let unlinked = 0;
    let unlinkedVal = 0;
    activeGroups.forEach((g) =>
      g.items.forEach((it) => {
        if (isItemLinkedToErp(it.erpAccount)) {
          linked++;
          set.add(it.erpAccount.trim());
        } else {
          unlinked++;
          unlinkedVal += it.budgetAmount || 0;
        }
      })
    );
    return {
      linkedItemsCount: linked,
      unlinkedItemsCount: unlinked,
      unlinkedBudgetTotal: unlinkedVal,
      distinctErpAccountsCount: set.size,
    };
  }, [activeGroups]);

  return (
    <div className="space-y-4">
      {/* Banner Informativo da BASE ORÇAMENTO */}
      <div className="bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        <div>
          <span className="font-bold text-sky-900 dark:text-sky-300 block">
            Base Orçamentária Inicial ({workName} — Modelo BASE ORÇAMENTO / PCO)
          </span>
          <p className="text-slate-600 dark:text-slate-400 mt-0.5">
            Contém <strong>{totalItemsCount} subetapas</strong> e{' '}
            <strong>{activeGroups.length} etapas macro</strong> de <strong>{workName}</strong>, com
            vínculo direto às contas do ERP e acompanhamento físico-financeiro.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start md:self-auto">
          {onOpenImport && !readOnly && (
            <button
              onClick={onOpenImport}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition-all flex items-center space-x-1.5 whitespace-nowrap"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Importar Orçamento (.xlsx)</span>
            </button>
          )}
          {onOpenNewVersion && !readOnly && (
            <button
              onClick={onOpenNewVersion}
              className="px-4 py-2 rounded-xl bg-[#004171] hover:bg-[#0a548c] text-white font-bold text-xs shadow-md shadow-[#004171]/20 transition-all flex items-center space-x-1.5 whitespace-nowrap"
            >
              <TrendingUp className="w-3.5 h-3.5 text-sky-300" />
              <span>Criar Nova Versão / Revisão INCC</span>
            </button>
          )}
        </div>
      </div>

      {/* Cards de Resumo Rápido */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="glass-card p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <span className="text-[10px] text-slate-500 uppercase font-semibold block">
            Orçamento Total ({workName})
          </span>
          <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">
            {formatBRL(currentTotalBudget)}
          </div>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            {filteredGroups.length} etapas ({totalItemsCount} subetapas)
          </span>
        </div>

        <div className="glass-card p-4 rounded-xl border border-slate-200 dark:border-slate-800">
          <span className="text-[10px] text-sky-600 dark:text-sky-400 uppercase font-semibold block flex items-center space-x-1">
            <Layers className="w-3 h-3" />
            <span>Contas Mapeadas no ERP (DRE)</span>
          </span>
          <div className="text-lg font-bold text-sky-700 dark:text-sky-400 mt-1">
            {distinctErpAccountsCount} Contas Conciliadas
          </div>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            100% integradas à DRE e ao Realizado
          </span>
        </div>

        <div
          onClick={() => unlinkedItemsCount > 0 && setErpLinkFilter((f) => (f === 'sem_vinculo' ? 'todos' : 'sem_vinculo'))}
          className={`glass-card p-4 rounded-xl border transition-colors ${
            unlinkedItemsCount > 0
              ? 'border-amber-300 dark:border-amber-800/80 bg-amber-50/40 dark:bg-amber-950/20 cursor-pointer hover:border-amber-400'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          <span
            className={`text-[10px] uppercase font-semibold block flex items-center space-x-1 ${
              unlinkedItemsCount > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {unlinkedItemsCount > 0 ? <AlertTriangle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
            <span>Mapeamento De-Para Oficial</span>
          </span>
          <div
            className={`text-lg font-bold mt-1 ${
              unlinkedItemsCount > 0
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {linkedItemsCount} / {totalItemsCount} Vinculadas
          </div>
          <span className="text-[10px] text-slate-600 dark:text-slate-400 block mt-0.5">
            {unlinkedItemsCount > 0
              ? `${unlinkedItemsCount} etapa(s) sem Conta ERP (${formatBRL(unlinkedBudgetTotal)}) — clique para filtrar`
              : `100% vinculadas • Sincronizado com Supabase (${workId})`}
          </span>
        </div>
      </div>

      {/* Alerta explícito quando há etapas sem Conta ERP vinculada */}
      {unlinkedItemsCount > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-start sm:items-center gap-2 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              <strong>{unlinkedItemsCount} subetapa(s)</strong> ({formatBRL(unlinkedBudgetTotal)}) ainda estão{' '}
              <strong>sem Conta ERP vinculada</strong> no De-Para. Selecione a Conta ERP diretamente na tabela abaixo para salvar o vínculo.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setErpLinkFilter((f) => (f === 'sem_vinculo' ? 'todos' : 'sem_vinculo'))}
            className={`px-3 py-1.5 rounded-lg font-bold text-[11px] shrink-0 transition-colors ${
              erpLinkFilter === 'sem_vinculo'
                ? 'bg-amber-600 text-white'
                : 'bg-amber-200/80 hover:bg-amber-300 text-amber-950 dark:bg-amber-900/60 dark:text-amber-200'
            }`}
          >
            {erpLinkFilter === 'sem_vinculo' ? 'Mostrar Todas' : `Ver ${unlinkedItemsCount} Pendentes`}
          </button>
        </div>
      )}

      {/* Barra de Filtros e Busca */}
      <div className="glass-card p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Buscar por código, subetapa, conta ERP ou etapa..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>

          <div className="flex items-center space-x-1 bg-slate-100 dark:bg-slate-900 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
            <Filter className="w-3 h-3 text-slate-400" />
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer text-[11px]"
            >
              <option value="todos" className="bg-white dark:bg-slate-900">
                Todas as Etapas ({activeGroups.length})
              </option>
              {activeGroups.map((g) => (
                <option key={g.name} value={g.name} className="bg-white dark:bg-slate-900">
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setErpLinkFilter('todos')}
              className={`px-2.5 py-1 transition-colors ${
                erpLinkFilter === 'todos'
                  ? 'bg-[#004171] text-white'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              Todas ({totalItemsCount})
            </button>
            <button
              type="button"
              onClick={() => setErpLinkFilter('sem_vinculo')}
              className={`px-2.5 py-1 transition-colors border-l border-slate-200 dark:border-slate-700 ${
                erpLinkFilter === 'sem_vinculo'
                  ? 'bg-amber-600 text-white'
                  : unlinkedItemsCount > 0
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-500'
              }`}
            >
              Sem Conta ERP ({unlinkedItemsCount})
            </button>
            <button
              type="button"
              onClick={() => setErpLinkFilter('vinculados')}
              className={`px-2.5 py-1 transition-colors border-l border-slate-200 dark:border-slate-700 ${
                erpLinkFilter === 'vinculados'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              Vinculadas ({linkedItemsCount})
            </button>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={expandAll}
            className="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-medium transition-colors"
          >
            Expandir Tudo
          </button>
          <button
            onClick={collapseAll}
            className="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-medium transition-colors"
          >
            Recolher Tudo
          </button>
        </div>
      </div>

      {/* Tabela de Etapas e Subetapas */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] shadow-sm">
        <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
          <thead className="bg-slate-100 dark:bg-slate-900/90 text-slate-600 dark:text-slate-400 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800 sticky top-0 z-10">
            <tr>
              <th className="p-3 w-8"></th>
              <th className="p-3 w-20">Código</th>
              <th className="p-3 min-w-[260px]">Etapa / Subetapa (CONTA ORÇAMENTO)</th>
              <th className="p-3 min-w-[220px]">Conta ERP Vinculada (CONTA ERP)</th>
              <th className="p-3 text-center w-16">Unid.</th>
              <th className="p-3 text-center w-20">Qtd.</th>
              <th className="p-3 text-right w-32">Valor Orçado (R$)</th>
              <th className="p-3 text-right w-20">% Exec.</th>
              <th className="p-3 text-right w-32">Medido (R$)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {filteredGroups.map((group) => {
              const isExpanded = expandedGroups[group.name] ?? true;

              return (
                <React.Fragment key={group.name}>
                  {/* Linha da Macroetapa (Grupo Orçamento) */}
                  <tr
                    onClick={() => toggleGroup(group.name)}
                    className="bg-slate-50 dark:bg-slate-900/70 hover:bg-slate-100 dark:hover:bg-slate-800/50 cursor-pointer font-bold text-slate-900 dark:text-white transition-colors"
                  >
                    <td className="p-3 text-center">
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-sky-500 inline" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 inline" />
                      )}
                    </td>
                    <td className="p-3 text-sky-600 dark:text-sky-400 font-mono text-[11px]">
                      {group.code || 'ETAPA'}
                    </td>
                    <td className="p-3" colSpan={4}>
                      <span className="flex items-center space-x-2">
                        <Layers className="w-3.5 h-3.5 text-[#004171] dark:text-[#38bdf8]" />
                        <span>{group.name}</span>
                        <span className="text-[10px] text-slate-400 font-normal">
                          ({group.items.length} linhas)
                        </span>
                        {group.unlinkedInGroup > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-700">
                            {group.unlinkedInGroup} sem ERP
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="p-3 text-right font-mono font-black text-slate-900 dark:text-white">
                      {formatBRL(group.totalBudgetFiltered)}
                    </td>
                    <td className="p-3 text-right font-mono text-[11px] font-bold text-sky-600 dark:text-sky-400">
                      {group.measuredPctFiltered.toFixed(1)}%
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatBRL(group.totalMeasuredFiltered)}
                    </td>
                  </tr>

                  {/* Linhas das Subetapas */}
                  {isExpanded &&
                    group.items.map((item) => {
                      const isMao =
                        (item.expenseType || '').toUpperCase().includes('MÃO') ||
                        (item.expenseType || '').toUpperCase().includes('MAO');
                      const itemPct = Number(item.measuredPercent ?? 0);
                      const itemMedido = Number(item.measuredAmount ?? (item.budgetAmount * itemPct) / 100);
                      return (
                        <tr
                          key={item.id}
                          className="hover:bg-sky-50/50 dark:hover:bg-slate-800/30 transition-colors text-[11px]"
                        >
                          <td className="p-2.5"></td>
                          <td className="p-2.5 font-mono text-slate-500 dark:text-slate-400">
                            {item.code}
                          </td>
                          <td className="p-2.5 font-medium text-slate-800 dark:text-slate-200">
                            <span className="inline-flex items-center gap-1.5">
                              <span>{item.substageName}</span>
                              {isMao && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                                  M.O.
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="p-2.5 text-slate-600 dark:text-slate-300 font-medium">
                            {!readOnly && isWorkUsingBudgetAccounts ? (
                              <select
                                value={isItemLinkedToErp(item.erpAccount) ? item.erpAccount : ''}
                                onChange={(e) => linkBudgetAccountToErp(workId, item.id, e.target.value)}
                                className={`w-full max-w-[260px] px-2 py-1 rounded text-[11px] font-medium border focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer ${
                                  isItemLinkedToErp(item.erpAccount)
                                    ? 'bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-200'
                                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-semibold'
                                }`}
                              >
                                <option value="">⚠ Sem vínculo ERP — Selecionar...</option>
                                {isItemLinkedToErp(item.erpAccount) &&
                                  !officialErpAccounts.includes(item.erpAccount) && (
                                    <option value={item.erpAccount}>{item.erpAccount}</option>
                                  )}
                                {officialErpAccounts.map((accName) => (
                                  <option key={accName} value={accName}>
                                    {accName}
                                  </option>
                                ))}
                              </select>
                            ) : isItemLinkedToErp(item.erpAccount) ? (
                              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60">
                                {item.erpAccount}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-semibold">
                                ⚠ Sem vínculo ERP
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 text-center text-slate-500 font-mono">
                            {item.unit || 'UN'}
                          </td>
                          <td className="p-2.5 text-center font-mono text-slate-700 dark:text-slate-300">
                            {item.quantity.toLocaleString('pt-BR')}
                          </td>
                          <td className="p-2.5 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                            {formatBRL(item.budgetAmount)}
                          </td>
                          <td className="p-2.5 text-right font-mono text-slate-600 dark:text-slate-300">
                            {itemPct.toFixed(1)}%
                          </td>
                          <td className="p-2.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            {formatBRL(itemMedido)}
                          </td>
                        </tr>
                      );
                    })}
                </React.Fragment>
              );
            })}
          </tbody>
          <tfoot className="bg-slate-100 dark:bg-slate-900/90 font-bold border-t border-slate-300 dark:border-slate-700">
            <tr>
              <td colSpan={6} className="p-3 text-right uppercase text-[11px] text-slate-700 dark:text-slate-300">
                Total Geral ({filteredGroups.length} etapas exibidas):
              </td>
              <td className="p-3 text-right text-slate-900 dark:text-white font-mono text-sm font-black">
                {formatBRL(currentTotalBudget)}
              </td>
              <td className="p-3 text-right text-sky-600 dark:text-sky-400 font-mono text-xs font-black">
                {currentMeasuredPct.toFixed(2)}%
              </td>
              <td className="p-3 text-right text-emerald-700 dark:text-emerald-400 font-mono text-sm font-black">
                {formatBRL(currentTotalMeasured)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
