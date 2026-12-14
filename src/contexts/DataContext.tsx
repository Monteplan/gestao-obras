import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  Work,
  Stage,
  BudgetVersion,
  BudgetItem,
  PurchaseRequisition,
  PurchaseOrder,
  Receipt,
  IncurredCost,
  Revenue,
  LaborPerson,
  LaborEntry,
  ErpImportBatch,
  ErpImportError,
  ErpImportType,
  DeduplicationStrategy,
  SystemAuditLog,
  BudgetAccount,
  ErpCostAccount,
  BudgetToErpMapping,
  ErpToBudgetTotalizerMapping,
  PhysicalProgressEntry,
  BudgetIndexAdjustment,
  InccScope,
  BudgetAccountStatus,
  PcoImportProfile,
  PcoParsedData,
  StageProgressHistory,
  MonthlyPlannedPeriod,
  MonthlyDisbursementPeriod,
} from '../types';
import {
  INITIAL_WORKS,
  INITIAL_STAGES,
  INITIAL_BUDGET_VERSIONS,
  INITIAL_BUDGET_ITEMS,
  INITIAL_PURCHASE_REQUISITIONS,
  INITIAL_PURCHASE_ORDERS,
  INITIAL_RECEIPTS,
  INITIAL_INCURRED_COSTS,
  INITIAL_REVENUES,
  INITIAL_LABOR_PEOPLE,
  INITIAL_LABOR_ENTRIES,
  INITIAL_IMPORT_BATCHES,
  INITIAL_BUDGET_ACCOUNTS,
  INITIAL_ERP_COST_ACCOUNTS,
  INITIAL_DE_PARA_1,
  INITIAL_DE_PARA_2,
  INITIAL_PHYSICAL_PROGRESS_ENTRIES,
  INITIAL_STAGE_PROGRESS_HISTORY,
} from '../lib/seed-data';
import { calculateWeightedProgress, calculatePhysicalProgressWeighted, simulateInccAdjustment, formatBRL } from '../lib/utils';
import { useAuth } from './AuthContext';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { geocodeAddress, hasAddressChanged, normalizeAddressPart } from '../lib/geocoding';
import {
  fetchAllFromSupabase,
  saveImportedEntriesToSupabase,
  saveWorkToSupabase,
  saveBudgetAccountsToSupabase,
  updateBudgetAccountErpInSupabase,
  toSupabaseWorkUuid,
  toSupabaseBudgetVersionUuid,
} from '../lib/supabase-sync';
import { DeParaRule } from '../lib/atrium-real-data';
import { ATRIUM_BASE_ORCAMENTO_ITEMS } from '../lib/atrium-base-orcamento';

interface DataContextType {
  // Supabase Cloud Sync Status
  isSyncingWithSupabase: boolean;
  supabaseSyncStatus: 'synced' | 'local' | 'syncing' | 'error';
  lastSyncedAt: string | null;
  syncWithSupabase: () => Promise<void>;

  // Obra ativa global compartilhada entre TODAS as abas do sistema
  activeWorkId: string;
  setActiveWorkId: (workId: string) => void;

  works: Work[];
  stages: Stage[];
  budgetVersions: BudgetVersion[];
  budgetItems: BudgetItem[];
  requisitions: PurchaseRequisition[];
  orders: PurchaseOrder[];
  receipts: Receipt[];
  incurredCosts: IncurredCost[];
  revenues: Revenue[];
  laborPeople: LaborPerson[];
  laborEntries: LaborEntry[];
  importBatches: ErpImportBatch[];
  auditLogs: SystemAuditLog[];
  
  // Evolução Físico-Financeira
  budgetAccounts: BudgetAccount[];
  erpCostAccounts: ErpCostAccount[];
  budgetToErpMappings: BudgetToErpMapping[];
  erpToBudgetTotalizerMappings: ErpToBudgetTotalizerMapping[];
  physicalProgressEntries: PhysicalProgressEntry[];
  stageProgressHistory: StageProgressHistory[];
  inccAdjustments: BudgetIndexAdjustment[];
  measurementCompetencyByWork: Record<string, string>;
  getWorkMeasurementCompetency: (workId: string) => string;
  setWorkMeasurementCompetency: (workId: string, periodKey: string) => void;
  getStagesForCompetency: (workId: string, periodKey?: string) => Stage[];
  macroPeriodsByWork: Record<string, MonthlyPlannedPeriod[]>;
  getWorkMacroPeriods: (workId: string) => MonthlyPlannedPeriod[];
  disbursementScheduleByWork: Record<string, MonthlyDisbursementPeriod[]>;

  // Works CRUD
  addWork: (work: Omit<Work, 'id' | 'created_at' | 'updated_at' | 'progress_percent'>) => Work;
  updateWork: (id: string, updates: Partial<Work>) => void;
  deleteWork: (id: string) => void;
  
  // Stages CRUD
  addStage: (stage: Omit<Stage, 'id' | 'created_at' | 'updated_at'>) => void;
  updateStage: (id: string, updates: Partial<Stage>) => void;
  deleteStage: (id: string) => void;
  updateStageProgress: (id: string, newPercent: number, reason?: string) => void;

  // Budget Legado & Versões
  addBudgetItem: (item: Omit<BudgetItem, 'id' | 'created_at'>) => void;
  updateBudgetItem: (id: string, updates: Partial<BudgetItem>) => void;
  deleteBudgetItem: (id: string) => void;
  createBudgetVersion: (workId: string, title: string, reason: string) => void;
  approveBudgetVersion: (versionId: string) => void;

  // Plano A: Contas do Orçamento & Versionamento Aberto
  addBudgetAccount: (account: Omit<BudgetAccount, 'id' | 'created_at'>) => void;
  updateBudgetAccount: (id: string, updates: Partial<BudgetAccount>, reason?: string) => void;
  deleteBudgetAccount: (id: string) => void;
  createBudgetVersionWithAccounts: (workId: string, baseVersionId: string, title: string, reason: string) => string;
  applyInccAdjustment: (
    workId: string,
    fromVersionId: string,
    indexPercent: number,
    scope: InccScope,
    baseDateOld: string,
    baseDateNew: string,
    justification: string,
    selectedAccountIds?: string[]
  ) => { newVersionId: string; adjustment: BudgetIndexAdjustment };

  // Plano B: Contas do ERP
  addErpCostAccount: (account: Omit<ErpCostAccount, 'id' | 'created_at'>) => void;
  updateErpCostAccount: (id: string, updates: Partial<ErpCostAccount>) => void;

  // De-para 1: Orçamento -> ERP
  addBudgetToErpMapping: (mapping: Omit<BudgetToErpMapping, 'id' | 'created_at'>) => void;
  updateBudgetToErpMapping: (id: string, updates: Partial<BudgetToErpMapping>) => void;
  deleteBudgetToErpMapping: (id: string) => void;
  customBudgetDeParaDescMap: Record<string, string>;
  linkBudgetAccountToErp: (workId: string, budgetAccountId: string, erpAccountName: string) => void;

  // De-para 2: Contas Detalhadas ERP -> Conta Totalizadora ERP
  addErpToBudgetTotalizerMapping: (mapping: Omit<ErpToBudgetTotalizerMapping, 'id' | 'created_at'>) => void;
  updateErpToBudgetTotalizerMapping: (id: string, updates: Partial<ErpToBudgetTotalizerMapping>) => void;
  deleteErpToBudgetTotalizerMapping: (id: string) => void;

  // Medições Físicas
  addPhysicalProgressEntry: (entry: Omit<PhysicalProgressEntry, 'id' | 'created_at'>) => void;

  // Purchasing Flow
  addRequisition: (req: Omit<PurchaseRequisition, 'id' | 'created_at' | 'internal_number'>) => void;
  updateRequisitionStatus: (id: string, status: PurchaseRequisition['status'], notes?: string) => void;
  addPurchaseOrder: (order: Omit<PurchaseOrder, 'id' | 'created_at' | 'internal_number'>) => void;
  updateOrderStatus: (id: string, status: PurchaseOrder['status']) => void;
  addReceipt: (receipt: Omit<Receipt, 'id' | 'created_at'>) => void;
  addIncurredCost: (cost: Omit<IncurredCost, 'id' | 'created_at'>) => void;

  // Labor
  toggleWorkLabor: (workId: string, enabled: boolean) => void;
  addLaborPerson: (person: Omit<LaborPerson, 'id' | 'created_at'>) => void;
  addLaborEntry: (entry: Omit<LaborEntry, 'id' | 'created_at' | 'total_calculated'>) => void;
  updateLaborEntryStatus: (id: string, status: LaborEntry['status']) => void;

  // ERP Import
  processErpImport: (
    type: ErpImportType,
    fileName: string,
    rows: Record<string, any>[],
    strategy: DeduplicationStrategy
  ) => { batch: ErpImportBatch; errors: ErpImportError[] };
  customDeParaRules: DeParaRule[];
  addCustomDeParaRule: (rule: DeParaRule) => void;
  applyUnifiedErpImportResult: (data: {
    newCosts: IncurredCost[];
    newRevenues: Revenue[];
    allFileCosts?: IncurredCost[];
    allFileRevenues?: Revenue[];
    replaceWorkEntries?: boolean;
    workId?: string;
    batch: ErpImportBatch;
  }) => void;

  // PCO Import Engine
  pcoImportProfiles: PcoImportProfile[];
  importPcoWorkbook: (parsed: PcoParsedData) => Promise<{
    cloudSaved: boolean;
    cloudError?: string;
    budgetSaved?: boolean;
    budgetError?: string;
  }>;

  // System
  resetToSeedData: () => void;
}

// Coordenadas aproximadas legadas do seed antigo (para autocorreção automática em localStorage e Supabase)
const LEGACY_APPROX_SEED_COORDS: Record<string, { lat: number; lng: number; oldPostal?: string }> = {
  'OBR-001': { lat: -3.7319, lng: -38.4989 },
  'OBR-002': { lat: -3.7335, lng: -38.5022, oldPostal: '60170-020' },
  'OBR-003': { lat: -3.8340, lng: -38.4890 },
  'OBR-004': { lat: -8.0381, lng: -34.8967 },
  'OBR-005': { lat: -8.0335, lng: -34.9122 },
  'OBR-006': { lat: -2.5036, lng: -44.2934 },
  'OBR-007': { lat: -5.0745, lng: -42.7798 },
};

function healLegacyWorkCoords(work: Work): Work {
  const legacy = LEGACY_APPROX_SEED_COORDS[work.code];
  if (!legacy) return work;
  const seedWork = INITIAL_WORKS.find((sw) => sw.id === work.id || sw.code === work.code);
  if (!seedWork || typeof seedWork.latitude !== 'number' || typeof seedWork.longitude !== 'number') return work;

  const hasLegacyWrongCoords =
    typeof work.latitude === 'number' &&
    typeof work.longitude === 'number' &&
    Math.abs(work.latitude - legacy.lat) < 0.00025 &&
    Math.abs(work.longitude - legacy.lng) < 0.00025;

  if (!hasLegacyWrongCoords) return work;

  if (normalizeAddressPart(work.address) === normalizeAddressPart(seedWork.address)) {
    return {
      ...work,
      latitude: seedWork.latitude,
      longitude: seedWork.longitude,
      postal_code:
        !work.postal_code || (legacy.oldPostal && work.postal_code === legacy.oldPostal)
          ? seedWork.postal_code
          : work.postal_code,
    };
  }
  return work;
}

const DataContext = createContext<DataContextType | undefined>(undefined);

// Apontamentos oficiais de Out/2026 do Atrium Select (work-1) registrados em 24/11/2026 (50,32% acumulado, +4,10% sobre Set/2026)
const ATRIUM_OCT_2026_UPDATED_AT = '2026-11-24T20:29:59.323Z';

function buildAtriumOct2026Snapshot(w1InitialStages: Stage[]): Record<string, number> {
  const octMap: Record<string, number> = {};
  w1InitialStages.forEach(s => {
    octMap[s.id] = s.progress_percent || 0;
  });

  // 02.0 Instalações de Obra (64,36%)
  octMap['stage-1-2-3'] = 0;
  octMap['stage-1-2-4'] = 0;
  octMap['stage-1-2-5'] = 100;
  octMap['stage-1-2'] = 64.36;

  // 04.0 Administração de Obra (56,75% macro e subetapas)
  octMap['stage-1-4'] = 56.75;
  w1InitialStages.forEach(s => {
    if (s.parent_id === 'stage-1-4') octMap[s.id] = 56.75;
  });

  // 05.0 Despesas Gerais (58,74% consolidado)
  w1InitialStages.forEach(s => {
    if (s.parent_id === 'stage-1-5') octMap[s.id] = 56.75;
  });
  octMap['stage-1-5-7'] = 90.91;
  octMap['stage-1-5-15'] = 100;
  octMap['stage-1-5'] = 58.74;

  // 09.0 Estrutura (90,40% macro e subetapas)
  octMap['stage-1-9'] = 90.4;
  w1InitialStages.forEach(s => {
    if (s.parent_id === 'stage-1-9') octMap[s.id] = 90.4;
  });

  // 10.0 Alvenaria (59,13% consolidado)
  octMap['stage-1-10-2'] = 63.48;
  octMap['stage-1-10-3'] = 63.48;
  octMap['stage-1-10-4'] = 63.48;
  octMap['stage-1-10'] = 59.13;

  // 13.0 Pavimentação (17,72% consolidado)
  octMap['stage-1-13-8'] = 10;
  octMap['stage-1-13'] = 17.72;

  // 17.0 Peitoris, Soleiras e Chapim (33,76% consolidado)
  octMap['stage-1-17-1'] = 77.7;
  octMap['stage-1-17'] = 33.76;

  // 22.0 Instalações (7,12% consolidado)
  octMap['stage-1-22-3'] = 13.4;
  octMap['stage-1-22-7'] = 10.38;
  octMap['stage-1-22-9'] = 13.4;
  octMap['stage-1-22'] = 7.12;

  return octMap;
}

