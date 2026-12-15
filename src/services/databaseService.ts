import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  writeBatch
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Project, Contact, FirestoreQuoteRecord, TradeEntry, ScopeLineItem } from '../types';
import { googleAuthService } from './googleAuthService';
import { isProjectMatch } from '../data/projectMatcher';

export const sanitizePayload = (obj: any): any =>
  JSON.parse(JSON.stringify(obj, (_key, val) => (val === undefined ? null : val)));

export const isProjectDataChanged = (existing: any, incoming: Project): boolean => {
  if (!existing || !incoming) return true;
  if ((existing.name || '').trim() !== (incoming.name || '').trim()) return true;
  if ((existing.code || '').trim() !== (incoming.code || '').trim()) return true;
  if (Number(existing.targetBudget || 0) !== Number(incoming.targetBudget || 0)) return true;
  if ((incoming.scopes?.length || 0) !== (existing.scopes?.length || 0)) return true;

  const extractComparableData = (scopes: ScopeLineItem[] = []) =>
    scopes.map((s) => ({
      id: s.id,
      name: (s.name || '').trim().toLowerCase(),
      phaseId: s.phaseId,
      budgetAmount: Number(s.budgetAmount || 0),
      costCode: String(s.costCode || '').trim(),
      trades: (s.trades || []).map((t) => ({
        id: t.id,
        companyName: (t.companyName || '').trim().toLowerCase(),
        quotedFigure: Number(t.quotedFigure || 0),
        actionStatus: t.actionStatus,
        poSent: Boolean(t.poSent),
        isAwarded: Boolean(t.isAwarded),
        contactEmail: (t.contactEmail || '').trim().toLowerCase(),
        quoteDocId: t.quoteDocId || '',
        attachedDocsCount: t.attachedDocs?.length || 0,
        attachedDocsUrls: (t.attachedDocs || []).map((d) => d.url).sort().join(','),
        notesCount: t.notes?.length || 0,
        notesText: (t.notes || []).map((n) => n.text).join('|'),
        quoteBreakdown: (t.quoteBreakdown || []).map((b) => ({
          itemDescription: (b.itemDescription || '').trim().toLowerCase(),
          amount: Number(b.amount || 0),
          costCode: String(b.costCode || '').trim(),
          inclusionStatus: b.inclusionStatus
        }))
      }))
    }));

  return JSON.stringify(extractComparableData(existing.scopes)) !== JSON.stringify(extractComparableData(incoming.scopes));
};

