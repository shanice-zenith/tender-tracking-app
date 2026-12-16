import { Project, ScopeLineItem, PhaseId } from '../types';
import { getAssignedCostCodesForScope } from './budgetAllocationService';
import { extractTextFromPdf } from './pdfTextExtractor';
import {
  ZENITH_2026_COST_CODE_DESCRIPTIONS,
  ZENITH_TIER1_CATEGORY_CODES,
  inferZenithCostCodeFromDescription,
  isSectionSubtotalOrHeaderLabel,
  resolveTargetScopeForCostCode
} from '../data/zenithMasterCostCodes';
import { getAccurateScopeCostCode } from '../data/tenderBreakdownTemplates';

export interface ExtractedBudgetReviewItem {
  id: string;
  costCode: string;
  description: string;
  amount: number;
  mappedScopeId?: string;
  mappedScopeName?: string;
  mappedPhaseId?: PhaseId;
  status: 'Mapped' | 'Unmapped';
  rawText?: string;
  rawLine?: number;
}

export interface ScopeBudgetAggregation {
  scopeId: string;
  scopeName: string;
  phaseId: PhaseId;
  oldTargetBudget: number;
  newTargetBudget: number;
  difference: number;
  matchedCostCodes: string[];
  matchedItems: ExtractedBudgetReviewItem[];
}

export interface BudgetExtractionResult {
  projectName: string;
  projectCode: string;
  sourceFileName: string;
  sourceFileType: 'PDF' | 'CSV' | 'TEXT';
  items: ExtractedBudgetReviewItem[];
  scopeAggregations: ScopeBudgetAggregation[];
  totalExtractedBudget: number;
  totalMappedBudget: number;
  totalUnmappedBudget: number;
  oldProjectTargetBudget: number;
  newProjectTargetBudget: number;
  mappedCount: number;
  unmappedCount: number;
}

export function parseCurrencyAmount(str: string): number {
  if (!str) return 0;
  const clean = String(str).replace(/[\$\s,]/g, '').trim();
  if (!clean || clean === '-' || clean === '--') return 0;
  if (clean.startsWith('(') && clean.endsWith(')')) {
    return -parseFloat(clean.slice(1, -1)) || 0;
  }
  const num = parseFloat(clean);
  return Number.isFinite(num) ? num : 0;
}