// Detecta o snapshot antigo/corrompido de Out/2026 onde 2026-10 ficou igual ao baseline de Set/2026 (46,22%)
function isStaleAtriumOct2026Snapshot(
  octMap?: Record<string, number>,
  septMap?: Record<string, number>
): boolean {
  if (!octMap) return true;
  if (
    octMap['stage-1-9'] === 79.92 &&
    octMap['stage-1-10'] === 45.97 &&
    octMap['stage-1-22'] === 3.59 &&
    octMap['stage-1-2'] === 75.36
  ) {
    return true;
  }
  if (septMap) {
    const keys = Object.keys(septMap);
    if (keys.length > 0 && keys.every(k => octMap[k] === septMap[k])) {
      return true;
    }
  }
  return false;
}

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();

  const SCHEMA_VERSION = 'v11';

  const loadInitial = <T,>(key: string, fallback: T): T => {
    try {
      const item = localStorage.getItem(`gestao_obras_${SCHEMA_VERSION}_${key}`);
      return item ? JSON.parse(item) : fallback;
    } catch {
      return fallback;
    }
  };

  const [works, setWorks] = useState<Work[]>(() => {
    const loaded = loadInitial('works', INITIAL_WORKS);
    let merged = loaded;
    try {
      const customItem = localStorage.getItem('gestao_obras_custom_work_metadata');
      if (customItem) {
        const custom = JSON.parse(customItem);
        merged = loaded.map(w => (w.id === 'work-1' || w.code === 'OBR-001') ? { ...w, ...custom } : w);
      }
    } catch {}
    return merged.map(healLegacyWorkCoords);
  });

  // Obra ativa global compartilhada entre todas as abas (persistida no navegador)
  const [activeWorkIdState, setActiveWorkIdState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('gestao_obras_active_work_id');
      if (saved && saved.trim() !== '') return saved;
    } catch {}
    return 'work-1';
  });

  const activeWorkId = React.useMemo(() => {
    if (works.some((w) => w.id === activeWorkIdState)) return activeWorkIdState;
    return works[0]?.id || 'work-1';
  }, [works, activeWorkIdState]);

  const setActiveWorkId = (workId: string) => {
    if (!workId) return;
    setActiveWorkIdState(workId);
    try {
      localStorage.setItem('gestao_obras_active_work_id', workId);
    } catch {}
  };
  const [measurementCompetencyByWork, setMeasurementCompetencyByWork] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('gestao_obras_measurement_competency');
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      'work-1': '2026-10',
      'work-2': '2026-10',
      'work-3': '2026-10',
      'work-4': '2026-10',
      'work-5': '2026-10',
      'work-6': '2026-10',
      'work-7': '2026-10',
    };
  });

  // Snapshots Mensais de Medição da EAP por Competência ("${workId}::${periodKey}" -> { stageId: progress_percent })
  const [stageSnapshotsByCompetency, setStageSnapshotsByCompetency] = useState<Record<string, Record<string, number>>>(() => {
    const baseSnapshots: Record<string, Record<string, number>> = {};

    // 1. Base Oficial Set/2026 (2026-09) e Out/2026 (2026-10) para todas as obras
    const workIds = Array.from(new Set(INITIAL_STAGES.map(s => s.work_id)));
    const atriumHistoricalTargets: Record<string, number> = {
      '2026-04': 34.80,
      '2026-05': 37.10,
      '2026-06': 39.45,
      '2026-07': 41.80,
      '2026-08': 43.66,
    };

    let customProgressMap: Record<string, number> = {};
    let localUpdatedAt = '';
    try {
      const savedMap = localStorage.getItem('gestao_obras_custom_stage_progress');
      if (savedMap) customProgressMap = JSON.parse(savedMap);
      localUpdatedAt = localStorage.getItem('gestao_obras_stage_snapshots_updated_at') || '';
    } catch {}

    workIds.forEach(wId => {
      const wInitialStages = INITIAL_STAGES.filter(s => s.work_id === wId);
      const septMap: Record<string, number> = {};
      let octMap: Record<string, number> = {};

      if (wId === 'work-1') {
        // Atrium: Set/2026 é o baseline oficial do PCO (46,22%)
        wInitialStages.forEach(s => {
          septMap[s.id] = s.progress_percent || 0;
        });
        // Out/2026 traz os 16 apontamentos oficiais de 24/11/2026 (50,32%)
        octMap = buildAtriumOct2026Snapshot(wInitialStages);
      } else {
        wInitialStages.forEach(s => {
          const baseProg = s.progress_percent || 0;
          const octProg = customProgressMap[s.id] !== undefined ? customProgressMap[s.id] : baseProg;
          octMap[s.id] = octProg;
          septMap[s.id] = octProg === 100 ? 100 : Number((octProg * 0.93).toFixed(2));
        });
      }

      baseSnapshots[`${wId}::2026-09`] = septMap;
      baseSnapshots[`${wId}::2026-10`] = octMap;

      // Gera snapshots históricos proporcionais para Abr/26 a Ago/26
      if (wId === 'work-1') {
        Object.entries(atriumHistoricalTargets).forEach(([pKey, targetAcc]) => {
          const factor = targetAcc / 46.2153;
          const histMap: Record<string, number> = {};
          wInitialStages.forEach(s => {
            histMap[s.id] = Number(Math.min(100, (s.progress_percent || 0) * factor).toFixed(2));
          });
          baseSnapshots[`work-1::${pKey}`] = histMap;
        });
      } else {
        const otherHistFactors: Record<string, number> = {
          '2026-05': 0.65,
          '2026-06': 0.72,
          '2026-07': 0.79,
          '2026-08': 0.86,
        };
        Object.entries(otherHistFactors).forEach(([pKey, factor]) => {
          const histMap: Record<string, number> = {};
          wInitialStages.forEach(s => {
            const octProg = octMap[s.id] ?? (s.progress_percent || 0);
            histMap[s.id] = Number(Math.min(100, octProg * factor).toFixed(2));
          });
          baseSnapshots[`${wId}::${pKey}`] = histMap;
        });
      }
    });

    try {
      const savedSnapshotsRaw = localStorage.getItem('gestao_obras_stage_snapshots_by_competency');
      if (savedSnapshotsRaw) {
        const parsed = JSON.parse(savedSnapshotsRaw);
        if (parsed && typeof parsed === 'object') {
          Object.entries(parsed).forEach(([k, v]) => {
            if (k.endsWith('_migrated')) return;
            // Se work-1::2026-10 salvo localmente for o snapshot antigo corrompido (46,22% igual a Set/26) e sem timestamp recente, restaura automaticamente 50,32%
            if (
              k === 'work-1::2026-10' &&
              !localUpdatedAt &&
              isStaleAtriumOct2026Snapshot(v as Record<string, number>, baseSnapshots['work-1::2026-09'])
            ) {
              return;
            }
            baseSnapshots[k] = v as Record<string, number>;
          });
        }
      }
    } catch {}

    return baseSnapshots;
  });

  const [macroPeriodsByWork, setMacroPeriodsByWork] = useState<Record<string, MonthlyPlannedPeriod[]>>(() => {
    try {
      const saved = localStorage.getItem('gestao_obras_macro_periods_by_work');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });

  const [disbursementScheduleByWork, setDisbursementScheduleByWork] = useState<Record<string, MonthlyDisbursementPeriod[]>>(() => {
    try {
      const saved = localStorage.getItem('gestao_obras_disbursement_by_work');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });

  const [stages, setStages] = useState<Stage[]>(() => {
    let loaded = loadInitial('stages', INITIAL_STAGES);
    try {
      const customEapRaw = localStorage.getItem('gestao_obras_custom_eap_stages_by_work');
      if (customEapRaw) {
        const customByWork = JSON.parse(customEapRaw) as Record<string, Stage[]>;
        if (customByWork && typeof customByWork === 'object') {
          Object.entries(customByWork).forEach(([wId, wStages]) => {
            if (Array.isArray(wStages) && wStages.length > 0) {
              loaded = [...loaded.filter(s => s.work_id !== wId), ...wStages];
            }
          });
        }
      }
    } catch {}
    return loaded.map(s => {
      const activeComp = measurementCompetencyByWork[s.work_id] || '2026-10';
      const snapMap = stageSnapshotsByCompetency[`${s.work_id}::${activeComp}`];
      if (snapMap && snapMap[s.id] !== undefined) {
        const pct = snapMap[s.id];
        const status: Stage['status'] = pct >= 100 ? 'concluida' : pct > 0 ? 'em_andamento' : 'nao_iniciada';
        return { ...s, progress_percent: pct, status };
      }
      return s;
    });
  });
  const [budgetVersions, setBudgetVersions] = useState<BudgetVersion[]>(() => loadInitial('budget_versions', INITIAL_BUDGET_VERSIONS));
  const [budgetItems, setBudgetItems] = useState<BudgetItem[]>(() => loadInitial('budget_items', INITIAL_BUDGET_ITEMS));
  const [requisitions, setRequisitions] = useState<PurchaseRequisition[]>(() => loadInitial('requisitions', INITIAL_PURCHASE_REQUISITIONS));
  const [orders, setOrders] = useState<PurchaseOrder[]>(() => loadInitial('orders', INITIAL_PURCHASE_ORDERS));
  const [receipts, setReceipts] = useState<Receipt[]>(() => loadInitial('receipts', INITIAL_RECEIPTS));
  const [incurredCosts, setIncurredCosts] = useState<IncurredCost[]>(() => {
    const loaded = loadInitial('incurred_costs', INITIAL_INCURRED_COSTS);
    const cleaned = Array.isArray(loaded)
      ? loaded.filter((c) => !(c.id === 'cost-4' && c.source_batch_id === 'batch-demo-2'))
      : INITIAL_INCURRED_COSTS;
    if (cleaned.length < INITIAL_INCURRED_COSTS.length) {
      return INITIAL_INCURRED_COSTS;
    }
    return cleaned;
  });
  const [revenues, setRevenues] = useState<Revenue[]>(() => {
    const loaded = loadInitial('revenues', INITIAL_REVENUES);
    return Array.isArray(loaded)
      ? loaded.filter((r) => !(r.id === 'rev-4' && r.external_id === 'ERP-REC-201'))
      : INITIAL_REVENUES;
  });
  const [laborPeople, setLaborPeople] = useState<LaborPerson[]>(() => loadInitial('labor_people', INITIAL_LABOR_PEOPLE));
  const [laborEntries, setLaborEntries] = useState<LaborEntry[]>(() => loadInitial('labor_entries', INITIAL_LABOR_ENTRIES));
  const [importBatches, setImportBatches] = useState<ErpImportBatch[]>(() => loadInitial('import_batches', INITIAL_IMPORT_BATCHES));
  const [auditLogs, setAuditLogs] = useState<SystemAuditLog[]>(() => loadInitial('audit_logs', []));

  // Perfis PCO
  const [pcoImportProfiles, setPcoImportProfiles] = useState<PcoImportProfile[]>(() =>
    loadInitial('pco_profiles', [
      {
        id: 'pco-profile-1',
        work_id: 'work-1',
        sheet_names: {
          macro: 'PLANEJAMENTO MACRO',
          indirects: '% INDIRETOS',
          directs: '% DIRETOS',
          budget: 'BASE ORÇAMENTO',
          real: 'REAL',
          de_para: 'de-para',
        },
        header_rows: {
          macro: 1,
          indirects: 5,
          directs: 5,
          budget: 1,
          real: 1,
          de_para: 1,
        },
        last_file_name: 'ATRIUM - Planejamento e Controle de Obra (PCO) - SET 26 - IMPORT.xlsx',
        last_imported_at: '2026-09-21T12:00:00Z',
        is_active: true,
        created_at: '2026-09-21T12:00:00Z',
        updated_at: '2026-09-21T12:00:00Z',
      },
    ])
  );

  // Evolução Físico-Financeira
  const [budgetAccounts, setBudgetAccounts] = useState<BudgetAccount[]>(() => loadInitial('budget_accounts', INITIAL_BUDGET_ACCOUNTS));
  const [erpCostAccounts, setErpCostAccounts] = useState<ErpCostAccount[]>(() => loadInitial('erp_cost_accounts', INITIAL_ERP_COST_ACCOUNTS));
  const [budgetToErpMappings, setBudgetToErpMappings] = useState<BudgetToErpMapping[]>(() => loadInitial('budget_to_erp_mappings', INITIAL_DE_PARA_1));
  const [erpToBudgetTotalizerMappings, setErpToBudgetTotalizerMappings] = useState<ErpToBudgetTotalizerMapping[]>(() => loadInitial('erp_to_budget_totalizer_mappings', INITIAL_DE_PARA_2));
  const [physicalProgressEntries, setPhysicalProgressEntries] = useState<PhysicalProgressEntry[]>(() => loadInitial('physical_progress_entries', INITIAL_PHYSICAL_PROGRESS_ENTRIES));
  const [stageProgressHistory, setStageProgressHistory] = useState<StageProgressHistory[]>(() => {
    try {
      const permanentHist = localStorage.getItem('gestao_obras_custom_stage_history');
      if (permanentHist) {
        const parsed = JSON.parse(permanentHist);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return loadInitial('stage_progress_history', INITIAL_STAGE_PROGRESS_HISTORY);
  });
  const [inccAdjustments, setInccAdjustments] = useState<BudgetIndexAdjustment[]>(() => loadInitial('incc_adjustments', []));
  const [customDeParaRules, setCustomDeParaRules] = useState<DeParaRule[]>(() => loadInitial('custom_depara_rules', []));
  const [customBudgetDeParaDescMap, setCustomBudgetDeParaDescMap] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem('gestao_obras_custom_budget_depara_by_desc');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
    return {};
  });

  const buildStagesWithSnapshotMap = (
    workStagesList: Stage[],
    snapMap: Record<string, number>
  ): Stage[] => {
    // 1. Aplica os percentuais diretamente do snapshot
    let mapped = workStagesList.map(s => {
      const pct = snapMap[s.id] !== undefined ? snapMap[s.id] : (s.progress_percent || 0);
      const status: Stage['status'] = pct >= 100 ? 'concluida' : pct > 0 ? 'em_andamento' : 'nao_iniciada';
      return {
        ...s,
        progress_percent: pct,
        status,
      };
    });

    // 2. Recalcula rollup de macroetapas que possuem subetapas caso o snapshot tenha editado subetapas
    const parentIds = new Set(mapped.filter(s => s.parent_id).map(s => s.parent_id!));
    if (parentIds.size > 0) {
      mapped = mapped.map(s => {
        if (!s.parent_id && parentIds.has(s.id)) {
          // Se o snapshot já tem um valor explícito para a macroetapa e as subetapas não diferem, preserva;
          // caso contrário consolida pelas subetapas
          const children = mapped.filter(c => c.parent_id === s.id);
          const totalW = children.reduce((acc, c) => acc + (c.weight_percent || 0), 0);
          if (totalW > 0) {
            const wSum = children.reduce((acc, c) => acc + (c.progress_percent || 0) * (c.weight_percent || 0), 0);
            const calcPct = Math.round((wSum / totalW) * 100) / 100;
            // Se o usuário editou a macroetapa diretamente (ex: no PCO Set/26 onde subetapas têm valores próprios),
            // respeita o valor do snapshot da macroetapa se ele existir no snapMap
            const finalPct = snapMap[s.id] !== undefined ? snapMap[s.id] : calcPct;
            return {
              ...s,
              progress_percent: finalPct,
              status: finalPct >= 100 ? 'concluida' : finalPct > 0 ? 'em_andamento' : 'nao_iniciada',
            };
          }
        }
        return s;
      });
    }
    return mapped;
  };

  const getStagesForCompetency = (workId: string, periodKey?: string): Stage[] => {
    const targetPeriod = periodKey || measurementCompetencyByWork[workId] || '2026-10';
    const workStagesList = stages.filter(s => s.work_id === workId);
    const baseWorkStages = workStagesList.length > 0
      ? workStagesList
      : INITIAL_STAGES.filter(s => s.work_id === workId);

    const exactKey = `${workId}::${targetPeriod}`;
    if (stageSnapshotsByCompetency[exactKey]) {
      return buildStagesWithSnapshotMap(baseWorkStages, stageSnapshotsByCompetency[exactKey]);
    }

    // Se ainda não existir snapshot para targetPeriod, procura o snapshot imediatamente anterior (<= targetPeriod)
    const workKeys = Object.keys(stageSnapshotsByCompetency)
      .filter(k => k.startsWith(`${workId}::`) && !k.endsWith('_migrated'))
      .map(k => k.split('::')[1])
      .sort();

    const priorPeriods = workKeys.filter(p => p <= targetPeriod);
    if (priorPeriods.length > 0) {
      const closestPrior = priorPeriods[priorPeriods.length - 1];
      return buildStagesWithSnapshotMap(baseWorkStages, stageSnapshotsByCompetency[`${workId}::${closestPrior}`]);
    }

    if (workKeys.length > 0) {
      const earliest = workKeys[0];
      return buildStagesWithSnapshotMap(baseWorkStages, stageSnapshotsByCompetency[`${workId}::${earliest}`]);
    }

    return baseWorkStages;
  };

  const getWorkMeasurementCompetency = (workId: string): string => {
    return measurementCompetencyByWork[workId] || '2026-10';
  };

  const getWorkMacroPeriods = (workId: string): MonthlyPlannedPeriod[] => {
    return macroPeriodsByWork[workId] || [];
  };

  const setWorkMeasurementCompetency = (workId: string, periodKey: string) => {
    setMeasurementCompetencyByWork((prev) => {
      const next = { ...prev, [workId]: periodKey };
      try {
        localStorage.setItem('gestao_obras_measurement_competency', JSON.stringify(next));
      } catch {}
      return next;
    });

    // Atualiza as etapas ativas desta obra para o snapshot da competência selecionada
    const competencyStages = getStagesForCompetency(workId, periodKey);
    if (competencyStages.length > 0) {
      const compMap = new Map(competencyStages.map(s => [s.id, s]));
      const nextAllStages = stages.map(s => (s.work_id === workId && compMap.has(s.id) ? compMap.get(s.id)! : s));
      setStages(nextAllStages);
      recalculateWorkProgress(workId, nextAllStages);

      // Persiste a competência selecionada e o progresso ponderado no Supabase Cloud
      const nowIso = new Date().toISOString();
      try {
        localStorage.setItem('gestao_obras_stage_snapshots_updated_at', nowIso);
      } catch {}
      const targetWorkObj = works.find(w => w.id === workId);
      if (targetWorkObj && isSupabaseConfigured()) {
        const workSnaps: Record<string, Record<string, number>> = {};
        Object.keys(stageSnapshotsByCompetency).forEach(k => {
          if (k.startsWith(`${workId}::`) && !k.endsWith('_migrated')) {
            workSnaps[k] = stageSnapshotsByCompetency[k];
          }
        });
        const newWeighted = calculateWeightedProgress(competencyStages);
        saveWorkToSupabase(
          {
            ...targetWorkObj,
            progress_percent: newWeighted,
            pco_physical_progress: newWeighted,
          },
          {
            activeCompetency: periodKey,
            updatedAt: nowIso,
            snapshots: workSnaps,
            history: stageProgressHistory.filter(h => h.work_id === workId).slice(0, 40),
          }
        ).catch(console.warn);
      }
    }
  };

  // Estados de Sincronização com Supabase Cloud
  const [isSyncingWithSupabase, setIsSyncingWithSupabase] = useState<boolean>(false);
  const [supabaseSyncStatus, setSupabaseSyncStatus] = useState<'synced' | 'local' | 'syncing' | 'error'>(
    isSupabaseConfigured() ? 'syncing' : 'local'
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const syncWithSupabase = async () => {
    if (!isSupabaseConfigured()) {
      setSupabaseSyncStatus('local');
      return;
    }
    setIsSyncingWithSupabase(true);
    setSupabaseSyncStatus('syncing');
    try {
      const result = await fetchAllFromSupabase();
      if (result) {
        // Autocorreção de integridade: detecta se o Atrium Select (OBR-001) foi sobrescrito acidentalmente com os dados do Unique (R$ 17.795.015,56 / stage-work-1-g1)
        const w1RemoteCheck = result.works.find(w => w.id === 'work-1' || w.code === 'OBR-001');
        const w1CloudCheck = result.cloudSnapshotsByWork?.['work-1'];
        const isAtriumOverwrittenByUnique = Boolean(
          w1RemoteCheck &&
          (
            (Math.abs(Number(w1RemoteCheck.contract_value || 0) - 17795015.56) < 100 &&
              Math.abs(Number(w1RemoteCheck.vgv_total || 0) - 31098194.2) < 1000) ||
            Boolean(w1CloudCheck?.customStages?.some((s) => s.id === 'stage-work-1-g1'))
          )
        );

        let restoredAtriumWorkObj: Work | null = null;
        let restoredAtriumCloudPayload: {
          activeCompetency: string;
          updatedAt: string;
          snapshots: Record<string, Record<string, number>>;
          customStages: Stage[];
          macroPeriods: MonthlyPlannedPeriod[];
        } | null = null;
        let restoredAtriumAccountsForDb: Array<{
          code: string;
          description: string;
          group_etapa: string;
          cost_type: 'direto' | 'indireto';
          unit: string;
          quantity: number;
          unit_cost: number;
          total_amount: number;
          physical_weight_percent: number;
          erp_account?: string;
          expense_type?: string;
          original_row_number?: number;
        }> = [];

        if (isAtriumOverwrittenByUnique && w1RemoteCheck) {
          const w1Seed = INITIAL_WORKS.find(w => w.id === 'work-1') || w1RemoteCheck;
          const w1InitStages = INITIAL_STAGES.filter(s => s.work_id === 'work-1');
          const septAtriumMap: Record<string, number> = {};
          w1InitStages.forEach(s => { septAtriumMap[s.id] = s.progress_percent || 0; });
          const octAtriumMap = buildAtriumOct2026Snapshot(w1InitStages);
          const restoredAtriumStages = buildStagesWithSnapshotMap(w1InitStages, octAtriumMap);
          const restoredWeightedPct = calculateWeightedProgress(restoredAtriumStages);
          const healNowIso = new Date().toISOString();

          const atriumOfficialMacroPeriods: MonthlyPlannedPeriod[] = [
            { period_key: '2026-09', period_label: 'Set/26', planned_percent_month: 2.37, planned_percent_accumulated: 48.59, actual_percent_accumulated: 46.22 },
            { period_key: '2026-10', period_label: 'Out/26', planned_percent_month: 2.69, planned_percent_accumulated: 51.28, actual_percent_accumulated: restoredWeightedPct },
            { period_key: '2026-11', period_label: 'Nov/26', planned_percent_month: 2.91, planned_percent_accumulated: 54.19 },
            { period_key: '2026-12', period_label: 'Dez/26', planned_percent_month: 2.75, planned_percent_accumulated: 56.94 },
            { period_key: '2027-01', period_label: 'Jan/27', planned_percent_month: 2.66, planned_percent_accumulated: 59.60 },
            { period_key: '2027-02', period_label: 'Fev/27', planned_percent_month: 2.56, planned_percent_accumulated: 62.16 },
            { period_key: '2027-03', period_label: 'Mar/27', planned_percent_month: 2.91, planned_percent_accumulated: 65.06 },
            { period_key: '2027-04', period_label: 'Abr/27', planned_percent_month: 2.97, planned_percent_accumulated: 68.03 },
            { period_key: '2027-05', period_label: 'Mai/27', planned_percent_month: 3.34, planned_percent_accumulated: 71.37 },
            { period_key: '2027-06', period_label: 'Jun/27', planned_percent_month: 3.89, planned_percent_accumulated: 75.26 },
            { period_key: '2027-07', period_label: 'Jul/27', planned_percent_month: 3.96, planned_percent_accumulated: 79.22 },
            { period_key: '2027-08', period_label: 'Ago/27', planned_percent_month: 3.98, planned_percent_accumulated: 83.20 },
            { period_key: '2027-09', period_label: 'Set/27', planned_percent_month: 4.26, planned_percent_accumulated: 87.47 },
            { period_key: '2027-10', period_label: 'Out/27', planned_percent_month: 3.85, planned_percent_accumulated: 91.32 },
            { period_key: '2027-11', period_label: 'Nov/27', planned_percent_month: 2.89, planned_percent_accumulated: 94.21 },
            { period_key: '2027-12', period_label: 'Dez/27', planned_percent_month: 3.03, planned_percent_accumulated: 97.25 },
            { period_key: '2028-01', period_label: 'Jan/28', planned_percent_month: 1.59, planned_percent_accumulated: 98.84 },
            { period_key: '2028-02', period_label: 'Fev/28', planned_percent_month: 1.16, planned_percent_accumulated: 100.00 },
          ];

          restoredAtriumWorkObj = {
            ...w1RemoteCheck,
            ...w1Seed,
            id: 'work-1',
            code: 'OBR-001',
            name: 'Atrium Select',
            contract_value: 25705359.47,
            vgv_total: 55206000,
            progress_percent: restoredWeightedPct,
            pco_physical_progress: restoredWeightedPct,
            pco_budget_total: 25705359.47,
            planned_start: '2025-02-01',
            planned_end: '2028-02-28',
            actual_start: '2025-02-15',
            notes: 'Empreendimento Atrium Select com 80 unidades, PCO e ERP integrados da planilha oficial de SET/26',
            updated_at: healNowIso,
          };

          restoredAtriumCloudPayload = {
            activeCompetency: '2026-10',
            updatedAt: healNowIso,
            snapshots: {
              'work-1::2026-09': septAtriumMap,
              'work-1::2026-10': octAtriumMap,
            },
            customStages: restoredAtriumStages,
            macroPeriods: atriumOfficialMacroPeriods,
          };

          const isIndirectAtriumGroup = (g: string) => {
            const u = String(g || '').toUpperCase();
            return (
              u.includes('PRELIMINAR') ||
              u.includes('ADMINISTRA') ||
              u.includes('PROJETO') ||
              u.includes('EQUIPAMENTO') ||
              u.includes('DESPESAS GERAIS') ||
              u.includes('TAPUME') ||
              u.includes('INSTALAÇÕES DE OBRA') ||
              u.includes('INSTALACOES DE OBRA')
            );
          };

          const atriumTotalBudget = 25705359.47;
          const atriumVerUuid = toSupabaseBudgetVersionUuid('work-1');
          const restoredW1BudgetAccounts: BudgetAccount[] = ATRIUM_BASE_ORCAMENTO_ITEMS.map((it, idx) => {
            const val = Number(it.budgetAmount || 0);
            const qty = Number(it.quantity || 1);
            const unitCost = qty > 0 ? Number((val / qty).toFixed(2)) : val;
            const weight = atriumTotalBudget > 0 ? Number(((val / atriumTotalBudget) * 100).toFixed(4)) : 0;
            const costType: 'direto' | 'indireto' = isIndirectAtriumGroup(it.stageGroup) ? 'indireto' : 'direto';
            restoredAtriumAccountsForDb.push({
              code: it.code || `${String(idx + 1).padStart(2, '0')}.01`,
              description: it.substageName,
              group_etapa: it.stageGroup || 'ORÇAMENTO GERAL',
              cost_type: costType,
              unit: it.unit || 'VB',
              quantity: qty,
              unit_cost: unitCost,
              total_amount: val,
              physical_weight_percent: weight,
              erp_account: it.erpAccount || '',
              expense_type: it.expenseType || 'MATERIAL',
              original_row_number: idx + 1,
            });
            return {
              id: `ba-work-1-official-${idx + 1}`,
              work_id: 'work-1',
              budget_version_id: atriumVerUuid,
              version_id: atriumVerUuid,
              code: it.code || `${String(idx + 1).padStart(2, '0')}.01`,
              account_code: it.code || `${String(idx + 1).padStart(2, '0')}.01`,
              description: it.substageName,
              group_etapa: it.stageGroup || 'ORÇAMENTO GERAL',
              account_type: 'atividade',
              cost_type: costType,
              display_order: idx + 1,
              order_index: idx + 1,
              quantity: qty,
              unit: it.unit || 'VB',
              unit_cost: unitCost,
              unit_value: unitCost,
              total_amount: val,
              physical_weight_percent: weight,
              progress_planned: 51.28,
              progress_actual: Number(it.measuredPercent ?? 0),
              erp_account: it.erpAccount || '',
              expense_type: it.expenseType || 'MATERIAL',
              status: 'aprovado',
              created_at: healNowIso,
            };
          });

          // Substitui em memória os dados corrompidos de work-1 pelos oficiais do Atrium (mantendo work-2 / Unique intacto!)
          result.works = result.works.map(w => (w.id === 'work-1' || w.code === 'OBR-001') ? restoredAtriumWorkObj! : w);
          result.budgetAccounts = [
            ...result.budgetAccounts.filter(b => b.work_id !== 'work-1'),
            ...restoredW1BudgetAccounts,
          ];
          result.cloudSnapshotsByWork['work-1'] = {
            ...restoredAtriumCloudPayload,
            history: w1CloudCheck?.history,
          };

          // Limpa cache local corrompido do Atrium (preservando 100% o cache do Unique / work-2)
          try {
            const compRaw = JSON.parse(localStorage.getItem('gestao_obras_measurement_competency') || '{}');
            compRaw['work-1'] = '2026-10';
            localStorage.setItem('gestao_obras_measurement_competency', JSON.stringify(compRaw));

            const eapRaw = JSON.parse(localStorage.getItem('gestao_obras_custom_eap_stages_by_work') || '{}');
            eapRaw['work-1'] = restoredAtriumStages;
            localStorage.setItem('gestao_obras_custom_eap_stages_by_work', JSON.stringify(eapRaw));

            const mpRaw = JSON.parse(localStorage.getItem('gestao_obras_macro_periods_by_work') || '{}');
            mpRaw['work-1'] = atriumOfficialMacroPeriods;
            localStorage.setItem('gestao_obras_macro_periods_by_work', JSON.stringify(mpRaw));

            const disbRaw = JSON.parse(localStorage.getItem('gestao_obras_disbursement_by_work') || '{}');
            delete disbRaw['work-1'];
            localStorage.setItem('gestao_obras_disbursement_by_work', JSON.stringify(disbRaw));
          } catch {}
          setDisbursementScheduleByWork(prev => {
            const next = { ...prev };
            delete next['work-1'];
            return next;
          });
          setMeasurementCompetencyByWork(prev => ({ ...prev, 'work-1': '2026-10' }));
        }

        if (result.works.length > 0) {
          setWorks(prev => {
            const dbWorksById = new Map(result.works.map(w => [w.id, w]));
            const dbWorksByCode = new Map(result.works.map(w => [w.code, w]));

            let customWorkSaved: any = null;
            try {
              const item = localStorage.getItem('gestao_obras_custom_work_metadata');
              if (item) customWorkSaved = JSON.parse(item);
            } catch {}

            const mergedExisting = prev.map(localWork => {
              const remoteWork = dbWorksById.get(localWork.id) || dbWorksByCode.get(localWork.code);
              if (!remoteWork) return localWork;

              const activeWorkStages = stages.filter(s => s.work_id === localWork.id);
              const liveProg = activeWorkStages.length > 0
                ? calculateWeightedProgress(activeWorkStages)
                : remoteWork.progress_percent;

              const isAtrium = localWork.id === 'work-1' || localWork.code === 'OBR-001';
              return {
                ...localWork,
                ...remoteWork,
                id: localWork.id,
                map_coordinates: localWork.map_coordinates,
                commercial_data: localWork.commercial_data,
                typologies: localWork.typologies,
                schedule_reconciliation: localWork.schedule_reconciliation,
                name: (isAtrium && customWorkSaved?.name) || remoteWork.name || localWork.name,
                client: (isAtrium && customWorkSaved?.client) || remoteWork.client || localWork.client,
                progress_percent: liveProg > 0 ? liveProg : (remoteWork.progress_percent || localWork.progress_percent),
              };
            });

            // Adiciona novas obras vindas do banco que ainda não estavam na lista local
            const existingIds = new Set(mergedExisting.map(w => w.id));
            const existingCodes = new Set(mergedExisting.map(w => w.code));
            const brandNewFromDb = result.works.filter(
              rw => !existingIds.has(rw.id) && !existingCodes.has(rw.code)
            );

            return [...mergedExisting, ...brandNewFromDb];
          });

          // Autocorreção de pinos no mapa: substitui coordenadas aproximadas antigas do seed
          // (Atrium, Unique, Bela Vitta, etc.) pelas coordenadas reais exatas na rua do endereço cadastrado e persiste no Supabase.
          result.works.forEach((remoteWork) => {
            const legacy = LEGACY_APPROX_SEED_COORDS[remoteWork.code];
            const seedWork = INITIAL_WORKS.find((sw) => sw.id === remoteWork.id || sw.code === remoteWork.code);
            if (!legacy || !seedWork || !remoteWork.address) return;

            const hasLegacyWrongCoords =
              typeof remoteWork.latitude === 'number' &&
              typeof remoteWork.longitude === 'number' &&
              Math.abs(remoteWork.latitude - legacy.lat) < 0.00025 &&
              Math.abs(remoteWork.longitude - legacy.lng) < 0.00025;

            if (!hasLegacyWrongCoords) return;

            const targetId = seedWork.id;
            const matchesUpdatedSeedAddress =
              normalizeAddressPart(remoteWork.address) === normalizeAddressPart(seedWork.address);

            const applyHealedCoords = (lat: number, lng: number, postalCode?: string) => {
              setWorks((prev) =>
                prev.map((w) => {
                  if (w.id !== targetId) return w;
                  const updated: Work = {
                    ...w,
                    latitude: lat,
                    longitude: lng,
                    postal_code:
                      postalCode && (!w.postal_code || (legacy.oldPostal && w.postal_code === legacy.oldPostal))
                        ? postalCode
                        : w.postal_code,
                    updated_at: new Date().toISOString(),
                  };
                  if (isSupabaseConfigured() && supabase) {
                    saveWorkToSupabase(updated).catch(console.warn);
                  }
                  return updated;
                })
              );
            };

            if (matchesUpdatedSeedAddress && typeof seedWork.latitude === 'number' && typeof seedWork.longitude === 'number') {
              // Endereço coincide com o seed já verificado na rua exata: aplica instantaneamente sem depender de rede externa
              applyHealedCoords(seedWork.latitude, seedWork.longitude, seedWork.postal_code);
            } else {
              // Endereço personalizado pelo usuário: geocodifica em tempo real e persiste
              geocodeAddress({
                address: remoteWork.address,
                neighborhood: remoteWork.neighborhood,
                city: remoteWork.city,
                state: remoteWork.state,
                postalCode: legacy.oldPostal && remoteWork.postal_code === legacy.oldPostal ? undefined : remoteWork.postal_code,
              }).then((geo) => {
                if (geo) applyHealedCoords(geo.lat, geo.lng, geo.postalCode);
              }).catch(() => {});
            }
          });
        }
        if (result.incurredCosts.length > 0) {
          setIncurredCosts(prev => {
            const syncedWorkIds = new Set(result.incurredCosts.map(c => c.work_id));
            const preservedOtherWorks = prev.filter(c => !syncedWorkIds.has(c.work_id));
            return [...result.incurredCosts, ...preservedOtherWorks];
          });
        }
        if (result.revenues.length > 0) {
          setRevenues(prev => {
            const syncedWorkIds = new Set(result.revenues.map(r => r.work_id));
            const preservedOtherWorks = prev.filter(r => !syncedWorkIds.has(r.work_id));
            return [...result.revenues, ...preservedOtherWorks];
          });
        }
        if (result.budgetAccounts.length > 0) {
          setBudgetAccounts(prev => {
            const syncedWorkIds = new Set(result.budgetAccounts.map(b => b.work_id));
            const preservedOtherWorks = prev.filter(b => !syncedWorkIds.has(b.work_id));
            return [...result.budgetAccounts, ...preservedOtherWorks];
          });
        }
        if (result.erpToBudgetTotalizerMappings.length > 0) {
          setErpToBudgetTotalizerMappings(result.erpToBudgetTotalizerMappings);
        }
        if (result.cloudSnapshotsByWork && Object.keys(result.cloudSnapshotsByWork).length > 0) {
          let mergedSnapshots: Record<string, Record<string, number>> = { ...stageSnapshotsByCompetency };
          let mergedCompetency: Record<string, string> = { ...measurementCompetencyByWork };
          let snapshotsChanged = false;
          let competencyChanged = false;
          let needsCloudHealForAtrium = false;
          let newestCloudUpdatedAt = '';

          let localUpdatedAt = '';
          try {
            localUpdatedAt = localStorage.getItem('gestao_obras_stage_snapshots_updated_at') || '';
          } catch {}

          const w1InitialStages = INITIAL_STAGES.filter(s => s.work_id === 'work-1');

          Object.entries(result.cloudSnapshotsByWork).forEach(([wId, cloudData]) => {
            const cloudUpdatedAt = cloudData.updatedAt || '';
            const cloudSnapsCopy: Record<string, Record<string, number>> = cloudData.snapshots
              ? { ...cloudData.snapshots }
              : {};

            // Autocorreção definitiva: se o snapshot de Out/2026 do Atrium na nuvem ainda for a cópia antiga de 46,22% sem updatedAt,
            // restaura os 16 apontamentos oficiais de 24/11/2026 (50,32%) e agenda gravação na nuvem.
            if (
              wId === 'work-1' &&
              !cloudUpdatedAt &&
              isStaleAtriumOct2026Snapshot(cloudSnapsCopy['work-1::2026-10'], cloudSnapsCopy['work-1::2026-09'])
            ) {
              cloudSnapsCopy['work-1::2026-10'] = buildAtriumOct2026Snapshot(w1InitialStages);
              needsCloudHealForAtrium = true;
            }

            // Nuvem prevalece sobre cache local antigo sempre que o local não tiver timestamp mais recente
            const effectiveCloudTs = needsCloudHealForAtrium ? ATRIUM_OCT_2026_UPDATED_AT : cloudUpdatedAt;
            const cloudWins = !localUpdatedAt || (effectiveCloudTs !== '' && effectiveCloudTs >= localUpdatedAt);

            if (Object.keys(cloudSnapsCopy).length > 0) {
              Object.entries(cloudSnapsCopy).forEach(([snapKey, snapMap]) => {
                if (snapKey.endsWith('_migrated')) return;
                if (cloudWins || !mergedSnapshots[snapKey]) {
                  mergedSnapshots[snapKey] = snapMap;
                  snapshotsChanged = true;
                }
              });
              if (cloudWins && effectiveCloudTs > newestCloudUpdatedAt) {
                newestCloudUpdatedAt = effectiveCloudTs;
              }
            }

            if (cloudData.activeCompetency && !localStorage.getItem('gestao_obras_measurement_competency')) {
              mergedCompetency[wId] = cloudData.activeCompetency;
              competencyChanged = true;
            }

            // Hidrata EAP customizada importada da nuvem (ex: Unique 24 grupos + 203 subetapas)
            if (Array.isArray(cloudData.customStages) && cloudData.customStages.length > 0) {
              setStages(prev => {
                const others = prev.filter(s => s.work_id !== wId);
                return [...others, ...cloudData.customStages!];
              });
              try {
                const existingCustom = JSON.parse(localStorage.getItem('gestao_obras_custom_eap_stages_by_work') || '{}');
                existingCustom[wId] = cloudData.customStages;
                localStorage.setItem('gestao_obras_custom_eap_stages_by_work', JSON.stringify(existingCustom));
              } catch {}
            }

            // Hidrata Curva S Planejada Mensal (macroPeriods) importada da nuvem
            if (Array.isArray(cloudData.macroPeriods) && cloudData.macroPeriods.length > 0) {
              setMacroPeriodsByWork(prev => {
                const next = { ...prev, [wId]: cloudData.macroPeriods! };
                try {
                  localStorage.setItem('gestao_obras_macro_periods_by_work', JSON.stringify(next));
                } catch {}
                return next;
              });
            }

            // Hidrata Fluxo de Desembolso Previsto (INCC) importado da nuvem
            if (Array.isArray(cloudData.disbursementSchedule) && cloudData.disbursementSchedule.length > 0) {
              setDisbursementScheduleByWork(prev => {
                const next = { ...prev, [wId]: cloudData.disbursementSchedule! };
                try {
                  localStorage.setItem('gestao_obras_disbursement_by_work', JSON.stringify(next));
                } catch {}
                return next;
              });
            }

            // Sempre mescla o histórico de medições da nuvem para que todos os navegadores/domínios exibam o histórico completo
            if (Array.isArray(cloudData.history) && cloudData.history.length > 0) {
              setStageProgressHistory(prev => {
                const existingIds = new Set(prev.map(h => h.id));
                const newHist = cloudData.history!.filter((h: any) => h && h.id && !existingIds.has(h.id));
                if (newHist.length === 0) return prev;
                const combined = [...newHist, ...prev].sort((a, b) =>
                  (b.created_at || '').localeCompare(a.created_at || '')
                );
                try {
                  localStorage.setItem('gestao_obras_custom_stage_history', JSON.stringify(combined));
                } catch {}
                return combined;
              });
            }
          });

          if (snapshotsChanged) {
            setStageSnapshotsByCompetency(mergedSnapshots);
            try {
              localStorage.setItem('gestao_obras_stage_snapshots_by_competency', JSON.stringify(mergedSnapshots));
              if (newestCloudUpdatedAt) {
                localStorage.setItem('gestao_obras_stage_snapshots_updated_at', newestCloudUpdatedAt);
              }
            } catch {}

            // Aplica o snapshot da competência ativa nas etapas em memória e atualiza o progresso ponderado das obras
            setStages(prevStages => {
              let nextAll = [...prevStages];
              Object.keys(result.cloudSnapshotsByWork).forEach(wId => {
                const activeComp = mergedCompetency[wId] || '2026-10';
                const snapMap = mergedSnapshots[`${wId}::${activeComp}`];
                if (snapMap) {
                  const wStages = nextAll.filter(s => s.work_id === wId);
                  const updatedWStages = buildStagesWithSnapshotMap(wStages, snapMap);
                  const uMap = new Map(updatedWStages.map(s => [s.id, s]));
                  nextAll = nextAll.map(s => (s.work_id === wId && uMap.has(s.id) ? uMap.get(s.id)! : s));
                }
              });
              try {
                const flatMap: Record<string, number> = {};
                nextAll.forEach(s => {
                  if (s.progress_percent !== undefined) flatMap[s.id] = s.progress_percent;
                });
                localStorage.setItem('gestao_obras_custom_stage_progress', JSON.stringify(flatMap));
              } catch {}
              return nextAll;
            });
          }

          if (competencyChanged) {
            setMeasurementCompetencyByWork(mergedCompetency);
            try {
              localStorage.setItem('gestao_obras_measurement_competency', JSON.stringify(mergedCompetency));
            } catch {}
          }

          // Persiste na nuvem o snapshot restaurado de Out/2026 do Atrium (50,32%) assim que houver sessão autenticada
          if (needsCloudHealForAtrium) {
            const w1FromDb = result.works.find(w => w.id === 'work-1' || w.code === 'OBR-001');
            if (w1FromDb) {
              const workSnaps: Record<string, Record<string, number>> = {};
              Object.keys(mergedSnapshots).forEach(k => {
                if (k.startsWith('work-1::') && !k.endsWith('_migrated')) {
                  workSnaps[k] = mergedSnapshots[k];
                }
              });
              const activeComp = mergedCompetency['work-1'] || '2026-10';
              const activeSnap = workSnaps[`work-1::${activeComp}`] || workSnaps['work-1::2026-10'];
              const healedStages = activeSnap
                ? buildStagesWithSnapshotMap(w1InitialStages, activeSnap)
                : w1InitialStages;
              const liveWeighted = calculateWeightedProgress(healedStages);
              const cloudHist = result.cloudSnapshotsByWork['work-1']?.history || [];
              saveWorkToSupabase(
                {
                  ...w1FromDb,
                  progress_percent: liveWeighted,
                  pco_physical_progress: liveWeighted,
                },
                {
                  activeCompetency: activeComp,
                  updatedAt: ATRIUM_OCT_2026_UPDATED_AT,
                  snapshots: workSnaps,
                  history: (cloudHist.length > 0 ? cloudHist : stageProgressHistory.filter(h => h.work_id === 'work-1')).slice(0, 40),
                }
              ).catch(console.warn);
            }
          }
        }

        // Caso a nuvem ainda não tenha nenhum snapshot para o Atrium, sobe os snapshots oficiais (incluindo Out/2026 = 50,32%)
        try {
          const w1FromDb = result.works.find(w => w.id === 'work-1' || w.code === 'OBR-001');
          const w1CloudHasSnaps = Boolean(result.cloudSnapshotsByWork?.['work-1']?.snapshots);
          if (w1FromDb && !w1CloudHasSnaps) {
            const workSnaps: Record<string, Record<string, number>> = {};
            Object.keys(stageSnapshotsByCompetency).forEach(k => {
              if (k.startsWith('work-1::') && !k.endsWith('_migrated')) {
                workSnaps[k] = stageSnapshotsByCompetency[k];
              }
            });
            const activeComp = measurementCompetencyByWork['work-1'] || '2026-10';
            const w1Stages = getStagesForCompetency('work-1', activeComp);
            const liveWeighted = calculateWeightedProgress(w1Stages);
            saveWorkToSupabase(
              {
                ...w1FromDb,
                progress_percent: liveWeighted,
                pco_physical_progress: liveWeighted,
              },
              {
                activeCompetency: activeComp,
                updatedAt: localStorage.getItem('gestao_obras_stage_snapshots_updated_at') || ATRIUM_OCT_2026_UPDATED_AT,
                snapshots: workSnaps,
                history: stageProgressHistory.filter(h => h.work_id === 'work-1').slice(0, 40),
              }
            ).catch(console.warn);
          }
        } catch {}
        // Persiste a restauração oficial do Atrium Select (OBR-001) no Supabase assim que houver sessão autenticada
        if (isAtriumOverwrittenByUnique && restoredAtriumWorkObj && restoredAtriumCloudPayload) {
          (async () => {
            try {
              const { data: sessionData } = (supabase && (await supabase.auth.getSession())) || { data: null };
              if (!sessionData?.session) {
                console.log('[SupabaseSync] Aguardando sessão autenticada para persistir restauração oficial do Atrium no Supabase.');
                return;
              }
              await saveWorkToSupabase(restoredAtriumWorkObj!, {
                ...restoredAtriumCloudPayload!,
                history: w1CloudCheck?.history,
              });
              await saveBudgetAccountsToSupabase(restoredAtriumWorkObj!, restoredAtriumAccountsForDb);
              console.log('[SupabaseSync] Restauração oficial do Atrium Select (OBR-001) concluída e gravada no Supabase.');
            } catch (healErr) {
              console.warn('[SupabaseSync] Aviso ao gravar restauração oficial do Atrium no Supabase:', healErr);
            }
          })();
        }

        setSupabaseSyncStatus('synced');
        setLastSyncedAt(result.meta.syncedAt);
      } else {
        setSupabaseSyncStatus('local');
      }
    } catch (err) {
      console.warn('Erro ao sincronizar com Supabase:', err);
      setSupabaseSyncStatus('error');
    } finally {
      setIsSyncingWithSupabase(false);
    }
  };

  useEffect(() => {
    if (isSupabaseConfigured()) {
      syncWithSupabase();
    }
  }, [user?.id]);


  // Limpeza preventiva de versões antigas de cache para recuperar a cota de 5MB do navegador
  useEffect(() => {
    try {
      const protectedKeys = new Set([
        'gestao_obras_v2_user_profiles',
        'gestao_obras_session_user',
        'gestao_obras_custom_stage_progress',
        'gestao_obras_custom_stage_history',
        'gestao_obras_custom_work_metadata',
        'gestao_obras_measurement_competency',
        'gestao_obras_stage_snapshots_by_competency',
        'gestao_obras_stage_snapshots_updated_at',
        'gestao_obras_custom_eap_stages_by_work',
        'gestao_obras_macro_periods_by_work',
        'gestao_obras_disbursement_by_work',
        'gestao_obras_custom_budget_depara_by_desc',
        'gestao_obras_active_work_id',
      ]);
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('gestao_obras_') && !k.startsWith(`gestao_obras_${SCHEMA_VERSION}_`)) {
          if (!protectedKeys.has(k)) {
            keysToRemove.push(k);
          }
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k));
    } catch (e) {
      console.warn('Erro ao limpar cache antigo:', e);
    }
  }, []);

  // Função segura de gravação no localStorage protegida contra estouro de quota (5 MB)
  const safeSave = (key: string, data: any) => {
    try {
      localStorage.setItem(`gestao_obras_${SCHEMA_VERSION}_${key}`, JSON.stringify(data));
    } catch (err: any) {
      console.warn(`[Storage Quota] Cache local atingiu o limite de 5MB ao salvar '${key}'. Os dados permanecem íntegros em memória e no Supabase:`, err);
      // Para listas massivas com milhares de lançamentos, não quebra a interface
      if (key === 'incurred_costs' && Array.isArray(data)) {
        try {
          // Salva apenas os 300 mais recentes no localStorage para manter a cota livre
          const sample = data.slice(0, 300);
          localStorage.setItem(`gestao_obras_${SCHEMA_VERSION}_${key}`, JSON.stringify(sample));
        } catch {
          // Mantém operacional em memória e nuvem sem lançar exceção
        }
      }
    }
  };

  // Sincronização automática com localStorage protegido contra estouro de quota
  useEffect(() => { safeSave('works', works); }, [works]);
  useEffect(() => { safeSave('stages', stages); }, [stages]);
  useEffect(() => { safeSave('budget_versions', budgetVersions); }, [budgetVersions]);
  useEffect(() => { safeSave('budget_items', budgetItems); }, [budgetItems]);
  useEffect(() => { safeSave('requisitions', requisitions); }, [requisitions]);
  useEffect(() => { safeSave('orders', orders); }, [orders]);
  useEffect(() => { safeSave('receipts', receipts); }, [receipts]);
  useEffect(() => { safeSave('incurred_costs', incurredCosts); }, [incurredCosts]);
  useEffect(() => { safeSave('revenues', revenues); }, [revenues]);
  useEffect(() => { safeSave('labor_people', laborPeople); }, [laborPeople]);
  useEffect(() => { safeSave('labor_entries', laborEntries); }, [laborEntries]);
  useEffect(() => { safeSave('import_batches', importBatches); }, [importBatches]);
  useEffect(() => { safeSave('audit_logs', auditLogs); }, [auditLogs]);
  useEffect(() => { safeSave('budget_accounts', budgetAccounts); }, [budgetAccounts]);
  useEffect(() => { safeSave('erp_cost_accounts', erpCostAccounts); }, [erpCostAccounts]);
  useEffect(() => { safeSave('budget_to_erp_mappings', budgetToErpMappings); }, [budgetToErpMappings]);
  useEffect(() => { safeSave('erp_to_budget_totalizer_mappings', erpToBudgetTotalizerMappings); }, [erpToBudgetTotalizerMappings]);
  useEffect(() => { safeSave('physical_progress_entries', physicalProgressEntries); }, [physicalProgressEntries]);
  useEffect(() => { safeSave('stage_progress_history', stageProgressHistory); }, [stageProgressHistory]);
  useEffect(() => { safeSave('incc_adjustments', inccAdjustments); }, [inccAdjustments]);
  useEffect(() => { safeSave('pco_profiles', pcoImportProfiles); }, [pcoImportProfiles]);
  useEffect(() => { safeSave('custom_depara_rules', customDeParaRules); }, [customDeParaRules]);

  const addAuditLog = (action: string, entity: string, entity_id?: string, details?: string) => {
    const log: SystemAuditLog = {
      id: 'log-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      user_id: user?.id || 'sys',
      user_name: user?.name || 'Sistema',
      action,
      entity,
      entity_id,
      details,
      timestamp: new Date().toISOString(),
    };
    setAuditLogs(prev => [log, ...prev.slice(0, 199)]);
  };

  // Recalcular avanço ponderado da obra
  const recalculateWorkProgress = (workId: string, currentStages: Stage[]) => {
    const workStages = currentStages.filter(s => s.work_id === workId || (workId === 'work-1' && s.work_id === 'work-1'));
    const weightedProgress = calculateWeightedProgress(workStages);
    setWorks(prev => prev.map(w => (w.id === workId || (workId === 'work-1' && (w.id === 'work-1' || w.code === 'OBR-001'))) ? { ...w, progress_percent: weightedProgress, updated_at: new Date().toISOString() } : w));
  };

  // Efeito reativo: garante que qualquer alteração nas etapas atualize o progresso da obra imediatamente
  useEffect(() => {
    if (stages.length > 0) {
      setWorks(prevWorks => {
        let changed = false;
        const updated = prevWorks.map(w => {
          const wStages = stages.filter(s => s.work_id === w.id || (w.id === 'work-1' && s.work_id === 'work-1'));
          if (wStages.length > 0) {
            const wp = calculateWeightedProgress(wStages);
            if (wp > 0 && Math.abs(wp - (w.progress_percent || 0)) > 0.001) {
              changed = true;
              return { ...w, progress_percent: wp, updated_at: new Date().toISOString() };
            }
          }
          return w;
        });
        return changed ? updated : prevWorks;
      });
    }
  }, [stages]);

  // Works CRUD
  const addWork = (data: Omit<Work, 'id' | 'created_at' | 'updated_at' | 'progress_percent'>): Work => {
    const nextNum = works.length + 1;
    const newWork: Work = {
      ...data,
      id: `work-${nextNum}-${Date.now().toString().slice(-4)}`,
      progress_percent: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    setWorks(prev => [newWork, ...prev]);
    addAuditLog('Criar Obra', 'works', newWork.id, `Obra ${newWork.name} (${newWork.code}) cadastrada`);
    saveWorkToSupabase(newWork).catch(console.warn);

    if ((!Number.isFinite(newWork.latitude) || !Number.isFinite(newWork.longitude)) && (newWork.address || newWork.city)) {
      geocodeAddress({
        address: newWork.address,
        neighborhood: newWork.neighborhood,
        city: newWork.city,
        state: newWork.state,
        postalCode: newWork.postal_code,
      }).then((geo) => {
        if (!geo) return;
        setWorks(prev => prev.map(w => {
          if (w.id !== newWork.id) return w;
          const patched: Work = {
            ...w,
            latitude: geo.lat,
            longitude: geo.lng,
            postal_code: w.postal_code || geo.postalCode,
            neighborhood: w.neighborhood || geo.neighborhood,
            updated_at: new Date().toISOString(),
          };
          saveWorkToSupabase(patched).catch(console.warn);
          return patched;
        }));
      }).catch(() => {});
    }

    return newWork;
  };

  const updateWork = (id: string, updates: Partial<Work>) => {
    const sanitizedUpdates = { ...updates };
    if (sanitizedUpdates.progress_percent !== undefined && sanitizedUpdates.progress_percent > 100) {
      sanitizedUpdates.progress_percent = Number((sanitizedUpdates.progress_percent / 100).toFixed(2));
    }

    let shouldBackgroundGeocode = false;
    let workForGeocode: Work | undefined;

    setWorks(prev => {
      const existingWork = prev.find(w => w.id === id);
      const next = prev.map(w => w.id === id ? { ...w, ...sanitizedUpdates, updated_at: new Date().toISOString() } : w);
      const updatedWork = next.find(w => w.id === id);

      if (existingWork && updatedWork) {
        const addressChanged = hasAddressChanged(existingWork, updatedWork);
        const coordsChanged =
          (sanitizedUpdates.latitude !== undefined && sanitizedUpdates.latitude !== existingWork.latitude) ||
          (sanitizedUpdates.longitude !== undefined && sanitizedUpdates.longitude !== existingWork.longitude);
        if (addressChanged && !coordsChanged) {
          shouldBackgroundGeocode = true;
          workForGeocode = updatedWork;
        }
      }

      if (updatedWork && isSupabaseConfigured() && supabase) {
        saveWorkToSupabase(updatedWork).catch(console.warn);
      }
      return next;
    });

    if (shouldBackgroundGeocode && workForGeocode) {
      const targetWork = workForGeocode;
      geocodeAddress({
        address: targetWork.address,
        neighborhood: targetWork.neighborhood,
        city: targetWork.city,
        state: targetWork.state,
        postalCode: targetWork.postal_code,
      }).then((geo) => {
        if (!geo) return;
        setWorks(prev => prev.map(w => {
          if (w.id !== id) return w;
          const patched: Work = {
            ...w,
            latitude: geo.lat,
            longitude: geo.lng,
            postal_code: geo.postalCode || w.postal_code,
            updated_at: new Date().toISOString(),
          };
          if (isSupabaseConfigured() && supabase) {
            saveWorkToSupabase(patched).catch(console.warn);
          }
          return patched;
        }));
      }).catch(() => {});
    }

    addAuditLog('Atualizar Obra', 'works', id, `Atualização dos dados da obra`);

    if (id === 'work-1') {
      try {
        const existingCustom = JSON.parse(localStorage.getItem('gestao_obras_custom_work_metadata') || '{}');
        localStorage.setItem('gestao_obras_custom_work_metadata', JSON.stringify({ ...existingCustom, ...sanitizedUpdates }));
      } catch {}
    }
  };

  const deleteWork = (id: string) => {
    const target = works.find(w => w.id === id);
    setWorks(prev => prev.filter(w => w.id !== id));
    addAuditLog('Excluir Obra', 'works', id, `Obra ${target?.name || id} removida`);
  };

  // Stages CRUD
  const addStage = (stageData: Omit<Stage, 'id' | 'created_at' | 'updated_at'>) => {
    const newStage: Stage = {
      ...stageData,
      id: 'stage-' + Date.now(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    let nextStages = [...stages, newStage];

    // Se é uma subetapa, recalcula a macroetapa pai
    if (newStage.parent_id) {
      const siblings = nextStages.filter(s => s.parent_id === newStage.parent_id);
      const totalWeight = siblings.reduce((acc, s) => acc + (s.weight_percent || 0), 0);
      const weightedSum = siblings.reduce((acc, s) => acc + (s.progress_percent || 0) * (s.weight_percent || 0), 0);
      const parentProgress = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 10) / 10 : 0;
      nextStages = nextStages.map(s => s.id === newStage.parent_id ? {
        ...s,
        progress_percent: parentProgress,
        status: parentProgress === 100 ? 'concluida' : (parentProgress > 0 ? 'em_andamento' : 'nao_iniciada'),
        updated_at: new Date().toISOString(),
      } : s);
    }

    setStages(nextStages);
    recalculateWorkProgress(stageData.work_id, nextStages);
    addAuditLog('Criar Etapa', 'stages', newStage.id, `Etapa ${newStage.name} (${newStage.code}) criada`);
  };

  const updateStage = (id: string, updates: Partial<Stage>) => {
    const nextStages = stages.map(s => s.id === id ? { ...s, ...updates, updated_at: new Date().toISOString() } : s);
    setStages(nextStages);
    const target = stages.find(s => s.id === id);
    if (target) {
      recalculateWorkProgress(target.work_id, nextStages);
    }
  };

  const deleteStage = (id: string) => {
    const target = stages.find(s => s.id === id);
    const nextStages = stages.filter(s => s.id !== id && s.parent_id !== id);
    setStages(nextStages);
    if (target) {
      recalculateWorkProgress(target.work_id, nextStages);
      addAuditLog('Excluir Etapa', 'stages', id, `Etapa ${target.name} removida`);
    }
  };

  const updateStageProgress = (id: string, newPercent: number, reason?: string) => {
    const target = stages.find(s => s.id === id);
    if (!target) return;
    
    const validatedPercent = Math.min(100, Math.max(0, Math.round(newPercent * 100) / 100));
    const isCompleted = validatedPercent === 100;
    const newStatus: Stage['status'] = isCompleted ? 'concluida' : (validatedPercent > 0 ? 'em_andamento' : 'nao_iniciada');
    const oldPercent = target.progress_percent || 0;

    let nextStages = [...stages];
    const historyEntriesToRecord: StageProgressHistory[] = [];

    // Calcular avanço geral da obra antes
    const workBeforeStages = stages.filter(s => s.work_id === target.work_id);
    const workProgressBefore = calculateWeightedProgress(workBeforeStages);

    let finalParentProgress: number | null = null;
    let finalParentStatus: Stage['status'] | null = null;

    // 1. Caso seja uma Subetapa (possui parent_id)
    if (target.parent_id) {
      nextStages = nextStages.map(s => s.id === id ? {
        ...s,
        progress_percent: validatedPercent,
        status: newStatus,
        actual_start: s.actual_start || (validatedPercent > 0 ? new Date().toISOString().split('T')[0] : undefined),
        actual_end: isCompleted ? (s.actual_end || new Date().toISOString().split('T')[0]) : undefined,
        updated_at: new Date().toISOString(),
      } : s);

      // Rollup automático e ponderado para a macroetapa pai
      const siblingSubstages = nextStages.filter(s => s.parent_id === target.parent_id);
      const totalWeight = siblingSubstages.reduce((acc, s) => acc + (s.weight_percent || 0), 0);
      const weightedSum = siblingSubstages.reduce((acc, s) => acc + (s.progress_percent || 0) * (s.weight_percent || 0), 0);
      finalParentProgress = totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 100) / 100 : 0;
      const parentCompleted = finalParentProgress === 100;
      finalParentStatus = parentCompleted ? 'concluida' : (finalParentProgress > 0 ? 'em_andamento' : 'nao_iniciada');

      const parentStage = stages.find(s => s.id === target.parent_id);
      const oldParentPercent = parentStage?.progress_percent || 0;

      nextStages = nextStages.map(s => s.id === target.parent_id ? {
        ...s,
        progress_percent: finalParentProgress!,
        status: finalParentStatus!,
        updated_at: new Date().toISOString(),
      } : s);

      // Calcular avanço geral da obra após a consolidação
      const workAfterStages = nextStages.filter(s => s.work_id === target.work_id);
      const workProgressAfter = calculateWeightedProgress(workAfterStages);

      // Histórico da medição da subetapa
      historyEntriesToRecord.push({
        id: 'sph-' + Date.now() + '-1',
        stage_id: target.id,
        stage_code: target.code,
        stage_name: target.name,
        is_substage: true,
        work_id: target.work_id,
        previous_percent: oldPercent,
        new_percent: validatedPercent,
        delta_percent: Math.round((validatedPercent - oldPercent) * 100) / 100,
        work_progress_before: workProgressBefore,
        work_progress_after: workProgressAfter,
        reason: reason || 'Apontamento de progresso físico na subetapa',
        user_id: user?.id || 'eng',
        user_name: user?.name || 'Eng. Lucas Pinho',
        created_at: new Date().toISOString(),
      });

      // Se a macroetapa pai teve seu avanço alterado pelo rollup
      if (parentStage && oldParentPercent !== finalParentProgress) {
        historyEntriesToRecord.push({
          id: 'sph-' + Date.now() + '-2',
          stage_id: parentStage.id,
          stage_code: parentStage.code,
          stage_name: parentStage.name,
          is_substage: false,
          work_id: target.work_id,
          previous_percent: oldParentPercent,
          new_percent: finalParentProgress,
          delta_percent: Math.round((finalParentProgress - oldParentPercent) * 100) / 100,
          work_progress_before: workProgressBefore,
          work_progress_after: workProgressAfter,
          reason: `Recalculado por consolidação ponderada (subetapa ${target.code}: ${oldPercent}% -> ${validatedPercent}%)`,
          user_id: 'system',
          user_name: 'Sistema (Cálculo Ponderado)',
          created_at: new Date().toISOString(),
        });
      }
    } else {
      // 2. Caso seja uma Macroetapa (não possui parent_id)
      const childSubstages = nextStages.filter(s => s.parent_id === id);
      
      if (childSubstages.length > 0) {
        // Se a macroetapa possui subetapas e o usuário definiu diretamente (ex: 100% ou 0%)
        // Replica o percentual para todas as subetapas para manter consistência
        nextStages = nextStages.map(s => {
          if (s.id === id || s.parent_id === id) {
            return {
              ...s,
              progress_percent: validatedPercent,
              status: newStatus,
              actual_start: s.actual_start || (validatedPercent > 0 ? new Date().toISOString().split('T')[0] : undefined),
              actual_end: isCompleted ? (s.actual_end || new Date().toISOString().split('T')[0]) : undefined,
              updated_at: new Date().toISOString(),
            };
          }
          return s;
        });
      } else {
        // Etapa simples sem subetapas
        nextStages = nextStages.map(s => s.id === id ? {
          ...s,
          progress_percent: validatedPercent,
          status: newStatus,
          actual_start: s.actual_start || (validatedPercent > 0 ? new Date().toISOString().split('T')[0] : undefined),
          actual_end: isCompleted ? (s.actual_end || new Date().toISOString().split('T')[0]) : undefined,
          updated_at: new Date().toISOString(),
        } : s);
      }

      // Calcular avanço geral da obra após
      const workAfterStages = nextStages.filter(s => s.work_id === target.work_id);
      const workProgressAfter = calculateWeightedProgress(workAfterStages);

      historyEntriesToRecord.push({
        id: 'sph-' + Date.now() + '-1',
        stage_id: target.id,
        stage_code: target.code,
        stage_name: target.name,
        is_substage: false,
        work_id: target.work_id,
        previous_percent: oldPercent,
        new_percent: validatedPercent,
        delta_percent: Math.round((validatedPercent - oldPercent) * 100) / 100,
        work_progress_before: workProgressBefore,
        work_progress_after: workProgressAfter,
        reason: reason || (childSubstages.length > 0 ? `Macroetapa atualizada para ${validatedPercent}% refletindo em suas ${childSubstages.length} subetapas` : 'Apontamento de progresso físico na etapa'),
        user_id: user?.id || 'eng',
        user_name: user?.name || 'Eng. Lucas Pinho',
        created_at: new Date().toISOString(),
      });
    }

    setStages(nextStages);
    recalculateWorkProgress(target.work_id, nextStages);

    // Sincroniza automaticamente o % medido para TODAS as linhas correspondentes no Orçamento (Material e Salários - Obra)
    const normSyncText = (txt?: string) =>
      String(txt || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/^\d{1,2}\.\d{1,2}\s+/, '')
        .toUpperCase()
        .replace(/\s+/g, ' ')
        .trim();

    const targetCodeNorm = String(target.code || '').trim().toUpperCase();
    const targetNameNorm = normSyncText(target.name);
    const parentStageForSync = target.parent_id ? nextStages.find((s) => s.id === target.parent_id) : target;
    const parentGroupNorm = normSyncText(parentStageForSync?.name);
    const childCodesNorm = !target.parent_id
      ? new Set(
          nextStages
            .filter((s) => s.parent_id === target.id)
            .map((s) => String(s.code || '').trim().toUpperCase())
            .filter(Boolean)
        )
      : null;

    setBudgetAccounts((prev) => {
      let anyChanged = false;
      const updated = prev.map((acc) => {
        if (acc.work_id !== target.work_id) return acc;
        const accCodeNorm = String(acc.code || acc.account_code || '').trim().toUpperCase();
        const accDescNorm = normSyncText(acc.description);
        const accGroupNorm = normSyncText(acc.group_etapa);

        let isMatch = false;
        if (target.parent_id) {
          // Subetapa: casa por código compartilhado (ex.: 09.01 em Material + Salários) OU (Grupo + Descrição)
          isMatch =
            (Boolean(targetCodeNorm) && accCodeNorm === targetCodeNorm) ||
            (Boolean(parentGroupNorm) && accGroupNorm === parentGroupNorm && accDescNorm === targetNameNorm);
        } else {
          // Macroetapa: casa todas as contas filhas (Material + Salários) pertencentes a este grupo
          isMatch =
            (Boolean(parentGroupNorm) && accGroupNorm === parentGroupNorm) ||
            Boolean(childCodesNorm && childCodesNorm.has(accCodeNorm));
        }

        if (!isMatch) return acc;
        anyChanged = true;
        const nextAccStatus: BudgetAccount['status'] = isCompleted
          ? 'concluida'
          : validatedPercent > 0
          ? 'em_andamento'
          : 'aprovado';
        return {
          ...acc,
          progress_actual: validatedPercent,
          status: nextAccStatus,
        };
      });
      return anyChanged ? updated : prev;
    });

    setStageProgressHistory(prev => {
      const updatedHist = [...historyEntriesToRecord, ...prev];
      try {
        localStorage.setItem('gestao_obras_custom_stage_history', JSON.stringify(updatedHist));
      } catch {}
      return updatedHist;
    });

    // Salva progresso físico manual em chave protegida permanente e no Snapshot da Competência Ativa
    const activeCompetency = getWorkMeasurementCompetency(target.work_id);
    const nowIso = new Date().toISOString();
    const workStageMap: Record<string, number> = {};
    nextStages
      .filter(s => s.work_id === target.work_id)
      .forEach(s => {
        if (s.progress_percent !== undefined) {
          workStageMap[s.id] = s.progress_percent;
        }
      });

    const updatedSnapshotsForAll = {
      ...stageSnapshotsByCompetency,
      [`${target.work_id}::${activeCompetency}`]: workStageMap,
    };
    setStageSnapshotsByCompetency(updatedSnapshotsForAll);
    try {
      localStorage.setItem('gestao_obras_stage_snapshots_by_competency', JSON.stringify(updatedSnapshotsForAll));
      localStorage.setItem('gestao_obras_stage_snapshots_updated_at', nowIso);
    } catch {}

    try {
      const progressMap: Record<string, number> = {};
      nextStages.forEach(s => {
        if (s.progress_percent !== undefined) {
          progressMap[s.id] = s.progress_percent;
        }
      });
      localStorage.setItem('gestao_obras_custom_stage_progress', JSON.stringify(progressMap));
    } catch {}

    // Sincroniza o novo avanço físico ponderado da obra e os snapshots mensais na tabela public.works do Supabase
    const targetWorkObj = works.find(w => w.id === target.work_id);
    if (targetWorkObj && isSupabaseConfigured() && supabase) {
      const workAfterStages = nextStages.filter(s => s.work_id === target.work_id);
      const newWeightedProgress = calculateWeightedProgress(workAfterStages);
      const workSnapsOnly: Record<string, Record<string, number>> = {};
      Object.keys(updatedSnapshotsForAll).forEach(k => {
        if (k.startsWith(`${target.work_id}::`) && !k.endsWith('_migrated')) {
          workSnapsOnly[k] = updatedSnapshotsForAll[k];
        }
      });
      const updatedWorkHistory = [...historyEntriesToRecord, ...stageProgressHistory]
        .filter(h => h.work_id === target.work_id)
        .slice(0, 40);

      saveWorkToSupabase(
        {
          ...targetWorkObj,
          progress_percent: newWeightedProgress,
          pco_physical_progress: newWeightedProgress,
        },
        {
          activeCompetency,
          updatedAt: nowIso,
          snapshots: workSnapsOnly,
          history: updatedWorkHistory,
        }
      ).catch(console.warn);
    }
    addAuditLog(
      'Atualizar Progresso',
      'stages',
      id,
      `Etapa ${target.code} (${target.name}): ${oldPercent}% -> ${validatedPercent}%. ${reason ? 'Motivo: ' + reason : ''}`
    );

    // Persistência assíncrona no Supabase Cloud (quando conectado)
    if (isSupabaseConfigured() && supabase) {
      (async () => {
        try {
          // Atualiza a etapa alvo
          await supabase.from('stages').update({
            progress_percent: validatedPercent,
            status: newStatus,
            actual_start: validatedPercent > 0 ? new Date().toISOString().split('T')[0] : null,
            actual_end: isCompleted ? new Date().toISOString().split('T')[0] : null,
            updated_at: new Date().toISOString(),
          }).eq('id', target.id);

          // Se for subetapa, atualiza a macroetapa pai no Supabase
          if (target.parent_id && finalParentProgress !== null) {
            await supabase.from('stages').update({
              progress_percent: finalParentProgress,
              status: finalParentStatus,
              updated_at: new Date().toISOString(),
            }).eq('id', target.parent_id);
          }

          // Se for macroetapa com subetapas, atualiza as filhas
          const childSubstages = nextStages.filter(s => s.parent_id === id);
          if (!target.parent_id && childSubstages.length > 0) {
            await supabase.from('stages').update({
              progress_percent: validatedPercent,
              status: newStatus,
              updated_at: new Date().toISOString(),
            }).eq('parent_id', target.id);
          }

          // Atualizar o avanço geral da obra na tabela works do Supabase (compatível com id ou code)
          const updatedWorkStages = nextStages.filter(s => s.work_id === target.work_id || (target.work_id === 'work-1' && s.work_id === 'work-1'));
          const finalWorkProgress = calculateWeightedProgress(updatedWorkStages);
          await supabase.from('works').update({
            progress_percent: finalWorkProgress,
            updated_at: new Date().toISOString(),
          }).or(`id.eq.${target.work_id},code.eq.OBR-001`);

          // Inserir registro na trilha de auditoria
          await supabase.from('audit_logs').insert([{
            work_id: target.work_id,
            action: 'Atualizar Progresso Físico',
            entity_name: 'stages',
            record_id: target.id,
            details: `Etapa ${target.code} (${target.name}): ${oldPercent}% -> ${validatedPercent}%. Obra: ${workProgressBefore}% -> ${calculateWeightedProgress(nextStages.filter(s => s.work_id === target.work_id))}%. Motivo: ${reason || 'N/A'}`
          }]);
        } catch (supabaseErr) {
          console.warn('[Supabase] Falha ao persistir medição física:', supabaseErr);
        }
      })();
    }
  };

  // Budget
  const addBudgetItem = (item: Omit<BudgetItem, 'id' | 'created_at'>) => {
    const newItem: BudgetItem = {
      ...item,
      id: 'bi-' + Date.now(),
      created_at: new Date().toISOString(),
    };
    setBudgetItems(prev => [...prev, newItem]);
    addAuditLog('Adicionar Item Orçamento', 'budget_items', newItem.id, `Item ${newItem.description} adicionado`);
  };

  const updateBudgetItem = (id: string, updates: Partial<BudgetItem>) => {
    setBudgetItems(prev => prev.map(b => b.id === id ? { ...b, ...updates } : b));
  };

  const deleteBudgetItem = (id: string) => {
    setBudgetItems(prev => prev.filter(b => b.id !== id));
  };

  const createBudgetVersion = (workId: string, title: string, reason: string) => {
    const workVersions = budgetVersions.filter(v => v.work_id === workId);
    const newVerNumber = workVersions.length + 1;
    const newVersion: BudgetVersion = {
      id: 'bv-' + workId + '-' + newVerNumber,
      work_id: workId,
      version_number: newVerNumber,
      title,
      status: 'rascunho',
      is_current_approved: false,
      total_amount: 0,
      reason,
      user_name: user?.name || 'Gestor',
      created_at: new Date().toISOString(),
    };
    setBudgetVersions(prev => [...prev, newVersion]);
    addAuditLog('Criar Versão de Orçamento', 'budget_versions', newVersion.id, `Revisão ${newVerNumber}: ${title}`);
  };

  const approveBudgetVersion = (versionId: string) => {
    const target = budgetVersions.find(v => v.id === versionId);
    if (!target) return;

    setBudgetVersions(prev => prev.map(v => {
      if (v.work_id === target.work_id) {
        return {
          ...v,
          is_current_approved: v.id === versionId,
          status: v.id === versionId ? 'aprovada' : 'revisada',
        };
      }
      return v;
    }));
    addAuditLog('Aprovar Orçamento', 'budget_versions', versionId, `Versão ${target.title} definida como oficial aprovada`);
  };

  // Plano A: Contas do Orçamento & Versionamento Aberto
  const addBudgetAccount = (account: Omit<BudgetAccount, 'id' | 'created_at'>) => {
    const newAccount: BudgetAccount = {
      ...account,
      id: 'ba-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    setBudgetAccounts(prev => [...prev, newAccount]);
    addAuditLog('Criar Conta Orçamento', 'budget_accounts', newAccount.id, `Conta ${newAccount.account_code} - ${newAccount.description}`);
  };

  const updateBudgetAccount = (id: string, updates: Partial<BudgetAccount>, reason?: string) => {
    setBudgetAccounts(prev => prev.map(a => a.id === id ? { ...a, ...updates, updated_at: new Date().toISOString() } : a));
    addAuditLog('Atualizar Conta Orçamento', 'budget_accounts', id, `Conta orçamentária atualizada. ${reason ? 'Motivo: ' + reason : ''}`);
  };

  const deleteBudgetAccount = (id: string) => {
    // Inativação lógica conforme requisito: nunca apagar fisicamente se possuir histórico
    setBudgetAccounts(prev => prev.map(a => a.id === id ? { ...a, status: 'inativo' as BudgetAccountStatus, updated_at: new Date().toISOString() } : a));
    addAuditLog('Inativar Conta Orçamento', 'budget_accounts', id, 'Conta orçamentária marcada como inativa');
  };

  const createBudgetVersionWithAccounts = (workId: string, baseVersionId: string, title: string, reason: string): string => {
    const workVersions = budgetVersions.filter(v => v.work_id === workId);
    const newVerNumber = workVersions.length + 1;
    const newVersionId = 'bv-' + workId + '-' + newVerNumber + '-' + Date.now();

    const baseAccounts = budgetAccounts.filter(a => (a.budget_version_id === baseVersionId || a.version_id === baseVersionId) && a.status !== 'inativo' && a.status !== 'descontinuada');
    const clonedAccounts: BudgetAccount[] = baseAccounts.map(a => ({
      ...a,
      id: 'ba-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
      budget_version_id: newVersionId,
      version_id: newVersionId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }));

    const totalAmount = clonedAccounts
      .filter(a => a.account_type === 'atividade')
      .reduce((sum, a) => sum + (a.total_amount || 0), 0);

    const newVersion: BudgetVersion = {
      id: newVersionId,
      work_id: workId,
      version_number: newVerNumber,
      title,
      status: 'rascunho',
      is_current_approved: false,
      total_amount: totalAmount,
      reason,
      user_name: user?.name || 'Engenheiro',
      created_at: new Date().toISOString(),
    };

    setBudgetVersions(prev => [...prev, newVersion]);
    setBudgetAccounts(prev => [...prev, ...clonedAccounts]);
    addAuditLog('Criar Versão do Orçamento', 'budget_versions', newVersionId, `Versão v${newVerNumber}: ${title} copiada de ${baseVersionId} com ${clonedAccounts.length} contas`);
    return newVersionId;
  };

  const applyInccAdjustment = (
    workId: string,
    fromVersionId: string,
    indexPercent: number,
    scope: InccScope,
    baseDateOld: string,
    baseDateNew: string,
    justification: string,
    selectedAccountIds?: string[]
  ): { newVersionId: string; adjustment: BudgetIndexAdjustment } => {
    const currentAccounts = budgetAccounts.filter(a => (a.budget_version_id === fromVersionId || a.version_id === fromVersionId) && a.status !== 'inativo' && a.status !== 'descontinuada');
    const simulation = simulateInccAdjustment(currentAccounts, indexPercent, scope, selectedAccountIds);

    const workVersions = budgetVersions.filter(v => v.work_id === workId);
    const newVerNumber = workVersions.length + 1;
    const newVersionId = 'bv-' + workId + '-' + newVerNumber + '-incc';

    const clonedAccounts: BudgetAccount[] = simulation.adjustedAccounts.map(acc => ({
      ...acc,
      id: 'ba-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
      budget_version_id: newVersionId,
      version_id: newVersionId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }));

    const totalAmount = clonedAccounts
      .filter(a => a.account_type === 'atividade')
      .reduce((sum, a) => sum + (a.total_amount || 0), 0);

    const newVersion: BudgetVersion = {
      id: newVersionId,
      work_id: workId,
      version_number: newVerNumber,
      title: `Revisão INCC (${indexPercent > 0 ? '+' : ''}${indexPercent}%) - ${baseDateNew}`,
      status: 'rascunho',
      is_current_approved: false,
      total_amount: totalAmount,
      reason: `Reajuste INCC: ${justification}`,
      user_name: user?.name || 'Engenheiro',
      created_at: new Date().toISOString(),
    };

    const adjId = 'adj-' + Date.now();
    const newAdjustment: BudgetIndexAdjustment = {
      id: adjId,
      work_id: workId,
      from_version_id: fromVersionId,
      to_version_id: newVersionId,
      index_name: 'INCC',
      index_percent: indexPercent,
      index_rate_percent: indexPercent,
      base_date_old: baseDateOld,
      base_date_new: baseDateNew,
      scope,
      justification,
      total_base_amount: simulation.totalBaseAmount,
      total_adjusted_amount: simulation.totalAdjustedAmount,
      difference_amount: simulation.differenceAmount,
      applied_by: user?.name || 'Engenheiro',
      items: simulation.adjustedAccounts,
      created_at: new Date().toISOString(),
    };

    setBudgetVersions(prev => [...prev, newVersion]);
    setBudgetAccounts(prev => [...prev, ...clonedAccounts]);
    setInccAdjustments(prev => [newAdjustment, ...prev]);
    addAuditLog('Reajuste INCC', 'budget_index_adjustments', adjId, `Aplicado ${indexPercent}% no escopo ${scope}. Gerada versão v${newVerNumber}`);

    return { newVersionId, adjustment: newAdjustment };
  };

  // Plano B: Contas do ERP
  const addErpCostAccount = (account: Omit<ErpCostAccount, 'id' | 'created_at'>) => {
    const newAccount: ErpCostAccount = {
      ...account,
      id: 'erp-acc-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      created_at: new Date().toISOString(),
    };
    setErpCostAccounts(prev => [...prev, newAccount]);
    addAuditLog('Adicionar Conta ERP', 'erp_cost_accounts', newAccount.id, `Conta ERP ${newAccount.account_code} - ${newAccount.description}`);
  };

  const updateErpCostAccount = (id: string, updates: Partial<ErpCostAccount>) => {
    setErpCostAccounts(prev => prev.map(a => a.id === id ? { ...a, ...updates } : a));
    addAuditLog('Atualizar Conta ERP', 'erp_cost_accounts', id, 'Conta ERP atualizada');
  };

  // De-para 1: Orçamento -> ERP
  const addBudgetToErpMapping = (mapping: Omit<BudgetToErpMapping, 'id' | 'created_at'>) => {
    const newMap: BudgetToErpMapping = {
      ...mapping,
      id: 'map1-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    setBudgetToErpMappings(prev => [...prev, newMap]);
    addAuditLog('Criar De-Para 1', 'budget_to_erp_mappings', newMap.id, `Orçamento ${newMap.budget_account_code} -> ERP ${newMap.erp_account_code}`);
  };

  const updateBudgetToErpMapping = (id: string, updates: Partial<BudgetToErpMapping>) => {
    setBudgetToErpMappings(prev => prev.map(m => m.id === id ? { ...m, ...updates, updated_at: new Date().toISOString() } : m));
    addAuditLog('Atualizar De-Para 1', 'budget_to_erp_mappings', id, 'Mapeamento De-Para 1 atualizado');
  };

  const deleteBudgetToErpMapping = (id: string) => {
    setBudgetToErpMappings(prev => prev.filter(m => m.id !== id));
    addAuditLog('Excluir De-Para 1', 'budget_to_erp_mappings', id, 'Mapeamento De-Para 1 removido');
  };

  const linkBudgetAccountToErp = (workId: string, budgetAccountId: string, erpAccountName: string) => {
    const cleanErp = (erpAccountName || '').trim();
    const targetAccount = budgetAccounts.find((a) => a.id === budgetAccountId && a.work_id === workId);
    if (!targetAccount) return;

    const nowIso = new Date().toISOString();

    // 1. Atualiza erp_account na conta orçamentária
    setBudgetAccounts((prev) =>
      prev.map((a) =>
        a.id === budgetAccountId
          ? { ...a, erp_account: cleanErp, updated_at: nowIso }
          : a
      )
    );

    // 2. Persiste regra customizada por descrição (para futuras importações reconhecerem automaticamente!)
    if (cleanErp) {
      const groupKey = targetAccount.group_etapa ? `${targetAccount.group_etapa}||${targetAccount.description}` : '';
      setCustomBudgetDeParaDescMap((prev) => {
        const next = {
          ...prev,
          [targetAccount.description]: cleanErp,
          ...(groupKey ? { [groupKey]: cleanErp } : {}),
        };
        try {
          localStorage.setItem('gestao_obras_custom_budget_depara_by_desc', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    // 3. Sincroniza o 1º De-Para (budgetToErpMappings)
    setBudgetToErpMappings((prev) => {
      const filtered = prev.filter(
        (m) => !(m.work_id === workId && (m.budget_account_id === budgetAccountId || m.budget_account_code === targetAccount.code))
      );
      if (!cleanErp) return filtered;
      const newMapping: BudgetToErpMapping = {
        id: `dp1-${workId}-${targetAccount.code}-${Date.now()}`,
        work_id: workId,
        budget_version_id: targetAccount.budget_version_id,
        budget_account_id: targetAccount.id,
        budget_account_code: targetAccount.code,
        budget_account_description: targetAccount.description,
        erp_account_code: cleanErp,
        erp_account_description: cleanErp,
        mapping_type: 'manual',
        apportionment_percent: 100,
        priority: 1,
        is_active: true,
        notes: 'Vinculado manualmente na tabela Orçamento',
        created_by: user?.name || 'Engenharia / Custos',
        created_at: nowIso,
        updated_at: nowIso,
      };
      return [...filtered, newMapping];
    });

    // 4. Persiste no Supabase Cloud (filtrando pela linha exata para não sobrescrever par Material/Salários)
    updateBudgetAccountErpInSupabase(
      workId,
      targetAccount.code,
      targetAccount.description,
      cleanErp,
      targetAccount.display_order || targetAccount.order_index,
      targetAccount.expense_type
    ).catch(console.warn);

    addAuditLog(
      'Vincular De-Para ERP',
      'budget_accounts',
      budgetAccountId,
      cleanErp
        ? `Subetapa ${targetAccount.code} (${targetAccount.description}) vinculada à Conta ERP "${cleanErp}".`
        : `Vínculo ERP removido da subetapa ${targetAccount.code} (${targetAccount.description}).`
    );
  };

  // De-para 2: Contas Detalhadas ERP -> Conta Totalizadora ERP
  const addErpToBudgetTotalizerMapping = (mapping: Omit<ErpToBudgetTotalizerMapping, 'id' | 'created_at'>) => {
    const newMap: ErpToBudgetTotalizerMapping = {
      ...mapping,
      id: 'map2-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    setErpToBudgetTotalizerMappings(prev => [...prev, newMap]);
    addAuditLog('Criar De-Para 2', 'erp_to_budget_totalizer_mappings', newMap.id, `ERP Detalhado ${newMap.detailed_erp_account_code} -> Totalizador ${newMap.totalizer_erp_account_code}`);
  };

  const updateErpToBudgetTotalizerMapping = (id: string, updates: Partial<ErpToBudgetTotalizerMapping>) => {
    setErpToBudgetTotalizerMappings(prev => prev.map(m => m.id === id ? { ...m, ...updates, updated_at: new Date().toISOString() } : m));
    addAuditLog('Atualizar De-Para 2', 'erp_to_budget_totalizer_mappings', id, 'Mapeamento De-Para 2 atualizado');
  };

  const deleteErpToBudgetTotalizerMapping = (id: string) => {
    setErpToBudgetTotalizerMappings(prev => prev.filter(m => m.id !== id));
    addAuditLog('Excluir De-Para 2', 'erp_to_budget_totalizer_mappings', id, 'Mapeamento De-Para 2 removido');
  };

  const addCustomDeParaRule = (rule: DeParaRule) => {
    setCustomDeParaRules(prev => [...prev.filter(r => r.originalAccount.toLowerCase() !== rule.originalAccount.toLowerCase()), rule]);
    addErpToBudgetTotalizerMapping({
      work_id: 'work-1',
      detailed_erp_account_id: `erp-${Date.now()}`,
      detailed_erp_account_description: rule.originalAccount,
      totalizer_erp_account_id: `tot-${Date.now()}`,
      totalizer_erp_account_description: rule.adjustedAccount,
      is_active: true,
    });
  };

  const applyUnifiedErpImportResult = (data: {
    newCosts: IncurredCost[];
    newRevenues: Revenue[];
    allFileCosts?: IncurredCost[];
    allFileRevenues?: Revenue[];
    replaceWorkEntries?: boolean;
    workId?: string;
    batch: ErpImportBatch;
  }) => {
    const targetWorkId =
      data.workId ||
      data.batch.work_id ||
      data.newCosts[0]?.work_id ||
      data.allFileCosts?.[0]?.work_id ||
      'work-1';

    if (data.replaceWorkEntries) {
      // Modo 'replace_all' (Sobrepor tudo): substitui completamente os dados da obra pelo novo arquivo
      const replacementCosts = data.allFileCosts || data.newCosts;
      const replacementRevenues = data.allFileRevenues || data.newRevenues;
      setIncurredCosts((prev) => [
        ...replacementCosts,
        ...prev.filter((c) =>
          targetWorkId === 'work-1' ? c.work_id && c.work_id !== 'work-1' : c.work_id !== targetWorkId
        ),
      ]);
      setRevenues((prev) => [
        ...replacementRevenues,
        ...prev.filter((r) =>
          targetWorkId === 'work-1' ? r.work_id && r.work_id !== 'work-1' : r.work_id !== targetWorkId
        ),
      ]);
    } else {
      // Modos 'update_existing' e 'insert_new': adiciona apenas lançamentos realmente novos e sincroniza com a base limpa do Supabase
      if (data.newCosts.length > 0) {
        setIncurredCosts((prev) => [...data.newCosts, ...prev]);
      }
      if (data.newRevenues.length > 0) {
        setRevenues((prev) => [...data.newRevenues, ...prev]);
      }
      if (isSupabaseConfigured()) {
        syncWithSupabase().catch(console.warn);
      }
    }

    setImportBatches((prev) => [data.batch, ...prev]);
    addAuditLog(
      'Importação Unificada ERP',
      'actual_financial_entries',
      data.batch.id,
      data.replaceWorkEntries
        ? `Base da obra ${targetWorkId} substituída pelo novo arquivo (${(data.allFileCosts || data.newCosts).length} custos e ${(data.allFileRevenues || data.newRevenues).length} receitas).`
        : `${data.newCosts.length} novos custos e ${data.newRevenues.length} novas receitas sincronizados para ${targetWorkId}.`
    );
  };

  // Medições Físicas
  const addPhysicalProgressEntry = (entry: Omit<PhysicalProgressEntry, 'id' | 'created_at'>) => {
    const newEntry: PhysicalProgressEntry = {
      ...entry,
      id: 'phys-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      created_at: new Date().toISOString(),
    };
    setPhysicalProgressEntries(prev => [newEntry, ...prev]);

    // Atualiza também o avanço físico na budgetAccount se encontrada
    if (entry.budget_account_id) {
      setBudgetAccounts(prev => prev.map(a => a.id === entry.budget_account_id ? {
        ...a,
        progress_actual: entry.progress_percent,
        actual_start: a.actual_start || entry.measurement_date,
        actual_end: entry.progress_percent >= 100 ? (a.actual_end || entry.measurement_date) : a.actual_end,
        updated_at: new Date().toISOString(),
      } : a));
    }

    addAuditLog('Medição Física', 'physical_progress_entries', newEntry.id, `Medição: ${entry.progress_percent}% registrada por ${entry.engineer_name}`);
  };

  // Purchasing
  const addRequisition = (req: Omit<PurchaseRequisition, 'id' | 'created_at' | 'internal_number'>) => {
    const number = `REQ-2026-${String(requisitions.length + 1).padStart(4, '0')}`;
    const newReq: PurchaseRequisition = {
      ...req,
      id: 'req-' + Date.now(),
      internal_number: number,
      created_at: new Date().toISOString(),
    };
    setRequisitions(prev => [newReq, ...prev]);
    addAuditLog('Criar Requisição', 'purchase_requisitions', newReq.id, `${number}: ${req.justification}`);
  };

  const updateRequisitionStatus = (id: string, status: PurchaseRequisition['status'], notes?: string) => {
    setRequisitions(prev => prev.map(r => r.id === id ? { ...r, status, approval_notes: notes } : r));
    addAuditLog('Alterar Status Requisição', 'purchase_requisitions', id, `Status alterado para: ${status}`);
  };

  const addPurchaseOrder = (order: Omit<PurchaseOrder, 'id' | 'created_at' | 'internal_number'>) => {
    const number = `PC-2026-${String(orders.length + 1).padStart(4, '0')}`;
    const newOrder: PurchaseOrder = {
      ...order,
      id: 'po-' + Date.now(),
      internal_number: number,
      created_at: new Date().toISOString(),
    };
    setOrders(prev => [newOrder, ...prev]);
    addAuditLog('Emitir Pedido de Compra', 'purchase_orders', newOrder.id, `${number} emitido para ${order.supplier_name}`);
  };

  const updateOrderStatus = (id: string, status: PurchaseOrder['status']) => {
    setOrders(prev => prev.map(o => o.id === id ? { ...o, status } : o));
    addAuditLog('Alterar Status Pedido', 'purchase_orders', id, `Pedido alterado para: ${status}`);
  };

  const addReceipt = (receipt: Omit<Receipt, 'id' | 'created_at'>) => {
    const newRec: Receipt = {
      ...receipt,
      id: 'rec-' + Date.now(),
      created_at: new Date().toISOString(),
    };
    setReceipts(prev => [newRec, ...prev]);

    // Atualiza status do pedido se vinculado
    if (receipt.order_id) {
      setOrders(prev => prev.map(o => o.id === receipt.order_id ? {
        ...o,
        status: receipt.is_partial ? 'parcialmente_recebido' : 'recebido',
      } : o));
    }

    // Gera automaticamente custo incorrido correspondente se for recebimento
    const linkedOrder = orders.find(o => o.id === receipt.order_id);
    const newCost: IncurredCost = {
      id: 'cost-' + Date.now(),
      work_id: receipt.work_id,
      order_id: receipt.order_id,
      receipt_id: newRec.id,
      date: receipt.receipt_date,
      cost_center: linkedOrder?.cost_center || 'CC-GERAL',
      category: 'material',
      supplier_name: linkedOrder?.supplier_name || 'Fornecedor',
      document_number: receipt.invoice_number,
      description: `Recebimento Ref. ${receipt.invoice_number} (Pedido ${linkedOrder?.internal_number || 'S/N'})`,
      gross_value: receipt.received_value,
      discounts: 0,
      taxes: 0,
      net_value: receipt.received_value,
      payment_status: 'pendente',
      created_at: new Date().toISOString(),
    };
    setIncurredCosts(prev => [newCost, ...prev]);

    addAuditLog('Registrar Recebimento', 'receipts', newRec.id, `NF ${receipt.invoice_number} recebida - Custo Incorrido gerado`);
  };

  const addIncurredCost = (cost: Omit<IncurredCost, 'id' | 'created_at'>) => {
    const newCost: IncurredCost = {
      ...cost,
      id: 'cost-' + Date.now(),
      created_at: new Date().toISOString(),
    };
    setIncurredCosts(prev => [newCost, ...prev]);
    addAuditLog('Lançamento de Custo', 'incurred_costs', newCost.id, `${cost.document_number} - ${cost.description} (R$ ${cost.net_value})`);
  };

  // Labor
  const toggleWorkLabor = (workId: string, enabled: boolean) => {
    setWorks(prev => prev.map(w => w.id === workId ? { ...w, labor_enabled: enabled, updated_at: new Date().toISOString() } : w));
    addAuditLog('Mão de Obra', 'works', workId, `Funcionalidade de mão de obra ${enabled ? 'habilitada' : 'desabilitada'}`);
  };

  const addLaborPerson = (person: Omit<LaborPerson, 'id' | 'created_at'>) => {
    const newPerson: LaborPerson = {
      ...person,
      id: 'lp-' + Date.now(),
      created_at: new Date().toISOString(),
    };
    setLaborPeople(prev => [...prev, newPerson]);
    addAuditLog('Cadastrar Colaborador', 'labor_people', newPerson.id, `${person.name} (${person.role_function})`);
  };

  const addLaborEntry = (entry: Omit<LaborEntry, 'id' | 'created_at' | 'total_calculated'>) => {
    const total = entry.units_worked * entry.unit_cost;
    const newEntry: LaborEntry = {
      ...entry,
      id: 'le-' + Date.now(),
      total_calculated: total,
      created_at: new Date().toISOString(),
    };
    setLaborEntries(prev => [newEntry, ...prev]);
    addAuditLog('Apontamento de Horas', 'labor_entries', newEntry.id, `${entry.units_worked} unidades para ${entry.person_name}`);
  };

  const updateLaborEntryStatus = (id: string, status: LaborEntry['status']) => {
    setLaborEntries(prev => prev.map(e => e.id === id ? {
      ...e,
      status,
      approved_by: status === 'aprovado' ? user?.name : undefined,
    } : e));
    addAuditLog('Aprovação Mão de Obra', 'labor_entries', id, `Status de apontamento alterado para ${status}`);
  };

  // Motor de Importação ERP (CSV / XLSX)
  const processErpImport = (
    type: ErpImportType,
    fileName: string,
    rows: Record<string, any>[],
    strategy: DeduplicationStrategy
  ): { batch: ErpImportBatch; errors: ErpImportError[] } => {
    const batchId = 'batch-' + Date.now();
    const errors: ErpImportError[] = [];
    let imported = 0;
    let updated = 0;
    let ignored = 0;
    let rejected = 0;

    const sanitizeNum = (v: any) => {
      if (typeof v === 'number') return v;
      if (!v) return 0;
      const str = String(v).replace('R$', '').trim().replace(/\./g, '').replace(',', '.');
      return parseFloat(str) || 0;
    };

    if (type === 'incurred_costs') {
      const newCosts: IncurredCost[] = [];
      const updatedCostMap = new Map(incurredCosts.map(c => [c.external_id || c.document_number, c]));

      rows.forEach((row, idx) => {
        const rowNum = idx + 2;
        const extId = row.external_id || row.id_externo || row.codigo_erp || row.document_number || row.numero_documento;
        const workIdentifier = row.work_id || row.codigo_obra || row.obra || row.codigo_interno;
        const docNum = row.document_number || row.numero_documento || row.nf || row.nota_fiscal || `IMP-${rowNum}`;
        const val = sanitizeNum(row.net_value || row.valor_liquido || row.valor || row.valor_bruto);

        // Validação básica
        if (!val || val <= 0) {
          errors.push({ batch_id: batchId, row_number: rowNum, error_message: 'Valor líquido inválido ou zerado', raw_data: JSON.stringify(row) });
          rejected++;
          return;
        }

        // Resolução da obra (por código interno ou ERP)
        const targetWork = works.find(w => w.code === workIdentifier || w.erp_code === workIdentifier || w.id === workIdentifier) || works[0];

        const existingKey = extId || docNum;
        const exists = updatedCostMap.has(existingKey);

        if (exists) {
          if (strategy === 'reject_duplicates') {
            errors.push({ batch_id: batchId, row_number: rowNum, error_message: `Registro duplicado encontrado (${existingKey})`, raw_data: JSON.stringify(row) });
            rejected++;
            return;
          }
          if (strategy === 'insert_new') {
            ignored++;
            return;
          }
          if (strategy === 'update_existing') {
            const old = updatedCostMap.get(existingKey)!;
            updatedCostMap.set(existingKey, {
              ...old,
              net_value: val,
              gross_value: val,
              description: row.description || row.descricao || old.description,
              date: row.date || row.data || old.date,
            });
            updated++;
            return;
          }
        }

        // Inserção de novo registro
        const newCost: IncurredCost = {
          id: 'cost-' + Date.now() + '-' + idx,
          work_id: targetWork.id,
          external_id: extId || `ERP-${Date.now()}-${idx}`,
          document_number: docNum,
          date: row.date || row.data || new Date().toISOString().split('T')[0],
          cost_center: row.cost_center || row.centro_custo || 'CC-GERAL',
          category: (row.category || row.categoria || 'material').toLowerCase() as any,
          supplier_name: row.supplier_name || row.fornecedor || 'Fornecedor ERP',
          description: row.description || row.descricao || 'Custo importado via planilha do ERP',
          gross_value: val,
          discounts: 0,
          taxes: 0,
          net_value: val,
          payment_status: 'pago',
          source_batch_id: batchId,
          created_at: new Date().toISOString(),
        };
        newCosts.push(newCost);
        imported++;
      });

      if (strategy === 'replace_all') {
        const replacedWorkIds = new Set(newCosts.map(c => c.work_id));
        setIncurredCosts(prev => [...newCosts, ...prev.filter(c => !replacedWorkIds.has(c.work_id))]);
      } else if (strategy === 'update_existing') {
        setIncurredCosts([...Array.from(updatedCostMap.values()), ...newCosts]);
      } else {
        setIncurredCosts(prev => [...newCosts, ...prev]);
      }

      // Persistência em nuvem se o Supabase estiver configurado
      if (newCosts.length > 0 && isSupabaseConfigured()) {
        const dbRows = newCosts.map(c => ({
          document_number: c.document_number,
          cost_account_name: c.erp_account_code || c.category || 'Despesa Geral',
          entry_date: c.date,
          supplier_contractor_name: c.supplier_name,
          entry_description: c.description,
          amount: c.net_value,
          nature_classification: 'custo_obra',
          adjusted_consolidated_account: c.erp_account_code || 'OUTROS',
          external_entry_id: c.external_id,
        }));
        saveImportedEntriesToSupabase(dbRows, batchId).then(res => {
          if (res.success) {
            console.log(`[DataContext] ${res.insertedCount} novos lançamentos foram persistidos no Supabase.`);
          }
        }).catch(err => {
          console.error('[DataContext] Erro ao persistir importação no Supabase:', err);
        });
      }
    } else if (type === 'works') {
      const newWorksList: Work[] = [];
      rows.forEach((row, idx) => {
        const rowNum = idx + 2;
        const code = row.code || row.codigo || `OBR-${String(works.length + idx + 1).padStart(3, '0')}`;
        const name = row.name || row.nome_obra || row.obra;
        if (!name) {
          errors.push({ batch_id: batchId, row_number: rowNum, error_message: 'Nome da obra é obrigatório', raw_data: JSON.stringify(row) });
          rejected++;
          return;
        }

        const exists = works.find(w => w.code === code || (row.erp_code && w.erp_code === row.erp_code));
        if (exists && strategy === 'reject_duplicates') {
          errors.push({ batch_id: batchId, row_number: rowNum, error_message: `Obra duplicada com código ${code}`, raw_data: JSON.stringify(row) });
          rejected++;
          return;
        }

        const newWork: Work = {
          id: 'work-' + Date.now() + '-' + idx,
          organization_id: 'org-1',
          code,
          erp_code: row.erp_code || row.codigo_erp,
          name,
          client: row.client || row.cliente || 'Cliente Direto',
          address: row.address || row.endereco || 'Endereço não informado',
          city_state: row.city_state || row.cidade_uf || 'São Paulo/SP',
          state: row.state || row.uf || (row.city_state ? row.city_state.split('/')[1] : 'SP') || 'SP',
          city: row.city || row.cidade || (row.city_state ? row.city_state.split('/')[0] : 'São Paulo') || 'São Paulo',
          engineer_name: row.engineer_name || row.engenheiro || row.engenheiro_responsavel || 'Eng. Lucas Pinho',
          project_type: row.project_type || row.tipo || 'Edificação',
          manager_name: row.manager_name || row.gestor || user?.name || 'Gestor',
          planned_start: row.planned_start || row.data_inicio || '2026-01-01',
          planned_end: row.planned_end || row.data_termino || '2026-12-31',
          contract_value: sanitizeNum(row.contract_value || row.valor_contrato || 5000000),
          status: 'em_andamento',
          progress_percent: 0,
          labor_enabled: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        newWorksList.push(newWork);
        imported++;
      });
      setWorks(prev => [...newWorksList, ...prev]);
    } else if (type === 'plano_orcamento') {
      const newAccounts: BudgetAccount[] = [];
      rows.forEach((row, idx) => {
        const rowNum = idx + 2;
        const code = row.code || row.account_code || row.codigo;
        const desc = row.description || row.descricao;
        if (!code || !desc) {
          errors.push({ batch_id: batchId, row_number: rowNum, error_message: 'Código e Descrição da conta do orçamento são obrigatórios', raw_data: JSON.stringify(row) });
          rejected++;
          return;
        }
        const acc: BudgetAccount = {
          id: 'ba-imp-' + Date.now() + '-' + idx,
          work_id: row.work_id || row.obra_id || works[0]?.id || 'work-1',
          budget_version_id: row.version_id || row.versao_id || budgetVersions[0]?.id || 'bv-work-1-v1',
          version_id: row.version_id || row.versao_id || budgetVersions[0]?.id || 'bv-work-1-v1',
          code: String(code),
          account_code: String(code),
          description: String(desc),
          account_type: (row.type || row.tipo || (String(code).includes('.') ? 'atividade' : 'grupo')) as any,
          display_order: newAccounts.length + 1,
          order_index: newAccounts.length + 1,
          quantity: row.quantity || row.quantidade ? Number(row.quantity || row.quantidade) : undefined,
          unit: row.unit || row.unidade,
          unit_cost: row.unit_value || row.valor_unitario ? Number(row.unit_value || row.valor_unitario) : undefined,
          unit_value: row.unit_value || row.valor_unitario ? Number(row.unit_value || row.valor_unitario) : undefined,
          total_amount: Number(row.total_amount || row.valor_total || (row.unit_value && row.quantity ? Number(row.unit_value) * Number(row.quantity) : 0)),
          physical_weight_percent: Number(row.weight || row.peso || row.peso_fisico || 0),
          progress_planned: Number(row.planned || row.planejado || 0),
          progress_actual: Number(row.actual || row.realizado || 0),
          status: 'ativo',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        newAccounts.push(acc);
        imported++;
      });
      setBudgetAccounts(prev => [...prev, ...newAccounts]);
    } else if (type === 'plano_erp') {
      const newErpAccs: ErpCostAccount[] = [];
      rows.forEach((row, idx) => {
        const rowNum = idx + 2;
        const code = row.code || row.account_code || row.codigo;
        const desc = row.description || row.descricao;
        if (!code || !desc) {
          errors.push({ batch_id: batchId, row_number: rowNum, error_message: 'Código e Descrição da conta ERP são obrigatórios', raw_data: JSON.stringify(row) });
          rejected++;
          return;
        }
        const acc: ErpCostAccount = {
          id: 'erp-imp-' + Date.now() + '-' + idx,
          code: String(code),
          account_code: String(code),
          description: String(desc),
          account_type: (row.type || row.tipo || 'detalhada') as any,
          category: (row.category || row.categoria || 'outros') as any,
          is_active: true,
          created_at: new Date().toISOString(),
        };
        newErpAccs.push(acc);
        imported++;
      });
      setErpCostAccounts(prev => [...prev, ...newErpAccs]);
    } else if (type === 'de_para_1') {
      const newMaps: BudgetToErpMapping[] = [];
      rows.forEach((row, idx) => {
        const rowNum = idx + 2;
        const bCode = row.budget_account_code || row.codigo_orcamento;
        const eCode = row.erp_account_code || row.codigo_erp;
        if (!bCode || !eCode) {
          errors.push({ batch_id: batchId, row_number: rowNum, error_message: 'Código Orçamento e Código ERP são obrigatórios', raw_data: JSON.stringify(row) });
          rejected++;
          return;
        }
        const map: BudgetToErpMapping = {
          id: 'm1-imp-' + Date.now() + '-' + idx,
          budget_account_code: String(bCode),
          budget_account_description: row.budget_description || row.descricao_orcamento || '',
          erp_account_code: String(eCode),
          erp_account_description: row.erp_description || row.descricao_erp || '',
          mapping_type: (row.mapping_type || row.tipo || 'direto') as any,
          apportionment_percent: Number(row.percent || row.rateio || 100),
          is_active: true,
          priority: 10,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        newMaps.push(map);
        imported++;
      });
      setBudgetToErpMappings(prev => [...prev, ...newMaps]);
    } else if (type === 'de_para_2') {
      const newMaps: ErpToBudgetTotalizerMapping[] = [];
      rows.forEach((row, idx) => {
        const rowNum = idx + 2;
        const dCode = row.detailed_erp_account_code || row.codigo_detalhada;
        const tCode = row.totalizer_erp_account_code || row.codigo_totalizadora;
        if (!dCode || !tCode) {
          errors.push({ batch_id: batchId, row_number: rowNum, error_message: 'Código Detalhado e Código Totalizador do ERP são obrigatórios', raw_data: JSON.stringify(row) });
          rejected++;
          return;
        }
        const map: ErpToBudgetTotalizerMapping = {
          id: 'm2-imp-' + Date.now() + '-' + idx,
          detailed_erp_account_code: String(dCode),
          detailed_erp_account_description: row.detailed_description || row.descricao_detalhada || '',
          totalizer_erp_account_code: String(tCode),
          totalizer_erp_account_description: row.totalizer_description || row.descricao_totalizadora || '',
          is_active: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        newMaps.push(map);
        imported++;
      });
      setErpToBudgetTotalizerMappings(prev => [...prev, ...newMaps]);
    } else {
      // Outros tipos de importação simulados com sucesso
      imported = rows.length;
    }

    const batch: ErpImportBatch = {
      id: batchId,
      import_type: type,
      file_name: fileName,
      deduplication_strategy: strategy,
      total_rows: rows.length,
      imported_rows: imported,
      updated_rows: updated,
      ignored_rows: ignored,
      rejected_rows: rejected,
      status: errors.length > 0 ? (imported > 0 ? 'com_erros' : 'falha') : 'processado',
      user_name: user?.name || 'Usuário',
      created_at: new Date().toISOString(),
    };

    setImportBatches(prev => [batch, ...prev]);
    addAuditLog('Importação ERP', 'erp_import_batches', batchId, `Arquivo ${fileName}: ${imported} importados, ${updated} atualizados, ${rejected} rejeitados`);

    return { batch, errors };
  };

  const importPcoWorkbook = async (parsed: PcoParsedData) => {
    const workId = parsed.workId || works[0]?.id || 'work-1';
    const targetWork = works.find((w) => w.id === workId) || works[0];
    const totalPlannedBudget = parsed.macro?.totalPlannedBudget || parsed.base_budget?.total_amount || 0;
    const rawProgress = parsed.macro?.accumulatedExecutedProgress || parsed.work_metadata?.accumulated_progress || 0;
    const physicalPercent = rawProgress <= 1.0 && rawProgress > 0 ? Number((rawProgress * 100).toFixed(2)) : Number(rawProgress.toFixed(2));
    const nowIso = new Date().toISOString();
    const refCompetency = parsed.work_metadata?.measurement_competence || getWorkMeasurementCompetency(workId);
    const isSalaTecnica = parsed.format === 'sala_tecnica_5_sheets';

    // 1. Preparar etapas EAP (2 níveis para Sala Técnica ou 1 nível para PCO legado) e Curva S ANTES de salvar no Supabase
    let generatedStagesForWork: Stage[] = [];
    const importedMacroPeriods = parsed.macro_periods && parsed.macro_periods.length > 0 ? parsed.macro_periods : [];
    const importedDisbursement = parsed.disbursement_schedule && parsed.disbursement_schedule.length > 0 ? parsed.disbursement_schedule : [];

    if (isSalaTecnica && Array.isArray(parsed.eap_stages) && parsed.eap_stages.length > 0) {
      generatedStagesForWork = parsed.eap_stages.map((st) => ({
        id: st.id,
        work_id: workId,
        parent_id: st.parent_id,
        code: st.code,
        name: st.name,
        order_index: st.order_index,
        responsible: targetWork?.engineer_name || 'Engenharia / Sala Técnica',
        weight_percent: st.weight_percent,
        progress_planned: st.progress_planned,
        progress_percent: st.progress_percent,
        planned_start: st.planned_start,
        planned_end: st.planned_end,
        actual_start: st.progress_percent > 0 ? st.planned_start : undefined,
        actual_end: st.progress_percent >= 100 ? st.planned_end : undefined,
        status: st.status,
        budget_planned: st.budget_planned,
        notes: st.notes,
        created_at: nowIso,
        updated_at: nowIso,
      }));
    }

    // 2. Converter contas orçamentárias (BASE ORÇAMENTO) para a obra selecionada
    const baseItems = parsed.base_budget?.items || [];
    let newAccounts: BudgetAccount[] = [];
    if (baseItems.length > 0) {
      const versionId = `bv-${workId}-v1`;
      const newVersion: BudgetVersion = {
        id: versionId,
        work_id: workId,
        version_number: 1,
        title: isSalaTecnica
          ? `Orçamento Base Sala Técnica (${parsed.sala_tecnica_summary?.referenceMonthLabel || refCompetency}) - ${targetWork?.name || workId}`
          : `Orçamento Base Oficial PCO - ${targetWork?.name || workId}`,
        reason: `Importado de ${parsed.fileName || 'Planilha (.xlsx)'}`,
        status: 'aprovada',
        is_current_approved: true,
        total_amount: totalPlannedBudget,
        user_name: user?.name || 'Engenharia / Custos',
        created_at: nowIso,
      };

      setBudgetVersions((prev) => {
        const others = prev.filter((v) => v.work_id !== workId);
        return [newVersion, ...others];
      });

      newAccounts = baseItems.map((it: any, idx: number) => {
        const val = Number(it.valor || 0);
        const weight = totalPlannedBudget > 0 ? Number(((val / totalPlannedBudget) * 100).toFixed(4)) : 0;
        const groupName = String(it.grupo_orcamento || 'GERAL').trim();
        const isIndirect =
          it.fg === 'INDIRETO' ||
          groupName.toUpperCase().includes('PRELIMINAR') ||
          groupName.toUpperCase().includes('ADMINISTRA') ||
          groupName.toUpperCase().includes('PROJETO') ||
          groupName.toUpperCase().includes('EQUIPAMENTO') ||
          groupName.toUpperCase().includes('DESPESAS GERAIS') ||
          groupName.toUpperCase().includes('TAPUME');
        const itemExecPct = it.executed_percent !== undefined ? Number(it.executed_percent) : physicalPercent;
        const qty = Number(it.d || 1);
        const unitCostVal = it.x !== undefined && it.x !== null ? Number(it.x) : qty > 0 ? Number((val / qty).toFixed(2)) : val;

        return {
          id: `ba-${workId}-${idx + 1}`,
          work_id: workId,
          budget_version_id: versionId,
          version_id: versionId,
          code: it.code || `${String(idx + 1).padStart(2, '0')}.01`,
          account_code: it.code || `${String(idx + 1).padStart(2, '0')}.01`,
          description: it.description || it.raw_conta_orcamento || `Subetapa ${idx + 1}`,
          group_etapa: groupName,
          account_type: 'atividade',
          cost_type: isIndirect ? 'indireto' : 'direto',
          display_order: idx + 1,
          order_index: idx + 1,
          quantity: qty,
          unit: String(it.c || 'VB'),
          unit_cost: unitCostVal,
          unit_value: unitCostVal,
          total_amount: val,
          physical_weight_percent: weight,
          planned_start: it.planned_start,
          planned_end: it.planned_end,
          progress_planned: itemExecPct,
          progress_actual: itemExecPct,
          erp_account: isSalaTecnica ? (it.conta_sws || '') : (it.conta_sws || 'CUSTO DE OBRA'),
          expense_type: it.fg || 'MATERIAL',
          status: itemExecPct >= 100 ? 'concluida' : itemExecPct > 0 ? 'em_andamento' : 'aprovado',
          created_at: nowIso,
        };
      });

      setBudgetAccounts((prev) => {
        const others = prev.filter((a) => a.work_id !== workId);
        return [...others, ...newAccounts];
      });

      // Sincroniza o 1º De-Para (Orçamento -> Conta ERP) para os itens vinculados automaticamente
      if (isSalaTecnica) {
        const autoMappings: BudgetToErpMapping[] = newAccounts
          .filter((a) => Boolean(a.erp_account && a.erp_account.trim() !== ''))
          .map((a, idx) => ({
            id: `dp1-auto-${workId}-${idx + 1}`,
            work_id: workId,
            budget_version_id: versionId,
            budget_account_id: a.id,
            budget_account_code: a.code,
            budget_account_description: a.description,
            erp_account_code: a.erp_account!,
            erp_account_description: a.erp_account!,
            mapping_type: 'direto',
            apportionment_percent: 100,
            priority: 1,
            is_active: true,
            notes: `Vinculado automaticamente pelo De-Para oficial na importação de ${parsed.fileName || 'Planilha'}`,
            created_by: user?.name || 'Sistema (De-Para Oficial)',
            created_at: nowIso,
            updated_at: nowIso,
          }));
        setBudgetToErpMappings((prev) => [
          ...prev.filter((m) => m.work_id !== workId),
          ...autoMappings,
        ]);
      }

      // Fallback de geração de etapas para obras não-Atrium no modelo PCO clássico
      if (generatedStagesForWork.length === 0 && workId !== 'work-1') {
        const indirectItems = parsed.indirects?.items || [];
        const directItems = parsed.directs?.items || [];
        const allPcoStages = [...indirectItems, ...directItems];

        if (allPcoStages.length > 0) {
          generatedStagesForWork = allPcoStages.map((st: any, idx: number) => {
            const prog = Number(st.executed_accumulated || 0);
            const progPercent = prog <= 1.0 && prog > 0 ? Number((prog * 100).toFixed(2)) : Number(prog.toFixed(2));
            const wgt = Number(st.weight_percent || 0);
            const wgtPercent = wgt <= 1.0 && wgt > 0 ? Number((wgt * 100).toFixed(2)) : Number(wgt.toFixed(2));
            return {
              id: `stage-${workId}-${idx + 1}`,
              work_id: workId,
              code: st.item_code || `${String(idx + 1).padStart(2, '0')}`,
              name: st.activity || `Etapa ${idx + 1}`,
              order_index: idx + 1,
              responsible: targetWork?.engineer_name || 'Engenharia',
              weight_percent: wgtPercent,
              progress_planned: progPercent,
              progress_percent: progPercent,
              planned_start: parsed.work_metadata?.start_date || targetWork?.planned_start || '2025-02-01',
              planned_end: parsed.work_metadata?.end_date || targetWork?.planned_end || '2028-02-01',
              status: progPercent >= 100 ? 'concluida' : progPercent > 0 ? 'em_andamento' : 'nao_iniciada',
              budget_planned: Number(st.cost_budget || 0),
              created_at: nowIso,
              updated_at: nowIso,
            };
          });
        } else {
          const groupMap = new Map<string, number>();
          newAccounts.forEach((acc) => {
            const g = acc.group_etapa || 'GERAL';
            groupMap.set(g, (groupMap.get(g) || 0) + acc.total_amount);
          });
          generatedStagesForWork = Array.from(groupMap.entries()).map(([gName, gVal], idx) => {
            const wgtPercent = totalPlannedBudget > 0 ? Number(((gVal / totalPlannedBudget) * 100).toFixed(2)) : 0;
            return {
              id: `stage-${workId}-${idx + 1}`,
              work_id: workId,
              code: `${String(idx + 1).padStart(2, '0')}.00`,
              name: gName,
              order_index: idx + 1,
              responsible: targetWork?.engineer_name || 'Engenharia',
              weight_percent: wgtPercent,
              progress_planned: physicalPercent,
              progress_percent: physicalPercent,
              planned_start: targetWork?.planned_start || '2025-02-01',
              planned_end: targetWork?.planned_end || '2028-02-01',
              status: physicalPercent >= 100 ? 'concluida' : physicalPercent > 0 ? 'em_andamento' : 'nao_iniciada',
              budget_planned: gVal,
              created_at: nowIso,
              updated_at: nowIso,
            };
          });
        }
      }
    }

    // 3. Persistir EAP, Snapshots da Competência, Curva S e Desembolso em memória + localStorage ANTES do sync Supabase
    let updatedWorkSnapshotsOnly: Record<string, Record<string, number>> = {};

    if (generatedStagesForWork.length > 0) {
      setStages((prev) => [...prev.filter((s) => s.work_id !== workId), ...generatedStagesForWork]);
      try {
        const existingCustom = JSON.parse(localStorage.getItem('gestao_obras_custom_eap_stages_by_work') || '{}');
        existingCustom[workId] = generatedStagesForWork;
        localStorage.setItem('gestao_obras_custom_eap_stages_by_work', JSON.stringify(existingCustom));
      } catch {}

      // Grava snapshot exato na competência de referência da planilha (ex: work-2::2026-09)
      const refStageMap: Record<string, number> = {};
      generatedStagesForWork.forEach((s) => {
        refStageMap[s.id] = s.progress_percent || 0;
      });

      const nextWorkSnaps: Record<string, Record<string, number>> = {
        [`${workId}::${refCompetency}`]: refStageMap,
      };

      // Se a planilha trouxer o mês anterior na Curva S (ex: Ago/26 = 51,00% antes de Set/26 = 53,96%), grava snapshot proporcional do mês anterior
      const prevPeriodEntry = importedMacroPeriods.find(
        (p) => p.period_key < refCompetency && p.actual_percent_accumulated !== undefined
      );
      if (prevPeriodEntry && prevPeriodEntry.actual_percent_accumulated !== undefined && physicalPercent > 0) {
        const ratio = Math.max(0, Math.min(1, prevPeriodEntry.actual_percent_accumulated / physicalPercent));
        const prevStageMap: Record<string, number> = {};
        generatedStagesForWork.forEach((s) => {
          const pct = s.progress_percent || 0;
          prevStageMap[s.id] = Number(Math.min(100, pct * ratio).toFixed(2));
        });
        nextWorkSnaps[`${workId}::${prevPeriodEntry.period_key}`] = prevStageMap;
      }

      // Preserva snapshots futuros ou de outras competências já apontadas manualmente para esta obra (exceto se forem de IDs antigos)
      const validIds = new Set(generatedStagesForWork.map((s) => s.id));
      Object.entries(stageSnapshotsByCompetency).forEach(([k, v]) => {
        if (k.startsWith(`${workId}::`) && !nextWorkSnaps[k]) {
          const hasMatchingIds = Object.keys(v || {}).some((id) => validIds.has(id));
          if (hasMatchingIds) {
            nextWorkSnaps[k] = v;
          }
        }
      });

      updatedWorkSnapshotsOnly = nextWorkSnaps;

      setStageSnapshotsByCompetency((prev) => {
        const cleaned: Record<string, Record<string, number>> = {};
        Object.entries(prev).forEach(([k, v]) => {
          if (!k.startsWith(`${workId}::`)) cleaned[k] = v;
        });
        const merged = { ...cleaned, ...nextWorkSnaps };
        try {
          localStorage.setItem('gestao_obras_stage_snapshots_by_competency', JSON.stringify(merged));
          localStorage.setItem('gestao_obras_stage_snapshots_updated_at', nowIso);
        } catch {}
        return merged;
      });

      setMeasurementCompetencyByWork((prev) => {
        const next = { ...prev, [workId]: refCompetency };
        try {
          localStorage.setItem('gestao_obras_measurement_competency', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    if (importedMacroPeriods.length > 0) {
      setMacroPeriodsByWork((prev) => {
        const next = { ...prev, [workId]: importedMacroPeriods };
        try {
          localStorage.setItem('gestao_obras_macro_periods_by_work', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    if (importedDisbursement.length > 0) {
      setDisbursementScheduleByWork((prev) => {
        const next = { ...prev, [workId]: importedDisbursement };
        try {
          localStorage.setItem('gestao_obras_disbursement_by_work', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    // 4. Atualizar obra correspondente com métricas físicas, financeiras e cronograma
    // No modelo Sala Técnica, o realizado acumulado da planilha é desconsiderado (o realizado vem exclusivamente do Relatório Financeiro ERP)
    const workUpdates: Partial<Work> = {
      pco_physical_progress: physicalPercent > 0 ? physicalPercent : targetWork?.pco_physical_progress,
      progress_percent: physicalPercent > 0 ? physicalPercent : targetWork?.progress_percent,
      pco_budget_total: totalPlannedBudget > 0 ? totalPlannedBudget : targetWork?.pco_budget_total,
      contract_value: totalPlannedBudget > 0 ? totalPlannedBudget : targetWork?.contract_value,
      ...(!isSalaTecnica ? { pco_real_spent: parsed.real?.totalSpent || targetWork?.pco_real_spent } : {}),
      pco_last_imported_at: nowIso,
    };
    if (isSalaTecnica && parsed.sala_tecnica_summary?.vgvExpected) {
      workUpdates.vgv_total = parsed.sala_tecnica_summary.vgvExpected;
    }
    if (isSalaTecnica && parsed.work_metadata?.start_date) {
      workUpdates.planned_start = parsed.work_metadata.start_date;
    }
    if (isSalaTecnica && parsed.work_metadata?.end_date) {
      workUpdates.planned_end = parsed.work_metadata.end_date;
    }

    const mergedUpdatedWork: Work | undefined = targetWork
      ? { ...targetWork, ...workUpdates, updated_at: nowIso }
      : undefined;

    setWorks((prev) => prev.map((w) => (w.id === workId ? { ...w, ...workUpdates, updated_at: nowIso } : w)));

    // 5. Persistência completa no Supabase Cloud (public.works + public.budget_versions + public.budget_accounts)
    let cloudSaved = false;
    let cloudError: string | undefined;
    let budgetSaved: boolean | undefined;
    let budgetError: string | undefined;

    if (mergedUpdatedWork) {
      const workSaveRes = await saveWorkToSupabase(mergedUpdatedWork, {
        activeCompetency: refCompetency,
        updatedAt: nowIso,
        snapshots: Object.keys(updatedWorkSnapshotsOnly).length > 0 ? updatedWorkSnapshotsOnly : undefined,
        history: stageProgressHistory.filter((h) => h.work_id === workId).slice(0, 40),
        customStages: generatedStagesForWork.length > 0 ? generatedStagesForWork : undefined,
        macroPeriods: importedMacroPeriods.length > 0 ? importedMacroPeriods : undefined,
        disbursementSchedule: importedDisbursement.length > 0 ? importedDisbursement : undefined,
        salaTecnicaSummary: parsed.sala_tecnica_summary,
      });
      cloudSaved = workSaveRes.success;
      if (!workSaveRes.success) {
        cloudError = workSaveRes.error || 'Falha ao gravar dados da obra na nuvem.';
      }

      if (newAccounts.length > 0) {
        const budgetSaveRes = await saveBudgetAccountsToSupabase(
          mergedUpdatedWork,
          newAccounts.map((a, i) => ({
            code: a.code,
            description: a.description,
            group_etapa: a.group_etapa || 'ORÇAMENTO GERAL',
            cost_type: a.cost_type as 'direto' | 'indireto',
            unit: a.unit,
            quantity: a.quantity,
            unit_cost: a.unit_cost,
            total_amount: a.total_amount,
            physical_weight_percent: a.physical_weight_percent,
            erp_account: a.erp_account,
            expense_type: a.expense_type,
            original_row_number: i + 1,
          }))
        );
        budgetSaved = budgetSaveRes.success;
        if (!budgetSaveRes.success) {
          budgetError = budgetSaveRes.error || 'Falha ao gravar linhas do orçamento na nuvem.';
          if (!cloudError) cloudError = budgetError;
        }
      }
    }

    // 6. Se houver aba REAL na planilha e for outra obra, importar lançamentos e persistir no Supabase
    const realEntries = parsed.real_entries?.entries || [];
    if (realEntries.length > 0 && workId !== 'work-1') {
      const importedCosts: IncurredCost[] = [];
      const importedRevs: Revenue[] = [];
      const dbRows: any[] = [];

      realEntries.forEach((entry: any, idx: number) => {
        const val = Number(entry.vl_lnc_cst || 0);
        if (!val) return;
        const dt = entry.date || new Date().toISOString().slice(0, 10);
        const doc = entry.documento || `DOC-${idx + 1}`;
        const accName = entry.nm_cta_cst || 'Despesa Geral';
        const adjusted = entry.de_para || accName;

        dbRows.push({
          document_number: doc,
          cost_account_name: accName,
          entry_date: dt,
          supplier_contractor_name: entry.nm_frn || 'Fornecedor ERP',
          entry_description: entry.de_lnc_cst || 'Lançamento PCO/ERP',
          amount: val,
          nature_classification: entry.natureza === 'receita' ? 'receita' : 'custo_obra',
          adjusted_consolidated_account: adjusted,
          external_entry_id: `pco_${workId}_${idx + 1}`,
        });

        if (entry.natureza === 'receita') {
          importedRevs.push({
            id: `rev-${workId}-${idx + 1}`,
            work_id: workId,
            external_id: doc,
            date: dt,
            document_number: doc,
            description: entry.de_lnc_cst || 'Receita de Venda',
            contracted_value: val,
            recognized_value: val,
            received_value: val,
            status: 'recebido',
            created_at: nowIso,
          });
        } else {
          importedCosts.push({
            id: `cost-${workId}-${idx + 1}`,
            work_id: workId,
            external_id: doc,
            date: dt,
            document_number: doc,
            cost_center: `CC-${workId.toUpperCase()}`,
            category: 'material',
            supplier_name: entry.nm_frn || 'Fornecedor ERP',
            description: entry.de_lnc_cst || 'Lançamento ERP',
            gross_value: val,
            discounts: 0,
            taxes: 0,
            net_value: val,
            payment_status: 'pago',
            erp_account_code: accName,
            created_at: nowIso,
          });
        }
      });

      if (importedCosts.length > 0) {
        setIncurredCosts((prev) => [...prev.filter((c) => c.work_id !== workId), ...importedCosts]);
      }
      if (importedRevs.length > 0) {
        setRevenues((prev) => [...prev.filter((r) => r.work_id !== workId), ...importedRevs]);
      }
      if (dbRows.length > 0) {
        await saveImportedEntriesToSupabase(dbRows, `batch-pco-${workId}-${Date.now()}`, workId);
      }
    }

    // 7. Atualizar ou criar perfil de importação PCO
    const existingIndex = pcoImportProfiles.findIndex((p) => p.work_id === workId);
    const updatedProfile: PcoImportProfile = {
      id: existingIndex >= 0 ? pcoImportProfiles[existingIndex].id : `pco-profile-${Date.now()}`,
      work_id: workId,
      sheet_names: isSalaTecnica
        ? {
            macro: '02_PLANEJAMENTO %',
            indirects: '01_BASE ORÇAMENTO',
            directs: '01_BASE ORÇAMENTO',
            budget: '01_BASE ORÇAMENTO',
            real: '03_DESEMBOLSO',
            de_para: '00_RESUMO GERENCIAL',
          }
        : {
            macro: 'PLANEJAMENTO MACRO',
            indirects: '% INDIRETOS',
            directs: '% DIRETOS',
            budget: 'BASE ORÇAMENTO',
            real: 'REAL',
            de_para: 'de-para',
          },
      header_rows: isSalaTecnica
        ? { macro: 2, indirects: 2, directs: 2, budget: 2, real: 3, de_para: 1 }
        : { macro: 1, indirects: 5, directs: 5, budget: 1, real: 1, de_para: 1 },
      last_file_name: parsed.fileName,
      last_imported_at: nowIso,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const newProfiles = existingIndex >= 0
      ? pcoImportProfiles.map((p, i) => (i === existingIndex ? updatedProfile : p))
      : [updatedProfile, ...pcoImportProfiles];

    setPcoImportProfiles(newProfiles);
    localStorage.setItem(`gestao_obras_${SCHEMA_VERSION}_pco_profiles`, JSON.stringify(newProfiles));

    addAuditLog(
      isSalaTecnica ? 'Importação Planejamento Sala Técnica' : 'Importação PCO',
      'pco_imports',
      workId,
      `Planilha "${parsed.fileName}" importada com sucesso para ${targetWork?.name || workId}: Orçado ${formatBRL(totalPlannedBudget)}, Avanço ${physicalPercent.toFixed(2)}%, ${generatedStagesForWork.length} etapas EAP e ${importedMacroPeriods.length} meses na Curva S.${cloudSaved ? ' (Sincronizado no Supabase Cloud)' : ` (Aviso Nuvem: ${cloudError || 'somente local'})`}`
    );

    return { cloudSaved, cloudError, budgetSaved, budgetError };
  };

  const resetToSeedData = () => {
    setWorks(INITIAL_WORKS);
    setStages(INITIAL_STAGES);
    setBudgetVersions(INITIAL_BUDGET_VERSIONS);
    setBudgetItems(INITIAL_BUDGET_ITEMS);
    setRequisitions(INITIAL_PURCHASE_REQUISITIONS);
    setOrders(INITIAL_PURCHASE_ORDERS);
    setReceipts(INITIAL_RECEIPTS);
    setIncurredCosts(INITIAL_INCURRED_COSTS);
    setRevenues(INITIAL_REVENUES);
    setLaborPeople(INITIAL_LABOR_PEOPLE);
    setLaborEntries(INITIAL_LABOR_ENTRIES);
    setImportBatches(INITIAL_IMPORT_BATCHES);
    setBudgetAccounts(INITIAL_BUDGET_ACCOUNTS);
    setErpCostAccounts(INITIAL_ERP_COST_ACCOUNTS);
    setBudgetToErpMappings(INITIAL_DE_PARA_1);
    setErpToBudgetTotalizerMappings(INITIAL_DE_PARA_2);
    setPhysicalProgressEntries(INITIAL_PHYSICAL_PROGRESS_ENTRIES);
    setStageProgressHistory(INITIAL_STAGE_PROGRESS_HISTORY);
    setInccAdjustments([]);
    setPcoImportProfiles([
      {
        id: 'pco-profile-1',
        work_id: 'work-1',
        sheet_names: {
          macro: 'PLANEJAMENTO MACRO',
          indirects: '% INDIRETOS',
          directs: '% DIRETOS',
          budget: 'BASE ORÇAMENTO',
          real: 'REAL',
          de_para: 'de-para',
        },
        header_rows: {
          macro: 1,
          indirects: 5,
          directs: 5,
          budget: 1,
          real: 1,
          de_para: 1,
        },
        last_file_name: 'ATRIUM - Planejamento e Controle de Obra (PCO) - SET 26 - IMPORT.xlsx',
        last_imported_at: '2026-09-21T12:00:00Z',
        is_active: true,
        created_at: '2026-09-21T12:00:00Z',
        updated_at: '2026-09-21T12:00:00Z',
      },
    ]);
    setAuditLogs([]);
    localStorage.clear();
    addAuditLog('Reset de Dados', 'system', undefined, 'Base restaurada para o seed de demonstração inicial');
  };

  return (
    <DataContext.Provider
      value={{
        works,
        stages,
        budgetVersions,
        budgetItems,
        requisitions,
        orders,
        receipts,
        incurredCosts,
        revenues,
        laborPeople,
        laborEntries,
        importBatches,
        auditLogs,
        budgetAccounts,
        erpCostAccounts,
        budgetToErpMappings,
        erpToBudgetTotalizerMappings,
        physicalProgressEntries,
        stageProgressHistory,
        inccAdjustments,
        measurementCompetencyByWork,
        getWorkMeasurementCompetency,
        setWorkMeasurementCompetency,
        getStagesForCompetency,
        macroPeriodsByWork,
        getWorkMacroPeriods,
        disbursementScheduleByWork,
        pcoImportProfiles,
        importPcoWorkbook,
        addWork,
        updateWork,
        deleteWork,
        addStage,
        updateStage,
        deleteStage,
        updateStageProgress,
        addBudgetItem,
        updateBudgetItem,
        deleteBudgetItem,
        createBudgetVersion,
        approveBudgetVersion,
        addBudgetAccount,
        updateBudgetAccount,
        deleteBudgetAccount,
        createBudgetVersionWithAccounts,
        applyInccAdjustment,
        addErpCostAccount,
        updateErpCostAccount,
        addBudgetToErpMapping,
        updateBudgetToErpMapping,
        deleteBudgetToErpMapping,
        customBudgetDeParaDescMap,
        linkBudgetAccountToErp,
        addErpToBudgetTotalizerMapping,
        updateErpToBudgetTotalizerMapping,
        deleteErpToBudgetTotalizerMapping,
        addPhysicalProgressEntry,
        addRequisition,
        updateRequisitionStatus,
        addPurchaseOrder,
        updateOrderStatus,
        addReceipt,
        addIncurredCost,
        toggleWorkLabor,
        addLaborPerson,
        addLaborEntry,
        updateLaborEntryStatus,
        processErpImport,
        customDeParaRules,
        addCustomDeParaRule,
        applyUnifiedErpImportResult,
        resetToSeedData,
        isSyncingWithSupabase,
        supabaseSyncStatus,
        lastSyncedAt,
        syncWithSupabase,
        activeWorkId,
        setActiveWorkId,
      }}
    >
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) throw new Error('useData must be used within a DataProvider');
  return context;
};
