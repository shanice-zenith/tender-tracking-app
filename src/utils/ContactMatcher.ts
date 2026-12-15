import { Contact } from '../types';

const GENERIC_CORP_WORDS = /\b(inc|incorporated|ltd|limited|corp|corporation|llc|llp|lp|co|company|enterprise|enterprises)\.?\b/gi;

const GENERIC_TRADE_WORDS = new Set([
  'construction', 'contracting', 'contractors', 'contractor', 'plumbing', 'heating',
  'cooling', 'hvac', 'electrical', 'electric', 'electricians', 'windows', 'window',
  'doors', 'door', 'wells', 'well', 'exteriors', 'exterior', 'roofing', 'stucco',
  'drywall', 'insulation', 'masonry', 'concrete', 'excavation', 'ground', 'services',
  'service', 'supplies', 'supply', 'products', 'building', 'projects', 'calgary',
  'alberta', 'canada', 'and', 'son', 'sons', 'the', 'group', 'renovations', 'renovation',
  'millwork', 'cabinets', 'kitchens', 'kitchen', 'flooring', 'tile', 'glass', 'stairs',
  'railings', 'decking', 'vinyl', 'spray', 'foam', 'sprinklers', 'lighting', 'appliances',
  'waterworks', 'underground', 'eavestroughing', 'precast', 'stone'
]);

const GENERIC_EMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'yahoo.ca', 'hotmail.com', 'hotmail.ca', 'outlook.com',
  'live.com', 'live.ca', 'msn.com', 'icloud.com', 'me.com', 'aol.com', 'shaw.ca',
  'telus.net', 'telusplanet.net', 'sasktel.net', 'bell.net', 'rogers.com', 'ymail.com'
]);

export function normalizeCompanyKey(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const head = raw.split(',')[0].trim();
  const cleaned = head
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(GENERIC_CORP_WORDS, ' ')
    .replace(/[^a-z0-9]/g, '')
    .trim();

  if (cleaned.length >= 2) return cleaned;
  return head.toLowerCase().replace(/[^a-z0-9]/g, '').trim();
}