export const dbService = {
  getActiveUserEmail(): string {
    const user = googleAuthService.getCurrentUser();
    return user?.email || 'admin@thezenithgroup.ca';
  },

  // Projects
  async fetchProjects(): Promise<Project[]> {
    if (!db) return [];
    try {
      const snap = await getDocs(collection(db, 'projects'));
      return snap.docs.map((d) => d.data() as Project);
    } catch (err) {
      console.warn('[dbService] fetchProjects notice:', err);
      return [];
    }
  },

  subscribeToProjects(callback: (projects: Project[]) => void): () => void {
    if (!db) return () => { };
    const colRef = collection(db, 'projects');
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as Project);
        callback(list);
      },
      (err) => console.warn('[dbService] subscribeToProjects notice:', err)
    );
  },

  async saveProject(project: Project): Promise<boolean> {
    if (!db || !project || !project.id) return false;
    try {
      const ref = doc(db, 'projects', project.id);
      await setDoc(ref, sanitizePayload(project), { merge: true });
      return true;
    } catch (err) {
      console.error('[dbService] saveProject error:', err);
      return false;
    }
  },

  async saveProjects(projects: Project[]): Promise<void> {
    if (!db || !projects || projects.length === 0) return;
    await Promise.allSettled(
      projects
        .filter((project) => Boolean(project && project.id))
        .map((project) =>
          setDoc(doc(db, 'projects', project.id), sanitizePayload(project), { merge: true })
        )
    );
  },

  // Contacts
  async fetchContacts(): Promise<Contact[]> {
    if (!db) return [];
    try {
      const snap = await getDocs(collection(db, 'contacts'));
      return snap.docs.map((d) => ({ ...(d.data() as Contact), id: (d.data() as any)?.id || d.id }));
    } catch (err) {
      console.warn('[dbService] fetchContacts notice:', err);
      return [];
    }
  },

  subscribeToContacts(callback: (contacts: Contact[]) => void): () => void {
    if (!db) return () => { };
    const colRef = collection(db, 'contacts');
    return onSnapshot(
      colRef,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ ...(d.data() as Contact), id: (d.data() as any)?.id || d.id }));
        callback(list);
      },
      (err) => console.warn('[dbService] subscribeToContacts notice:', err)
    );
  },

  async saveContact(contact: Contact): Promise<void> {
    if (contact?.id && (String(contact.id).startsWith('c-auto-') || String(contact.id).startsWith('cnt-'))) return;
    if (!db || !contact.id) return;
    try {
      await setDoc(doc(db, 'contacts', contact.id), sanitizePayload(contact), { merge: true });
    } catch (err) {
      console.warn('[dbService] saveContact notice:', err);
    }
  },

  async saveContacts(contacts: Contact[]): Promise<void> {
    if (Array.isArray(contacts)) {
      contacts = contacts.filter((c) => {
        const cid = String(c?.id || '').trim();
        return !cid.startsWith('c-auto-') && !cid.startsWith('cnt-');
      });
    }
    if (!db || !contacts || contacts.length === 0) return;
    try {
      for (const contact of contacts) {
        if (!contact.id) continue;
        await setDoc(doc(db, 'contacts', contact.id), sanitizePayload(contact), { merge: true });
      }
    } catch (err) {
      console.warn('[dbService] saveContacts notice:', err);
    }
  },

  async deleteContact(contactId: string): Promise<void> {
    if (!db || !contactId) return;
    try {
      await deleteDoc(doc(db, 'contacts', contactId));
    } catch (err) {
      console.warn('[dbService] deleteContact notice:', err);
    }
  },

  async deleteContacts(contactIds: string[]): Promise<void> {
    if (!db || !contactIds || contactIds.length === 0) return;
    try {
      const batch = writeBatch(db);
      for (const id of contactIds) {
        batch.delete(doc(db, 'contacts', id));
      }
      await batch.commit();
    } catch (err) {
      console.warn('[dbService] deleteContacts notice:', err);
    }
  },

  // Quotes
  async fetchQuotes(): Promise<FirestoreQuoteRecord[]> {
    if (!db) return [];
    try {
      const snap = await getDocs(collection(db, 'quotes'));
      return snap.docs.map((d) => ({ ...d.data(), id: d.id } as FirestoreQuoteRecord));
    } catch (err) {
      console.warn('[dbService] fetchQuotes notice:', err);
      return [];
    }
  },
  async deleteQuote(
    quoteId: string,
    companyName?: string,
    projectId?: string,
    projectName?: string,
    scopeName?: string,
    costCode?: string
  ): Promise<void> {
    if (!db) return;
    try {
      if (quoteId) {
        await deleteDoc(doc(db, 'quotes', quoteId)).catch(() => { });
      }

      // Also scan and delete any matching Firestore quote docs whose doc ID differs from trade.id
      const normCompany = (val: string) =>
        (val || '')
          .toLowerCase()
          .replace(/&/g, 'and')
          .replace(/\b(inc|incorporated|ltd|limited|corp|corporation|llc|llp|lp|co)\.?\b/gi, '')
          .replace(/[^a-z0-9]/g, '');

      const targetCompKey = companyName ? normCompany(companyName) : '';
      const targetScopeKey = scopeName ? scopeName.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
      const targetCode = String(costCode || '').trim();

      const snap = await getDocs(collection(db, 'quotes'));
      const batch = writeBatch(db);
      let deleteCount = 0;

      snap.docs.forEach((d) => {
        const data = d.data() as any;
        const docId = data.id || d.id;

        if (quoteId && (d.id === quoteId || docId === quoteId)) {
          batch.delete(d.ref);
          deleteCount++;
          return;
        }

        if (!targetCompKey) return;
        const docCompKey = normCompany(data.companyName || data.contractorName || '');
        if (!docCompKey || docCompKey !== targetCompKey) return;

        // Verify project match so quotes on other projects are never touched
        if (projectId || projectName) {
          const docProj = String(data.projectName || data.projectId || '').trim();
          if (
            docProj &&
            !isProjectMatch(docProj, { id: projectId || projectName || '', name: projectName || projectId || '' })
          ) {
            return;
          }
        }

        // Verify scope or cost code match so valid quotes by the same company on other scopes stay intact
        const docScopeKey = String(data.trade || data.tradeScope || data.tenderItem || '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
        const docCode = String(data.costCode || '').trim();
        const scopeMatches =
          !targetScopeKey ||
          (docScopeKey && (docScopeKey === targetScopeKey || docScopeKey.includes(targetScopeKey) || targetScopeKey.includes(docScopeKey))) ||
          (targetCode && targetCode !== '20000' && docCode === targetCode);

        if (scopeMatches) {
          batch.delete(d.ref);
          deleteCount++;
        }
      });

      if (deleteCount > 0) {
        await batch.commit();
      }
    } catch (err) {
      console.warn('[dbService] deleteQuote notice:', err);
    }
  },

  async batchDeleteQuotes(
    ids: string[],
    metadata?: Array<{
      id: string;
      companyName?: string;
      projectId?: string;
      projectName?: string;
      scopeName?: string;
      costCode?: string;
    }>
  ): Promise<void> {
    if (!db) return;
    try {
      if (ids && ids.length > 0) {
        const batch = writeBatch(db);
        for (const id of ids) {
          if (id) batch.delete(doc(db, 'quotes', id));
        }
        await batch.commit();
      }

      if (Array.isArray(metadata) && metadata.length > 0) {
        for (const item of metadata) {
          await this.deleteQuote(
            item.id,
            item.companyName,
            item.projectId,
            item.projectName,
            item.scopeName,
            item.costCode
          );
        }
      }
    } catch (err) {
      console.warn('[dbService] batchDeleteQuotes notice:', err);
    }
  },

  async wipeMisassignedDemolitionQuotes(): Promise<{ wipedCount: number }> {
    if (!db) return { wipedCount: 0 };
    try {
      const snap = await getDocs(collection(db, 'quotes'));
      let count = 0;
      const batch = writeBatch(db);
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.costCode === '20020' && !(data.trade || '').toLowerCase().includes('demolition')) {
          batch.delete(d.ref);
          count++;
        }
      });
      if (count > 0) {
        await batch.commit();
      }
      return { wipedCount: count };
    } catch (err) {
      console.warn('[dbService] wipeMisassignedDemolitionQuotes notice:', err);
      return { wipedCount: 0 };
    }
  },

  async purgeExampleAndDemoData(): Promise<{ deletedProjects: number; deletedQuotes: number }> {
    if (!db) return { deletedProjects: 0, deletedQuotes: 0 };
    let deletedProjects = 0;
    let deletedQuotes = 0;
    try {
      const pSnap = await getDocs(collection(db, 'projects'));
      for (const d of pSnap.docs) {
        const name = (d.data()?.name || '').toLowerCase();
        if (name.includes('demo') || name.includes('example') || name.includes('sample')) {
          await deleteDoc(d.ref);
          deletedProjects++;
        }
      }
      const qSnap = await getDocs(collection(db, 'quotes'));
      for (const d of qSnap.docs) {
        const comp = (d.data()?.companyName || '').toLowerCase();
        if (comp.includes('demo') || comp.includes('example') || comp.includes('sample')) {
          await deleteDoc(d.ref);
          deletedQuotes++;
        }
      }
    } catch (err) {
      console.warn('[dbService] purgeExampleAndDemoData notice:', err);
    }
    return { deletedProjects, deletedQuotes };
  },

  // Active Viewers & Collaboration
  registerViewer(scopeId: string): void {
    if (!db || !scopeId) return;
    const email = this.getActiveUserEmail();
    const ref = doc(db, 'active_viewers', scopeId);
    setDoc(ref, { viewers: [email], updatedAt: new Date().toISOString() }, { merge: true }).catch(() => { });
  },

  unregisterViewer(scopeId: string): void {
    if (!db || !scopeId) return;
    const ref = doc(db, 'active_viewers', scopeId);
    deleteDoc(ref).catch(() => { });
  },

  listenToViewers(scopeId: string, callback: (viewers: string[]) => void): () => void {
    if (!db || !scopeId) return () => { };
    const ref = doc(db, 'active_viewers', scopeId);
    return onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) {
          callback(snap.data()?.viewers || []);
        } else {
          callback([]);
        }
      },
      () => callback([])
    );
  },

  // Records & Real-Time Syncing
  subscribeToRecord(recordKey: string, callback: (data: any) => void): () => void {
    if (!db || !recordKey) return () => { };
    const ref = doc(db, 'records', recordKey);
    return onSnapshot(
      ref,
      (snap) => {
        if (snap.exists()) callback(snap.data());
      },
      (err) => console.warn('[dbService] subscribeToRecord notice:', err)
    );
  },

  async updateTrade(projectId: string, scopeId: string, trade: TradeEntry): Promise<void> {
    if (!db || !projectId) return;
    try {
      const projRef = doc(db, 'projects', projectId);
      const projSnap = await getDoc(projRef);
      if (!projSnap.exists()) return;
      const proj = projSnap.data() as Project;
      const scopes = (proj.scopes || []).map((s) => {
        if (s.id !== scopeId) return s;
        const trades = (s.trades || []).map((t) => (t.id === trade.id ? trade : t));
        return { ...s, trades };
      });
      await updateDoc(projRef, { scopes, updatedAt: new Date().toISOString() });
    } catch (err) {
      console.warn('[dbService] updateTrade notice:', err);
    }
  },

  simulateRemoteUpdate(recordKey: string, payload: any): void {
    if (!db || !recordKey) return;
    const ref = doc(db, 'records', recordKey);
    setDoc(ref, sanitizePayload(payload), { merge: true }).catch(() => { });
  }
};