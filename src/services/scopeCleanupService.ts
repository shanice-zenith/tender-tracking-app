import { collection, getDocs, doc, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { ScopeLineItem } from '../types';

function isDummyExampleQuote(entry: any): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const urls: string[] = [];
  if (typeof entry.docUrl === 'string') urls.push(entry.docUrl);
  if (typeof entry.attachedDoc === 'string') urls.push(entry.attachedDoc);
  if (Array.isArray(entry.attachedDocs)) {
    entry.attachedDocs.forEach((d: any) => {
      if (d && typeof d.url === 'string') urls.push(d.url);
    });
  }
  return urls.some((u) => u.includes('example.com/quotes/'));
}

export async function cleanupDuplicateAndMockScopesInFirestore(): Promise<{
  projectsCleaned: number;
  duplicateScopesRemoved: number;
  sampleQuotesDeleted: number;
}> {
  if (!db) return { projectsCleaned: 0, duplicateScopesRemoved: 0, sampleQuotesDeleted: 0 };

  let projectsCleaned = 0;
  let duplicateScopesRemoved = 0;
  let sampleQuotesDeleted = 0;

  try {
    const projectsCol = collection(db, 'projects');
    const projectsSnap = await getDocs(projectsCol);

    for (const projDoc of projectsSnap.docs) {
      const data = projDoc.data();
      const rawScopes: any[] = data.scopes;
      if (!Array.isArray(rawScopes) || rawScopes.length === 0) continue;

      let projectModified = false;
      const cleanedScopes: ScopeLineItem[] = [];

      for (const scope of rawScopes) {
        if (!scope) continue;

        const trades = Array.isArray(scope.trades) ? scope.trades : [];
        const validTrades = trades.filter((t: any) => Boolean(t) && !isDummyExampleQuote(t));
        if (validTrades.length !== trades.length) {
          projectModified = true;
        }

        const scopeNameLower = String(scope.name || '').toLowerCase().trim();
        const isLegacySampleScope =
          (scopeNameLower === 'demo / excavation' || scopeNameLower === 'demolition & excavation') &&
          validTrades.length === 0;

        if (isLegacySampleScope) {
          duplicateScopesRemoved++;
          projectModified = true;
          continue;
        }

        cleanedScopes.push({
          ...scope,
          trades: validTrades
        });
      }

      if (projectModified || cleanedScopes.length !== rawScopes.length) {
        await updateDoc(doc(db, 'projects', projDoc.id), {
          scopes: cleanedScopes,
          updatedAt: new Date().toISOString()
        });
        projectsCleaned++;
      }
    }

    const quotesCol = collection(db, 'quotes');
    const quotesSnap = await getDocs(quotesCol);
    for (const qDoc of quotesSnap.docs) {
      if (isDummyExampleQuote(qDoc.data())) {
        await deleteDoc(doc(db, 'quotes', qDoc.id));
        sampleQuotesDeleted++;
      }
    }
  } catch (err) {
    console.warn('[Firestore Cleanup] Notice during scope cleanup routine:', err);
  }

  return { projectsCleaned, duplicateScopesRemoved, sampleQuotesDeleted };
}