export function normalizePersonKey(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const head = raw.split(',')[0].trim();
  return head
    .toLowerCase()
    .replace(GENERIC_CORP_WORDS, ' ')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function extractBrandKey(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const head = raw.split(',')[0].trim().toLowerCase().replace(/&/g, ' ');
  const tokens = head
    .replace(GENERIC_CORP_WORDS, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const distinctive = tokens.filter((t) => !GENERIC_TRADE_WORDS.has(t));
  const joined = distinctive.join('');
  return joined.length >= 4 ? joined : '';
}

function extractCorporateDomain(email: string | undefined | null): string {
  if (!email || typeof email !== 'string' || !email.includes("@")) return '';
  const domain = email.trim().toLowerCase().split("@")[1] || '';
  if (!domain || GENERIC_EMAIL_DOMAINS.has(domain)) return '';
  return domain;
}

export function findMatchingContact(
  contacts: Contact[],
  companyName: string | undefined | null,
  email?: string | undefined | null,
  contractorName?: string | undefined | null,
  contactId?: string | undefined | null
): Contact | null {
  if (!Array.isArray(contacts) || contacts.length === 0) return null;

  const cleanId = (contactId || '').trim();
  if (cleanId) {
    const byId = contacts.find((c) => c && c.id === cleanId);
    if (byId) return byId;
  }

  const cleanEmail = (email || '').trim().toLowerCase();
  if (cleanEmail && cleanEmail.includes("@")) {
    const byEmail = contacts.find(
      (c) => c && c.email && c.email.trim().toLowerCase() === cleanEmail
    );
    if (byEmail) return byEmail;
  }

  const targetCompKey = normalizeCompanyKey(companyName);
  const targetPersonKey = normalizePersonKey(contractorName);

  if (targetCompKey) {
    const byExactComp = contacts.find((c) => {
      if (!c) return false;
      const cKey = normalizeCompanyKey(c.company);
      const nKey = normalizePersonKey(c.name);
      return (cKey && cKey === targetCompKey) || (nKey && nKey.length >= 4 && nKey === targetCompKey);
    });
    if (byExactComp) return byExactComp;
  }

  if (
    targetPersonKey &&
    targetPersonKey.length >= 4 &&
    targetPersonKey !== 'estimator' &&
    targetPersonKey !== 'tradesubcontractor' &&
    targetPersonKey !== 'subtradecontractor'
  ) {
    const byExactPerson = contacts.find((c) => {
      if (!c) return false;
      const nKey = normalizePersonKey(c.name);
      const cKey = normalizeCompanyKey(c.company);
      return (nKey && nKey === targetPersonKey) || (cKey && cKey === targetPersonKey);
    });
    if (byExactPerson) return byExactPerson;
  }

  const targetBrand = extractBrandKey(companyName) || extractBrandKey(contractorName);
  if (targetCompKey.length >= 5 || targetBrand.length >= 4) {
    let bestMatch: Contact | null = null;
    let bestScore = 0;

    for (const c of contacts) {
      if (!c) continue;
      const cKey = normalizeCompanyKey(c.company);
      const cBrand = extractBrandKey(c.company);
      let score = 0;

      if (targetBrand && cBrand && targetBrand === cBrand) {
        score = 90;
      } else if (
        targetCompKey.length >= 5 &&
        cKey.length >= 5 &&
        (cKey.startsWith(targetCompKey) || targetCompKey.startsWith(cKey))
      ) {
        score = 80;
      } else if (
        targetBrand.length >= 5 &&
        cKey.length >= 5 &&
        (cKey.startsWith(targetBrand) || targetBrand.startsWith(cKey))
      ) {
        score = 75;
      }

      if (score > bestScore) {
        bestScore = score;
        bestMatch = c;
      }
    }

    if (bestMatch) return bestMatch;
  }

  const corpDomain = extractCorporateDomain(cleanEmail);
  if (corpDomain) {
    const byDomain = contacts.find(
      (c) => c && extractCorporateDomain(c.email) === corpDomain
    );
    if (byDomain) return byDomain;
  }

  return null;
}

export function deduplicateContactsList(contacts: Contact[]): {
  uniqueContacts: Contact[];
  duplicateIdsToDelete: string[];
} {
  const uniqueMap = new Map<string, Contact>();
  const duplicateIdsToDelete: string[] = [];

  const getCategories = (c: Contact): string[] => {
    if (Array.isArray(c.categories) && c.categories.length > 0) return c.categories;
    if (Array.isArray(c.trade_categories) && c.trade_categories.length > 0) return c.trade_categories;
    if (c.category && typeof c.category === 'string') {
      return c.category.split(',').map((s) => s.trim()).filter(Boolean);
    }
    return [];
  };

  const scoreContact = (c: Contact): number => {
    let score = 0;
    if (c.id && String(c.id).trim().length > 0) score += 10;
    if (c.email && c.email.includes("@")) score += 20;
    if (c.phone && c.phone.trim().length > 0) score += 2;
    if (c.company && c.company.trim().length > 0) score += 2;
    if (c.name && c.name.trim() && c.name.trim().toLowerCase() !== (c.company || '').trim().toLowerCase()) score += 2;
    score += Math.min(getCategories(c).length, 3);
    return score;
  };

  contacts.forEach((contact, idx) => {
    if (!contact) return;
    const ensuredId = contact.id || `c-fallback-${idx}`;
    const normalizedContact: Contact = { ...contact, id: ensuredId };

    const key =
      normalizeCompanyKey(normalizedContact.company || normalizedContact.name) ||
      (normalizedContact.email ? `email:${normalizedContact.email.trim().toLowerCase()}` : `id:${ensuredId}`);

    const existing = uniqueMap.get(key);
    if (!existing) {
      uniqueMap.set(key, normalizedContact);
      return;
    }

    const keepExisting = scoreContact(existing) >= scoreContact(normalizedContact);
    const primary = keepExisting ? existing : normalizedContact;
    const secondary = keepExisting ? normalizedContact : existing;

    if (secondary.id && secondary.id !== primary.id) {
      duplicateIdsToDelete.push(secondary.id);
    }

    const mergedCats = Array.from(
      new Set([...getCategories(primary), ...getCategories(secondary)].filter(Boolean))
    );

    uniqueMap.set(key, {
      ...primary,
      id: primary.id || secondary.id,
      company: primary.company?.trim() || secondary.company?.trim() || '',
      name:
        (primary.name?.trim() && primary.name.trim().toLowerCase() !== primary.company?.trim().toLowerCase()
          ? primary.name.trim()
          : secondary.name?.trim() || primary.name?.trim()) || '',
      email: primary.email?.trim() || secondary.email?.trim() || '',
      phone: primary.phone?.trim() || secondary.phone?.trim() || '',
      category: mergedCats[0] || primary.category || secondary.category || '',
      categories: mergedCats.length > 0 ? mergedCats : undefined,
      trade_categories: mergedCats.length > 0 ? mergedCats : undefined
    });
  });

  return {
    uniqueContacts: Array.from(uniqueMap.values()),
    duplicateIdsToDelete
  };
}
