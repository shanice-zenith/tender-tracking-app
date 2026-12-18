import { Project, ScopeLineItem, PhaseId } from '../types';
import { getAssignedCostCodesForScope } from './budgetAllocationService';
import { extractTextFromPdf } from './pdfTextExtractor';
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
  const clean = str.replace(/[\$\s,"']/g, '').trim();
  if (!clean) return 0;
  if (clean.startsWith('(') && clean.endsWith(')')) {
    return -parseFloat(clean.slice(1, -1)) || 0;
  }
  return parseFloat(clean) || 0;
}

function splitCsvCells(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export function extractCostCodeAndAmountFromLine(
  line: string,
  _lineNumber: number = 1
): { costCode: string; description: string; amount: number } | null {
  if (!line || !line.trim()) return null;

  if (line.includes(',')) {
    const cells = splitCsvCells(line);
    const codeIdx = cells.findIndex((c) => /^[1-9]\d{4}$/.test(c.replace(/['"]/g, '').trim()));
    if (codeIdx !== -1) {
      const costCode = cells[codeIdx].replace(/['"]/g, '').trim();
      let amount = 0;
      let amountIdx = -1;

      for (let i = cells.length - 1; i >= 0; i--) {
        if (i === codeIdx) continue;
        const rawCell = cells[i].replace(/^"|"$/g, '').trim();
        if (!rawCell) continue;
        if (/^\$?\s*\(?-?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]{1,2})?\)?$/.test(rawCell)) {
          const val = parseCurrencyAmount(rawCell);
          if (val !== 0) {
            amount = val;
            amountIdx = i;
            break;
          }
        }
      }

      if (amount !== 0) {
        const descParts = cells.filter((_, idx) => idx !== codeIdx && idx !== amountIdx && Boolean(cells[idx].trim()));
        const description = descParts.join(' - ').trim() || getDefaultDescriptionForCostCode(costCode);
        return { costCode, description, amount };
      }
    }
  }

  const costCodeRegex = /\b([1-9]\d{4})\b/;
  const codeMatch = line.match(costCodeRegex);
  if (!codeMatch) return null;

  const costCode = codeMatch[1];
  const codeIdx = codeMatch.index ?? 0;
  const remainder = (line.slice(0, codeIdx) + ' ' + line.slice(codeIdx + costCode.length)).trim();

  let amount = 0;
  let amountMatchedStr = '';

  const patterns = [
    /\$\s*\(?([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\)?/g,
    /\b\(?([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?)\)?\b/g,
    /\b([0-9]+\.[0-9]{2})\b/g,
    /(?:^|\s)([0-9]{2,7})(?:\s*$)/g
  ];

  for (const regex of patterns) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(remainder)) !== null) {
      const candidate = m[1] || m[0];
      const val = parseCurrencyAmount(candidate);
      if (val !== 0) {
        amount = val;
        amountMatchedStr = m[0];
        break;
      }
    }
    if (amount !== 0) break;
  }

  let desc = remainder;
  if (amountMatchedStr) {
    desc = desc.replace(amountMatchedStr, ' ');
  }
  desc = desc
    .replace(/[|—\-_:,"'#\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^(cost\s*code|code|csi|item\s*#?)\s*/i, '')
    .trim();

  if (!desc || desc.length < 2) {
    desc = getDefaultDescriptionForCostCode(costCode);
  }

  return { costCode, description: desc, amount };
}

export function getDefaultDescriptionForCostCode(costCode: string): string {
  const dictionary: Record<string, string> = {
    '12040': 'Permission to Permit',
    '20020': 'Demolition',
    '20030': 'Tree Removal',
    '20040': 'Excavation, Other Earthworks & DSSP Install',
    '20050': 'Shoring / Shotcrete',
    '20060': 'Asbestos Bulk Testing',
    '20070': 'Asbestos Removal',
    '20120': 'Water & Offsite Services',
    '20140': 'DSSP Site Works',
    '20150': 'DSSP Materials',
    '20202': 'Footing & Foundation',
    '20203': 'Concrete Supply',
    '20204': 'Weeping Tile, Gravel & Damp Proofing',
    '20206': 'Basement Slab',
    '20207': 'Exterior Flatwork',
    '20208': 'Precast Steps',
    '20310': 'Framing Materials',
    '20320': 'Framing Labour',
    '20330': 'Interior Stairs',
    '20350': 'Window Wells',
    '20410': 'Exterior Doors',
    '20420': 'Windows',
    '20430': 'Window / Building Envelope Sealant',
    '20510': 'Roofing',
    '20530': 'Decking',
    '20540': 'Rainware, Downspouts & Gutters',
    '20610': 'Masonry',
    '20620': 'Stucco',
    '20630': 'Exterior Finishing & Cladding',
    '20640': 'Soffit & Fascia',
    '20650': 'Exterior Railings',
    '20660': 'Exterior Stairs',
    '20710': 'Plumbing & Gas Rough-In & Final',
    '20730': 'Sprinkler System',
    '20740': 'Fireplace',
    '20810': 'Electrical Rough-In & Final',
    '20901': 'Heating Rough-In & Final',
    '20902': 'Air Conditioning',
    '21010': 'Appliances',
    '21020': 'Appliance Install',
    '21110': 'Drywall & Insulation',
    '21130': 'Spray Foam',
    '21160': 'Firestopping',
    '21210': 'Tile Material',
    '21220': 'Tile Labour',
    '21230': 'Flooring Material',
    '21240': 'Flooring Labour',
    '21310': 'Interior Paint',
    '21420': 'Cabinets & Built-Ins',
    '21430': 'Finishing Labour',
    '21510': 'Plumbing Fixtures',
    '21520': 'Lighting Fixtures',
    '21530': 'Interior Glass',
    '21540': 'Interior Mirrors',
    '21550': 'Finishing Materials',
    '21570': 'Countertops',
    '21580': 'Interior Railings',
    '21590': 'Window Coverings',
    '21610': 'Trees, Decorative Rock & Sod',
    '21620': 'Fencing',
    '21630': 'Irrigation System',
    '21820': 'Garage Roof',
    '21830': 'Garage Exterior Doors',
    '21840': 'Garage Overhead Door (OHD)',
    '21850': 'Garage Slab'
  };
  return dictionary[costCode] || `Cost Code ${costCode}`;
}

export function buildScopeCostCodeMap(project: Project): {
  codeToScopeId: Map<string, string>;
  scopeIdToAssignedCodes: Map<string, Set<string>>;
} {
  const codeToScopeId = new Map<string, string>();
  const scopeIdToAssignedCodes = new Map<string, Set<string>>();
  const scopes = project.scopes || [];
  const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

  const dedicatedPriority: [string, string[]][] = [
    ['21510', ['plumbingfixtures']],
    ['21210', ['tilematerial', 'tileandflooringmaterial']],
    ['21230', ['flooringmaterialandlabour', 'tileandflooringmaterial']],
    ['21240', ['flooringlabour', 'flooringmaterialandlabour']],
    ['21430', ['finishinglabour']],
    ['21220', ['tilelabour']]
  ];

  for (const [code, preferredNames] of dedicatedPriority) {
    for (const targetName of preferredNames) {
      const found = scopes.find((s) => norm(s.name) === targetName);
      if (found) {
        codeToScopeId.set(code, found.id);
        break;
      }
    }
  }

  scopes.forEach((scope) => {
    const primaryCode = (scope.costCode || getAccurateScopeCostCode(scope.name) || '').trim();
    if (primaryCode && primaryCode !== 'unassigned' && !codeToScopeId.has(primaryCode)) {
      codeToScopeId.set(primaryCode, scope.id);
    }
  });

  scopes.forEach((scope) => {
    const assignedSet = new Set<string>();
    const { costCodes } = getAssignedCostCodesForScope(scope);

    costCodes.forEach((code) => {
      const normalized = code.trim();
      assignedSet.add(normalized);
      if (!codeToScopeId.has(normalized)) {
        codeToScopeId.set(normalized, scope.id);
      }
    });

    if (scope.costCode?.trim()) {
      const directCode = scope.costCode.trim();
      assignedSet.add(directCode);
      if (!codeToScopeId.has(directCode)) {
        codeToScopeId.set(directCode, scope.id);
      }
    }

    scopeIdToAssignedCodes.set(scope.id, assignedSet);
  });

  const findScopeByKeywords = (keywords: string[]) =>
    scopes.find((s) => keywords.some((kw) => s.name.toLowerCase().includes(kw)));

  const demoScope = findScopeByKeywords(['demolition']);
  if (demoScope) {
    ['20020', '20030', '20060', '20070'].forEach((c) => {
      if (!codeToScopeId.has(c)) codeToScopeId.set(c, demoScope.id);
    });
  }

  const excavScope = findScopeByKeywords(['excavation', 'earthwork']);
  if (excavScope) {
    ['20040', '20140'].forEach((c) => {
      if (!codeToScopeId.has(c)) codeToScopeId.set(c, excavScope.id);
    });
  }

  const foundationScope = findScopeByKeywords(['footing', 'foundation']);
  if (foundationScope && !codeToScopeId.has('20203')) {
    codeToScopeId.set('20203', foundationScope.id);
  }

  const applianceScope = findScopeByKeywords(['appliance']);
  if (applianceScope && !codeToScopeId.has('21020')) {
    codeToScopeId.set('21020', applianceScope.id);
  }

  return { codeToScopeId, scopeIdToAssignedCodes };
}

export function processExtractedBudgetItems(
  rawRows: { costCode: string; description: string; amount: number; rawLine?: number; rawText?: string }[],
  project: Project,
  sourceFileName: string,
  sourceFileType: 'PDF' | 'CSV' | 'TEXT'
): BudgetExtractionResult {
  const scopes = project.scopes || [];
  const scopeMap = new Map<string, ScopeLineItem>();
  scopes.forEach((s) => scopeMap.set(s.id, s));

  const { codeToScopeId } = buildScopeCostCodeMap(project);
  const items: ExtractedBudgetReviewItem[] = [];

  rawRows.forEach((r, idx) => {
    const mappedScopeId = codeToScopeId.get(r.costCode);
    const mappedScope = mappedScopeId ? scopeMap.get(mappedScopeId) : undefined;

    items.push({
      id: `extracted-${idx}-${r.costCode}`,
      costCode: r.costCode,
      description: r.description || getDefaultDescriptionForCostCode(r.costCode),
      amount: r.amount,
      mappedScopeId: mappedScope?.id,
      mappedScopeName: mappedScope?.name,
      mappedPhaseId: mappedScope?.phaseId,
      status: mappedScope ? 'Mapped' : 'Unmapped',
      rawText: r.rawText,
      rawLine: r.rawLine ?? idx + 1
    });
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
      const newTarget = matched.reduce((sum, item) => sum + item.amount, 0);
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
  const totalMappedBudget = items
    .filter((item) => item.status === 'Mapped')
    .reduce((sum, item) => sum + item.amount, 0);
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

export async function parseBudgetFile(
  file: File,
  project: Project
): Promise<BudgetExtractionResult> {
  const fileName = file.name;
  const isPdf = fileName.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
  const isCsv = fileName.toLowerCase().endsWith('.csv') || file.type === 'text/csv';

  const fileType: 'PDF' | 'CSV' | 'TEXT' = isPdf ? 'PDF' : isCsv ? 'CSV' : 'TEXT';
  const rawText = isPdf ? await extractTextFromPdf(await file.arrayBuffer()) : await file.text();

  return parseBudgetText(rawText, project, fileName, fileType);
}

export function parseBudgetText(
  rawText: string,
  project: Project,
  sourceFileName: string = 'Budget_Schedule.txt',
  sourceFileType: 'PDF' | 'CSV' | 'TEXT' = 'TEXT'
): BudgetExtractionResult {
  const lines = rawText.split(/\r\n|\n|\r/);
  const rawRows: { costCode: string; description: string; amount: number; rawLine?: number; rawText?: string }[] = [];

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

  if (rawRows.length === 0) {
    throw new Error(
      `No 5-digit construction cost codes (e.g. 20020, 20040, 20320) with dollar amounts found in "${sourceFileName}".`
    );
  }

  return processExtractedBudgetItems(rawRows, project, sourceFileName, sourceFileType);
}

export function getSampleBudgetExtraction(project: Project): BudgetExtractionResult {
  const sampleText = `
CSI Cost Code | Description | Allocated Target ($)
20020 | Demolition | $42,000.00
20040 | Excavation & Backfill | $95,000.00
20320 | Framing Labour | $200,000.00
20120 | Water & Underground Services | $98,000.00
20140 | DSSP Trenching & Site Works | $25,000.00
20150 | DSSP Materials & Infrastructure | $60,000.00
20202 | Footing & Foundation Concrete | $145,000.00
`;
  return parseBudgetText(sampleText, project, 'Zenith_Master_Budget_Sample.pdf', 'PDF');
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

  const updatedScopes = project.scopes.map((scope) =>
    targetMap.has(scope.id) ? { ...scope, budgetAmount: targetMap.get(scope.id)! } : scope
  );

  const newProjectTargetBudget = updatedScopes.reduce((sum, s) => sum + (s.budgetAmount || 0), 0);

  const updatedProject: Project = {
    ...project,
    scopes: updatedScopes,
    targetBudget: newProjectTargetBudget,
    updatedAt: new Date().toISOString()
  };

  return allProjects.map((p) => (p.id === project.id ? updatedProject : p));
}
