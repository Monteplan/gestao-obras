import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  Sparkles,
  Layers,
  Database,
  Calculator,
  ShieldCheck,
  FileDown,
  ExternalLink,
} from 'lucide-react';
import { Work, PcoParsedData, PcoValidationResult } from '../../types';
import { parsePcoWorkbook, validatePcoParsedData } from '../../lib/pco-importer';
import { formatBRL } from '../../lib/utils';
import { useData } from '../../contexts/DataContext';

interface PcoImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetWork?: Work;
  onImportComplete?: (parsedData: PcoParsedData) => void;
}

type WizardStep = 1 | 2 | 3 | 4 | 5 | 6;

export const PcoImportModal: React.FC<PcoImportModalProps> = ({
  isOpen,
  onClose,
  targetWork,
  onImportComplete,
}) => {
  const {
    works,
    activeWorkId,
    setActiveWorkId,
    importPcoWorkbook: applyPcoImport,
    budgetToErpMappings,
    customBudgetDeParaDescMap,
  } = useData();

  const [step, setStep] = useState<WizardStep>(1);
  const [showUnlinkedList, setShowUnlinkedList] = useState(true);
  const [selectedWorkId, setSelectedWorkId] = useState<string>(targetWork?.id || activeWorkId || works[0]?.id || 'work-1');
  const [confirmMismatchOverride, setConfirmMismatchOverride] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [parsedData, setParsedData] = useState<PcoParsedData | null>(null);
  const [validationResult, setValidationResult] = useState<PcoValidationResult | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<{
    cloudSaved: boolean;
    cloudError?: string;
    budgetSaved?: boolean;
    budgetError?: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedWorkId(targetWork?.id || activeWorkId || works[0]?.id || 'work-1');
      setStep(1);
      setConfirmMismatchOverride(false);
      setCloudSyncStatus(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, targetWork?.id]);

  if (!isOpen) return null;

  const currentWork = works.find((w) => w.id === selectedWorkId) || targetWork || works[0];

  // Helper de segurança: detecta se a planilha pertence a outra obra cadastrada para evitar sobrescrita acidental
  const extractWorkKeywords = (txt?: string): string[] => {
    const stopWords = new Set([
      'obra', 'obras', 'residencial', 'residence', 'select', 'empreendimento',
      'edificio', 'condominio', 'torre', 'planejamento', 'fisico', 'financeiro',
      'orcamento', 'pco', 'import', 'sala', 'tecnica', 'monteplan', 'de', 'da', 'do', 'dos', 'das',
    ]);
    return String(txt || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 4 && !stopWords.has(t));
  };

  const findMatchingWorkByText = (text?: string): Work | null => {
    const sourceTokens = extractWorkKeywords(text);
    if (sourceTokens.length === 0) return null;
    for (const w of works) {
      const workTokens = extractWorkKeywords(w.name);
      if (workTokens.length > 0 && workTokens.some((wt) => sourceTokens.includes(wt))) {
        return w;
      }
    }
    return null;
  };

  const detectedSpreadsheetWorkName =
    parsedData?.sala_tecnica_summary?.workName ||
    parsedData?.work_metadata?.name ||
    file?.name ||
    '';
  const suggestedMatchingWork = parsedData
    ? findMatchingWorkByText(`${detectedSpreadsheetWorkName} ${file?.name || ''}`)
    : findMatchingWorkByText(file?.name);
  const hasWorkMismatch = Boolean(
    suggestedMatchingWork &&
    currentWork &&
    suggestedMatchingWork.id !== currentWork.id
  );

  const handleSwitchToSuggestedWork = async (newWorkId: string) => {
    setSelectedWorkId(newWorkId);
    setConfirmMismatchOverride(false);
    if (file && parsedData) {
      setLoading(true);
      try {
        const arrayBuffer = await file.arrayBuffer();
        const reparsed = await parsePcoWorkbook(arrayBuffer, newWorkId, {
          fileName: file.name,
          uploadedBy: 'Engenharia / Planejamento',
          existingBudgetToErpMappings: budgetToErpMappings,
          customDeParaDescMap: customBudgetDeParaDescMap,
        });
        setParsedData(reparsed);
        setValidationResult(validatePcoParsedData(reparsed));
      } catch (err: any) {
        setErrorMsg(`Falha ao reprocessar para a obra selecionada: ${err.message || err}`);
      } finally {
        setLoading(false);
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected) {
      setFile(selected);
      setErrorMsg(null);
      setConfirmMismatchOverride(false);
      // Se o modal foi aberto sem obra fixa e o nome do arquivo corresponde claramente a uma obra, seleciona-a automaticamente
      if (!targetWork?.id) {
        const autoMatch = findMatchingWorkByText(selected.name);
        if (autoMatch) {
          setSelectedWorkId(autoMatch.id);
        }
      }
    }
  };

  const handleQuickLoadDemo = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      // Fetch the bundled copy from public/data/imports if available, or simulate buffer
      const response = await fetch('/data/imports/ATRIUM-PlanejamentoeControledeObra(PCO)-SET26-IMPORT.xlsx');
      if (!response.ok) {
        throw new Error('Arquivo de demonstração não localizado na pasta pública. Por favor selecione o arquivo local baixado.');
      }
      const blob = await response.blob();
      const mockFile = new File([blob], 'ATRIUM - Planejamento e Controle de Obra (PCO) - SET 26 - IMPORT.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      setFile(mockFile);
    } catch (err: any) {
      setErrorMsg(err.message || 'Erro ao carregar arquivo de demonstração.');
    } finally {
      setLoading(false);
    }
  };

  const processFileParsing = async () => {
    if (!file) {
      setErrorMsg('Selecione um arquivo .xlsx ou .xls para continuar.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setStep(2);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const parsed = await parsePcoWorkbook(arrayBuffer, selectedWorkId, {
        fileName: file.name,
        uploadedBy: 'Engenharia / Planejamento',
        existingBudgetToErpMappings: budgetToErpMappings,
        customDeParaDescMap: customBudgetDeParaDescMap,
      });

      const validation = validatePcoParsedData(parsed);

      setParsedData(parsed);
      setValidationResult(validation);
      setLoading(false);
      setStep(3);
    } catch (err: any) {
      setLoading(false);
      setErrorMsg(`Falha na leitura do arquivo PCO: ${err.message || err}`);
      setStep(1);
    }
  };

  const handleConfirmImport = async () => {
    if (!parsedData) return;
    setLoading(true);
    setCloudSyncStatus(null);
    setStep(5);

    try {
      setActiveWorkId(parsedData.workId || selectedWorkId);
      if (applyPcoImport) {
        const saveResult = await applyPcoImport(parsedData);
        if (saveResult) {
          setCloudSyncStatus(saveResult);
        }
      }
      if (onImportComplete) {
        onImportComplete(parsedData);
      }
      setTimeout(() => {
        setLoading(false);
        setStep(6);
      }, 500);
    } catch (err: any) {
      setLoading(false);
      setErrorMsg(`Erro ao salvar importação: ${err.message || err}`);
    }
  };

  const handleExportJson = () => {
    if (!parsedData) return;
    const blob = new Blob([JSON.stringify(parsedData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PCO-Export-${parsedData.workId}-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                Importador PCO & Acompanhamento
                <span className="text-xs px-2 py-0.5 rounded-full font-semibold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                  Universal
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Assistente em 6 etapas para integração de Planejamento, Orçamento, ERP e De-Para
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Wizard Steps Bar */}
        <div className="px-6 py-3 bg-slate-100/70 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-medium">
          {[
            { s: 1, label: '1. Arquivo & Obra' },
            { s: 2, label: '2. Leitura' },
            { s: 3, label: '3. Prévia' },
            { s: 4, label: '4. Validação' },
            { s: 5, label: '5. Integração' },
            { s: 6, label: '6. Conclusão' },
          ].map((item) => {
            const isActive = step === item.s;
            const isDone = step > item.s;
            return (
              <div
                key={item.s}
                className={`flex items-center gap-1.5 ${
                  isActive
                    ? 'text-blue-600 dark:text-blue-400 font-bold'
                    : isDone
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                    isActive
                      ? 'bg-blue-600 text-white'
                      : isDone
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isDone ? '✓' : item.s}
                </div>
                <span className="hidden sm:inline">{item.label}</span>
              </div>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {errorMsg && (
            <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-sm flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-red-500" />
              <div>
                <strong className="block font-semibold">Atenção no processamento:</strong>
                <span>{errorMsg}</span>
              </div>
            </div>
          )}

          {/* Trava de Segurança: Alerta de Divergência entre Obra da Planilha e Obra de Destino */}
          {hasWorkMismatch && suggestedMatchingWork && step >= 1 && step <= 4 && (
            <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border-2 border-red-400 dark:border-red-800 text-red-900 dark:text-red-200 text-xs space-y-2.5 shadow-sm">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <strong className="block text-sm font-bold text-red-800 dark:text-red-300">
                    Atenção — Divergência de Obra Detectada!
                  </strong>
                  <p className="mt-0.5 leading-relaxed">
                    A planilha selecionada identifica o empreendimento{' '}
                    <strong>&quot;{detectedSpreadsheetWorkName}&quot;</strong> (compatível com{' '}
                    <strong>
                      {suggestedMatchingWork.name} ({suggestedMatchingWork.code})
                    </strong>
                    ), mas a obra de destino selecionada é{' '}
                    <strong>
                      {currentWork?.name} ({currentWork?.code})
                    </strong>
                    . Importar na obra errada sobrescreveria o orçamento e a EAP de{' '}
                    <strong>{currentWork?.name}</strong>.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleSwitchToSuggestedWork(suggestedMatchingWork.id)}
                  className="px-3.5 py-2 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-700 text-white shadow-sm transition-colors"
                >
                  Trocar destino para {suggestedMatchingWork.name} ({suggestedMatchingWork.code})
                </button>
                {step === 4 && (
                  <label className="inline-flex items-center gap-2 text-[11px] font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={confirmMismatchOverride}
                      onChange={(e) => setConfirmMismatchOverride(e.target.checked)}
                      className="rounded border-red-400 text-red-600 focus:ring-red-500"
                    />
                    <span>Confirmo que quero sobrescrever {currentWork?.name} mesmo assim</span>
                  </label>
                )}
              </div>
            </div>
          )}

          {/* STEP 1: Identification & Selection */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                  1. Obra de Destino para o PCO
                </label>
                <select
                  value={selectedWorkId}
                  onChange={(e) => setSelectedWorkId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                >
                  {works.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.code})
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Os dados físicos, orçamentários e conciliações serão vinculados a esta obra.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                  2. Planilha de Planejamento / Orçamento (.XLSX)
                </label>
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-400 rounded-2xl p-8 text-center cursor-pointer transition-colors bg-slate-50/50 dark:bg-slate-800/30 group"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                  <Upload className="w-10 h-10 text-slate-400 group-hover:text-blue-500 dark:group-hover:text-blue-400 mx-auto mb-3 transition-colors" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {file ? file.name : 'Clique para selecionar ou arraste a planilha (.xlsx)'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Detecção automática: <strong>Sala Técnica (5 abas: Resumo, Base Orçamento, Planejamento %, TC e Desembolso)</strong> ou <strong>PCO Clássico (6 abas)</strong>
                  </p>
                  {file && (
                    <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Arquivo pronto ({Math.round(file.size / 1024)} KB)
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm text-blue-900 dark:text-blue-200">
                  <Sparkles className="w-4 h-4 text-blue-500 shrink-0" />
                  <span>Deseja testar com a planilha oficial do <strong>Atrium Select (SET/26)</strong>?</span>
                </div>
                <button
                  type="button"
                  onClick={handleQuickLoadDemo}
                  disabled={loading}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors shrink-0 shadow-sm"
                >
                  {loading ? 'Carregando...' : 'Carregar Planilha PCO Atrium'}
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Parsing Progress */}
          {step === 2 && (
            <div className="py-12 text-center space-y-4">
              <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <h3 className="text-base font-bold text-slate-800 dark:text-white">
                Processando e Validando Estrutura PCO...
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Lendo abas PLANEJAMENTO MACRO, % INDIRETOS, % DIRETOS, BASE ORÇAMENTO, REAL e de-para.
                Mapeando curva S, contas ERP e regras analíticas.
              </p>
            </div>
          )}

          {/* STEP 3: Preview */}
          {step === 3 && parsedData && (
            <div className="space-y-4">
              {parsedData.format === 'sala_tecnica_5_sheets' && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-semibold">
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                    <span>Modelo Sala Técnica (5 Abas) detectado automaticamente</span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px]">
                    Ref.: {parsedData.sala_tecnica_summary?.referenceMonthLabel || parsedData.work_metadata.measurement_competence}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                    Físico Acumulado
                  </span>
                  <span className="text-xl font-bold text-blue-600 dark:text-blue-400">
                    {(parsedData.macro!.accumulatedExecutedProgress <= 1.0 ? parsedData.macro!.accumulatedExecutedProgress * 100 : parsedData.macro!.accumulatedExecutedProgress).toFixed(2)}%
                  </span>
                  <span className="text-[10px] text-slate-400 block mt-0.5">
                    {parsedData.macro!.monthlyPlannedPeriods.length} períodos na Curva S
                  </span>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                    Orçamento Total
                  </span>
                  <span className="text-xl font-bold text-slate-900 dark:text-white">
                    {formatBRL(parsedData.macro!.totalPlannedBudget)}
                  </span>
                  <span className="text-[10px] text-slate-400 block mt-0.5">
                    {parsedData.format === 'sala_tecnica_5_sheets'
                      ? `${(parsedData.eap_stages || []).filter((s) => !s.parent_id).length} grupos • ${parsedData.budget!.items.length} serviços`
                      : `${parsedData.budget!.items.length} itens orçamentários`}
                  </span>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                    {parsedData.format === 'sala_tecnica_5_sheets' ? 'Vínculo De-Para ERP' : 'Realizado ERP'}
                  </span>
                  {parsedData.format === 'sala_tecnica_5_sheets' && parsedData.de_para_coverage ? (
                    <>
                      <span
                        className={`text-xl font-bold ${
                          parsedData.de_para_coverage.unlinked_count > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {parsedData.de_para_coverage.linked_count} / {parsedData.de_para_coverage.total_items}
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                        {parsedData.de_para_coverage.unlinked_count > 0
                          ? `${parsedData.de_para_coverage.unlinked_count} sem Conta ERP vinculada`
                          : '100% vinculadas pelo De-Para'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                        {formatBRL(parsedData.real!.totalSpent)}
                      </span>
                      <span className="text-[10px] text-slate-400 block mt-0.5">
                        {parsedData.real!.recordCount.toLocaleString('pt-BR')} lançamentos
                      </span>
                    </>
                  )}
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                    {parsedData.format === 'sala_tecnica_5_sheets' ? 'Desembolso INCC' : 'Mapeamento De-Para'}
                  </span>
                  <span className="text-xl font-bold text-purple-600 dark:text-purple-400">
                    {parsedData.format === 'sala_tecnica_5_sheets'
                      ? formatBRL(parsedData.sala_tecnica_summary?.totalPlannedDisbursementIncc || 0)
                      : `${parsedData.dePara!.ruleCount} Regras`}
                  </span>
                  <span className="text-[10px] text-slate-400 block mt-0.5">
                    {parsedData.format === 'sala_tecnica_5_sheets'
                      ? `INCC +${(parsedData.sala_tecnica_summary?.inccAccumulatedPercent || 0).toFixed(2)}% • ${(parsedData.disbursement_schedule || []).length} meses`
                      : `${parsedData.dePara!.uniqueAdjustedCount} contas sintetizadas`}
                  </span>
                </div>
              </div>

              {/* Aviso sobre Realizado ERP e Lista de Etapas sem Conta ERP (Modelo Sala Técnica) */}
              {parsedData.format === 'sala_tecnica_5_sheets' && (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 text-xs text-sky-800 dark:text-sky-200 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0" />
                    <span>
                      O <strong>Realizado Financeiro</strong> da planilha foi desconsiderado — os custos realizados da obra continuam sendo alimentados exclusivamente pelo <strong>Relatório Financeiro do ERP</strong>.
                    </span>
                  </div>

                  {parsedData.de_para_coverage && parsedData.de_para_coverage.unlinked_count > 0 && (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 overflow-hidden text-xs">
                      <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 dark:border-amber-800/60">
                        <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-bold">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>
                            {parsedData.de_para_coverage.unlinked_count} etapa(s) sem Conta ERP vinculada ({formatBRL(parsedData.de_para_coverage.unlinked_budget_total)})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowUnlinkedList((v) => !v)}
                          className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 underline hover:text-amber-950"
                        >
                          {showUnlinkedList ? 'Ocultar lista' : 'Ver etapas sem vínculo'}
                        </button>
                      </div>
                      {showUnlinkedList && (
                        <div className="max-h-48 overflow-y-auto bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                          {parsedData.de_para_coverage.unlinked_items.map((u, idx) => (
                            <div
                              key={`${u.code}-${idx}`}
                              className="px-4 py-1.5 flex items-center justify-between gap-3 text-[11px]"
                            >
                              <div className="min-w-0">
                                <span className="font-mono text-slate-400 mr-2">{u.code}</span>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">{u.description}</span>
                                <span className="ml-2 text-[10px] text-slate-400">({u.group})</span>
                              </div>
                              <span className="font-mono text-slate-600 dark:text-slate-300 shrink-0">
                                {formatBRL(u.valor)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="px-4 py-2 bg-amber-100/50 dark:bg-amber-950/50 text-[11px] text-amber-800 dark:text-amber-300">
                        Esses itens serão importados como <strong>Sem vínculo ERP</strong> (sem usar o grupo mãe) e ficarão em destaque na aba <strong>Orçamento</strong> para você vincular a Conta ERP em 1 clique.
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Breakdown detail */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
                <div className="bg-slate-100 dark:bg-slate-800 px-4 py-2.5 font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between">
                  <span>Estrutura de Abas Encontradas</span>
                  <span className="text-slate-500 font-normal">Arquivo: {parsedData.fileName}</span>
                </div>
                {parsedData.format === 'sala_tecnica_5_sheets' && parsedData.detected_sheets ? (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {parsedData.detected_sheets.map((sh, i) => (
                      <div key={sh.name} className="px-4 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-slate-900">
                        <div>
                          <span className="font-semibold text-slate-700 dark:text-slate-200">{i + 1}. {sh.name}</span>
                          <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            {sh.role}
                          </span>
                        </div>
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold text-right">
                          ✓ {sh.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    <div className="px-4 py-2 flex items-center justify-between bg-white dark:bg-slate-900">
                      <span className="font-medium text-slate-700 dark:text-slate-200">1. PLANEJAMENTO MACRO</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">✓ Curva S e Marcos Físicos</span>
                    </div>
                    <div className="px-4 py-2 flex items-center justify-between bg-white dark:bg-slate-900">
                      <span className="font-medium text-slate-700 dark:text-slate-200">2. % INDIRETOS</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        ✓ {parsedData.indirects.length} contas ({formatBRL(parsedData.indirects.reduce((a, b) => a + (b.totalBudget ?? b.cost_budget ?? 0), 0))})
                      </span>
                    </div>
                    <div className="px-4 py-2 flex items-center justify-between bg-white dark:bg-slate-900">
                      <span className="font-medium text-slate-700 dark:text-slate-200">3. % DIRETOS</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        ✓ {parsedData.directs.length} etapas ({formatBRL(parsedData.directs.reduce((a, b) => a + (b.totalBudget ?? b.cost_budget ?? 0), 0))})
                      </span>
                    </div>
                    <div className="px-4 py-2 flex items-center justify-between bg-white dark:bg-slate-900">
                      <span className="font-medium text-slate-700 dark:text-slate-200">4. BASE ORÇAMENTO</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        ✓ {parsedData.budget!.items.length} itens analíticos
                      </span>
                    </div>
                    <div className="px-4 py-2 flex items-center justify-between bg-white dark:bg-slate-900">
                      <span className="font-medium text-slate-700 dark:text-slate-200">5. REAL</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        ✓ {parsedData.real!.recordCount} registros contábeis/financeiros
                      </span>
                    </div>
                    <div className="px-4 py-2 flex items-center justify-between bg-white dark:bg-slate-900">
                      <span className="font-medium text-slate-700 dark:text-slate-200">6. de-para</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        ✓ {parsedData.dePara!.ruleCount} regras ativas
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: Validation Results */}
          {step === 4 && validationResult && (
            <div className="space-y-4">
              <div
                className={`p-4 rounded-xl border flex items-start gap-3 ${
                  validationResult.isValid
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                    : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
                }`}
              >
                {validationResult.isValid ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <h4 className="text-sm font-bold">
                    {validationResult.isValid
                      ? 'Planilha Validada com Sucesso!'
                      : 'Validação Concluída com Avisos'}
                  </h4>
                  <p className="text-xs mt-0.5">
                    Foram executadas as 4 baterias de testes de conformidade com os dados do PCO.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {validationResult.checks.map((c, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          c.status === 'pass'
                            ? 'bg-emerald-500'
                            : c.status === 'warning'
                            ? 'bg-amber-500'
                            : 'bg-red-500'
                        }`}
                      />
                      <span className="font-semibold text-slate-800 dark:text-slate-100">{c.name}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-600 dark:text-slate-300 block">{c.details}</span>
                      {c.expected && (
                        <span className="text-[10px] text-slate-400 block">
                          Esperado: {c.expected} | Obtido: {c.found}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 5: Processing */}
          {step === 5 && (
            <div className="py-12 text-center space-y-4">
              <div className="w-12 h-12 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <h3 className="text-base font-bold text-slate-800 dark:text-white">
                Atualizando Banco de Dados da Obra...
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Gravando perfis de importação, atualizando cronogramas, curva S de custos e registrando histórico para auditoria.
              </p>
            </div>
          )}

          {/* STEP 6: Completion Report */}
          {step === 6 && parsedData && (
            <div className="space-y-4 text-center py-4">
              <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Importação PCO Concluída!
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                A obra <strong>{currentWork?.name}</strong> foi sincronizada com a versão mais recente do PCO. Os dados físicos e financeiros já estão disponíveis nas abas especializadas.
              </p>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 max-w-md mx-auto text-left text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">Progresso Físico Gravado:</span>
                  <span className="font-bold text-blue-600 dark:text-blue-400">
                    {(parsedData.macro.accumulatedExecutedProgress <= 1.0 ? parsedData.macro.accumulatedExecutedProgress * 100 : parsedData.macro.accumulatedExecutedProgress).toFixed(2)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Orçamento Consolidado:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {formatBRL(parsedData.macro.totalPlannedBudget)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    {parsedData.format === 'sala_tecnica_5_sheets' ? 'Vínculo De-Para ERP:' : 'Realizado Contábil ERP:'}
                  </span>
                  {parsedData.format === 'sala_tecnica_5_sheets' && parsedData.de_para_coverage ? (
                    <span
                      className={`font-bold ${
                        parsedData.de_para_coverage.unlinked_count > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {parsedData.de_para_coverage.linked_count} vinculadas • {parsedData.de_para_coverage.unlinked_count} pendentes
                    </span>
                  ) : (
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {formatBRL(parsedData.real!.totalSpent)}
                    </span>
                  )}
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    {parsedData.format === 'sala_tecnica_5_sheets' ? 'Estrutura EAP & Curva S:' : 'Lançamentos Processados:'}
                  </span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {parsedData.format === 'sala_tecnica_5_sheets'
                      ? `${(parsedData.eap_stages || []).filter((s) => !s.parent_id).length} grupos, ${(parsedData.eap_stages || []).filter((s) => Boolean(s.parent_id)).length} subetapas e ${parsedData.macro_periods.length} meses`
                      : `${parsedData.real!.recordCount.toLocaleString('pt-BR')} registros`}
                  </span>
                </div>
                {parsedData.format === 'sala_tecnica_5_sheets' && parsedData.macro_periods.length > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Término Planejado (100%):</span>
                    <span className="font-bold text-indigo-600 dark:text-indigo-400">
                      {parsedData.macro_periods[parsedData.macro_periods.length - 1]?.period_label}
                    </span>
                  </div>
                )}
              </div>

              {cloudSyncStatus && (
                <div
                  className={`p-3 rounded-xl border max-w-md mx-auto text-left text-xs flex items-start gap-2.5 ${
                    cloudSyncStatus.cloudSaved && cloudSyncStatus.budgetSaved !== false
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  {cloudSyncStatus.cloudSaved && cloudSyncStatus.budgetSaved !== false ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-bold">
                      {cloudSyncStatus.cloudSaved && cloudSyncStatus.budgetSaved !== false
                        ? 'Sincronizado no Supabase Cloud'
                        : 'Salvo apenas neste navegador (falha na nuvem)'}
                    </div>
                    <div className="text-[11px] opacity-90 mt-0.5">
                      {cloudSyncStatus.cloudSaved && cloudSyncStatus.budgetSaved !== false
                        ? 'Obra, EAP, Curva S e Orçamento gravados na nuvem e disponíveis em todos os acessos.'
                        : `Detalhe: ${cloudSyncStatus.cloudError || cloudSyncStatus.budgetError || 'Sessão não autenticada'}. Refaça o login e importe novamente para persistir na nuvem.`}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition-colors"
                >
                  <FileDown className="w-4 h-4" /> Exportar Relatório JSON
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Navigation */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 flex items-center justify-between">
          <div>
            {step > 1 && step < 5 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s - 1) as WizardStep)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Voltar
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step === 1 && (
              <button
                type="button"
                disabled={!file || loading}
                onClick={processFileParsing}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white flex items-center gap-1.5 transition-colors shadow-sm"
              >
                Analisar Planilha <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {step === 3 && (
              <button
                type="button"
                onClick={() => setStep(4)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-1.5 transition-colors shadow-sm"
              >
                Verificar Validações <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {step === 4 && (
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={loading || (hasWorkMismatch && !confirmMismatchOverride)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white flex items-center gap-1.5 transition-colors shadow-sm"
              >
                Confirmar e Integrar Obra <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            {step === 6 && (
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors shadow-sm"
              >
                Fechar e Ver Painéis
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