function splitCsvRow(text: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function extractCleanFiveDigitCode(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.replace(/['"]/g, '').trim();
  // Handle Excel float formatting like "20410.0" or hyphenated "20-410"
  const floatClean = trimmed.replace(/^([1-3]\d{4})\.0+$/, '$1').replace(/^([1-3]\d)-(\d{3})$/, '$1$2');
  const m = floatClean.match(/\b([1-3]\d{4})\b/);
  return m ? m[1] : null;
}

export function getDefaultDescriptionForCostCode(costCode: string): string {
  return ZENITH_2026_COST_CODE_DESCRIPTIONS[costCode] || `Cost Code ${costCode}`;
}

export function extractCostCodeAndAmountFromLine(
  line: string,
  _lineNumber: number = 1
): { costCode: string; description: string; amount: number } | null {
  if (!line || !line.trim()) return null;

  // Normalize "20410.0" before scanning
  const normalizedLine = line.replace(/\b([1-3]\d{4})\.0+\b/g, '$1');
  const codeMatch = normalizedLine.match(/\b([1-3]\d{4})\b/);
  const explicitCode = codeMatch ? codeMatch[1] : null;

  if (explicitCode && ZENITH_TIER1_CATEGORY_CODES.has(explicitCode)) {
    return null; // Skip Tier-1 Category subtotal headers (10000, 20000, 20100, etc.)
  }

  let amount = 0;
  let amountMatchedStr = '';

  const dollarRegex = /\$\s*\(?([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\)?/g;
  let m: RegExpExecArray | null;
  while ((m = dollarRegex.exec(normalizedLine)) !== null) {
    const val = parseCurrencyAmount(m[0]);
    if (val > 0) {
      amount = val;
      amountMatchedStr = m[0];
      break;
    }
  }

  if (amount === 0) {
    const commaRegex = /\b\(?([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?)\)?\b/g;
    while ((m = commaRegex.exec(normalizedLine)) !== null) {
      if (m[0] !== explicitCode) {
        const val = parseCurrencyAmount(m[0]);
        if (val > 0) {
          amount = val;
          amountMatchedStr = m[0];
          break;
        }
      }
    }
  }

  if (amount === 0) {
    const decRegex = /\b([0-9]+\.[0-9]{2})\b/g;
    while ((m = decRegex.exec(normalizedLine)) !== null) {
      if (m[0] !== explicitCode) {
        const val = parseCurrencyAmount(m[0]);
        if (val > 0) {
          amount = val;
          amountMatchedStr = m[0];
          break;
        }
      }
    }
  }

  if (amount === 0 && normalizedLine.includes(',')) {
    const cells = splitCsvRow(normalizedLine);
    for (let i = cells.length - 1; i >= 0; i--) {
      const cell = cells[i];
      if (cell && cell !== explicitCode && !/^[1-3]\d{4}$/.test(cell)) {
        const val = parseCurrencyAmount(cell);
        if (val > 0) {
          amount = val;
          amountMatchedStr = cell;
          break;
        }
      }
    }
  }

  if (amount <= 0) return null;

  let desc = normalizedLine;
  if (explicitCode) {
    desc = desc.replace(new RegExp(`\\b${explicitCode}\\b`, 'g'), ' ');
  }
  if (amountMatchedStr) {
    desc = desc.replace(amountMatchedStr, ' ');
  }
  desc = desc
    .replace(/[|—\-_:,"'#\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^(cost\s*code|code|csi|item\s*#?)\s*/i, '')
    .trim();

  if (isSectionSubtotalOrHeaderLabel(desc)) return null;

  const resolvedCode = explicitCode || inferZenithCostCodeFromDescription(desc);
  if (!resolvedCode || ZENITH_TIER1_CATEGORY_CODES.has(resolvedCode)) return null;

  if (!desc || desc.length < 2) {
    desc = getDefaultDescriptionForCostCode(resolvedCode);
  }

  return {
    costCode: resolvedCode,
    description: desc,
    amount
  };
}

// Structured CSV Table Parser: handles both 5-digit coded budgets AND description-only multi-column budgets
function extractStructuredCsvBudgetRows(
  rawCsv: string
): { costCode: string; description: string; amount: number; rawLine: number; rawText: string }[] {
  const lines = rawCsv.split(/\r\n|\n|\r/);
  if (lines.length < 2) return [];

  const grid = lines.map((l) => splitCsvRow(l));

  // Locate header row within first 30 rows if present
  let headerRowIdx = -1;
  let codeCol = -1;
  let descCol = -1;
  let amountCols: number[] = [];

  for (let r = 0; r < Math.min(30, grid.length); r++) {
    const row = grid[r];
    if (!row || row.length < 2) continue;
    const norm = row.map((c) => c.toLowerCase().replace(/\s+/g, ' ').trim());

    const hasBudgetHeader = norm.some((h) =>
      /\b(budget|allocated|amount|total|original)\b/.test(h) && !h.includes('variance') && !h.includes('actual')
    );
    const hasCodeOrDescHeader = norm.some((h) =>
      /\b(cost\s*code|code|description|item|scope)\b/.test(h)
    );

    if (hasBudgetHeader || (r === 0 && hasCodeOrDescHeader)) {
      headerRowIdx = r;
      const revTotalCols: number[] = [];
      const revUnitCols: number[] = [];
      const origTotalCols: number[] = [];
      const genericBudgetCols: number[] = [];

      norm.forEach((h, idx) => {
        if (!h) return;
        if (codeCol === -1 && (h.includes('cost code') || h === 'code' || h.includes('csi'))) {
          codeCol = idx;
        } else if (descCol === -1 && (h.includes('desc') || h.includes('item') || h.includes('scope') || h.includes('tender form'))) {
          descCol = idx;
        }
        if (h.includes('variance') || h.includes('actual') || h.includes('note') || h.includes('#value')) {
          return;
        }
        const isRev = /rev\.?\s*\d|revised/.test(h);
        const isTotal = /total|4\s*units|units\s+total/.test(h);
        const isPerUnit = /per\s+unit|\bunit\b/.test(h) && !isTotal;

        if (isRev && isTotal) revTotalCols.push(idx);
        else if (isRev && !isPerUnit) revTotalCols.push(idx);
        else if (isTotal) origTotalCols.push(idx);
        else if (isRev && isPerUnit) revUnitCols.push(idx);
        else if (/budget|allocated|amount|target|figure/.test(h)) genericBudgetCols.push(idx);
      });

      // Prefer Revised Budget -> Original Budget (fall back row-by-row if Revised cell is empty!)
      amountCols = [...revTotalCols, ...genericBudgetCols, ...origTotalCols, ...revUnitCols];
      break;
    }
  }

  const out: { costCode: string; description: string; amount: number; rawLine: number; rawText: string }[] = [];
  const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;

  for (let r = startRow; r < grid.length; r++) {
    const cells = grid[r];
    if (!cells || cells.every((c) => !c)) continue;

    // Skip embedded secondary header rows
    const joinedLower = cells.join(' ').toLowerCase();
    if (/\bcost\s*code\b.*\b(description|budget|allocated)\b/.test(joinedLower)) continue;

    // 1. Find 5-digit code in codeCol or any non-currency column
    let foundCode: string | null = null;
    let foundCodeCol = -1;
    if (codeCol >= 0 && cells[codeCol]) {
      foundCode = extractCleanFiveDigitCode(cells[codeCol]);
      if (foundCode) foundCodeCol = codeCol;
    }
    if (!foundCode) {
      for (let c = 0; c < Math.min(3, cells.length); c++) {
        const cell = cells[c];
        if (!cell || cell.includes('$') || cell.includes(',')) continue;
        if (/^\(?\s*[1-3]\d{4}(?:\.0+)?\s*\)?$/.test(cell.trim())) {
          foundCode = extractCleanFiveDigitCode(cell);
          foundCodeCol = c;
          break;
        }
      }
    }

    if (foundCode && ZENITH_TIER1_CATEGORY_CODES.has(foundCode)) {
      continue; // Skip Tier-1 Category Header rows
    }

    // 2. Find best description cell
    let desc = '';
    if (descCol >= 0 && cells[descCol] && descCol !== foundCodeCol) {
      desc = cells[descCol].trim();
    }
    if (!desc) {
      for (let c = 0; c < cells.length; c++) {
        if (c === foundCodeCol || amountCols.includes(c)) continue;
        const val = (cells[c] || '').trim();
        if (!val || val.startsWith('*')) continue;
        if (/[a-zA-Z]{3,}/.test(val) && parseCurrencyAmount(val) === 0) {
          desc = val;
          break;
        }
      }
    }

    // Check if col 0 or desc is a TOTAL / Section Subtotal row
    const col0 = (cells[0] || '').trim();
    if (isSectionSubtotalOrHeaderLabel(col0) && (!desc || isSectionSubtotalOrHeaderLabel(desc))) {
      continue;
    }
    if (desc && isSectionSubtotalOrHeaderLabel(desc)) {
      continue;
    }
    // Skip blank-label subtotal rows (e.g. row with empty col 0 & empty col 1 and just a section sum in col 3)
    if (!foundCode && !desc) {
      continue;
    }

    // 3. Extract amount from preferred amountCols (first non-zero in priority order), or scan right-to-left
    let amount = 0;
    if (amountCols.length > 0) {
      for (const ac of amountCols) {
        if (ac < cells.length && cells[ac]) {
          const v = parseCurrencyAmount(cells[ac]);
          if (v > 0) {
            amount = v;
            break;
          }
        }
      }
    } else {
      for (let c = cells.length - 1; c >= 0; c--) {
        if (c === foundCodeCol) continue;
        const cell = cells[c];
        if (!cell || /^[1-3]\d{4}$/.test(cell.trim())) continue;
        const v = parseCurrencyAmount(cell);
        if (v > 0) {
          amount = v;
          break;
        }
      }
    }

    if (amount <= 0) continue;

    const finalCode = foundCode || inferZenithCostCodeFromDescription(desc);
    if (!finalCode || ZENITH_TIER1_CATEGORY_CODES.has(finalCode)) continue;

    out.push({
      costCode: finalCode,
      description: desc || getDefaultDescriptionForCostCode(finalCode),
      amount,
      rawLine: r + 1,
      rawText: lines[r]
    });
  }

  return out;
}

export function buildScopeCostCodeMap(project: Project): {
  codeToScopeId: Map<string, string>;
  scopeIdToAssignedCodes: Map<string, Set<string>>;
} {
  const codeToScopeId = new Map<string, string>();
  const scopeIdToAssignedCodes = new Map<string, Set<string>>();
  const scopes = project.scopes || [];

  // Pass 1: Register every scope's primary canonical cost code FIRST so secondary sub-codes never hijack primary owners
  scopes.forEach((scope) => {
    const assignedSet = new Set<string>();
    const direct = (scope.costCode || '').trim();
    const accurate = getAccurateScopeCostCode(scope.name);
    const primary = (direct && direct !== '20000' && direct !== 'unassigned') ? direct : accurate;

    if (primary) {
      assignedSet.add(primary);
      if (!codeToScopeId.has(primary)) {
        codeToScopeId.set(primary, scope.id);
      }
    }
    scopeIdToAssignedCodes.set(scope.id, assignedSet);
  });

  // Pass 2: Register template breakdown sub-codes without overwriting primary owners
  scopes.forEach((scope) => {
    const assignedSet = scopeIdToAssignedCodes.get(scope.id) || new Set<string>();
    const { costCodes } = getAssignedCostCodesForScope(scope);
    costCodes.forEach((c) => {
      const norm = c.trim();
      if (!norm) return;
      assignedSet.add(norm);
      if (!codeToScopeId.has(norm)) {
        codeToScopeId.set(norm, scope.id);
      }
    });
    scopeIdToAssignedCodes.set(scope.id, assignedSet);
  });

  // Pass 3: Register all remaining 2026 Master Cost Codes via Zenith Sub-Code Rollup Chain
  Object.keys(ZENITH_2026_COST_CODE_DESCRIPTIONS).forEach((code) => {
    if (!codeToScopeId.has(code)) {
      const target = resolveTargetScopeForCostCode(scopes, code, ZENITH_2026_COST_CODE_DESCRIPTIONS[code]);
      if (target) {
        codeToScopeId.set(code, target.id);
        scopeIdToAssignedCodes.get(target.id)?.add(code);
      }
    }
  });

  return { codeToScopeId, scopeIdToAssignedCodes };
}

export function processExtractedBudgetItems(
  rawRows: { costCode: string; description: string; amount: number; rawLine?: number; rawText?: string }[],
  project: Project,
  sourceFileName: string,
  sourceFileType: 'PDF' | 'CSV' | 'TEXT'
): BudgetExtractionResult {
  const scopes = project.scopes || [];
  const { codeToScopeId } = buildScopeCostCodeMap(project);
  const scopeMap = new Map<string, ScopeLineItem>();
  scopes.forEach((s) => scopeMap.set(s.id, s));

  const items: ExtractedBudgetReviewItem[] = rawRows.map((r, idx) => {
    // Context-aware resolution handles shared codes (21510 Sinks vs Plumbing Fixtures, 21240 Flooring Labour, 21560 Lockout vs Shelving)
    const smartScope =
      resolveTargetScopeForCostCode(scopes, r.costCode, r.description) ||
      (codeToScopeId.has(r.costCode) ? scopeMap.get(codeToScopeId.get(r.costCode)!) : undefined);

    return {
      id: `extracted-${idx}-${r.costCode}`,
      costCode: r.costCode,
      description: r.description || getDefaultDescriptionForCostCode(r.costCode),
      amount: r.amount,
      mappedScopeId: smartScope?.id,
      mappedScopeName: smartScope?.name,
      mappedPhaseId: smartScope?.phaseId,
      status: smartScope ? 'Mapped' : 'Unmapped',
      rawText: r.rawText,
      rawLine: r.rawLine ?? idx + 1
    };
  });

  const scopeToItemsMap = new Map<string, ExtractedBudgetReviewItem[]>();
  items.forEach((item) => {
    if (item.mappedScopeId) {
      if (!scopeToItemsMap.has(item.mappedScopeId)) {
        scopeToItemsMap.set(item.mappedScopeId, []);
      }
      scopeToItemsMap.get(item.mappedScopeId)!.push(item);
    }
  });

  const scopeAggregations: ScopeBudgetAggregation[] = [];
  scopes.forEach((scope) => {
    const matched = scopeToItemsMap.get(scope.id);
    if (matched && matched.length > 0) {
      const newTarget = Math.round(matched.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
      const oldTarget = scope.budgetAmount || 0;
      const codes = Array.from(new Set(matched.map((m) => m.costCode)));

      scopeAggregations.push({
        scopeId: scope.id,
        scopeName: scope.name,
        phaseId: scope.phaseId,
        oldTargetBudget: oldTarget,
        newTargetBudget: newTarget,
        difference: newTarget - oldTarget,
        matchedCostCodes: codes,
        matchedItems: matched
      });
    }
  });

  const totalExtractedBudget = items.reduce((sum, item) => sum + item.amount, 0);
  const totalMappedBudget = items.filter((i) => i.status === 'Mapped').reduce((sum, i) => sum + i.amount, 0);
  const totalUnmappedBudget = totalExtractedBudget - totalMappedBudget;
  const oldProjectTargetBudget = scopes.reduce((sum, s) => sum + (s.budgetAmount || 0), 0);

  const updatedScopeBudgets = new Map<string, number>();
  scopes.forEach((s) => updatedScopeBudgets.set(s.id, s.budgetAmount || 0));
  scopeAggregations.forEach((sa) => updatedScopeBudgets.set(sa.scopeId, sa.newTargetBudget));
  const newProjectTargetBudget = Array.from(updatedScopeBudgets.values()).reduce((sum, val) => sum + val, 0);

  return {
    projectName: project.name,
    projectCode: project.code,
    sourceFileName,
    sourceFileType,
    items,
    scopeAggregations,
    totalExtractedBudget,
    totalMappedBudget,
    totalUnmappedBudget,
    oldProjectTargetBudget,
    newProjectTargetBudget,
    mappedCount: items.filter((i) => i.status === 'Mapped').length,
    unmappedCount: items.filter((i) => i.status === 'Unmapped').length
  };
}

export async function parseBudgetFile(file: File, project: Project): Promise<BudgetExtractionResult> {
  const fileName = file.name;
  const isPdf = fileName.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
  const isCsv = fileName.toLowerCase().endsWith('.csv') || file.type === 'text/csv';
  const fileType: 'PDF' | 'CSV' | 'TEXT' = isPdf ? 'PDF' : isCsv ? 'CSV' : 'TEXT';

  let rawText = '';
  if (isPdf) {
    const arrayBuffer = await file.arrayBuffer();
    rawText = await extractTextFromPdf(arrayBuffer);
  } else {
    rawText = await file.text();
  }

  return parseBudgetText(rawText, project, fileName, fileType);
}

export function parseBudgetText(
  rawText: string,
  project: Project,
  sourceFileName: string = 'Budget_Schedule.csv',
  sourceFileType: 'PDF' | 'CSV' | 'TEXT' = 'TEXT'
): BudgetExtractionResult {
  let rawRows: { costCode: string; description: string; amount: number; rawLine?: number; rawText?: string }[] = [];

  if (sourceFileType === 'CSV' || rawText.includes(',')) {
    rawRows = extractStructuredCsvBudgetRows(rawText);
  }

  if (rawRows.length === 0) {
    const lines = rawText.split(/\r\n|\n|\r/);
    lines.forEach((line, idx) => {
      const extracted = extractCostCodeAndAmountFromLine(line, idx + 1);
      if (extracted && extracted.amount > 0) {
        rawRows.push({
          ...extracted,
          rawLine: idx + 1,
          rawText: line
        });
      }
    });
  }

  if (rawRows.length === 0) {
    throw new Error(
      `Could not find valid Zenith cost codes or recognizable budget line items with dollar amounts in "${sourceFileName}".`
    );
  }

  return processExtractedBudgetItems(rawRows, project, sourceFileName, sourceFileType);
}

export function getSampleBudgetExtraction(project: Project): BudgetExtractionResult {
  const sampleText = `Cost Code,Description,Allocated Budget ($)
20020,Demolition,$42000.00
20040,Excavation Other Earthworks & DSSP Install,$95000.00
20120,Water and Offsite Services,$48000.00
12040,Permission to Permit,$8050.00
20150,DSSP Materials,$38000.00
20202,Footing & Foundation,$75000.00
20206,Basement Slab,$24000.00
21850,Garage Slab,$16000.00
20204,Damp Proofing Gravel & Weeping Tile,$6000.00
20310,Framing Material,$110000.00
20320,Framing Labour,$105000.00
20410,Exterior Doors,$18500.00
20420,Windows,$70000.00
20510,Sloped Roof,$38000.00
21820,Garage Roof,$5000.00
20710,Plumbing & Gas Rough-In & Final,$75000.00
20810,Electrical Rough-In & Final,$66000.00
20901,Heating Rough-in & Final,$54000.00
20902,Air Conditioning,$14000.00
21110,Drywall & Insulation,$128000.00
21420,Cabinets & Built-ins,$60000.00
21570,Countertops,$20000.00
21510,Plumbing Fixtures,$48000.00
21520,Light Fixtures,$13500.00
21010,Appliances,$48000.00
21210,Tile Material,$25000.00
21230,Flooring Material,$34300.00
21220,Tile Labour,$18000.00
21240,Flooring Labour,$22000.00
21550,Finishing Material,$22500.00
21560,Finishing Lockout Package,$6500.00
10010,Architectural Plans / Drawings (Soft Cost),$30000.00`;

  return parseBudgetText(sampleText, project, 'Zenith_2026_Master_Budget_Sample.csv', 'CSV');
}

export function applyExtractedBudgetsToProject(
  project: Project,
  extraction: BudgetExtractionResult,
  allProjects: Project[]
): Project[] {
  const targetMap = new Map<string, number>();
  extraction.scopeAggregations.forEach((sa) => {
    targetMap.set(sa.scopeId, sa.newTargetBudget);
  });

  const updatedScopes = project.scopes.map((scope) => {
    const inferredCode = (!scope.costCode || scope.costCode === 'unassigned')
      ? (getAccurateScopeCostCode(scope.name) || scope.costCode)
      : scope.costCode;

    if (targetMap.has(scope.id)) {
      return {
        ...scope,
        ...(inferredCode ? { costCode: inferredCode } : {}),
        budgetAmount: targetMap.get(scope.id)!
      };
    }
    return inferredCode && inferredCode !== scope.costCode
      ? { ...scope, costCode: inferredCode }
      : scope;
  });

  const newProjectTargetBudget = updatedScopes.reduce((sum, s) => sum + (s.budgetAmount || 0), 0);

  const updatedProject: Project = {
    ...project,
    scopes: updatedScopes,
    targetBudget: newProjectTargetBudget,
    updatedAt: new Date().toISOString()
  };

  return allProjects.map((p) => (p.id === project.id ? updatedProject : p));
}
